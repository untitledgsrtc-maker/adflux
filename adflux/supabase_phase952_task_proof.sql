-- Phase 952 - "Ask for proof" (owner, 24 Dec 2026): the person giving a task can tick it; the task then cannot be
-- finished by that person without a screenshot. work_create_task and work_finish_part = live bodies plus the
-- marked lines; each gets one new optional argument (old signatures dropped so calls stay unambiguous).
BEGIN;
ALTER TABLE public.work_tasks ADD COLUMN IF NOT EXISTS needs_proof boolean NOT NULL DEFAULT false;

DROP FUNCTION IF EXISTS public.work_create_task(text, uuid, text, date, jsonb, text[], time without time zone, boolean);
CREATE OR REPLACE FUNCTION public.work_create_task(p_title text, p_project uuid, p_note text, p_due date, p_parts jsonb, p_steps text[] DEFAULT NULL::text[], p_due_time time without time zone DEFAULT NULL::time without time zone, p_urgent boolean DEFAULT false, p_needs_proof boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_uid uuid := auth.uid(); v_task uuid; v_part jsonb; v_assignee uuid; v_i int := 0; v_s text; v_name text;
BEGIN
  IF v_uid IS NULL OR NOT public.work_is_active_user() THEN RAISE EXCEPTION 'login required' USING ERRCODE='42501'; END IF;
  IF NULLIF(btrim(p_title), '') IS NULL THEN RAISE EXCEPTION 'task needs a name'; END IF;
  IF p_due IS NULL THEN RAISE EXCEPTION 'a task needs a due date'; END IF;
  IF p_parts IS NULL OR jsonb_typeof(p_parts) <> 'array' OR jsonb_array_length(p_parts) = 0 THEN
    RAISE EXCEPTION 'pick at least one person';
  END IF;
  IF jsonb_array_length(p_parts) > 12 THEN RAISE EXCEPTION 'too many people on one task'; END IF;
  INSERT INTO public.work_tasks (title, project_id, note, created_by, due_date, is_urgent, needs_proof)
  VALUES (left(btrim(p_title), 120), p_project, NULLIF(btrim(p_note), ''), v_uid, p_due, COALESCE(p_urgent, false), COALESCE(p_needs_proof, false))
  RETURNING id INTO v_task;
  SELECT name INTO v_name FROM public.users WHERE id = v_uid;
  FOR v_part IN SELECT * FROM jsonb_array_elements(p_parts) LOOP
    v_assignee := NULLIF(v_part->>'assignee', '')::uuid;
    IF v_assignee IS NULL OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = v_assignee AND u.is_active) THEN
      RAISE EXCEPTION 'unknown or inactive person';
    END IF;
    INSERT INTO public.work_task_parts (task_id, assignee_id, label, due_date, due_time)
    VALUES (v_task, v_assignee, NULLIF(left(btrim(COALESCE(v_part->>'label','')), 80), ''),
            COALESCE(NULLIF(v_part->>'due','')::date, p_due), p_due_time);
    INSERT INTO public.work_members (user_id, added_by) VALUES (v_assignee, v_uid) ON CONFLICT (user_id) DO NOTHING;
    IF v_assignee <> v_uid THEN
      PERFORM public.work_push(v_assignee, CASE WHEN COALESCE(p_urgent,false) THEN 'URGENT task for you' ELSE 'New task for you' END,
                               COALESCE(v_name,'Someone') || ': ' || left(btrim(p_title), 80), '/my-work', 'work-task-' || v_task::text);
    END IF;
  END LOOP;
  IF p_steps IS NOT NULL THEN
    FOREACH v_s IN ARRAY p_steps LOOP
      IF NULLIF(btrim(v_s), '') IS NOT NULL THEN
        v_i := v_i + 1;
        INSERT INTO public.work_task_steps (task_id, label, position) VALUES (v_task, left(btrim(v_s), 120), v_i);
      END IF;
    END LOOP;
  END IF;
  PERFORM public.work_log(v_task, NULL, 'created', jsonb_build_object('parts', jsonb_array_length(p_parts), 'urgent', COALESCE(p_urgent,false)));
  RETURN v_task;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.work_create_task(text, uuid, text, date, jsonb, text[], time without time zone, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.work_create_task(text, uuid, text, date, jsonb, text[], time without time zone, boolean, boolean) TO authenticated;

DROP FUNCTION IF EXISTS public.work_finish_part(uuid, text);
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
  IF v_task.needs_proof AND v_part.assignee_id = v_uid AND p_image IS NULL AND v_part.finish_image IS NULL THEN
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
$function$;
REVOKE EXECUTE ON FUNCTION public.work_finish_part(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.work_finish_part(uuid, text, text) TO authenticated;
COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY: all true
SELECT
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'work_tasks' AND column_name = 'needs_proof') AS col,
  pg_get_functiondef('public.work_finish_part(uuid,text,text)'::regprocedure) LIKE '%SHOT_NEEDED%' AS finish_rule,
  (SELECT count(*) = 1 FROM pg_proc WHERE proname = 'work_finish_part') AND (SELECT count(*) = 1 FROM pg_proc WHERE proname = 'work_create_task') AS one_each,
  has_function_privilege('authenticated', 'public.work_finish_part(uuid,text,text)', 'EXECUTE') AS can_run;

-- Phase 952.1 (fix, 24 Dec 2026): work_tasks is read by staff through column grants; the new column needs one,
-- or every page that selects it gets "permission denied for table work_tasks".
GRANT SELECT (needs_proof) ON public.work_tasks TO authenticated;
-- VERIFY: true
SELECT has_column_privilege('authenticated', 'public.work_tasks', 'needs_proof', 'SELECT') AS staff_can_read;
