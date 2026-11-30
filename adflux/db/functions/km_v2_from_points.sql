-- ============================================================================
-- CANONICAL: km_v2_stretches + km_v2_from_points  (Phase 704, 30-11-2026)
-- The ONE km rule for points from the native collector (gps_pings.source =
-- 'native_v2'). Pure: reads no table. compute_daily_ta calls it; nothing in
-- the client may re-implement it.
-- Spec: docs/superpowers/specs/2026-11-30-field-tracking-rebuild-design.md s2
-- Tests: db/tests/km_v2_from_points.test.sql  (run after ANY edit here)
--
-- Point shape (jsonb array, any order):
--   {"t": timestamptz, "lat": num, "lng": num, "acc": int|null,
--    "speed": m/s|null, "provider": text|null, "motion": text|null, "mock": bool|null}
--
-- RULE (money - do not change a number without owner sign-off):
--   clean   = acc <= 50 m (or null), not mock, provider <> 'network',
--             t not more than 10 min ahead of the server clock (wrong phone clock),
--             and not needing > 120 km/h from the last kept point.
--   moving  = motion vehicle/bicycle, OR inside a run of >= 3 consecutive
--             clean points each with speed >= 8 km/h (safety net when the
--             phone's motion detection is late).
--   A pair of consecutive clean points belongs to a run only if BOTH are
--   moving and they are <= 30 min apart. Inside a run, km is NET movement:
--   distance is added each time the person is > 100 m from the last counted
--   spot. Standing-still wobble (even labelled "vehicle") never adds km.
--   A pair > 30 min apart (signal gap) is reported as 'gap_not_counted'.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.km_v2_stretches(p_points jsonb)
 RETURNS TABLE(start_at timestamptz, end_at timestamptz, km numeric, kind text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  ts      timestamptz[] := '{}';
  la      numeric[] := '{}';
  lo      numeric[] := '{}';
  fast    boolean[] := '{}';
  veh     boolean[] := '{}';
  mov     boolean[] := '{}';
  n       int := 0;
  i       int; j int;
  r       record;
  v_d     numeric; v_secs numeric;
  run_open boolean := false;
  run_start timestamptz; run_end timestamptz;
  run_km numeric := 0;
  a_lat numeric; a_lng numeric;
BEGIN
  IF p_points IS NULL OR jsonb_typeof(p_points) <> 'array' OR jsonb_array_length(p_points) < 2 THEN
    RETURN;
  END IF;

  FOR r IN
    SELECT (e->>'t')::timestamptz AS t, (e->>'lat')::numeric AS lat, (e->>'lng')::numeric AS lng,
           (e->>'speed')::numeric AS speed, e->>'motion' AS motion
      FROM jsonb_array_elements(p_points) e
     WHERE (e->>'lat') IS NOT NULL AND (e->>'lng') IS NOT NULL AND (e->>'t') IS NOT NULL
       AND ((e->>'acc') IS NULL OR (e->>'acc')::numeric <= 50)
       AND COALESCE((e->>'mock')::boolean, false) = false
       AND (e->>'provider') IS DISTINCT FROM 'network'
       AND (e->>'t')::timestamptz <= now() + interval '10 minutes'
     ORDER BY 1
  LOOP
    IF n > 0 THEN
      v_secs := GREATEST(EXTRACT(EPOCH FROM (r.t - ts[n])), 1);
      IF public.haversine_km(la[n], lo[n], r.lat, r.lng) / (v_secs / 3600.0) > 120 THEN
        CONTINUE;                       -- teleport: drop the point
      END IF;
    END IF;
    n := n + 1;
    ts[n] := r.t; la[n] := r.lat; lo[n] := r.lng;
    fast[n] := COALESCE(r.speed, 0) * 3.6 >= 8;
    veh[n]  := r.motion IN ('vehicle', 'bicycle');
    mov[n]  := COALESCE(veh[n], false);
  END LOOP;

  -- speed safety net: runs of >= 3 consecutive fast points are moving
  i := 1;
  WHILE i <= n LOOP
    IF fast[i] THEN
      j := i;
      WHILE j < n AND fast[j + 1] LOOP j := j + 1; END LOOP;
      IF j - i + 1 >= 3 THEN
        FOR k IN i..j LOOP mov[k] := true; END LOOP;
      END IF;
      i := j + 1;
    ELSE
      i := i + 1;
    END IF;
  END LOOP;

  -- Distance is counted by NET movement: inside a moving run, km is added only when the
  -- person is more than 100 m from the last counted spot (then that spot moves forward).
  -- Wobble around a parked vehicle never gets 100 m away, so it adds nothing, however
  -- long it lasts and whatever the phone's motion label says.
  FOR i IN 1..GREATEST(n - 1, 0) LOOP
    IF mov[i] AND mov[i + 1] AND ts[i + 1] - ts[i] <= interval '30 minutes' THEN
      IF NOT run_open THEN
        run_open := true; run_km := 0;
        run_start := ts[i]; run_end := ts[i]; a_lat := la[i]; a_lng := lo[i];
      END IF;
      v_d := public.haversine_km(a_lat, a_lng, la[i + 1], lo[i + 1]);
      IF v_d > 0.100 THEN
        run_km := run_km + v_d; run_end := ts[i + 1];
        a_lat := la[i + 1]; a_lng := lo[i + 1];
      END IF;
    ELSE
      IF run_open AND run_km > 0 THEN
        start_at := run_start; end_at := run_end; km := run_km; kind := 'moving'; RETURN NEXT;
      END IF;
      run_open := false;
      IF mov[i] AND mov[i + 1] THEN       -- both moving but > 30 min apart
        start_at := ts[i]; end_at := ts[i + 1];
        km := public.haversine_km(la[i], lo[i], la[i + 1], lo[i + 1]); kind := 'gap_not_counted'; RETURN NEXT;
      END IF;
    END IF;
  END LOOP;
  IF run_open AND run_km > 0 THEN
    start_at := run_start; end_at := run_end; km := run_km; kind := 'moving'; RETURN NEXT;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.km_v2_from_points(p_points jsonb)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE(round(sum(km) FILTER (WHERE kind = 'moving'), 2), 0)
    FROM public.km_v2_stretches(p_points);
$function$;

REVOKE ALL ON FUNCTION public.km_v2_stretches(jsonb)   FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.km_v2_from_points(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.km_v2_stretches(jsonb)   TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.km_v2_from_points(jsonb) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

-- VERIFY: a 5-point 15 s vehicle run 111 m apart must read 0.44-0.45 km.
SELECT public.km_v2_from_points((
  SELECT jsonb_agg(jsonb_build_object('t', timestamptz '2025-01-06 10:00+05:30' + (i*15) * interval '1 second',
         'lat', 22.3 + i*0.001, 'lng', 73.16, 'acc', 8, 'speed', 7.4, 'provider','gps','motion','vehicle'))
    FROM generate_series(0,4) i)) AS expect_0_44;
