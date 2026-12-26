-- Phase 963.78 - five screen checks a day for Ankit and Gulshan, as normal repeating tasks (owner, 27 Dec 2026).
-- The only change to the task system: a repeating task can ask for a screenshot on every daily copy
-- (work_templates.needs_shot). needs_proof on a template stays what it was: one written line.

ALTER TABLE public.work_templates ADD COLUMN IF NOT EXISTS needs_shot boolean NOT NULL DEFAULT false;

-- work_run_recurring: the live body, with needs_proof added to the task it creates. Nothing else differs.
DO $do$
DECLARE d text := pg_get_functiondef('public.work_run_recurring()'::regprocedure);
BEGIN
  IF d LIKE '%t.needs_shot%' THEN RETURN; END IF;
  d := replace(d, 'INSERT INTO public.work_tasks (title, project_id, created_by, due_date, template_id, note)',
                  'INSERT INTO public.work_tasks (title, project_id, created_by, due_date, template_id, note, needs_proof)');
  d := replace(d, 'VALUES (t.title, t.project_id, t.created_by, v_today, t.id, t.note)',
                  'VALUES (t.title, t.project_id, t.created_by, v_today, t.id, t.note, t.needs_shot)');
  IF d NOT LIKE '%note, needs_proof)%' OR d NOT LIKE '%t.note, t.needs_shot)%' THEN RAISE EXCEPTION 'work_run_recurring has changed, edit by hand'; END IF;
  EXECUTE d;
END $do$;

-- Five tasks each, from Monday 28 Dec 2026 (the daily job skips Sundays and holidays, like every repeating task).
INSERT INTO public.work_templates (title, assignee_id, repeat_kind, start_date, due_time, note, needs_shot, created_by)
SELECT s.title, u.id, 'daily', DATE '2026-12-28', s.at, s.note, true, a.id
  FROM (VALUES
    ('Screen check 9:30 AM: are all screens ON?',  '09:30'::time, 'Check all your screens at 9:30 AM. Add a screenshot of the screen list.'),
    ('Screen check 11:00 AM: are all screens ON?', '11:00', 'Check all your screens at 11:00 AM. Add a screenshot of the screen list.'),
    ('Screen check 3:00 PM: are all screens ON?',  '15:00', 'Check all your screens at 3:00 PM. Add a screenshot of the screen list.'),
    ('Screen check 7:00 PM: are all screens ON?',  '19:00', 'Check all your screens at 7:00 PM. Add a screenshot of the screen list.'),
    ('Screen check 9:30 PM: are all screens OFF?', '21:30', 'Check at 9:30 PM that all your screens are OFF. Add a screenshot of the screen list.')
  ) s(title, at, note)
  CROSS JOIN (SELECT id FROM public.users WHERE id IN ('d40f1d1e-94d4-46a6-9182-23875a5e7998', '6ffec358-0284-4936-bd06-4ed9c1ecb947')) u
  CROSS JOIN (SELECT id FROM public.users WHERE role = 'admin' AND is_active LIMIT 1) a
 WHERE NOT EXISTS (SELECT 1 FROM public.work_templates w WHERE w.assignee_id = u.id AND w.title = s.title);

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect 2 rows, 5 tasks each, all with a screenshot; job_ok = true
SELECT u.name, count(*) AS tasks, bool_and(w.needs_shot AND w.is_active) AS screenshot,
       pg_get_functiondef('public.work_run_recurring()'::regprocedure) LIKE '%t.needs_shot%' AS job_ok
  FROM public.work_templates w JOIN public.users u ON u.id = w.assignee_id WHERE w.title LIKE 'Screen check %' GROUP BY u.name;
