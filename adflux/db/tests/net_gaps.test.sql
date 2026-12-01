-- Phase 746: internet-off periods sent by the app. Rolled back.
-- Run: bash scripts/run-sql-test.sh db/tests/net_gaps.test.sql
BEGIN;
DO $$
DECLARE u uuid; n int; t0 timestamptz := '2020-03-02 05:00:00+00'; ms bigint;
BEGIN
  SELECT id INTO u FROM public.users WHERE role = 'telecaller' AND is_active ORDER BY created_at LIMIT 1;
  DELETE FROM public.network_off_events WHERE user_id = u AND lost_at < '2021-01-01';
  ms := (extract(epoch FROM t0) * 1000)::bigint;

  -- a 9 minute outage is stored with its length
  n := public.record_net_gaps(u, jsonb_build_array(jsonb_build_array(ms, ms + 540000)));
  IF n <> 1 THEN RAISE EXCEPTION 'stores_one: %', n; END IF;
  IF (SELECT duration_seconds FROM public.network_off_events WHERE user_id = u AND lost_at = t0) IS DISTINCT FROM 540
    THEN RAISE EXCEPTION 'duration_is_540'; END IF;

  -- the same outage sent again (retry) is not stored twice
  n := public.record_net_gaps(u, jsonb_build_array(jsonb_build_array(ms + 20000, ms + 540000)));
  IF n <> 0 THEN RAISE EXCEPTION 'retry_is_duplicate: %', n; END IF;

  -- refused: under 2 minutes, end before start, in the future, junk; one good one among them is kept
  n := public.record_net_gaps(u, jsonb_build_array(
        jsonb_build_array(ms + 3600000, ms + 3600000 + 119000),
        jsonb_build_array(ms + 7200000, ms + 7100000),
        jsonb_build_array((extract(epoch FROM now() + interval '1 day') * 1000)::bigint, (extract(epoch FROM now() + interval '2 day') * 1000)::bigint),
        '"junk"'::jsonb, jsonb_build_array('a', 'b'),
        jsonb_build_array(ms + 10800000, ms + 10800000 + 120000)));
  IF n <> 1 THEN RAISE EXCEPTION 'only_the_valid_one: %', n; END IF;

  -- a point from this phone that REACHED the server in the middle proves it was online: not stored
  INSERT INTO public.gps_pings (user_id, lat, lng, captured_at, created_at, source)
  VALUES (u, 22.3, 73.2, t0 + interval '5 hours 5 minutes', t0 + interval '5 hours 5 minutes', 'interval');
  n := public.record_net_gaps(u, jsonb_build_array(jsonb_build_array(ms + 18000000, ms + 18000000 + 600000)));
  IF n <> 0 THEN RAISE EXCEPTION 'live_point_inside_drops_it: %', n; END IF;

  IF public.record_net_gaps(u, NULL) <> 0 OR public.record_net_gaps(u, '{}'::jsonb) <> 0 THEN RAISE EXCEPTION 'empty_is_zero'; END IF;
END $$;
ROLLBACK;
SELECT 'net_gaps tests passed' AS result;
