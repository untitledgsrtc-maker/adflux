-- Phase 941.3 (owner 22 Dec 2026, "Let her delete finished"): the person who gave a task may delete it
-- even after it was started or finished. Limit: not if any part was finished, or any time was logged,
-- before this IST month began (those months may already be paid: on-time score feeds office pay).
-- Heads unchanged. Logged hours stay on the person's day (work_time_entries.task_id is ON DELETE SET NULL).
-- Rest of the function is byte-for-byte the live Phase 457 body.
BEGIN;
CREATE OR REPLACE FUNCTION public.work_delete_task(p_task uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_uid uuid := auth.uid(); v_task public.work_tasks%ROWTYPE; v_head boolean; v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
        v_actor text; r record; v_snap jsonb;
        v_month_start timestamptz := (date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata')) AT TIME ZONE 'Asia/Kolkata');
BEGIN
  IF v_uid IS NULL OR NOT public.work_is_active_user() THEN RAISE EXCEPTION 'login required' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_task FROM public.work_tasks WHERE id = p_task FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'task not found'; END IF;
  v_head := COALESCE(public.work_is_head(), false);
  IF NOT (v_head OR v_task.created_by = v_uid) THEN
    RAISE EXCEPTION 'only the person who created this task, or a head, can delete it' USING ERRCODE='42501';
  END IF;
  IF NOT v_head THEN
    -- Phase 941.3: started / finished work this month may be deleted by its creator; earlier months are locked.
    IF EXISTS (SELECT 1 FROM public.work_task_parts p WHERE p.task_id = p_task AND p.finished_at < v_month_start)
       OR EXISTS (SELECT 1 FROM public.work_time_entries e WHERE e.task_id = p_task AND e.started_at < v_month_start) THEN
      RAISE EXCEPTION 'this task has work from an earlier month - ask a head to delete it';
    END IF;
  END IF;
  -- stop a timer that is running on one of its parts
  FOR r IN SELECT DISTINCT e.user_id FROM public.work_time_entries e WHERE e.task_id = p_task AND e.ended_at IS NULL LOOP
    PERFORM public.work__stop_running(r.user_id, false);
  END LOOP;
  SELECT jsonb_build_object(
           'task',     to_jsonb(v_task),
           'parts',    COALESCE((SELECT jsonb_agg(to_jsonb(p)) FROM public.work_task_parts p WHERE p.task_id = p_task), '[]'::jsonb),
           'steps',    COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM public.work_task_steps s WHERE s.task_id = p_task), '[]'::jsonb),
           'comments', COALESCE((SELECT jsonb_agg(to_jsonb(c)) FROM public.work_task_comments c WHERE c.task_id = p_task), '[]'::jsonb),
           'log',      COALESCE((SELECT jsonb_agg(to_jsonb(l)) FROM public.work_task_log l WHERE l.task_id = p_task), '[]'::jsonb))
    INTO v_snap;
  INSERT INTO public.work_deleted_tasks (task_id, title, deleted_by, snapshot) VALUES (p_task, v_task.title, v_uid, v_snap);
  SELECT name INTO v_actor FROM public.users WHERE id = v_uid;
  FOR r IN SELECT DISTINCT p.assignee_id FROM public.work_task_parts p WHERE p.task_id = p_task AND p.assignee_id IS NOT NULL AND p.assignee_id <> v_uid LOOP
    PERFORM public.work_push(r.assignee_id, 'Task deleted', COALESCE(v_actor,'Someone') || ' deleted: ' || left(v_task.title, 80), '/my-work', 'work-del-' || p_task::text);
  END LOOP;
  DELETE FROM public.work_tasks WHERE id = p_task;
END;
$function$;
COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY (true): SELECT position('earlier month' in pg_get_functiondef('public.work_delete_task(uuid)'::regprocedure)) > 0 AS rule_941_3;
