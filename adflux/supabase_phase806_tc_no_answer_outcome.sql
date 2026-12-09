-- supabase_phase806_tc_no_answer_outcome.sql
-- Telecaller redesign step 4 (10 Dec 2026): add 'no_answer' to lead_activities.outcome.
--
-- Owner decision 9 Dec 2026: the new telecaller outcome box has "Not answered".
-- It saves outcome = 'no_answer'. Additive only (same as 'callback' in Phase 45.3):
--   - lead heat: unchanged (lead_auto_heat_from_outcome only acts on positive/negative)
--   - daily score: counts it (compute_daily_score counts any call with outcome NOT NULL,
--     same as today, owner confirmed)
--   - connect-rate: not connected (call_logs row keeps its tel-tap 'no_answer')
-- The current outcome box (PostCallOutcomeModal) never writes this value.
-- Idempotent: drops and re-adds the check with the existing 4 values plus no_answer.

ALTER TABLE public.lead_activities
  DROP CONSTRAINT IF EXISTS lead_activities_outcome_check;

ALTER TABLE public.lead_activities
  ADD CONSTRAINT lead_activities_outcome_check
  CHECK (outcome IS NULL OR outcome IN ('positive', 'neutral', 'negative', 'callback', 'no_answer'));

NOTIFY pgrst, 'reload schema';

-- VERIFY ------------------------------------------------------------
SELECT pg_get_constraintdef(oid) AS outcome_check
  FROM pg_constraint
 WHERE conrelid = 'public.lead_activities'::regclass
   AND conname = 'lead_activities_outcome_check';
-- Expected: the CHECK lists positive, neutral, negative, callback, no_answer.
