-- Phase 802: the per-person TA/DA switch decides the money.
-- Fixture pings for 2020 inside a transaction, then ROLLBACK.
-- Run: bash scripts/run-sql-test.sh db/tests/tada_switch.test.sql
BEGIN;
DO $$
DECLARE
  u uuid; km numeric; bike numeric; tot numeric; ok boolean;
  d_on date := '2020-02-03'; d_off date := '2020-02-04';
  base timestamptz;
BEGIN
  SELECT id INTO u FROM public.users WHERE role = 'sales' AND is_active AND allow_ta ORDER BY created_at LIMIT 1;

  -- switch ON: a ~1.1 km ride is paid
  base := (d_on::timestamp + time '10:00') AT TIME ZONE 'Asia/Kolkata';
  INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source)
  SELECT u, base + (i*15) * interval '1 second', 22.3 + i*0.001, 73.16, 8, 'interval' FROM generate_series(0,10) i;
  PERFORM public.compute_daily_ta(u, d_on);
  SELECT km_traveled, bike_amount INTO km, bike FROM public.daily_ta WHERE user_id = u AND ta_date = d_on;
  IF km IS NULL OR km < 1 OR bike <= 0 THEN RAISE EXCEPTION 'on_pays: km %, bike %', km, bike; END IF;

  -- switch OFF (SQL editor = no auth.uid, guard allows): same ride, km kept, Rs 0
  UPDATE public.users SET allow_ta = false, allow_da = false, allow_hotel = false WHERE id = u;
  base := (d_off::timestamp + time '10:00') AT TIME ZONE 'Asia/Kolkata';
  INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source)
  SELECT u, base + (i*15) * interval '1 second', 22.3 + i*0.001, 73.16, 8, 'interval' FROM generate_series(0,10) i;
  PERFORM public.compute_daily_ta(u, d_off);
  SELECT km_traveled, bike_amount, total_amount INTO km, bike, tot FROM public.daily_ta WHERE user_id = u AND ta_date = d_off;
  IF km IS NULL OR km < 1 OR bike <> 0 OR tot <> 0 THEN RAISE EXCEPTION 'off_zero: km %, bike %, total %', km, bike, tot; END IF;

  -- a signed-in rep cannot switch their own TA back on
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  ok := false;
  BEGIN
    UPDATE public.users SET allow_ta = true WHERE id = u;
  EXCEPTION WHEN insufficient_privilege THEN ok := true;
  END;
  IF NOT ok THEN RAISE EXCEPTION 'rep_self_enable_blocked'; END IF;
  ok := false;
  BEGIN
    PERFORM public.set_user_ta_da(u, true, true, true, true);
  EXCEPTION WHEN insufficient_privilege THEN ok := true;
  END;
  IF NOT ok THEN RAISE EXCEPTION 'rep_rpc_blocked'; END IF;
  EXECUTE 'RESET ROLE';
END $$;
ROLLBACK;
SELECT CASE WHEN (SELECT count(*) FROM public.daily_ta WHERE ta_date BETWEEN '2020-02-01' AND '2020-02-28') = 0
       THEN 'tada_switch tests passed' ELSE 'LEFTOVER ROWS - rollback failed' END AS result;
