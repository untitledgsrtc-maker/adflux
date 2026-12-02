-- Phase 766: repeating tasks on several weekdays, pause / resume / stop, stop after N times. Rolled back.
-- Run: bash scripts/run-sql-test.sh db/tests/work_repeat.test.sql
BEGIN;
DO $$
DECLARE adm uuid; rep uuid; staff uuid; t uuid; ok boolean; n int;
  mon date := '2020-03-02'; tue date := '2020-03-03'; wed date := '2020-03-04'; thu date := '2020-03-05'; sat date := '2020-03-07';
BEGIN
  -- the rule: which day does a Tue / Thu / Sat template fire?
  IF NOT public.work__tpl_due('weekly', NULL, ARRAY[2,4,6]::smallint[], NULL, mon, NULL, tue) THEN RAISE EXCEPTION 'fires_on_tue'; END IF;
  IF public.work__tpl_due('weekly', NULL, ARRAY[2,4,6]::smallint[], NULL, mon, tue, wed) THEN RAISE EXCEPTION 'not_on_wed_after_tue_ran'; END IF;
  IF NOT public.work__tpl_due('weekly', NULL, ARRAY[2,4,6]::smallint[], NULL, mon, tue, thu) THEN RAISE EXCEPTION 'fires_on_thu'; END IF;
  IF NOT public.work__tpl_due('weekly', NULL, ARRAY[2,4,6]::smallint[], NULL, mon, thu, sat) THEN RAISE EXCEPTION 'fires_on_sat'; END IF;
  IF NOT public.work__tpl_due('weekly', NULL, ARRAY[2,4,6]::smallint[], NULL, mon, mon, wed) THEN RAISE EXCEPTION 'tue_holiday_caught_up_on_wed'; END IF;
  IF public.work__tpl_due('weekly', NULL, ARRAY[2,4,6]::smallint[], NULL, wed, NULL, wed) THEN RAISE EXCEPTION 'no_catch_up_before_start'; END IF;
  -- old single-day templates behave as before
  IF NOT public.work__tpl_due('weekly', 3, NULL, NULL, mon, NULL, wed) THEN RAISE EXCEPTION 'old_weekday_still_works'; END IF;
  IF NOT public.work__tpl_due('daily', NULL, NULL, NULL, mon, mon, tue) THEN RAISE EXCEPTION 'daily_unchanged'; END IF;

  SELECT id INTO adm FROM public.users WHERE role = 'admin' AND is_active ORDER BY created_at LIMIT 1;
  SELECT id INTO rep FROM public.users WHERE role = 'sales' AND is_active ORDER BY created_at LIMIT 1;
  SELECT u.id INTO staff FROM public.users u WHERE u.is_active AND u.role = 'staff'
     AND NOT EXISTS (SELECT 1 FROM public.work_members m WHERE m.user_id = u.id AND m.is_head) LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);

  t := public.work_save_template('Make reel', NULL, rep, 'weekly', NULL, NULL, tue, NULL,
         ARRAY[2,4,6]::smallint[], '17:00'::time, 'note', ARRAY['Script','Shoot'], 3);
  IF (SELECT weekdays FROM public.work_templates WHERE id = t) <> ARRAY[2,4,6]::smallint[] THEN RAISE EXCEPTION 'saves_weekdays'; END IF;
  IF (SELECT due_time FROM public.work_templates WHERE id = t) <> '17:00'::time OR (SELECT max_runs FROM public.work_templates WHERE id = t) <> 3
     OR (SELECT steps FROM public.work_templates WHERE id = t) <> ARRAY['Script','Shoot'] THEN RAISE EXCEPTION 'saves_time_steps_limit'; END IF;
  BEGIN
    PERFORM public.work_save_template('Bad', NULL, rep, 'weekly', NULL, NULL, tue, NULL, ARRAY[]::smallint[]);
    RAISE EXCEPTION 'empty_days_refused';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM = 'empty_days_refused' THEN RAISE; END IF;
  END;

  PERFORM public.work_template_action(t, 'pause');
  IF (SELECT paused_at FROM public.work_templates WHERE id = t) IS NULL THEN RAISE EXCEPTION 'pauses'; END IF;
  PERFORM public.work_template_action(t, 'resume');
  IF (SELECT paused_at FROM public.work_templates WHERE id = t) IS NOT NULL THEN RAISE EXCEPTION 'resumes'; END IF;
  PERFORM public.work_update_template(t, ARRAY[1,3]::smallint[], '11:00'::time, rep, NULL);
  IF (SELECT weekdays FROM public.work_templates WHERE id = t) <> ARRAY[1,3]::smallint[] THEN RAISE EXCEPTION 'edits_days'; END IF;

  -- a staff member who is not a head and did not create it cannot stop it
  IF staff IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', staff, 'role', 'authenticated')::text, true);
    ok := false;
    BEGIN PERFORM public.work_template_action(t, 'stop'); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
    IF NOT ok THEN RAISE EXCEPTION 'others_cannot_stop'; END IF;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  END IF;

  PERFORM public.work_template_action(t, 'stop');
  IF (SELECT is_active FROM public.work_templates WHERE id = t) OR (SELECT stopped_at FROM public.work_templates WHERE id = t) IS NULL THEN RAISE EXCEPTION 'stops'; END IF;
END $$;
ROLLBACK;
SELECT 'work_repeat tests passed' AS result;
