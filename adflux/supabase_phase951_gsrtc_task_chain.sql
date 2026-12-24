-- Phase 951 - GSRTC task chain (owner, 24 Dec 2026): Won makes "Design approved" (government) or
-- "Approve video from client" (private); when that task is finished, "Share start-date campaign photos and
-- report" is given next. Government GSRTC no longer gets its start-date report at Won.
-- Both functions below = live bodies, changed only in the marked Phase 951 blocks.
BEGIN;
CREATE OR REPLACE FUNCTION public.work_make_govt_tasks(p_quote uuid, p_on_won boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  q public.quotes%ROWTYPE; v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_to uuid; v_inv uuid; v_rep uuid; v_creator uuid; v_client text; v_proj uuid; v_label text; v_start date; v_end date; v_auto boolean;
  r record;
BEGIN
  SELECT * INTO q FROM public.quotes WHERE id = p_quote;
  IF NOT FOUND OR q.status <> 'won' OR q.segment <> 'GOVERNMENT' OR q.media_type NOT IN ('AUTO_HOOD', 'GSRTC_LED') THEN RETURN; END IF;
  v_auto := (q.media_type = 'AUTO_HOOD');
  v_label := left(btrim(COALESCE(NULLIF(btrim(q.client_company), ''), q.client_name, 'Department')), 80) || ' (' || COALESCE(q.quote_number, 'quote') || ')';
  SELECT s.user_id INTO v_to FROM public.work_rule_settings s
    JOIN public.users u ON u.id = s.user_id AND u.is_active WHERE s.key = 'govt_tasks_assignee';
  IF v_to IS NULL THEN
    -- nobody to give the tasks to: say so instead of doing nothing
    IF p_on_won THEN
      FOR r IN SELECT id FROM public.users WHERE role = 'admin' AND is_active LOOP
        BEGIN
          PERFORM public.work_push(r.id, 'No tasks made for a won quote', left('The government task person is missing or inactive: ' || v_label, 120), '/team-work', 'work-govt-noassignee-' || q.id::text);
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
      END LOOP;
    END IF;
    RETURN;
  END IF;
  -- by job: accounts for invoice + hard copy, the report person for GSRTC reports; anyone missing falls back to the campaign person
  SELECT s.user_id INTO v_inv FROM public.work_rule_settings s
    JOIN public.users u ON u.id = s.user_id AND u.is_active WHERE s.key = 'govt_invoice_assignee';
  SELECT s.user_id INTO v_rep FROM public.work_rule_settings s
    JOIN public.users u ON u.id = s.user_id AND u.is_active WHERE s.key = 'govt_gsrtc_report_assignee';
  v_inv := COALESCE(v_inv, v_to);
  v_rep := COALESCE(v_rep, v_to);

  SELECT id INTO v_creator FROM public.users WHERE role = 'admin' AND is_active ORDER BY created_at LIMIT 1;
  v_client := btrim(COALESCE(NULLIF(btrim(q.client_company), ''), q.client_name, 'Department'));
  SELECT id INTO v_proj FROM public.work_projects WHERE lower(btrim(name)) = lower(v_client);
  IF v_proj IS NULL THEN
    INSERT INTO public.work_projects (name, kind, created_by) VALUES (left(v_client, 120), 'client', v_creator)
      ON CONFLICT DO NOTHING RETURNING id INTO v_proj;
    IF v_proj IS NULL THEN SELECT id INTO v_proj FROM public.work_projects WHERE lower(btrim(name)) = lower(v_client); END IF;
  END IF;
  INSERT INTO public.work_members (user_id, added_by)
  SELECT x, v_creator FROM unnest(ARRAY[v_to, v_inv, v_rep]) x ON CONFLICT (user_id) DO NOTHING;

  -- at the moment of Won only (running campaigns already past these steps are not asked again)
  IF p_on_won THEN
    PERFORM public.work__govt_task(q.id, 'design', 'Design approved with Safika - ' || v_label, v_today + 1, v_to, v_creator, v_proj);
    IF v_auto THEN
      PERFORM public.work__govt_task(q.id, 'qty',    'Quantity approved with Vishal sir or Brijesh - ' || v_label, v_today + 2, v_to, v_creator, v_proj);
      PERFORM public.work__govt_task(q.id, 'vendor', 'Work assigned to vendor - ' || v_label, v_today + 3, v_to, v_creator, v_proj);
    END IF;
    PERFORM public.work_push(v_to, 'New government campaign', left(v_label, 80), '/my-work', 'work-govt-' || q.id::text);
  END IF;

  IF v_auto THEN
    -- Phase 765 (owner, 2 Dec 2026): vendor follow-ups (11 AM / 3 PM / 6 PM) and report making
    -- are a continuous process: every working day from now until the campaign END date.
    -- An ended campaign gets none; no end date yet = none until the dates are filled in.
    v_end := q.campaign_end_date;
    v_start := GREATEST(v_today, COALESCE(q.won_at::date, v_today));
    PERFORM public.work__govt_tpl(q.id, 'vendor_1', 'Vendor work follow-up (11 AM) - ' || v_label, 'daily', NULL, TIME '11:00', v_start, v_end, v_to, v_creator, v_proj);
    PERFORM public.work__govt_tpl(q.id, 'vendor_2', 'Vendor work follow-up (3 PM) - '  || v_label, 'daily', NULL, TIME '15:00', v_start, v_end, v_to, v_creator, v_proj);
    PERFORM public.work__govt_tpl(q.id, 'vendor_3', 'Vendor work follow-up (6 PM) - '  || v_label, 'daily', NULL, TIME '18:00', v_start, v_end, v_to, v_creator, v_proj);
    PERFORM public.work__govt_tpl(q.id, 'report_daily', 'Report making - ' || v_label, 'daily', NULL, NULL,
      GREATEST(v_start, COALESCE(q.campaign_start_date, v_start)), v_end, v_to, v_creator, v_proj);
  ELSE
    -- Phase 951: the start-date photos + report task comes after the design task is finished. A missing one is made
    -- only when the campaign has not started yet or the design was finished from 24 Dec 2026 on (old campaigns get none).
    -- An existing one keeps following the start date. No start date yet = no due date.
    IF EXISTS (SELECT 1 FROM public.work_tasks WHERE source_quote_id = q.id AND source_kind = 'start_report') THEN
      PERFORM public.work__govt_task(q.id, 'start_report', 'Share start-date campaign photos and report - ' || v_label,
        q.campaign_start_date, v_rep, v_creator, v_proj);
    ELSIF EXISTS (SELECT 1 FROM public.work_tasks WHERE source_quote_id = q.id AND source_kind = 'design' AND status = 'finished')
      AND (q.campaign_start_date >= v_today
           OR EXISTS (SELECT 1 FROM public.work_tasks WHERE source_quote_id = q.id AND source_kind = 'design' AND finished_at >= TIMESTAMPTZ '2026-12-24 00:00+05:30')) THEN
      PERFORM public.work__govt_task(q.id, 'start_report', 'Share start-date campaign photos and report - ' || v_label,
        CASE WHEN q.campaign_start_date IS NULL THEN NULL ELSE GREATEST(q.campaign_start_date, v_today) END, v_rep, v_creator, v_proj);
    END IF;
    IF q.campaign_end_date IS NOT NULL THEN
      v_start := GREATEST(COALESCE(q.campaign_start_date, v_today), v_today);
      PERFORM public.work__govt_tpl(q.id, 'play_report', 'Play report to the client - ' || v_label, 'weekly', 1, NULL, v_start, q.campaign_end_date, v_rep, v_creator, v_proj);
      PERFORM public.work__govt_task(q.id, 'end_report', 'End-date report - ' || v_label,
        CASE WHEN p_on_won THEN GREATEST(q.campaign_end_date, v_today) ELSE q.campaign_end_date END, v_rep, v_creator, v_proj);
    END IF;
  END IF;

  -- invoice + hard copy. Marked Won after the campaign ended: still made, due from tomorrow.
  IF q.campaign_end_date IS NOT NULL THEN
    PERFORM public.work__govt_task(q.id, 'invoice',  'Prepare invoice - ' || v_label,
      CASE WHEN p_on_won THEN GREATEST(q.campaign_end_date + 1, v_today + 1) ELSE q.campaign_end_date + 1 END, v_inv, v_creator, v_proj);
    PERFORM public.work__govt_task(q.id, 'hardcopy', 'Submit invoice hard copy to the department - ' || v_label,
      CASE WHEN p_on_won THEN GREATEST(q.campaign_end_date + 2, v_today + 2) ELSE q.campaign_end_date + 2 END, v_inv, v_creator, v_proj);
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'work_make_govt_tasks failed for quote %: %', p_quote, SQLERRM;   -- a task problem must never block a quote save
END $function$;

CREATE OR REPLACE FUNCTION public.work_make_campaign_tasks(p_quote uuid, p_on_won boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  q public.quotes%ROWTYPE; v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_to uuid; v_creator uuid; v_client text; v_proj uuid; v_label text; v_task uuid; v_start date;
BEGIN
  SELECT * INTO q FROM public.quotes WHERE id = p_quote;
  IF NOT FOUND OR q.status <> 'won' OR q.segment <> 'PRIVATE' OR q.media_type <> 'LED_OTHER' THEN RETURN; END IF;
  SELECT s.user_id INTO v_to FROM public.work_rule_settings s
    JOIN public.users u ON u.id = s.user_id AND u.is_active WHERE s.key = 'campaign_tasks_assignee';
  IF v_to IS NULL THEN RETURN; END IF;
  SELECT id INTO v_creator FROM public.users WHERE role='admin' AND is_active ORDER BY created_at LIMIT 1;
  v_client := btrim(COALESCE(NULLIF(btrim(q.client_company),''), q.client_name, 'Client'));
  v_label  := left(v_client, 80) || ' (' || COALESCE(q.quote_number, 'quote') || ')';
  SELECT id INTO v_proj FROM public.work_projects WHERE lower(btrim(name)) = lower(v_client);
  IF v_proj IS NULL THEN
    INSERT INTO public.work_projects (name, kind, created_by) VALUES (left(v_client,120), 'client', v_creator)
      ON CONFLICT DO NOTHING RETURNING id INTO v_proj;
    IF v_proj IS NULL THEN SELECT id INTO v_proj FROM public.work_projects WHERE lower(btrim(name)) = lower(v_client); END IF;
  END IF;
  INSERT INTO public.work_members (user_id, added_by) VALUES (v_to, v_creator) ON CONFLICT (user_id) DO NOTHING;

  -- 1. approve video: only at the moment of Won (clients already running are not asked again)
  IF p_on_won THEN
    v_task := NULL;
    INSERT INTO public.work_tasks (title, project_id, created_by, due_date, source_quote_id, source_kind)
    VALUES (left('Approve video from client - ' || v_label, 200), v_proj, v_creator, v_today, q.id, 'approve_video')
    ON CONFLICT DO NOTHING RETURNING id INTO v_task;
    IF v_task IS NOT NULL THEN
      INSERT INTO public.work_task_parts (task_id, assignee_id, due_date) VALUES (v_task, v_to, v_today);
      INSERT INTO public.work_task_log (task_id, user_id, event, detail) VALUES (v_task, v_creator, 'created', '{"rule":"campaign"}');
      PERFORM public.work_push(v_to, 'Approve video from client', left(v_label, 80), '/my-work', 'work-camp-' || v_task::text);
    END IF;
  END IF;

  -- Phase 951: once "Approve video" is finished, the start-date photos + report task follows. A missing one is made only
  -- when the campaign has not started yet or the video was approved from 24 Dec 2026 on (old campaigns get none).
  -- An existing one keeps following the start date. No start date yet = no due date.
  IF EXISTS (SELECT 1 FROM public.work_tasks WHERE source_quote_id = q.id AND source_kind = 'start_report') THEN
    PERFORM public.work__govt_task(q.id, 'start_report', 'Share start-date campaign photos and report - ' || v_label,
      q.campaign_start_date, v_to, v_creator, v_proj);
  ELSIF EXISTS (SELECT 1 FROM public.work_tasks WHERE source_quote_id = q.id AND source_kind = 'approve_video' AND status = 'finished')
    AND (q.campaign_start_date >= v_today
         OR EXISTS (SELECT 1 FROM public.work_tasks WHERE source_quote_id = q.id AND source_kind = 'approve_video' AND finished_at >= TIMESTAMPTZ '2026-12-24 00:00+05:30')) THEN
    PERFORM public.work__govt_task(q.id, 'start_report', 'Share start-date campaign photos and report - ' || v_label,
      CASE WHEN q.campaign_start_date IS NULL THEN NULL ELSE GREATEST(q.campaign_start_date, v_today) END, v_to, v_creator, v_proj);
  END IF;

  -- 3. end-date report
  IF q.campaign_end_date IS NOT NULL THEN
    v_task := NULL;
    INSERT INTO public.work_tasks (title, project_id, created_by, due_date, source_quote_id, source_kind)
    VALUES (left('End-date report and remove campaign - ' || v_label, 200), v_proj, v_creator, q.campaign_end_date, q.id, 'end_report')
    ON CONFLICT DO NOTHING RETURNING id INTO v_task;
    IF v_task IS NOT NULL THEN
      INSERT INTO public.work_task_parts (task_id, assignee_id, due_date) VALUES (v_task, v_to, q.campaign_end_date);
      INSERT INTO public.work_task_log (task_id, user_id, event, detail) VALUES (v_task, v_creator, 'created', '{"rule":"campaign"}');
    ELSE
      -- dates moved: shift the still-open end report (never one that is already finished)
      UPDATE public.work_task_parts p SET due_date = q.campaign_end_date
        FROM public.work_tasks t WHERE t.id = p.task_id AND t.source_quote_id = q.id AND t.source_kind = 'end_report' AND p.status <> 'finished';
      UPDATE public.work_tasks SET due_date = q.campaign_end_date
       WHERE source_quote_id = q.id AND source_kind = 'end_report' AND status <> 'finished';
    END IF;
  END IF;

  -- 2. weekly log report (Monday) from the campaign start to its end
  IF q.campaign_end_date IS NOT NULL AND q.campaign_end_date >= v_today THEN
    v_start := GREATEST(COALESCE(q.campaign_start_date, v_today), v_today);
    INSERT INTO public.work_templates (title, project_id, assignee_id, repeat_kind, weekday, start_date, end_date, created_by, source_quote_id)
    VALUES (left('Share log report - ' || v_label, 120), v_proj, v_to, 'weekly', 1, v_start, q.campaign_end_date, v_creator, q.id)
    ON CONFLICT (source_quote_id) WHERE source_quote_id IS NOT NULL
    DO UPDATE SET start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date, is_active = true;
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;   -- a task problem must never block a quote save
END;
$function$;

-- the next task in the chain: fires once when a design / approve-video task becomes finished
CREATE OR REPLACE FUNCTION public.tg_work_next_campaign_task()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r record;
BEGIN
  PERFORM public.work_make_govt_tasks(NEW.source_quote_id, false);
  PERFORM public.work_make_campaign_tasks(NEW.source_quote_id, false);
  FOR r IN SELECT p.assignee_id, t.id, t.title FROM public.work_tasks t JOIN public.work_task_parts p ON p.task_id = t.id
            WHERE t.source_quote_id = NEW.source_quote_id AND t.source_kind = 'start_report' AND t.created_at = now() LOOP
    PERFORM public.work_push(r.assignee_id, 'New task', left(r.title, 80), '/my-work', 'work-camp-' || r.id::text);
  END LOOP;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'tg_work_next_campaign_task failed for task %: %', NEW.id, SQLERRM;   -- never block finishing a task
  RETURN NULL;
END $function$;

DROP TRIGGER IF EXISTS trg_work_next_campaign_task ON public.work_tasks;
CREATE TRIGGER trg_work_next_campaign_task AFTER UPDATE OF status ON public.work_tasks
  FOR EACH ROW WHEN (NEW.status = 'finished' AND OLD.status IS DISTINCT FROM 'finished'
                     AND NEW.source_kind IN ('design', 'approve_video') AND NEW.source_quote_id IS NOT NULL)
  EXECUTE FUNCTION public.tg_work_next_campaign_task();
REVOKE EXECUTE ON FUNCTION public.tg_work_next_campaign_task() FROM PUBLIC, anon, authenticated;

-- one time: campaigns not started yet whose video / design is already approved get their photos + report task now
SELECT public.work_make_campaign_tasks(q.id, false) FROM public.quotes q
 WHERE q.status = 'won' AND q.segment = 'PRIVATE' AND q.media_type = 'LED_OTHER' AND q.campaign_start_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date;
SELECT public.work_make_govt_tasks(q.id, false) FROM public.quotes q
 WHERE q.status = 'won' AND q.segment = 'GOVERNMENT' AND q.media_type = 'GSRTC_LED' AND q.campaign_start_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date;

COMMIT;
NOTIFY pgrst, 'reload schema';
-- VERIFY: all true
SELECT
  (SELECT tgenabled = 'O' FROM pg_trigger WHERE tgname = 'trg_work_next_campaign_task') AS trigger_on,
  pg_get_functiondef('public.work_make_govt_tasks'::regproc) LIKE '%Phase 951%' AS govt_rule,
  pg_get_functiondef('public.work_make_campaign_tasks'::regproc) LIKE '%Phase 951%' AS private_rule;
