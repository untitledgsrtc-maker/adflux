-- Phase 958 (31-12-2026): a postponed task does not count as late.
-- Owner: "postpons task shul not affect the score". The daily auto return already sets due_date = today
-- (work_return_postponed); bringing it back by hand kept the OLD due date, so finishing it counted late
-- (Safika, 2 tasks due 23 Dec brought back and finished 25 Dec). work_move_part = live body, one line changed.
-- Plus: those 2 parts get due_date = the day they came back (December not paid yet).
BEGIN;
CREATE OR REPLACE FUNCTION public.work_move_part(p_part uuid, p_to text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_uid uuid := auth.uid(); v_part public.work_task_parts%ROWTYPE; v_head boolean; v_rank_from int; v_rank_to int;
BEGIN
  IF v_uid IS NULL OR NOT public.work_is_active_user() THEN RAISE EXCEPTION 'login required' USING ERRCODE='42501'; END IF;
  IF p_to = 'postponed' THEN RAISE EXCEPTION 'use the Postpone box (who asked, and the new date)'; END IF;
  IF p_to NOT IN ('assigned','in_process','finished') THEN RAISE EXCEPTION 'bad status'; END IF;
  SELECT * INTO v_part FROM public.work_task_parts WHERE id = p_part FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'task not found'; END IF;
  v_head := public.work_is_head();
  IF v_part.assignee_id <> v_uid AND NOT v_head THEN RAISE EXCEPTION 'not your task' USING ERRCODE='42501'; END IF;
  IF v_part.status = 'postponed' AND p_to = 'finished' THEN RAISE EXCEPTION 'bring this task back before finishing it'; END IF;
  -- Phase 395: a postponed task may be brought back early (rank 0, like before it started); the postpone fields clear
  IF v_part.status = 'postponed' AND p_to IN ('assigned','in_process') THEN
    UPDATE public.work_task_parts SET status = 'assigned', postponed_until = NULL, postponed_by_users = '{}', postponed_by_client = NULL, returned_at = now(),
           due_date = GREATEST(due_date, (now() AT TIME ZONE 'Asia/Kolkata')::date) WHERE id = p_part;   -- Phase 958: brought back by hand = due today, like the auto return
    PERFORM public.work_log(v_part.task_id, p_part, 'unpostponed', NULL);
    v_part.status := 'assigned';
  END IF;
  v_rank_from := CASE v_part.status WHEN 'assigned' THEN 1 WHEN 'in_process' THEN 2 ELSE 3 END;
  v_rank_to   := CASE p_to WHEN 'assigned' THEN 1 WHEN 'in_process' THEN 2 ELSE 3 END;
  IF v_rank_to = v_rank_from THEN RETURN; END IF;
  -- Phase 514: the person who owns a FINISHED task may reopen it (finished -> in_process). Going back to 'assigned' stays head-only.
  IF v_rank_to < v_rank_from AND NOT v_head AND NOT (v_rank_from = 3 AND p_to = 'in_process') THEN RAISE EXCEPTION 'only the head can move a task back'; END IF;
  IF p_to = 'finished' THEN
    PERFORM public.work_finish_part(p_part, NULL);
  ELSIF p_to = 'in_process' THEN
    IF v_rank_from = 3 THEN  -- reopen
      UPDATE public.work_task_parts SET status='in_process', finished_at=NULL, cost_amount=NULL, seconds=NULL WHERE id=p_part;
      PERFORM public.work_refresh_task(v_part.task_id);
      PERFORM public.work_log(v_part.task_id, p_part, 'reopened', NULL);
    ELSIF v_part.assignee_id = v_uid THEN
      PERFORM public.work_clock_start(NULL, NULL, p_part);
    ELSE
      UPDATE public.work_task_parts SET status='in_process', started_at = COALESCE(started_at, now()) WHERE id=p_part;
      PERFORM public.work_refresh_task(v_part.task_id);
      PERFORM public.work_log(v_part.task_id, p_part, 'moved', jsonb_build_object('to', p_to));
    END IF;
  ELSE -- back to assigned (head)
    IF EXISTS (SELECT 1 FROM public.work_time_entries WHERE user_id = v_part.assignee_id AND ended_at IS NULL AND part_id = p_part) THEN
      PERFORM public.work__stop_running(v_part.assignee_id, false);
    END IF;
    UPDATE public.work_task_parts SET status='assigned', finished_at=NULL, cost_amount=NULL, seconds=NULL WHERE id=p_part;
    PERFORM public.work_refresh_task(v_part.task_id);
    PERFORM public.work_log(v_part.task_id, p_part, 'moved', jsonb_build_object('to', p_to));
  END IF;
END;
$function$;

UPDATE public.work_task_parts x SET due_date = (x.returned_at AT TIME ZONE 'Asia/Kolkata')::date
 WHERE x.returned_at >= '2026-12-01' AND x.due_date < (x.returned_at AT TIME ZONE 'Asia/Kolkata')::date;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY: fix_on = true, late_after_return = 0
SELECT position('Phase 958' in pg_get_functiondef('public.work_move_part'::regproc)) > 0 AS fix_on,
       (SELECT count(*) FROM public.work_task_parts WHERE returned_at >= '2026-12-01'
          AND due_date < (returned_at AT TIME ZONE 'Asia/Kolkata')::date) AS late_after_return;
