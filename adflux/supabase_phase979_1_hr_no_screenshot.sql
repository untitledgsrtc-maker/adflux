-- Phase 979.1: HR finishes tasks without a screenshot (owner: "hr no need to ask screenshot", 1 Jan 2027).
-- Only change vs live: the SHOT_NEEDED check skips role hr. Everyone else unchanged.

CREATE OR REPLACE FUNCTION public.work_finish_part(p_part uuid, p_note text DEFAULT NULL::text, p_image text DEFAULT NULL::text)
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
  -- Phase 952: the giver asked for proof, so the person must attach a screenshot (a head finishing someone else's part may skip it)
  IF p_image IS NOT NULL AND (v_part.assignee_id <> v_uid OR p_image NOT LIKE v_uid::text || '/%' OR p_image LIKE '%..%') THEN
    RAISE EXCEPTION 'bad picture path' USING ERRCODE = '42501';
  END IF;
  -- Phase 979.1 (owner 1 Jan 2027): HR is never asked for a screenshot
  IF v_task.needs_proof AND v_part.assignee_id = v_uid AND p_image IS NULL AND v_part.finish_image IS NULL
     AND public.get_my_role() IS DISTINCT FROM 'hr' THEN
    RAISE EXCEPTION 'SHOT_NEEDED: The person who gave this task asked for a screenshot. Add one to finish it.';
  END IF;
  -- stop the assignee's running timer if it is on this part
  IF EXISTS (SELECT 1 FROM public.work_time_entries WHERE user_id = v_part.assignee_id AND ended_at IS NULL AND part_id = p_part) THEN
    PERFORM public.work__stop_running(v_part.assignee_id, false);
  END IF;
  SELECT COALESCE(sum(GREATEST(0, extract(epoch FROM (ended_at - started_at)) - break_seconds)), 0)::int INTO v_secs
    FROM public.work_time_entries WHERE part_id = p_part AND ended_at IS NOT NULL AND status = 'approved';
  v_cost := round(v_secs / 3600.0 * public.work_user_rate(v_part.assignee_id), 2);
  UPDATE public.work_task_parts
     SET status = 'finished', finished_at = now(), finish_note = NULLIF(btrim(p_note), ''), finish_image = COALESCE(p_image, finish_image),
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
$function$
;

-- VERIFY: expect hr_skip = true
SELECT pg_get_functiondef('public.work_finish_part(uuid,text,text)'::regprocedure) LIKE '%IS DISTINCT FROM ''hr''%' AS hr_skip;
