-- Phase 925 (18-12-2026): "Change step" in the HR candidate file writes a story line.
-- Widens hr_candidate_events.kind with 'step' (note = the step name). Only HR pages read this table.
ALTER TABLE public.hr_candidate_events DROP CONSTRAINT IF EXISTS hr_candidate_events_kind_check;
ALTER TABLE public.hr_candidate_events ADD CONSTRAINT hr_candidate_events_kind_check
  CHECK (kind IN ('booked','moved','second_round','no_show','selected','step'));
NOTIFY pgrst, 'reload schema';
-- VERIFY: expect has_step = true
SELECT pg_get_constraintdef(oid) LIKE '%step%' AS has_step FROM pg_constraint WHERE conname = 'hr_candidate_events_kind_check';
