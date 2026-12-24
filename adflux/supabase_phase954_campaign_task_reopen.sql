-- Phase 954 (owner, 24 Dec 2026): reopening a finished design / approve-video task removes the photos + report task
-- that finishing it made (Phase 951), only while nobody has touched it: every part still assigned, no time on it,
-- no comments. Finishing again makes it again. Tasks made before the finish (old Won rule) are never removed.
BEGIN;
CREATE OR REPLACE FUNCTION public.tg_work_undo_campaign_task()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  DELETE FROM public.work_tasks t
   WHERE t.source_quote_id = NEW.source_quote_id AND t.source_kind = 'start_report'
     AND t.created_at >= OLD.finished_at - interval '5 seconds'
     AND NOT EXISTS (SELECT 1 FROM public.work_task_parts p WHERE p.task_id = t.id AND p.status <> 'assigned')
     AND NOT EXISTS (SELECT 1 FROM public.work_time_entries e JOIN public.work_task_parts p ON p.id = e.part_id WHERE p.task_id = t.id)
     AND NOT EXISTS (SELECT 1 FROM public.work_task_comments c WHERE c.task_id = t.id);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'tg_work_undo_campaign_task failed for task %: %', NEW.id, SQLERRM;   -- never block a reopen
  RETURN NULL;
END $function$;

DROP TRIGGER IF EXISTS trg_work_undo_campaign_task ON public.work_tasks;
CREATE TRIGGER trg_work_undo_campaign_task AFTER UPDATE OF status ON public.work_tasks
  FOR EACH ROW WHEN (OLD.status = 'finished' AND NEW.status <> 'finished' AND OLD.finished_at IS NOT NULL
                     AND NEW.source_kind IN ('design', 'approve_video') AND NEW.source_quote_id IS NOT NULL)
  EXECUTE FUNCTION public.tg_work_undo_campaign_task();
REVOKE EXECUTE ON FUNCTION public.tg_work_undo_campaign_task() FROM PUBLIC, anon, authenticated;

-- one time: GREEN RIDE (UA-2026-1113) video was finished 24 Dec 13:32:28 and reopened 11 s later
DELETE FROM public.work_tasks t
 WHERE t.source_quote_id = 'd177300d-345c-4cf7-92dd-3fbc44ac2305' AND t.source_kind = 'start_report'
   AND t.created_at >= TIMESTAMPTZ '2026-12-24 13:32:00+05:30'
   AND EXISTS (SELECT 1 FROM public.work_tasks v WHERE v.source_quote_id = t.source_quote_id AND v.source_kind = 'approve_video' AND v.status <> 'finished')
   AND NOT EXISTS (SELECT 1 FROM public.work_task_parts p WHERE p.task_id = t.id AND p.status <> 'assigned')
   AND NOT EXISTS (SELECT 1 FROM public.work_time_entries e JOIN public.work_task_parts p ON p.id = e.part_id WHERE p.task_id = t.id)
   AND NOT EXISTS (SELECT 1 FROM public.work_task_comments c WHERE c.task_id = t.id);
COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY: trigger_on true, green_ride_photos 0
SELECT (SELECT tgenabled = 'O' FROM pg_trigger WHERE tgname = 'trg_work_undo_campaign_task') AS trigger_on,
       (SELECT count(*) FROM public.work_tasks WHERE source_quote_id = 'd177300d-345c-4cf7-92dd-3fbc44ac2305' AND source_kind = 'start_report') AS green_ride_photos;
