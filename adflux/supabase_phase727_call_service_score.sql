-- Phase 727 - service score, customer mood and complaint flag on AI call notes.
-- Owner (30-11-2026): "option 1"; visible to the rep, the sales head and admin.
-- Tests: db/tests/call_insights.test.sql
-- An AI opinion of a machine-made transcript: a pointer to calls worth hearing.
-- It is NOT read by any score, incentive or pay calculation, and must not be.
-- Idempotent. RUN ORDER: after supabase_phase726_call_insights.sql.

ALTER TABLE public.call_insights ADD COLUMN IF NOT EXISTS customer_mood  text;
ALTER TABLE public.call_insights ADD COLUMN IF NOT EXISTS mood_reason    text;
ALTER TABLE public.call_insights ADD COLUMN IF NOT EXISTS service_score  int;
ALTER TABLE public.call_insights ADD COLUMN IF NOT EXISTS complaint      boolean NOT NULL DEFAULT false;
ALTER TABLE public.call_insights ADD COLUMN IF NOT EXISTS complaint_text text;
ALTER TABLE public.call_insights DROP CONSTRAINT IF EXISTS call_insights_service_score_check;
ALTER TABLE public.call_insights ADD CONSTRAINT call_insights_service_score_check
  CHECK (service_score IS NULL OR service_score BETWEEN 1 AND 5);
ALTER TABLE public.call_insights DROP CONSTRAINT IF EXISTS call_insights_customer_mood_check;
ALTER TABLE public.call_insights ADD CONSTRAINT call_insights_customer_mood_check
  CHECK (customer_mood IS NULL OR customer_mood IN ('happy','neutral','unhappy','unknown'));

-- Who reads a note: admin / co_owner (Phase 726), plus the person whose call it is,
-- plus the sales head. Audio playback stays admin-only (storage policy, Phase 720).
DROP POLICY IF EXISTS call_insights_self_read ON public.call_insights;
CREATE POLICY call_insights_self_read ON public.call_insights FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS call_insights_sales_head_read ON public.call_insights;
CREATE POLICY call_insights_sales_head_read ON public.call_insights FOR SELECT TO authenticated
  USING ((SELECT public.is_sales_head()));

-- Same function as Phase 726 plus the five new fields. A score outside 1-5 or an
-- unknown mood is stored as empty, never guessed.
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
    customer_mood   = CASE WHEN p_note->>'customer_mood' IN ('happy','neutral','unhappy','unknown') THEN p_note->>'customer_mood' END,
    mood_reason     = p_note->>'mood_reason',
    service_score   = CASE WHEN (p_note->>'service_score') ~ '^[1-5]$' THEN (p_note->>'service_score')::int END,
    complaint       = COALESCE(p_note->>'complaint' = 'true', false),
    complaint_text  = p_note->>'complaint_text',
    error           = left(p_error, 500),
    updated_at      = now()
  WHERE call_id = p_call_id AND status = 'processing';
$function$;
REVOKE ALL ON FUNCTION public.save_call_insight(uuid, text, text, text, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_call_insight(uuid, text, text, text, jsonb, text) TO service_role;

NOTIFY pgrst, 'reload schema';

-- VERIFY: five new columns, three read policies.
SELECT (SELECT count(*) FROM information_schema.columns WHERE table_name = 'call_insights'
          AND column_name IN ('customer_mood','mood_reason','service_score','complaint','complaint_text')) AS cols_expect_5,
       (SELECT count(*) FROM pg_policy WHERE polrelid = 'public.call_insights'::regclass)                AS policies_expect_3;
