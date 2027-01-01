-- Phase 977 (01-01-2027): "Design approved" tasks also ask for a screenshot.
-- Owner: "Yes". Extends the Phase 956/957 trigger with source_kind 'design' (govt "Design approved with ...")
-- and 'plan_design' (media plan "Design approved - ..."). The Phase 952 SHOT_NEEDED rule does the asking.
BEGIN;

CREATE OR REPLACE FUNCTION public.tg_work_report_needs_proof()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.source_kind IN ('start_report', 'end_report', 'design', 'plan_design')
     OR NEW.title LIKE 'Share log report - %'
     OR NEW.title LIKE 'Play report to the client - %'
     OR NEW.title LIKE 'Blog photo:%' THEN
    NEW.needs_proof := true;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_work_report_needs_proof ON public.work_tasks;
CREATE TRIGGER trg_work_report_needs_proof
  BEFORE INSERT OR UPDATE OF source_kind, title ON public.work_tasks
  FOR EACH ROW EXECUTE FUNCTION public.tg_work_report_needs_proof();

-- Open ones get it too (finished ones stay as they are).
UPDATE public.work_tasks SET needs_proof = true
 WHERE status <> 'finished' AND NOT needs_proof AND source_kind IN ('design', 'plan_design');

COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY: trigger_on = true, open_without_proof = 0
SELECT
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_work_report_needs_proof' AND NOT tgisinternal) AS trigger_on,
  (SELECT count(*) FROM public.work_tasks
    WHERE status <> 'finished' AND NOT needs_proof
      AND (source_kind IN ('start_report', 'end_report', 'design', 'plan_design') OR title LIKE 'Share log report - %'
           OR title LIKE 'Play report to the client - %' OR title LIKE 'Blog photo:%')) AS open_without_proof;
