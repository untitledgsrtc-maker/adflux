-- Phase 910 (19-12-2026): a dated check (campaign end report, hire 1-week / 30-day / probation check) can be
-- finished before its day when the person writes one line why. That line is saved as the finish note, starting
-- "Finished early (due DD Mon): ", so the head sees it in the task and the day report. Without a line the server
-- refuses with EARLY_REASON_NEEDED (the My Work board then opens the one-line box). Rest of the live function
-- byte-for-byte. Supersedes the work_finish_part body in phase767.
BEGIN;
CREATE OR REPLACE FUNCTION public.work_finish_part(p_part uuid, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_uid uuid := auth.uid(); v_part public.work_task_parts%ROWTYPE; v_task public.work_tasks%ROWTYPE;
        v_secs int; v_cost numeric; v_name text; v_done boolean; v_due date;
BEGIN
  IF v_uid IS NULL OR NOT public.work_is_active_user() THEN RAISE EXCEPTION 'login required' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_part FROM public.work_task_parts WHERE id = p_part FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'task not found'; END IF;
  IF v_part.assignee_id <> v_uid AND NOT public.work_is_head() THEN RAISE EXCEPTION 'not your task' USING ERRCODE='42501'; END IF;
  IF v_part.status = 'finished' THEN RETURN; END IF;
  IF v_part.status = 'postponed' THEN RAISE EXCEPTION 'bring this task back before finishing it'; END IF;
  -- Phase 767: a dated check cannot be ticked before its day (Phase 910: unless a reason is written); a proof task needs one line of what was done
  SELECT * INTO v_task FROM public.work_tasks WHERE id = v_part.task_id;
  v_due := COALESCE(v_part.due_date, v_task.due_date);
  IF v_due > (now() AT TIME ZONE 'Asia/Kolkata')::date
     AND (v_task.source_kind = 'end_report'
          OR (v_task.is_auto AND v_task.title ~ ' - (1-week check-in|30-day review|probation confirmation)$')) THEN
    -- Phase 910 (owner 19 Dec 2026): early is allowed with a written reason; the saved line says it was early.
    IF length(btrim(COALESCE(p_note, ''))) < 5 THEN
      RAISE EXCEPTION 'EARLY_REASON_NEEDED: This check is for %. To finish it early, write why in one line.', to_char(v_due, 'DD Mon YYYY');
    END IF;
    p_note := 'Finished early (due ' || to_char(v_due, 'DD Mon') || '): ' || btrim(p_note);
  END IF;
  IF length(btrim(COALESCE(p_note, ''))) < 5
     AND EXISTS (SELECT 1 FROM public.work_templates tp WHERE tp.id = v_task.template_id AND tp.needs_proof) THEN
    RAISE EXCEPTION 'PROOF_NEEDED: write one line of what you did before finishing this task';
  END IF;
  -- stop the assignee's running timer if it is on this part
  IF EXISTS (SELECT 1 FROM public.work_time_entries WHERE user_id = v_part.assignee_id AND ended_at IS NULL AND part_id = p_part) THEN
    PERFORM public.work__stop_running(v_part.assignee_id, false);
  END IF;
  SELECT COALESCE(sum(GREATEST(0, extract(epoch FROM (ended_at - started_at)) - break_seconds)), 0)::int INTO v_secs
    FROM public.work_time_entries WHERE part_id = p_part AND ended_at IS NOT NULL AND status = 'approved';
  v_cost := round(v_secs / 3600.0 * public.work_user_rate(v_part.assignee_id), 2);
  UPDATE public.work_task_parts
     SET status = 'finished', finished_at = now(), finish_note = NULLIF(btrim(p_note), ''),
         seconds = v_secs, cost_amount = v_cost, started_at = COALESCE(started_at, now())
   WHERE id = p_part;
  PERFORM public.work_refresh_task(v_part.task_id);
  SELECT * INTO v_task FROM public.work_tasks WHERE id = v_part.task_id;
  PERFORM public.work_log(v_part.task_id, p_part, 'finished', jsonb_build_object('seconds', v_secs, 'by_head', v_uid <> v_part.assignee_id));
  v_done := (v_task.status = 'finished');
  IF v_task.created_by IS NOT NULL AND v_task.created_by <> v_uid THEN
    SELECT name INTO v_name FROM public.users WHERE id = v_part.assignee_id;
    PERFORM public.work_push(v_task.created_by,
      CASE WHEN v_done THEN 'Task finished' ELSE 'Part finished' END,
      COALESCE(v_name,'Someone') || ' finished: ' || left(v_task.title, 80), '/my-work?tab=asked', 'work-done-' || v_task.id::text);
  END IF;
END;
$function$;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY: expect early_reason = true, old_block_gone = true
SELECT pg_get_functiondef('public.work_finish_part(uuid,text)'::regprocedure) LIKE '%EARLY_REASON_NEEDED%' AS early_reason,
       pg_get_functiondef('public.work_finish_part(uuid,text)'::regprocedure) NOT LIKE '%not before%' AS old_block_gone;
