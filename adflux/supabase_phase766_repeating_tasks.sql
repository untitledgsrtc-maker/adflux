-- Phase 766 - repeating tasks (owner, 2 Dec 2026, design approved): several weekdays per week
-- (e.g. Tue, Thu, Sat), a time, note and checklist on every copy, an end (never / on a date /
-- after N times), and pause / resume / stop / edit from Team work.
-- Sundays and holidays stay skipped (is_off_day); a weekday that falls on a holiday is made on the
-- next working day of the same week, as single-day weekly templates already did.
-- Who may pause / resume / stop / edit: a work head or admin (work_is_head) or the person who
-- created it. Tests: db/tests/work_repeat.test.sql. Idempotent.

ALTER TABLE public.work_templates ADD COLUMN IF NOT EXISTS weekdays   smallint[];   -- 1 = Monday ... 7 = Sunday
ALTER TABLE public.work_templates ADD COLUMN IF NOT EXISTS note       text;
ALTER TABLE public.work_templates ADD COLUMN IF NOT EXISTS steps      text[];
ALTER TABLE public.work_templates ADD COLUMN IF NOT EXISTS max_runs   integer;
ALTER TABLE public.work_templates ADD COLUMN IF NOT EXISTS paused_at  timestamptz;
ALTER TABLE public.work_templates ADD COLUMN IF NOT EXISTS paused_by  uuid REFERENCES public.users(id);
ALTER TABLE public.work_templates ADD COLUMN IF NOT EXISTS stopped_at timestamptz;
ALTER TABLE public.work_templates ADD COLUMN IF NOT EXISTS stopped_by uuid REFERENCES public.users(id);

-- Is this template due today? Pure, so it can be tested with any date.
CREATE OR REPLACE FUNCTION public.work__tpl_due(p_kind text, p_weekday int, p_weekdays smallint[], p_month_day int,
                                               p_start date, p_last date, p_today date)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT CASE p_kind
    WHEN 'daily' THEN true
    WHEN 'weekly' THEN EXISTS (
      SELECT 1 FROM unnest(COALESCE(p_weekdays, ARRAY[COALESCE(p_weekday, 1)]::smallint[])) d
       WHERE date_trunc('week', p_today::timestamp)::date + (d - 1) <= p_today
         AND date_trunc('week', p_today::timestamp)::date + (d - 1) >= p_start
         AND (p_last IS NULL OR p_last < date_trunc('week', p_today::timestamp)::date + (d - 1)))
    WHEN 'monthly'   THEN extract(day FROM p_today)::int >= COALESCE(p_month_day, 1) AND (p_last IS NULL OR p_last < date_trunc('month', p_today::timestamp)::date)
    WHEN 'quarterly' THEN extract(month FROM p_today)::int IN (1,4,7,10) AND extract(day FROM p_today)::int >= COALESCE(p_month_day, 1) AND (p_last IS NULL OR p_last < date_trunc('month', p_today::timestamp)::date)
    WHEN 'yearly'    THEN extract(month FROM p_today)::int = 4 AND extract(day FROM p_today)::int >= COALESCE(p_month_day, 1) AND (p_last IS NULL OR p_last < date_trunc('month', p_today::timestamp)::date)
    ELSE false END;
$function$;

CREATE OR REPLACE FUNCTION public.work_run_recurring()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date; v_n int := 0; t public.work_templates%ROWTYPE;
        v_task uuid; v_i int; v_s text;
BEGIN
  IF public.is_off_day(v_today) THEN RETURN 0; END IF;       -- Sundays and holidays: nothing fires (caught up on the next working day)
  FOR t IN SELECT * FROM public.work_templates
            WHERE is_active AND paused_at IS NULL
              AND start_date <= v_today AND (end_date IS NULL OR end_date >= v_today)
              AND (last_run_date IS NULL OR last_run_date < v_today) LOOP
    IF NOT public.work__tpl_due(t.repeat_kind, t.weekday, t.weekdays, t.month_day, t.start_date, t.last_run_date, v_today) THEN CONTINUE; END IF;
    BEGIN
      -- "after N times": once that many copies exist, the template ends itself
      IF t.max_runs IS NOT NULL AND (SELECT count(*) FROM public.work_tasks w WHERE w.template_id = t.id) >= t.max_runs THEN
        UPDATE public.work_templates SET is_active = false, stopped_at = now() WHERE id = t.id;
        CONTINUE;
      END IF;
      v_task := NULL;
      INSERT INTO public.work_tasks (title, project_id, created_by, due_date, template_id, note)
      VALUES (t.title, t.project_id, t.created_by, v_today, t.id, t.note)
      ON CONFLICT DO NOTHING
      RETURNING id INTO v_task;
      IF v_task IS NOT NULL THEN
        INSERT INTO public.work_task_parts (task_id, assignee_id, due_date, due_time) VALUES (v_task, t.assignee_id, v_today, t.due_time);
        v_i := 0;
        IF t.steps IS NOT NULL THEN
          FOREACH v_s IN ARRAY t.steps LOOP
            IF NULLIF(btrim(v_s), '') IS NOT NULL THEN
              v_i := v_i + 1;
              INSERT INTO public.work_task_steps (task_id, label, position) VALUES (v_task, left(btrim(v_s), 120), v_i);
            END IF;
          END LOOP;
        END IF;
        INSERT INTO public.work_task_log (task_id, user_id, event, detail) VALUES (v_task, t.created_by, 'created', '{"recurring":true}');
        PERFORM public.work_push(t.assignee_id, 'Repeating task', left(t.title, 80), '/my-work', 'work-rec-' || t.id::text);
        v_n := v_n + 1;
      END IF;
      UPDATE public.work_templates SET last_run_date = v_today WHERE id = t.id;
    EXCEPTION WHEN OTHERS THEN
      NULL;  -- one bad template never stops the rest
    END;
  END LOOP;
  RETURN v_n;
END;
$function$;

-- Saving: same as before plus days, time, note, checklist and "after N times". The old 8-value
-- call still works (the new values have defaults), so it is replaced, not added beside.
DROP FUNCTION IF EXISTS public.work_save_template(text, uuid, uuid, text, integer, integer, date, date);
CREATE OR REPLACE FUNCTION public.work_save_template(p_title text, p_project uuid, p_assignee uuid, p_repeat text,
   p_weekday integer, p_month_day integer, p_start date, p_end date,
   p_weekdays smallint[] DEFAULT NULL, p_due_time time DEFAULT NULL, p_note text DEFAULT NULL,
   p_steps text[] DEFAULT NULL, p_max_runs integer DEFAULT NULL)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_id uuid; v_days smallint[];
BEGIN
  IF auth.uid() IS NULL OR NOT public.work_is_active_user() THEN RAISE EXCEPTION 'login required' USING ERRCODE='42501'; END IF;
  IF NULLIF(btrim(p_title), '') IS NULL THEN RAISE EXCEPTION 'repeating task needs a name'; END IF;
  IF p_repeat NOT IN ('daily','weekly','monthly') THEN RAISE EXCEPTION 'bad repeat'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_assignee AND u.is_active) THEN RAISE EXCEPTION 'unknown or inactive person'; END IF;
  IF p_repeat = 'weekly' THEN
    SELECT array_agg(DISTINCT d ORDER BY d) INTO v_days FROM unnest(p_weekdays) d WHERE d BETWEEN 1 AND 7;
    IF p_weekdays IS NOT NULL AND v_days IS NULL THEN RAISE EXCEPTION 'pick at least one day'; END IF;
  END IF;
  IF p_max_runs IS NOT NULL AND p_max_runs < 1 THEN RAISE EXCEPTION 'times must be 1 or more'; END IF;
  IF p_end IS NOT NULL AND p_end < COALESCE(p_start, (now() AT TIME ZONE 'Asia/Kolkata')::date) THEN RAISE EXCEPTION 'end date is before the start'; END IF;
  INSERT INTO public.work_templates (title, project_id, assignee_id, repeat_kind, weekday, weekdays, month_day, start_date, end_date,
                                     due_time, note, steps, max_runs, created_by)
  VALUES (left(btrim(p_title), 120), p_project, p_assignee, p_repeat,
          CASE WHEN p_repeat = 'weekly' THEN COALESCE(v_days[1], p_weekday) END, v_days, p_month_day,
          COALESCE(p_start, (now() AT TIME ZONE 'Asia/Kolkata')::date), p_end,
          p_due_time, NULLIF(btrim(p_note), ''), p_steps, p_max_runs, auth.uid())
  RETURNING id INTO v_id;
  INSERT INTO public.work_members (user_id, added_by) VALUES (p_assignee, auth.uid()) ON CONFLICT (user_id) DO NOTHING;
  RETURN v_id;
END;
$function$;

-- pause / resume / stop
CREATE OR REPLACE FUNCTION public.work_template_action(p_id uuid, p_action text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_owner uuid;
BEGIN
  SELECT created_by INTO v_owner FROM public.work_templates WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'repeating task not found'; END IF;
  IF auth.uid() IS NULL OR NOT (public.work_is_head() OR v_owner = auth.uid()) THEN
    RAISE EXCEPTION 'only a head, admin or the person who made it can change this' USING ERRCODE = '42501';
  END IF;
  IF p_action = 'pause' THEN
    UPDATE public.work_templates SET paused_at = now(), paused_by = auth.uid() WHERE id = p_id AND is_active AND paused_at IS NULL;
  ELSIF p_action = 'resume' THEN
    UPDATE public.work_templates SET paused_at = NULL, paused_by = NULL WHERE id = p_id AND is_active;
  ELSIF p_action = 'stop' THEN
    UPDATE public.work_templates SET is_active = false, stopped_at = now(), stopped_by = auth.uid() WHERE id = p_id AND is_active;
  ELSE
    RAISE EXCEPTION 'unknown action %', p_action;
  END IF;
END;
$function$;

-- edit days / time / person / end date
CREATE OR REPLACE FUNCTION public.work_update_template(p_id uuid, p_weekdays smallint[], p_due_time time, p_assignee uuid, p_end date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_owner uuid; v_kind text; v_days smallint[];
BEGIN
  SELECT created_by, repeat_kind INTO v_owner, v_kind FROM public.work_templates WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'repeating task not found'; END IF;
  IF auth.uid() IS NULL OR NOT (public.work_is_head() OR v_owner = auth.uid()) THEN
    RAISE EXCEPTION 'only a head, admin or the person who made it can change this' USING ERRCODE = '42501';
  END IF;
  IF p_assignee IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_assignee AND u.is_active) THEN RAISE EXCEPTION 'unknown or inactive person'; END IF;
  IF v_kind = 'weekly' THEN
    SELECT array_agg(DISTINCT d ORDER BY d) INTO v_days FROM unnest(p_weekdays) d WHERE d BETWEEN 1 AND 7;
    IF v_days IS NULL THEN RAISE EXCEPTION 'pick at least one day'; END IF;
  END IF;
  UPDATE public.work_templates
     SET weekdays = CASE WHEN v_kind = 'weekly' THEN v_days ELSE weekdays END,
         weekday  = CASE WHEN v_kind = 'weekly' THEN v_days[1] ELSE weekday END,
         due_time = p_due_time,
         assignee_id = COALESCE(p_assignee, assignee_id),
         end_date = p_end
   WHERE id = p_id;
  IF p_assignee IS NOT NULL THEN
    INSERT INTO public.work_members (user_id, added_by) VALUES (p_assignee, auth.uid()) ON CONFLICT (user_id) DO NOTHING;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.work__tpl_due(text, int, smallint[], int, date, date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.work_run_recurring() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.work_save_template(text, uuid, uuid, text, integer, integer, date, date, smallint[], time, text, text[], integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.work_template_action(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.work_update_template(uuid, smallint[], time, uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.work_save_template(text, uuid, uuid, text, integer, integer, date, date, smallint[], time, text, text[], integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.work_template_action(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.work_update_template(uuid, smallint[], time, uuid, date) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- VERIFY
SELECT (SELECT count(*) FROM information_schema.columns WHERE table_name = 'work_templates'
          AND column_name IN ('weekdays','note','steps','max_runs','paused_at','paused_by','stopped_at','stopped_by'))::int AS new_columns_expect_8,
       (SELECT count(*) FROM pg_proc WHERE proname = 'work_save_template')::int AS save_versions_expect_1,
       (SELECT count(*) FROM public.work_templates WHERE is_active)::int AS active_templates_unchanged;
