-- ============================================================================
-- CANONICAL: ingest_points_v2  (Phase 706, 30-11-2026)
-- Batch insert of points from the native collector. Called only by the
-- ingest-gps edge function (service role) after it has mapped the device
-- token to a user and validated the rows (supabase/functions/ingest-gps/batch.ts).
-- Replay-safe: a row that collides on (user_id, client_id) or on
-- (user_id, captured_at) is skipped, never an error. Returns rows inserted.
-- Phase 768 (03-12-2026): only points inside that day's check-in .. check-out are kept
-- (work_sessions, IST work_date). Before check-in, after check-out and on a day with no
-- check-in nothing is stored: location belongs to the working day (some phones sent all night).
-- Tests: db/tests/ingest_points_v2.test.sql
-- RUN ORDER: after supabase_phase703_tracking_v2_schema.sql.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.ingest_points_v2(p_user_id uuid, p_rows jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_n integer;
BEGIN
  IF p_user_id IS NULL OR p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RETURN 0;
  END IF;
  INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source,
                                speed_mps, bearing_deg, provider, motion, is_mock,
                                battery_pct, client_id, collector_ver)
  SELECT p_user_id, r.captured_at, r.lat, r.lng, r.accuracy_m, 'native_v2',
         r.speed_mps, r.bearing_deg, r.provider, r.motion, r.is_mock,
         r.battery_pct, r.client_id, r.collector_ver
    FROM jsonb_to_recordset(p_rows) AS r(
         captured_at timestamptz, lat numeric, lng numeric, accuracy_m int,
         speed_mps numeric, bearing_deg numeric, provider text, motion text, is_mock boolean,
         battery_pct int, client_id uuid, collector_ver int)
   WHERE r.captured_at IS NOT NULL AND r.lat IS NOT NULL AND r.lng IS NOT NULL AND r.client_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.work_sessions s
                  WHERE s.user_id = p_user_id
                    AND s.work_date = (r.captured_at AT TIME ZONE 'Asia/Kolkata')::date
                    AND s.check_in_at IS NOT NULL AND r.captured_at >= s.check_in_at
                    AND (s.check_out_at IS NULL OR r.captured_at <= s.check_out_at))
   ORDER BY r.captured_at
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

REVOKE ALL ON FUNCTION public.ingest_points_v2(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ingest_points_v2(uuid, jsonb) TO service_role;

-- Native points may enter ONLY through this function (edge function, device token).
-- A signed-in user posting straight to the table could label fake points "vehicle"
-- and be paid for them. Restrictive = it narrows every other insert policy.
DROP POLICY IF EXISTS gps_pings_no_client_native ON public.gps_pings;
CREATE POLICY gps_pings_no_client_native ON public.gps_pings AS RESTRICTIVE
  FOR INSERT TO authenticated
  WITH CHECK (source IS DISTINCT FROM 'native_v2');

NOTIFY pgrst, 'reload schema';

-- VERIFY: function exists and is not callable by signed-in users.
SELECT has_function_privilege('authenticated', 'public.ingest_points_v2(uuid, jsonb)', 'EXECUTE') AS must_be_false,
       has_function_privilege('service_role',  'public.ingest_points_v2(uuid, jsonb)', 'EXECUTE') AS must_be_true;
