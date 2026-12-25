-- Phase 956 (25-12-2026): the automatic campaign photo and report tasks ask for a screenshot.
-- Owner: "Yes, ask on those". Tasks: start_report ("Share start-date campaign photos and report")
-- and end_report ("End-date report and remove campaign"). The Phase 952 rule in work_finish_part
-- does the asking (needs_proof); this file only turns needs_proof on for those two kinds.
-- work_finish_part, work_make_campaign_tasks, work_make_govt_tasks are NOT changed.
BEGIN;

CREATE OR REPLACE FUNCTION public.tg_work_report_needs_proof()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.source_kind IN ('start_report', 'end_report') THEN
    NEW.needs_proof := true;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_work_report_needs_proof ON public.work_tasks;
CREATE TRIGGER trg_work_report_needs_proof
  BEFORE INSERT OR UPDATE OF source_kind ON public.work_tasks
  FOR EACH ROW EXECUTE FUNCTION public.tg_work_report_needs_proof();

-- Open ones made before today get it too (finished ones stay as they are).
UPDATE public.work_tasks SET needs_proof = true
 WHERE source_kind IN ('start_report', 'end_report') AND status <> 'finished' AND NOT needs_proof;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY: trigger_on = true, open_without_proof = 0
SELECT
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_work_report_needs_proof' AND NOT tgisinternal) AS trigger_on,
  (SELECT count(*) FROM public.work_tasks
    WHERE source_kind IN ('start_report', 'end_report') AND status <> 'finished' AND NOT needs_proof) AS open_without_proof;
