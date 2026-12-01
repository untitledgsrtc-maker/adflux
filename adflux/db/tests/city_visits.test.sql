-- Phase 708: daily city visits + outstation mark. Year-2020 rows, rolled back.
-- Run: bash scripts/run-sql-test.sh db/tests/city_visits.test.sql
BEGIN;
DO $$
DECLARE
  u uuid; home_id uuid; home_lat numeric; home_lng numeric; away_lat numeric; away_lng numeric;
  o boolean; m int; n int; base timestamptz;
BEGIN
  SELECT id INTO u FROM public.users WHERE role = 'sales' AND is_active ORDER BY created_at LIMIT 1;
  SELECT id, center_lat, center_lng INTO home_id, home_lat, home_lng FROM public.city_da_ceilings WHERE city_name = 'Junagadh';
  SELECT center_lat, center_lng INTO away_lat, away_lng FROM public.city_da_ceilings WHERE city_name = 'Veraval';
  PERFORM set_config('app.score_for', u::text, true);
  UPDATE public.user_tracking_settings SET home_city_id = NULL WHERE user_id = u;   -- start with no home city (rolled back)

  -- helper days: d1 all at home; d2 home + 29 min away; d3 home + 31 min away; d4 no home city; d5 old-app points
  -- d1
  base := (date '2020-04-01'::timestamp + time '10:00') AT TIME ZONE 'Asia/Kolkata';
  INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source, provider, motion, client_id)
  SELECT u, base + (i*60) * interval '1 second', home_lat, home_lng, 8, 'native_v2', 'gps', 'still', gen_random_uuid() FROM generate_series(0,120) i;
  -- d2: 60 min home, then 29 min away (30 points 1 min apart = 29 steps)
  base := (date '2020-04-02'::timestamp + time '10:00') AT TIME ZONE 'Asia/Kolkata';
  INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source, provider, motion, client_id)
  SELECT u, base + (i*60) * interval '1 second', home_lat, home_lng, 8, 'native_v2', 'gps', 'still', gen_random_uuid() FROM generate_series(0,60) i;
  INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source, provider, motion, client_id)
  SELECT u, base + interval '5 hours' + (i*60) * interval '1 second', away_lat, away_lng, 8, 'native_v2', 'gps', 'still', gen_random_uuid() FROM generate_series(0,29) i;
  -- d3: same but 32 points away (31 steps)
  base := (date '2020-04-03'::timestamp + time '10:00') AT TIME ZONE 'Asia/Kolkata';
  INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source, provider, motion, client_id)
  SELECT u, base + (i*60) * interval '1 second', home_lat, home_lng, 8, 'native_v2', 'gps', 'still', gen_random_uuid() FROM generate_series(0,60) i;
  INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source, provider, motion, client_id)
  SELECT u, base + interval '5 hours' + (i*60) * interval '1 second', away_lat, away_lng, 8, 'native_v2', 'gps', 'still', gen_random_uuid() FROM generate_series(0,31) i;
  -- d5: old-app points away from home
  base := (date '2020-04-05'::timestamp + time '10:00') AT TIME ZONE 'Asia/Kolkata';
  INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source)
  SELECT u, base + (i*60) * interval '1 second', away_lat, away_lng, 8, 'interval' FROM generate_series(0,90) i;

  -- no home city yet: everything stays NULL
  PERFORM public.compute_daily_ta(u, '2020-04-03');
  PERFORM public.compute_city_visits(u, '2020-04-03');
  SELECT is_outstation INTO o FROM public.daily_ta WHERE user_id = u AND ta_date = '2020-04-03';
  SELECT count(*) INTO n FROM public.daily_city_visits WHERE user_id = u AND visit_date < '2021-01-01';
  IF o IS NOT NULL OR n <> 0 THEN RAISE EXCEPTION 'no_home_city_leaves_null: %, % rows', o, n; END IF;

  INSERT INTO public.user_tracking_settings (user_id, home_city_id) VALUES (u, home_id)
    ON CONFLICT (user_id) DO UPDATE SET home_city_id = EXCLUDED.home_city_id;

  PERFORM public.compute_daily_ta(u, '2020-04-01'); PERFORM public.compute_city_visits(u, '2020-04-01');
  SELECT is_outstation, outstation_minutes INTO o, m FROM public.daily_ta WHERE user_id = u AND ta_date = '2020-04-01';
  SELECT count(*) INTO n FROM public.daily_city_visits WHERE user_id = u AND visit_date = '2020-04-01';
  IF o IS DISTINCT FROM false OR m <> 0 OR n <> 1 THEN RAISE EXCEPTION 'home_day_not_outstation: %, % min, % rows', o, m, n; END IF;
  SELECT minutes INTO m FROM public.daily_city_visits WHERE user_id = u AND visit_date = '2020-04-01' AND city_name = 'Junagadh';
  IF m NOT BETWEEN 118 AND 122 THEN RAISE EXCEPTION 'home_minutes: %', m; END IF;

  PERFORM public.compute_daily_ta(u, '2020-04-02'); PERFORM public.compute_city_visits(u, '2020-04-02');
  SELECT is_outstation, outstation_minutes INTO o, m FROM public.daily_ta WHERE user_id = u AND ta_date = '2020-04-02';
  IF o IS DISTINCT FROM false OR m <> 29 THEN RAISE EXCEPTION 'away_29min_false: %, % min', o, m; END IF;

  PERFORM public.compute_daily_ta(u, '2020-04-03'); PERFORM public.compute_city_visits(u, '2020-04-03');
  SELECT is_outstation, outstation_minutes INTO o, m FROM public.daily_ta WHERE user_id = u AND ta_date = '2020-04-03';
  SELECT count(*) INTO n FROM public.daily_city_visits WHERE user_id = u AND visit_date = '2020-04-03';
  IF o IS DISTINCT FROM true OR m <> 31 OR n <> 2 THEN RAISE EXCEPTION 'away_31min_true / two_cities: %, % min, % rows', o, m, n; END IF;
  -- the 5-hour silence between the two places must not be counted as time anywhere (10 min cap per step)
  SELECT minutes INTO m FROM public.daily_city_visits WHERE user_id = u AND visit_date = '2020-04-03' AND city_name = 'Junagadh';
  IF m NOT BETWEEN 60 AND 70 THEN RAISE EXCEPTION 'gap_capped_10min: home minutes %', m; END IF;

  -- re-running replaces, never doubles
  PERFORM public.compute_city_visits(u, '2020-04-03');
  SELECT count(*) INTO n FROM public.daily_city_visits WHERE user_id = u AND visit_date = '2020-04-03';
  IF n <> 2 THEN RAISE EXCEPTION 'rerun_idempotent: % rows', n; END IF;

  PERFORM public.compute_daily_ta(u, '2020-04-05'); PERFORM public.compute_city_visits(u, '2020-04-05');
  SELECT is_outstation INTO o FROM public.daily_ta WHERE user_id = u AND ta_date = '2020-04-05';
  IF o IS NOT NULL THEN RAISE EXCEPTION 'old_app_day_leaves_null: %', o; END IF;
END $$;
ROLLBACK;
SELECT CASE WHEN (SELECT count(*) FROM public.gps_pings WHERE captured_at < '2020-12-31') = 0
             AND (SELECT count(*) FROM public.daily_city_visits WHERE visit_date < '2021-01-01') = 0
       THEN 'city_visits tests passed' ELSE 'LEFTOVER ROWS - rollback failed' END AS result;
