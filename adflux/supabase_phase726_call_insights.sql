-- Phase 726 - transcript + AI note for recorded calls (tracking rebuild, stage 4).
-- Spec: docs/superpowers/specs/2026-11-30-field-tracking-rebuild-design.md section 8
-- Tests: db/tests/call_insights.test.sql
-- A NOTE ONLY. Nothing here writes call outcome, lead stage, activities, follow-ups
-- or any score. Readable by admin and co_owner only. Idempotent.

CREATE TABLE IF NOT EXISTS public.call_insights (
  call_id         uuid PRIMARY KEY REFERENCES public.call_logs(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL,
  call_at         timestamptz NOT NULL,
  status          text NOT NULL CHECK (status IN ('processing','done','failed')),
  transcript      text,
  language        text,
  summary         text,
  client_said     text,
  objections      text[] NOT NULL DEFAULT '{}',
  offer_explained text,
  next_step       text,
  coaching        text,
  worth_listening boolean NOT NULL DEFAULT false,
  error           text,
  attempts        int NOT NULL DEFAULT 0,
  claimed_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS call_insights_user_call_at_idx ON public.call_insights (user_id, call_at);

ALTER TABLE public.call_insights ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS call_insights_admin_read ON public.call_insights;
CREATE POLICY call_insights_admin_read ON public.call_insights FOR SELECT TO authenticated
  USING ((SELECT public.get_my_role()) IN ('admin','co_owner'));
-- (No write policy: rows are written only by the two functions below, service role.)

-- Takes a call for processing. Returns its audio path, or nothing when the call
-- is not eligible: no recording, under 30 s, already done, being processed in the
-- last 10 minutes, tried 3 times, or today's limit reached.
CREATE OR REPLACE FUNCTION public.claim_call_insight(p_call_id uuid, p_daily_cap int)
 RETURNS TABLE(path text, duration_seconds int)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE c record; v_today int;
BEGIN
  SELECT id, user_id, call_at, recording_url, COALESCE(cl.duration_seconds, 0) AS secs INTO c
    FROM public.call_logs cl WHERE id = p_call_id;
  IF NOT FOUND OR c.recording_url IS NULL OR c.secs < 30 THEN RETURN; END IF;

  SELECT count(*) INTO v_today FROM public.call_insights
   WHERE claimed_at >= ((now() AT TIME ZONE 'Asia/Kolkata')::date::timestamp AT TIME ZONE 'Asia/Kolkata');
  IF v_today >= p_daily_cap THEN RETURN; END IF;

  INSERT INTO public.call_insights AS i (call_id, user_id, call_at, status, attempts, claimed_at, updated_at)
  VALUES (c.id, c.user_id, c.call_at, 'processing', 1, now(), now())
  ON CONFLICT (call_id) DO UPDATE
    SET status = 'processing', attempts = i.attempts + 1, claimed_at = now(), updated_at = now(), error = NULL
    WHERE i.attempts < 3
      AND (i.status = 'failed' OR (i.status = 'processing' AND i.claimed_at < now() - interval '10 minutes'));
  IF NOT FOUND THEN RETURN; END IF;

  path := c.recording_url; duration_seconds := c.secs;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.save_call_insight(p_call_id uuid, p_status text, p_transcript text, p_language text, p_note jsonb, p_error text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  UPDATE public.call_insights SET
    status          = CASE WHEN p_status = 'done' THEN 'done' ELSE 'failed' END,
    transcript      = COALESCE(p_transcript, transcript),
    language        = COALESCE(p_language, language),
    summary         = p_note->>'summary',
    client_said     = p_note->>'client_said',
    objections      = COALESCE((SELECT array_agg(x) FROM jsonb_array_elements_text(
                         CASE WHEN jsonb_typeof(p_note->'objections') = 'array' THEN p_note->'objections' ELSE '[]'::jsonb END) x), '{}'),
    offer_explained = p_note->>'offer_explained',
    next_step       = p_note->>'next_step',
    coaching        = p_note->>'coaching',
    worth_listening = COALESCE((p_note->>'worth_listening')::boolean, false),
    error           = left(p_error, 500),
    updated_at      = now()
  WHERE call_id = p_call_id AND status = 'processing';
$function$;

-- May the signed-in person ask for a note to be written? (admin, co_owner)
CREATE OR REPLACE FUNCTION public.can_request_call_insight()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE(public.get_my_role() IN ('admin','co_owner'), false);
$function$;

REVOKE ALL ON FUNCTION public.claim_call_insight(uuid, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_call_insight(uuid, text, text, text, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_call_insight(uuid, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.save_call_insight(uuid, text, text, text, jsonb, text) TO service_role;
REVOKE ALL ON FUNCTION public.can_request_call_insight() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_request_call_insight() TO authenticated;

NOTIFY pgrst, 'reload schema';

-- VERIFY
SELECT (SELECT count(*) FROM information_schema.tables WHERE table_name = 'call_insights')                              AS table_expect_1,
       has_function_privilege('authenticated', 'public.save_call_insight(uuid, text, text, text, jsonb, text)', 'EXECUTE')::int AS authenticated_expect_0;
