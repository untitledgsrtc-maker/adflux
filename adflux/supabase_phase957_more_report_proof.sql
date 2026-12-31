-- Phase 957 (31-12-2026): log reports, play reports and blog photo tasks also ask for a screenshot.
-- Owner: "Yes, all three". Extends the Phase 956 trigger (start_report / end_report) with three
-- title patterns: weekly "Share log report - <client>", weekly "Play report to the client - <client>",
-- and "Blog photo: ...". The Phase 952 SHOT_NEEDED rule in work_finish_part does the asking.
-- No other function changed.
BEGIN;

CREATE OR REPLACE FUNCTION public.tg_work_report_needs_proof()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.source_kind IN ('start_report', 'end_report')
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
 WHERE status <> 'finished' AND NOT needs_proof
   AND (title LIKE 'Share log report - %' OR title LIKE 'Play report to the client - %' OR title LIKE 'Blog photo:%');

COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY: trigger_on = true, open_without_proof = 0
SELECT
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_work_report_needs_proof' AND NOT tgisinternal) AS trigger_on,
  (SELECT count(*) FROM public.work_tasks
    WHERE status <> 'finished' AND NOT needs_proof
      AND (source_kind IN ('start_report', 'end_report') OR title LIKE 'Share log report - %'
           OR title LIKE 'Play report to the client - %' OR title LIKE 'Blog photo:%')) AS open_without_proof;
