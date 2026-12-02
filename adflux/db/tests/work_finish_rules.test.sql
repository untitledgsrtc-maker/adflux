-- Phase 767: dated checks cannot be finished early; proof tasks need a one-line note. Rolled back.
-- Run: bash scripts/run-sql-test.sh db/tests/work_finish_rules.test.sql
BEGIN;
DO $$
DECLARE adm uuid; tk uuid; pt uuid; tp uuid; ok boolean;
  today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  SELECT id INTO adm FROM public.users WHERE role = 'admin' AND is_active ORDER BY created_at LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  INSERT INTO public.work_members (user_id, added_by) VALUES (adm, adm) ON CONFLICT (user_id) DO NOTHING;

  -- 1. hire-plan 30-day review due in 20 days: refused
  INSERT INTO public.work_tasks (title, created_by, due_date, is_auto) VALUES ('Hire: Test Person - 30-day review', adm, today + 20, true) RETURNING id INTO tk;
  INSERT INTO public.work_task_parts (task_id, assignee_id, due_date) VALUES (tk, adm, today + 20) RETURNING id INTO pt;
  ok := false;
  BEGIN PERFORM public.work_finish_part(pt, 'done'); EXCEPTION WHEN raise_exception THEN ok := SQLERRM LIKE 'This check is for%'; END;
  IF NOT ok THEN RAISE EXCEPTION 'dated_check_blocked_early'; END IF;
  -- same check on its day: allowed
  UPDATE public.work_task_parts SET due_date = today WHERE id = pt;
  PERFORM public.work_finish_part(pt, NULL);
  IF (SELECT status FROM public.work_task_parts WHERE id = pt) <> 'finished' THEN RAISE EXCEPTION 'dated_check_ok_on_day'; END IF;

  -- 2. ordinary task due next week: can still be finished early
  INSERT INTO public.work_tasks (title, created_by, due_date) VALUES ('Normal early task', adm, today + 7) RETURNING id INTO tk;
  INSERT INTO public.work_task_parts (task_id, assignee_id, due_date) VALUES (tk, adm, today + 7) RETURNING id INTO pt;
  PERFORM public.work_finish_part(pt, NULL);
  IF (SELECT status FROM public.work_task_parts WHERE id = pt) <> 'finished' THEN RAISE EXCEPTION 'ordinary_early_allowed'; END IF;

  -- 3. task from a proof template: refused without note, refused with a 2-letter note, accepted with a line
  INSERT INTO public.work_templates (title, assignee_id, repeat_kind, start_date, created_by, needs_proof)
    VALUES ('Proof test', adm, 'daily', today, adm, true) RETURNING id INTO tp;
  INSERT INTO public.work_tasks (title, created_by, due_date, template_id) VALUES ('Proof test', adm, today, tp) RETURNING id INTO tk;
  INSERT INTO public.work_task_parts (task_id, assignee_id, due_date) VALUES (tk, adm, today) RETURNING id INTO pt;
  ok := false;
  BEGIN PERFORM public.work_finish_part(pt, NULL); EXCEPTION WHEN raise_exception THEN ok := SQLERRM LIKE 'PROOF_NEEDED%'; END;
  IF NOT ok THEN RAISE EXCEPTION 'proof_needed_no_note'; END IF;
  ok := false;
  BEGIN PERFORM public.work_move_part(pt, 'finished'); EXCEPTION WHEN raise_exception THEN ok := SQLERRM LIKE 'PROOF_NEEDED%'; END;
  IF NOT ok THEN RAISE EXCEPTION 'proof_needed_via_board'; END IF;
  ok := false;
  BEGIN PERFORM public.work_finish_part(pt, 'ok'); EXCEPTION WHEN raise_exception THEN ok := SQLERRM LIKE 'PROOF_NEEDED%'; END;
  IF NOT ok THEN RAISE EXCEPTION 'proof_too_short'; END IF;
  PERFORM public.work_finish_part(pt, 'Not in: 2 people - both called');
  IF (SELECT finish_note FROM public.work_task_parts WHERE id = pt) <> 'Not in: 2 people - both called' THEN RAISE EXCEPTION 'proof_saved'; END IF;
END $$;
ROLLBACK;
SELECT 'work_finish_rules tests passed' AS result;
