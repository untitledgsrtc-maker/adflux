-- Fixtures for the single km rule (Phase 704). Writes nothing: builds jsonb in memory.
-- Run: npx supabase db query --linked --yes -f db/tests/km_v2_from_points.test.sql
-- Passes silently; any failure raises 'name: got ...'.
DO $$
DECLARE
  t0 timestamptz := '2025-01-06 10:00:00+05:30';
  lat0 numeric := 22.3000; lng0 numeric := 73.1600;
  jit jsonb; drive jsonb; r numeric; n int; whole numeric; d1 numeric; d2 numeric; mid timestamptz;
BEGIN
  -- 200 points wobbling +-33 m around one spot, every 20 s
  SELECT jsonb_agg(jsonb_build_object('t', t0 + (i*20) * interval '1 second',
           'lat', lat0 + CASE WHEN i%2=0 THEN 0.0003 ELSE -0.0003 END, 'lng', lng0,
           'acc', 8, 'speed', 0, 'provider','gps','motion','still','mock',false))
    INTO jit FROM generate_series(0,199) i;
  -- 11 points, 15 s apart, each 111 m further north, on a vehicle
  SELECT jsonb_agg(jsonb_build_object('t', t0 + (i*15) * interval '1 second',
           'lat', lat0 + i*0.001, 'lng', lng0, 'acc', 8, 'speed', 7.4,
           'provider','gps','motion','vehicle','mock',false))
    INTO drive FROM generate_series(0,10) i;

  r := km_v2_from_points(jit);
  IF r <> 0 THEN RAISE EXCEPTION 'stationary_jitter: got %', r; END IF;

  SELECT km_v2_from_points(jsonb_agg(e || '{"motion":"vehicle"}'::jsonb)) INTO r FROM jsonb_array_elements(jit) e;
  IF r <> 0 THEN RAISE EXCEPTION 'vehicle_jitter_inside_100m: got %', r; END IF;

  r := km_v2_from_points(drive);
  IF r NOT BETWEEN 1.10 AND 1.12 THEN RAISE EXCEPTION 'straight_drive: got %', r; END IF;

  SELECT km_v2_from_points(jsonb_agg(jsonb_build_object('t', t0 + (i*15) * interval '1 second',
           'lat', lat0 + i*0.0002, 'lng', lng0, 'acc', 8, 'speed', 1.4,'provider','gps','motion','walking','mock',false)))
    INTO r FROM generate_series(0,39) i;
  IF r <> 0 THEN RAISE EXCEPTION 'walking_not_counted: got %', r; END IF;

  SELECT km_v2_from_points(jsonb_agg(jsonb_build_object('t', t0 + (i*15) * interval '1 second',
           'lat', lat0 + i*0.001, 'lng', lng0, 'acc', 8, 'speed', 10,'provider','fused','motion',null,'mock',false)))
    INTO r FROM generate_series(0,5) i;
  IF r NOT BETWEEN 0.50 AND 0.57 THEN RAISE EXCEPTION 'speed_fallback: got %', r; END IF;

  SELECT km_v2_from_points(jsonb_agg(jsonb_build_object('t', t0 + (i*15) * interval '1 second',
           'lat', lat0 + i*0.002, 'lng', lng0, 'acc', 8, 'speed', 10,'provider','fused','motion',null,'mock',false)))
    INTO r FROM generate_series(0,1) i;
  IF r <> 0 THEN RAISE EXCEPTION 'two_fast_points_only: got %', r; END IF;

  -- drive 5 pts, a gap, then 5 more pts starting 0.1 deg (11.1 km) further on
  SELECT km_v2_from_points(jsonb_agg(jsonb_build_object(
           't', t0 + (i*15) * interval '1 second' + CASE WHEN i>=5 THEN interval '20 minutes' ELSE interval '0' END,
           'lat', lat0 + i*0.001 + CASE WHEN i>=5 THEN 0.1 ELSE 0 END, 'lng', lng0,
           'acc', 8, 'speed', 9,'provider','gps','motion','vehicle','mock',false)))
    INTO r FROM generate_series(0,9) i;
  IF r NOT BETWEEN 11.9 AND 12.2 THEN RAISE EXCEPTION 'gap_20min_counted: got %', r; END IF;

  SELECT jsonb_agg(jsonb_build_object(
           't', t0 + (i*15) * interval '1 second' + CASE WHEN i>=5 THEN interval '40 minutes' ELSE interval '0' END,
           'lat', lat0 + i*0.001 + CASE WHEN i>=5 THEN 0.1 ELSE 0 END, 'lng', lng0,
           'acc', 8, 'speed', 9,'provider','gps','motion','vehicle','mock',false))
    INTO jit FROM generate_series(0,9) i;   -- reuse variable for the 40-min case
  r := km_v2_from_points(jit);
  SELECT count(*) INTO n FROM km_v2_stretches(jit) WHERE kind='gap_not_counted';
  IF r NOT BETWEEN 0.80 AND 0.95 OR n <> 1 THEN RAISE EXCEPTION 'gap_40min_not_counted: got % km, % gap rows', r, n; END IF;

  -- rebuild the still fixture, add one Wi-Fi/tower guess 2 km away
  SELECT jsonb_agg(jsonb_build_object('t', t0 + (i*20) * interval '1 second',
           'lat', lat0 + CASE WHEN i%2=0 THEN 0.0003 ELSE -0.0003 END, 'lng', lng0,
           'acc', 8, 'speed', 0, 'provider','gps','motion','still','mock',false))
         || jsonb_build_object('t', t0 + interval '1000 seconds' + interval '7 seconds', 'lat', lat0+0.02, 'lng', lng0,
           'acc', 20, 'speed', 0, 'provider','network','motion','still','mock',false)
    INTO jit FROM generate_series(0,199) i;
  r := km_v2_from_points(jit);
  IF r <> 0 THEN RAISE EXCEPTION 'network_point_ignored: got %', r; END IF;

  SELECT km_v2_from_points(jsonb_agg(e || '{"mock":true}'::jsonb)) INTO r FROM jsonb_array_elements(drive) e;
  IF r <> 0 THEN RAISE EXCEPTION 'mock_ignored: got %', r; END IF;

  r := km_v2_from_points(drive || jsonb_build_object('t', t0 + interval '82 seconds', 'lat', lat0+0.5, 'lng', lng0,
        'acc', 8, 'speed', 9, 'provider','gps','motion','vehicle','mock',false));
  IF r NOT BETWEEN 1.10 AND 1.12 THEN RAISE EXCEPTION 'teleport_dropped: got %', r; END IF;

  -- a point dated in the future (wrong phone clock) must vanish: no km, no gap row
  jit := drive || jsonb_build_object('t', now() + interval '3 days', 'lat', lat0+1, 'lng', lng0,
        'acc', 8, 'speed', 9, 'provider','gps','motion','vehicle','mock',false);
  r := km_v2_from_points(jit);
  SELECT count(*) INTO n FROM km_v2_stretches(jit) WHERE kind='gap_not_counted';
  IF r NOT BETWEEN 1.10 AND 1.12 OR n <> 0 THEN RAISE EXCEPTION 'future_point_ignored: got % km, % gap rows', r, n; END IF;

  -- inaccurate points are ignored
  SELECT km_v2_from_points(jsonb_agg(e || '{"acc":80}'::jsonb)) INTO r FROM jsonb_array_elements(drive) e;
  IF r <> 0 THEN RAISE EXCEPTION 'low_accuracy_ignored: got %', r; END IF;

  -- a ride across midnight IST, computed per day
  mid := '2025-01-07 00:00:00+05:30';
  SELECT jsonb_agg(jsonb_build_object('t', mid - interval '150 seconds' + (i*15) * interval '1 second',
           'lat', lat0 + i*0.001, 'lng', lng0, 'acc', 8, 'speed', 7.4,'provider','gps','motion','vehicle','mock',false))
    INTO jit FROM generate_series(0,19) i;
  whole := km_v2_from_points(jit);
  SELECT km_v2_from_points(coalesce(jsonb_agg(e),'[]')) INTO d1 FROM jsonb_array_elements(jit) e WHERE (e->>'t')::timestamptz <  mid;
  SELECT km_v2_from_points(coalesce(jsonb_agg(e),'[]')) INTO d2 FROM jsonb_array_elements(jit) e WHERE (e->>'t')::timestamptz >= mid;
  IF d1 + d2 < whole - 0.12 OR d1 + d2 > whole OR d1 = 0 OR d2 = 0 THEN
    RAISE EXCEPTION 'midnight_split: whole %, d1 %, d2 %', whole, d1, d2; END IF;

  -- I2: after a real ride, parking while the phone still says "vehicle" must add nothing
  SELECT jsonb_agg(x) INTO jit FROM (
    SELECT jsonb_build_object('t', t0 + (i*15) * interval '1 second', 'lat', lat0 + i*0.001, 'lng', lng0,
             'acc', 8, 'speed', 7.4, 'provider','gps','motion','vehicle','mock',false) x FROM generate_series(0,4) i
    UNION ALL
    SELECT jsonb_build_object('t', t0 + interval '75 seconds' + (i*15) * interval '1 second',
             'lat', lat0 + 0.004 + CASE WHEN i%2=0 THEN 0.0003 ELSE -0.0003 END, 'lng', lng0,
             'acc', 8, 'speed', 0.5, 'provider','gps','motion','vehicle','mock',false) FROM generate_series(0,399) i) q;
  r := km_v2_from_points(jit);
  IF r NOT BETWEEN 0.40 AND 0.50 THEN RAISE EXCEPTION 'wobble_after_run_confirmed: got %', r; END IF;

  -- I2: two hours of vehicle-labelled wobble, then one fix 120 m away: only that 120 m may count
  SELECT jsonb_agg(x) INTO jit FROM (
    SELECT jsonb_build_object('t', t0 + (i*15) * interval '1 second',
             'lat', lat0 + CASE WHEN i%2=0 THEN 0.0003 ELSE -0.0003 END, 'lng', lng0,
             'acc', 8, 'speed', 0.5, 'provider','gps','motion','vehicle','mock',false) x FROM generate_series(0,479) i
    UNION ALL
    SELECT jsonb_build_object('t', t0 + interval '7200 seconds', 'lat', lat0 + 0.0011, 'lng', lng0,
             'acc', 8, 'speed', 5, 'provider','gps','motion','vehicle','mock',false)) q;
  r := km_v2_from_points(jit);
  IF r > 0.20 THEN RAISE EXCEPTION 'pending_wobble_not_paid_in_one_go: got %', r; END IF;

  -- a slow winding ride (8 m steps would fail a per-pair minimum) still counts by net movement
  SELECT km_v2_from_points(jsonb_agg(jsonb_build_object('t', t0 + (i*5) * interval '1 second',
           'lat', lat0 + i*0.00007, 'lng', lng0, 'acc', 8, 'speed', 1.6,'provider','gps','motion','vehicle','mock',false)))
    INTO r FROM generate_series(0,300) i;       -- 300 steps of 7.8 m = 2.33 km
  IF r NOT BETWEEN 2.15 AND 2.34 THEN RAISE EXCEPTION 'slow_ride_counts_by_net_movement: got %', r; END IF;

  IF km_v2_from_points('[]') <> 0 OR km_v2_from_points(jsonb_build_array(drive->0)) <> 0 OR km_v2_from_points(NULL) <> 0 THEN
    RAISE EXCEPTION 'empty_and_single'; END IF;
END $$;
SELECT 'km_v2 tests passed' AS result;
