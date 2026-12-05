-- Phase 774: rejecting a candidate needs a reason. Rolled back.
BEGIN;
DO $$
DECLARE c uuid; ok boolean;
BEGIN
  INSERT INTO public.hr_candidates (name, stage) VALUES ('Test Candidate', 'applied') RETURNING id INTO c;
  ok := false;
  BEGIN UPDATE public.hr_candidates SET stage = 'rejected' WHERE id = c; EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'reject_without_reason_refused'; END IF;
  UPDATE public.hr_candidates SET stage = 'rejected', reject_reason = 'Salary expectation too high' WHERE id = c;
  IF (SELECT rejected_at FROM public.hr_candidates WHERE id = c) IS NULL THEN RAISE EXCEPTION 'rejected_at_stamped'; END IF;
  -- editing the reason later does not need a stage change
  UPDATE public.hr_candidates SET reject_reason = 'Did not come for interview' WHERE id = c;
  IF (SELECT reject_reason FROM public.hr_candidates WHERE id = c) <> 'Did not come for interview' THEN RAISE EXCEPTION 'reason_editable'; END IF;
END $$;
ROLLBACK;
SELECT 'candidate_reject tests passed' AS result;
