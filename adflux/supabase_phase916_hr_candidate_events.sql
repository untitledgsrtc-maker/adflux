-- Phase 916: interview steps for the candidate file's "Story so far" (17 Dec 2026).
-- One row per step: booked, moved, second round, did not come, selected.
-- Same access as hr_candidate_calls (admin, co_owner, hr). Nothing else reads it.

CREATE TABLE IF NOT EXISTS public.hr_candidate_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id uuid NOT NULL REFERENCES public.hr_candidates(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('booked','moved','second_round','no_show','selected')),
  at_time timestamptz,
  note text,
  created_by uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hr_candidate_events_cand_idx ON public.hr_candidate_events (candidate_id);

ALTER TABLE public.hr_candidate_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hr_candidate_events_hr_all ON public.hr_candidate_events;
CREATE POLICY hr_candidate_events_hr_all ON public.hr_candidate_events FOR ALL
  USING ((SELECT public.get_my_role()) = ANY (ARRAY['admin','co_owner','hr']))
  WITH CHECK ((SELECT public.get_my_role()) = ANY (ARRAY['admin','co_owner','hr']));

NOTIFY pgrst, 'reload schema';

-- VERIFY: table_present = 1, rls_on = true, policies = 1
SELECT (SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tablename='hr_candidate_events') AS table_present,
       (SELECT relrowsecurity FROM pg_class WHERE oid='public.hr_candidate_events'::regclass) AS rls_on,
       (SELECT count(*) FROM pg_policy WHERE polrelid='public.hr_candidate_events'::regclass) AS policies;
