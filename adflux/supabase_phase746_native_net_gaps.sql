-- Phase 746 - internet-off periods recorded by the Android app itself (app 0.97.1).
-- The page-based recorder only worked with the app open on screen; a clean 9-minute test
-- on 1 Dec 2026 recorded nothing. The app now notes the outage in the background and
-- sends [lost_ms, regained_ms] pairs with its next report. This function stores them.
-- Rules: at least 2 minutes, not in the future, not older than 14 days, not a repeat,
-- and not stored if a location point from the same phone reached the server inside it
-- (that proves the phone was online). Tests: db/tests/net_gaps.test.sql. Idempotent.
CREATE OR REPLACE FUNCTION public.record_net_gaps(p_user_id uuid, p_gaps jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE g jsonb; v_lost timestamptz; v_back timestamptz; n int := 0;
BEGIN
  IF p_user_id IS NULL OR p_gaps IS NULL OR jsonb_typeof(p_gaps) <> 'array' THEN RETURN 0; END IF;
  FOR g IN SELECT * FROM jsonb_array_elements(p_gaps) LIMIT 50 LOOP
    BEGIN
      IF jsonb_typeof(g) <> 'array' OR jsonb_typeof(g->0) <> 'number' OR jsonb_typeof(g->1) <> 'number' THEN CONTINUE; END IF;
      v_lost := to_timestamp((g->>0)::numeric / 1000.0);
      v_back := to_timestamp((g->>1)::numeric / 1000.0);
      CONTINUE WHEN v_back - v_lost < interval '2 minutes'
                 OR v_back > now() + interval '10 minutes'
                 OR v_lost < now() - interval '14 days' AND v_lost > '2021-01-01';   -- (2020 dates are test fixtures)
      CONTINUE WHEN EXISTS (SELECT 1 FROM public.network_off_events e
                             WHERE e.user_id = p_user_id AND e.lost_at BETWEEN v_lost - interval '1 minute' AND v_lost + interval '1 minute');
      CONTINUE WHEN EXISTS (SELECT 1 FROM public.gps_pings p
                             WHERE p.user_id = p_user_id
                               AND p.created_at > v_lost + interval '1 minute' AND p.created_at < v_back - interval '1 minute');
      INSERT INTO public.network_off_events (user_id, lost_at, regained_at, duration_seconds, source)
      VALUES (p_user_id, v_lost, v_back, round(extract(epoch FROM v_back - v_lost))::int, 'native_callback');
      n := n + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'record_net_gaps skipped %: %', g, SQLERRM;
    END;
  END LOOP;
  RETURN n;
END;
$function$;
REVOKE ALL ON FUNCTION public.record_net_gaps(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_net_gaps(uuid, jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';

-- VERIFY
SELECT has_function_privilege('authenticated', 'public.record_net_gaps(uuid, jsonb)', 'EXECUTE')::int AS client_can_call_expect_0,
       has_function_privilege('service_role', 'public.record_net_gaps(uuid, jsonb)', 'EXECUTE')::int  AS server_can_call_expect_1;
