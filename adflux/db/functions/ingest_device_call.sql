-- ============================================================================
-- CANONICAL: ingest_device_call  (Phase 709, 30-11-2026)
-- ONE place that turns a row of the phone's own call list into call_logs.
-- Called by the ingest-calls edge function (service role) for the native call
-- worker in the new APK. Port of src/utils/callHistoryIngest.js ingestOne()
-- (Phases 56l, 102.B, 167, 173, 184/B10) plus the Phase 229 outgoing-duration
-- heal from callResumeSync.js, so those JS layers can be deleted (Plan 3).
-- Tests: db/tests/ingest_device_call.test.sql   (run after ANY edit here)
--
-- p_call = { number, type, date_ms, duration_s, device_call_id? }
--   type: outgoing | incoming | missed | rejected | voicemail | blocked
-- Returns: inserted | patched_tap | duplicate | skipped
--
-- RULES (unchanged from the JS unless marked NEW):
--   * voicemail / blocked / unknown type, or no number / time -> skipped.
--   * rejected is stored as missed.
--   * phone = last 10 digits.
--   * NEW: a device_call_id already stored for this user -> duplicate. The app sends
--     "<phone call id>-<call time ms>", so it stays unique after a new or reset phone,
--     and it still matches a row stored at the earlier tap time (Phase 736).
--   * non-outgoing: a row at the EXACT same user+phone+time that is not
--     outgoing is the same ring; a 'missed' row is upgraded to incoming/
--     connected when the phone later reports it answered.
--   * a row for the same user+phone within 60 s (outgoing matches outgoing or
--     direction NULL = app tap row) is the same call.
--   * outgoing with no such row: the nearest app tap row ('tel-tap audit%',
--     duration still empty) within 5 min, limited to the lead the number
--     resolves to when it resolves.
--   * matched row: fill direction if empty; fill duration only if it is empty.
--     Outgoing duration is real talk time, so it is filled whatever the outcome
--     (Phase 229) - except for a tap matched only by time to a number that is not
--     the user's lead, which keeps the 102.B gate. For incoming/missed, ring seconds never count as talk time
--     when the row's outcome is a no-talk outcome (Phase 102.B).
--   * never changes outcome on an outgoing/tap row, lead stage, follow-ups,
--     activities or counters (existing triggers on call_logs do their work).
--   * new row: outcome missed -> no_answer (0 s), otherwise connected; lead =
--     the user's most recent lead with that phone (telecaller first, then
--     assigned).
-- ============================================================================

ALTER TABLE public.call_logs ADD COLUMN IF NOT EXISTS device_call_id text;
-- The phone's call id restarts at 1 on a new or reset phone, so the id alone is not
-- unique per person: it is unique together with the call time.
DROP INDEX IF EXISTS public.call_logs_user_device_call_uidx;
CREATE UNIQUE INDEX IF NOT EXISTS call_logs_user_device_call_at_uidx
  ON public.call_logs (user_id, device_call_id, call_at) WHERE device_call_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.ingest_device_call(p_user_id uuid, p_call jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_number  text   := COALESCE(p_call->>'number', '');
  v_type    text   := COALESCE(p_call->>'type', 'unknown');
  v_ms      bigint := NULLIF(p_call->>'date_ms', '')::bigint;
  v_dur     int    := COALESCE(NULLIF(p_call->>'duration_s', '')::numeric, 0)::int;
  v_dev     text   := NULLIF(p_call->>'device_call_id', '');
  v_dir     text;
  v_at      timestamptz;
  v_phone   text;
  v_lead    uuid;
  v_ex      record;
  v_found   boolean := false;
  v_by_time boolean := false;   -- matched only by time (number did not match the row)
  v_new_dir text;
  v_new_dur int;
  v_outcome text;
  v_rows    int;
  c_no_talk CONSTANT text[] := ARRAY['missed','no_answer','busy','wrong_number','rejected'];
BEGIN
  IF p_user_id IS NULL OR v_number = '' OR v_ms IS NULL THEN RETURN 'skipped'; END IF;
  v_dir := CASE v_type WHEN 'outgoing' THEN 'outgoing' WHEN 'incoming' THEN 'incoming'
                       WHEN 'missed' THEN 'missed' WHEN 'rejected' THEN 'missed' END;
  IF v_dir IS NULL THEN RETURN 'skipped'; END IF;

  v_at    := timestamptz 'epoch' + v_ms * interval '1 millisecond';   -- exact, no float
  v_phone := regexp_replace(v_number, '[^0-9]', '', 'g');
  IF length(v_phone) >= 10 THEN v_phone := right(v_phone, 10); END IF;
  IF v_phone = '' THEN RETURN 'skipped'; END IF;

  IF v_dev IS NOT NULL AND EXISTS (SELECT 1 FROM public.call_logs WHERE user_id = p_user_id AND device_call_id = v_dev) THEN
    RETURN 'duplicate';
  END IF;

  -- the user's most recent lead with this phone: telecaller bucket first, then assigned
  SELECT l.id INTO v_lead FROM public.leads l
   WHERE l.telecaller_id = p_user_id AND l.phone IS NOT NULL
     AND right(regexp_replace(l.phone, '[^0-9]', '', 'g'), 10) = v_phone
   ORDER BY l.created_at DESC LIMIT 1;
  IF v_lead IS NULL THEN
    SELECT l.id INTO v_lead FROM public.leads l
     WHERE l.assigned_to = p_user_id AND l.phone IS NOT NULL
       AND right(regexp_replace(l.phone, '[^0-9]', '', 'g'), 10) = v_phone
     ORDER BY l.created_at DESC LIMIT 1;
  END IF;

  -- same physical ring already stored (incoming / missed only)
  IF v_dir <> 'outgoing' THEN
    SELECT id, direction INTO v_ex FROM public.call_logs
     WHERE user_id = p_user_id AND client_phone = v_phone AND call_at = v_at
       AND direction IS DISTINCT FROM 'outgoing' AND direction IS NOT NULL
     LIMIT 1;
    IF FOUND THEN
      IF v_ex.direction = 'missed' AND v_dir = 'incoming' THEN
        UPDATE public.call_logs SET direction = 'incoming', outcome = 'connected',
               device_call_id = COALESCE(device_call_id, v_dev)
         WHERE id = v_ex.id;
        RETURN 'patched_tap';
      END IF;
      RETURN 'duplicate';
    END IF;
  END IF;

  -- same call within 60 s
  SELECT id, direction, duration_seconds, outcome INTO v_ex FROM public.call_logs
   WHERE user_id = p_user_id AND client_phone = v_phone
     AND call_at BETWEEN v_at - interval '60 seconds' AND v_at + interval '60 seconds'
     AND CASE WHEN v_dir = 'outgoing' THEN (direction = 'outgoing' OR direction IS NULL)
              ELSE direction = v_dir END
   ORDER BY abs(extract(epoch FROM (call_at - v_at))) LIMIT 1;
  v_found := FOUND;

  -- outgoing: nearest unfilled app tap within 5 min (same lead only when the number resolves)
  IF NOT v_found AND v_dir = 'outgoing' THEN
    SELECT id, direction, duration_seconds, outcome INTO v_ex FROM public.call_logs
     WHERE user_id = p_user_id
       AND notes ILIKE 'tel-tap audit%'
       AND (duration_seconds IS NULL OR duration_seconds = 0)
       AND call_at BETWEEN v_at - interval '300 seconds' AND v_at + interval '300 seconds'
       AND (v_lead IS NULL OR lead_id = v_lead)
     ORDER BY abs(extract(epoch FROM (call_at - v_at))) LIMIT 1;
    v_found := FOUND;
    v_by_time := FOUND;
  END IF;

  IF v_found THEN
    v_new_dir := CASE WHEN v_ex.direction = 'outgoing' AND v_dir <> 'outgoing' THEN v_dir
                      WHEN v_ex.direction IS NULL THEN v_dir END;
    -- Outgoing talk time fills the row when the row is this same number, or a tap on the
    -- lead this number belongs to. A tap matched ONLY by time to an unknown number keeps
    -- the old gate: a no-answer row never takes seconds from some other call.
    v_new_dur := CASE WHEN v_dir = 'outgoing' AND NOT (v_by_time AND v_lead IS NULL) THEN v_dur
                      WHEN v_ex.outcome = ANY (c_no_talk) THEN 0
                      ELSE v_dur END;
    IF NOT (COALESCE(v_ex.duration_seconds, 0) = 0 AND v_new_dur > 0) THEN v_new_dur := NULL; END IF;
    IF v_new_dir IS NULL AND v_new_dur IS NULL THEN
      IF v_dev IS NOT NULL THEN
        UPDATE public.call_logs SET device_call_id = v_dev WHERE id = v_ex.id AND device_call_id IS NULL;
      END IF;
      RETURN 'duplicate';
    END IF;
    UPDATE public.call_logs
       SET direction        = COALESCE(v_new_dir, direction),
           duration_seconds = COALESCE(v_new_dur, duration_seconds),
           device_call_id   = COALESCE(device_call_id, v_dev)
     WHERE id = v_ex.id;
    RETURN 'patched_tap';
  END IF;

  v_outcome := CASE WHEN v_dir = 'missed' THEN 'no_answer' ELSE 'connected' END;
  INSERT INTO public.call_logs (user_id, lead_id, client_phone, call_at, duration_seconds, outcome, direction, notes, device_call_id)
  VALUES (p_user_id, v_lead, v_phone, v_at,
          CASE WHEN v_outcome = ANY (c_no_talk) THEN 0 ELSE v_dur END,
          v_outcome, v_dir,
          CASE v_dir WHEN 'missed'   THEN 'Missed inbound call from ' || v_number
                     WHEN 'incoming' THEN 'Incoming call answered (' || v_dur || 's)'
                     ELSE 'Outgoing call (' || v_dur || 's)' END || ' (native call worker)',
          v_dev);
  GET DIAGNOSTICS v_rows = ROW_COUNT;      -- the dedupe trigger may silently skip the row
  RETURN CASE WHEN v_rows > 0 THEN 'inserted' ELSE 'duplicate' END;
END;
$function$;

REVOKE ALL ON FUNCTION public.ingest_device_call(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ingest_device_call(uuid, jsonb) TO service_role;

-- Batch wrapper for the edge function: one round trip, per-call failures counted, never fatal.
CREATE OR REPLACE FUNCTION public.ingest_device_calls(p_user_id uuid, p_calls jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE c jsonb; r text; ins int := 0; pat int := 0; dup int := 0; skp int := 0; err int := 0;
BEGIN
  IF p_calls IS NULL OR jsonb_typeof(p_calls) <> 'array' THEN RETURN jsonb_build_object('inserted',0,'patched',0,'duplicate',0,'skipped',0,'failed',0); END IF;
  FOR c IN SELECT e FROM jsonb_array_elements(p_calls) e ORDER BY (e->>'date_ms')::numeric NULLS LAST LOOP
    BEGIN
      r := public.ingest_device_call(p_user_id, c);
      IF r = 'inserted' THEN ins := ins + 1; ELSIF r = 'patched_tap' THEN pat := pat + 1;
      ELSIF r = 'duplicate' THEN dup := dup + 1; ELSE skp := skp + 1; END IF;
    EXCEPTION WHEN OTHERS THEN
      err := err + 1;
      RAISE WARNING 'Phase 709 ingest_device_call failed: %', SQLERRM;
    END;
  END LOOP;
  RETURN jsonb_build_object('inserted', ins, 'patched', pat, 'duplicate', dup, 'skipped', skp, 'failed', err);
END;
$function$;
REVOKE ALL ON FUNCTION public.ingest_device_calls(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ingest_device_calls(uuid, jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';

-- VERIFY
SELECT has_function_privilege('authenticated', 'public.ingest_device_call(uuid, jsonb)', 'EXECUTE') AS must_be_false,
       (SELECT count(*) FROM pg_indexes WHERE indexname = 'call_logs_user_device_call_at_uidx')        AS index_expect_1;
