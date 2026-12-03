-- Phase 706: batch insert of native points is replay-safe. Year-2020 rows, rolled back.
-- Run: bash scripts/run-sql-test.sh db/tests/ingest_points_v2.test.sql
BEGIN;
DO $$
DECLARE u uuid; rows jsonb; a int; b int; n int;
BEGIN
  SELECT id INTO u FROM public.users WHERE role = 'sales' AND is_active ORDER BY created_at LIMIT 1;
  -- Phase 768: points are kept only inside the day's check-in .. check-out
  INSERT INTO public.work_sessions (user_id, work_date, check_in_at, check_out_at)
  VALUES (u, '2020-02-03', '2020-02-03 09:00+05:30', '2020-02-03 18:00+05:30');
  SELECT jsonb_agg(jsonb_build_object('client_id', gen_random_uuid(),
           'captured_at', timestamptz '2020-02-03 10:00+05:30' + (i*15) * interval '1 second',
           'lat', 22.3 + i*0.001, 'lng', 73.16, 'accuracy_m', 8, 'speed_mps', 7.4, 'bearing_deg', 0,
           'provider', 'gps', 'motion', 'vehicle', 'is_mock', false, 'battery_pct', 80,
           'collector_ver', 1, 'source', 'native_v2'))
    INTO rows FROM generate_series(0,2) i;

  a := public.ingest_points_v2(u, rows);
  b := public.ingest_points_v2(u, rows);                     -- same batch again
  SELECT count(*) INTO n FROM public.gps_pings WHERE user_id = u AND captured_at < '2020-03-01';
  IF a <> 3 OR b <> 0 OR n <> 3 THEN RAISE EXCEPTION 'replay_is_noop: first %, second %, rows %', a, b, n; END IF;

  -- same second as an existing row but a new id (two collectors racing): still a no-op, not an error
  b := public.ingest_points_v2(u, jsonb_build_array((rows->0) || jsonb_build_object('client_id', gen_random_uuid())));
  IF b <> 0 THEN RAISE EXCEPTION 'same_second_new_id_is_noop: %', b; END IF;

  -- fields land in the right columns, source is forced to native_v2
  PERFORM 1 FROM public.gps_pings WHERE user_id = u AND captured_at < '2020-03-01'
     AND source = 'native_v2' AND motion = 'vehicle' AND provider = 'gps' AND speed_mps = 7.4
     AND battery_pct = 80 AND collector_ver = 1 AND is_mock = false AND client_id IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'columns_mapped'; END IF;
  b := public.ingest_points_v2(u, jsonb_build_array((rows->0) || jsonb_build_object(
         'client_id', gen_random_uuid(), 'captured_at', '2020-02-03 12:00+05:30', 'source', 'checkin')));
  PERFORM 1 FROM public.gps_pings WHERE user_id = u AND captured_at = '2020-02-03 12:00+05:30' AND source = 'native_v2';
  IF NOT FOUND THEN RAISE EXCEPTION 'source_forced_native_v2'; END IF;

  -- I3: a signed-in rep must not be able to post native points straight into the table
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source, motion, provider)
    VALUES (u, '2020-02-04 10:00+05:30', 22.3, 73.16, 8, 'native_v2', 'vehicle', 'gps');
    EXECUTE 'RESET ROLE';
    RAISE EXCEPTION 'rep_cannot_insert_native_v2: insert was allowed';
  EXCEPTION WHEN insufficient_privilege THEN EXECUTE 'RESET ROLE';
  END;
  -- ... while the old app's own insert still works
  EXECUTE 'SET LOCAL ROLE authenticated';
  INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source)
  VALUES (u, '2020-02-04 10:01+05:30', 22.3, 73.16, 8, 'interval');
  EXECUTE 'RESET ROLE';

  IF public.ingest_points_v2(u, '[]'::jsonb) <> 0 THEN RAISE EXCEPTION 'empty_batch'; END IF;

  -- Phase 768: before check-in, after check-out, and a day with no check-in are not stored
  b := public.ingest_points_v2(u, jsonb_build_array(
         (rows->0) || jsonb_build_object('client_id', gen_random_uuid(), 'captured_at', '2020-02-03 08:59+05:30'),
         (rows->0) || jsonb_build_object('client_id', gen_random_uuid(), 'captured_at', '2020-02-03 18:01+05:30'),
         (rows->0) || jsonb_build_object('client_id', gen_random_uuid(), 'captured_at', '2020-02-05 11:00+05:30')));
  IF b <> 0 THEN RAISE EXCEPTION 'outside_shift_not_stored: %', b; END IF;
  -- an open day (not checked out yet) keeps points after check-in
  INSERT INTO public.work_sessions (user_id, work_date, check_in_at) VALUES (u, '2020-02-06', '2020-02-06 09:30+05:30');
  b := public.ingest_points_v2(u, jsonb_build_array(
         (rows->0) || jsonb_build_object('client_id', gen_random_uuid(), 'captured_at', '2020-02-06 21:00+05:30')));
  IF b <> 1 THEN RAISE EXCEPTION 'open_day_kept: %', b; END IF;
END $$;
ROLLBACK;
SELECT CASE WHEN (SELECT count(*) FROM public.gps_pings WHERE captured_at < '2020-03-01') = 0
       THEN 'ingest_points_v2 tests passed' ELSE 'LEFTOVER ROWS - rollback failed' END AS result;
