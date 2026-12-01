-- Phase 705: daily TA picks the km rule per user per day.
-- Inserts fixture pings for year 2020 inside a transaction and ROLLS BACK.
-- Run: bash scripts/run-sql-test.sh db/tests/compute_daily_ta_v2.test.sql
BEGIN;
DO $$
DECLARE
  u uuid; r numeric; n int;
  d_mixed date := '2020-01-06'; d_old date := '2020-01-07'; d_cap date := '2020-01-08'; d_jit date := '2020-01-09';
  base timestamptz;
BEGIN
  SELECT id INTO u FROM public.users WHERE role = 'sales' AND is_active ORDER BY created_at LIMIT 1;
  PERFORM set_config('app.score_for', u::text, true);

  -- install day (Phase 735): a 1.11 km ride on the OLD app in the morning, then the new app is
  -- installed and records a 1.11 km ride; old-app wobble AFTER the new app started is ignored.
  INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source)
  SELECT u, (d_mixed::timestamp + time '08:00') AT TIME ZONE 'Asia/Kolkata' + (i*15) * interval '1 second', 22.1 + i*0.001, 73.16, 8, 'interval'
    FROM generate_series(0,10) i;
  base := (d_mixed::timestamp + time '10:00') AT TIME ZONE 'Asia/Kolkata';
  INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source, speed_mps, provider, motion, is_mock, client_id)
  SELECT u, base + (i*15) * interval '1 second', 22.3 + i*0.001, 73.16, 8, 'native_v2', 7.4, 'gps', 'vehicle', false, gen_random_uuid()
    FROM generate_series(0,10) i;
  INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source)
  SELECT u, base + interval '2 hours' + (i*20) * interval '1 second', 22.3 + CASE WHEN i%2=0 THEN 0.0003 ELSE -0.0003 END, 73.16, 8, 'interval'
    FROM generate_series(0,299) i;
  -- called the way the app calls it: as the signed-in rep (role authenticated), not as owner.
  -- Proves the service_role-only day_points_v2 helper is reachable through the DEFINER function.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.compute_daily_ta(u, d_mixed);
  EXECUTE 'RESET ROLE';
  SELECT km_traveled, gps_pings_count INTO r, n FROM public.daily_ta WHERE user_id = u AND ta_date = d_mixed;
  IF r IS NULL OR r NOT BETWEEN 2.20 AND 2.24 OR n <> 22 THEN RAISE EXCEPTION 'install_day_old_morning_plus_new_app: km %, count %', r, n; END IF;

  -- old-app day: same drive as plain interval points -> old rule still pays it
  base := (d_old::timestamp + time '10:00') AT TIME ZONE 'Asia/Kolkata';
  INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source)
  SELECT u, base + (i*15) * interval '1 second', 22.3 + i*0.001, 73.16, 8, 'interval' FROM generate_series(0,10) i;
  PERFORM public.compute_daily_ta(u, d_old);
  SELECT km_traveled INTO r FROM public.daily_ta WHERE user_id = u AND ta_date = d_old;
  IF r IS NULL OR r NOT BETWEEN 1.10 AND 1.12 THEN RAISE EXCEPTION 'old_day_unchanged: km %', r; END IF;

  -- old-app wobble day: old rule still counts wobble (proves the old path is untouched)
  base := (d_jit::timestamp + time '10:00') AT TIME ZONE 'Asia/Kolkata';
  INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source)
  SELECT u, base + (i*20) * interval '1 second', 22.3 + CASE WHEN i%2=0 THEN 0.0003 ELSE -0.0003 END, 73.16, 8, 'interval'
    FROM generate_series(0,299) i;
  PERFORM public.compute_daily_ta(u, d_jit);
  SELECT km_traveled INTO r FROM public.daily_ta WHERE user_id = u AND ta_date = d_jit;
  IF r IS NULL OR r < 15 THEN RAISE EXCEPTION 'old_wobble_day_still_old_rule: km %', r; END IF;

  -- native day over the cap: 60 km/h for 4 hours = 240 km -> capped at 200
  base := (d_cap::timestamp + time '08:00') AT TIME ZONE 'Asia/Kolkata';
  INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source, speed_mps, provider, motion, is_mock, client_id)
  SELECT u, base + (i*60) * interval '1 second', 20.0 + i*0.009, 73.16, 8, 'native_v2', 16.7, 'gps', 'vehicle', false, gen_random_uuid()
    FROM generate_series(0,240) i;
  PERFORM public.compute_daily_ta(u, d_cap);
  SELECT km_traveled INTO r FROM public.daily_ta WHERE user_id = u AND ta_date = d_cap;
  IF r IS DISTINCT FROM 200 THEN RAISE EXCEPTION 'cap_kept: km %', r; END IF;
END $$;
ROLLBACK;
SELECT CASE WHEN (SELECT count(*) FROM public.daily_ta WHERE ta_date BETWEEN '2020-01-01' AND '2020-01-31') = 0
             AND (SELECT count(*) FROM public.gps_pings WHERE captured_at < '2020-02-01') = 0
       THEN 'compute_daily_ta_v2 tests passed' ELSE 'LEFTOVER ROWS - rollback failed' END AS result;
