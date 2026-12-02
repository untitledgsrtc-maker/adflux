-- Phase 767 (02-12-2026) - HR work you can check.
-- Owner could not track what HR does. Found: 26 repeating HR tasks ticked in seconds with no proof,
-- dated checks (30-day review, probation confirmation) ticked weeks early, a "Hiring" timer with no result.
--   1. Dated checks cannot be finished before their day: hire-plan "1-week check-in / 30-day review / probation
--      confirmation" (work__plain_task, is_auto) and the campaign end report (source_kind 'end_report').
--      Ordinary tasks can still be finished early (15 people do this honestly).
--   2. work_templates.needs_proof: a task made from such a template cannot be finished without a one-line note
--      (stored in work_task_parts.finish_note, already shown in the task and now in the evening report).
--   3. The HR person's 26 HR repeating tasks -> 9 (owner-approved list). Old ones are stopped, not deleted (history kept).
-- Both rules live in work_finish_part, the one function every finish goes through (work_move_part calls it).
BEGIN;

ALTER TABLE public.work_templates ADD COLUMN IF NOT EXISTS needs_proof boolean NOT NULL DEFAULT false;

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
  -- Phase 767: a dated check cannot be ticked before its day; a proof task needs one line of what was done
  SELECT * INTO v_task FROM public.work_tasks WHERE id = v_part.task_id;
  v_due := COALESCE(v_part.due_date, v_task.due_date);
  IF v_due > (now() AT TIME ZONE 'Asia/Kolkata')::date
     AND (v_task.source_kind = 'end_report'
          OR (v_task.is_auto AND v_task.title ~ ' - (1-week check-in|30-day review|probation confirmation)$')) THEN
    RAISE EXCEPTION 'This check is for %. It can be finished on that day, not before.', to_char(v_due, 'DD Mon YYYY');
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

-- HR list: 26 -> 9. New monthly / quarterly ones are marked as already run this month so they do not fire tomorrow.
DO $$
DECLARE v_hr uuid := '0401b11f-e409-420d-a442-e482df994778'; v_cr uuid := 'f912a6fa-a4be-495d-89ad-54f0bb5b3961';
        v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date; v_n int;
BEGIN
  CREATE TEMP TABLE _hr9 (title text, kind text, wd smallint, md int, tm time, note text) ON COMMIT DROP;
  INSERT INTO _hr9 VALUES
   ('Morning check-in: list who has not checked in by 10:30 and call them', 'daily', NULL, NULL, '10:30',
    'When you finish, write the names you called, e.g. "Not in: 2 people - both called, 1 on leave".'),
   ('Approve or reject pending leaves and TA/DA claims', 'daily', NULL, NULL, '12:00',
    'When you finish, write how many you approved / rejected, e.g. "2 leaves approved, 1 TA rejected (no bill)".'),
   ('Hiring report: candidates added, called and interviewed today (enter every candidate in Recruit)', 'daily', NULL, NULL, '18:00',
    'Every candidate goes into Recruit (HR > Candidates). When you finish, write the result, e.g. "5 called, 2 interviews booked (Surat)".'),
   ('Evening: remind anyone who has not shared their report, and send the Team Evening tips', 'daily', NULL, NULL, '19:00',
    'When you finish, write who you reminded.'),
   ('Weekly people check: unsigned or open offers, probation or notice, training test results, anyone not using the app', 'weekly', 1, NULL, NULL,
    'When you finish, write the names that need action and what you did.'),
   ('Thank-you meeting with the team and its report', 'weekly', 1, NULL, NULL,
    'When you finish, write the 2-3 main points from the meeting.'),
   ('Before payroll: leaves correct, then salary and incentive figures checked with accounts', 'monthly', NULL, 25, NULL,
    'When you finish, write what was corrected (or "all correct").'),
   ('After payroll: salary slips shared, new joiners'' documents filed, month''s joiners and leavers reviewed', 'monthly', NULL, 2, NULL,
    'When you finish, write slips shared (count) and any document still missing.'),
   ('Performance and salary review: who is below target, who deserves a raise', 'quarterly', NULL, 5, NULL,
    'When you finish, write the names and your suggestion.');

  UPDATE public.work_templates SET is_active = false, stopped_at = now()
   WHERE assignee_id = v_hr AND is_active AND govt_kind IS NULL AND source_quote_id IS NULL
     AND title NOT IN (SELECT title FROM _hr9);
  GET DIAGNOSTICS v_n = ROW_COUNT; RAISE NOTICE 'stopped %', v_n;

  UPDATE public.work_templates t SET needs_proof = true, note = h.note, due_time = COALESCE(h.tm, t.due_time)
    FROM _hr9 h WHERE t.assignee_id = v_hr AND t.is_active AND t.title = h.title;

  INSERT INTO public.work_templates (title, assignee_id, repeat_kind, weekday, weekdays, month_day, due_time, start_date, created_by,
                                     last_run_date, note, needs_proof)
  SELECT h.title, v_hr, h.kind, h.wd, CASE WHEN h.wd IS NULL THEN NULL ELSE ARRAY[h.wd] END, h.md, h.tm, v_today + 1, v_cr,
         CASE WHEN h.kind IN ('monthly','quarterly') THEN v_today END, h.note, true
    FROM _hr9 h
   WHERE NOT EXISTS (SELECT 1 FROM public.work_templates t WHERE t.assignee_id = v_hr AND t.is_active AND t.title = h.title);
END $$;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY (expect riya_active = 9, riya_proof = 9, has_rule = true):
-- SELECT (SELECT count(*) FROM work_templates WHERE assignee_id='0401b11f-e409-420d-a442-e482df994778' AND is_active) riya_active,
--        (SELECT count(*) FROM work_templates WHERE assignee_id='0401b11f-e409-420d-a442-e482df994778' AND is_active AND needs_proof) riya_proof,
--        pg_get_functiondef('public.work_finish_part(uuid,text)'::regprocedure) LIKE '%PROOF_NEEDED%' has_rule;
