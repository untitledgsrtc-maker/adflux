-- Phase 755 - won-quote task rule: three fixes (owner, 1 Dec 2026, after the audit in
-- research_notes/Won quote task flow audit/).
--  1. Deleting a won quote now removes its UNFINISHED rule tasks and stops its repeating
--     tasks (finished tasks stay as history). Before, the tasks lived on and the
--     replacement quote made a second set: two open "Prepare invoice" for one campaign.
--     There is no "cancelled" status in the Work module, and a task marked finished would
--     count in on-time scores, so an unfinished task of a deleted quote is removed.
--  2. Government tasks are assigned by job from the start: invoice + hard copy to accounts,
--     GSRTC start / end / play reports to the report person, the rest to the campaign
--     person. (They were all created for one person, who handed these on by hand every time.)
--  3. No more silent gaps:
--     - "Report making" is due the day after the campaign ends (it had no date, so it could never be late)
--     - a quote marked Won close to or after its start date still gets vendor follow-ups, for 3 days
--     - a quote marked Won after its campaign ended still gets invoice + hard copy (due tomorrow / the day after)
--     - a GSRTC quote marked Won after its start date still gets the start-date report (due today)
--     - if the campaign person is missing or inactive the admin is told, instead of nothing happening
-- Private LED rule and the private tax-invoice rule are unchanged; fix 1 covers their tasks too.
-- Tests: db/tests/won_task_rule.test.sql. Idempotent.

-- who does which job (change with: UPDATE work_rule_settings SET user_id = <id> WHERE key = '<key>')
INSERT INTO public.work_rule_settings (key, user_id)
SELECT 'govt_invoice_assignee', s.user_id FROM public.work_rule_settings s WHERE s.key = 'private_invoice_assignee'
ON CONFLICT (key) DO NOTHING;
INSERT INTO public.work_rule_settings (key, user_id)
SELECT 'govt_gsrtc_report_assignee', s.user_id FROM public.work_rule_settings s WHERE s.key = 'campaign_tasks_assignee'
ON CONFLICT (key) DO NOTHING;

-- ---------- fix 1: a deleted quote takes its unfinished tasks with it ----------
CREATE OR REPLACE FUNCTION public.work_close_quote_tasks(p_quote uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE n int;
BEGIN
  UPDATE public.work_templates SET is_active = false
   WHERE (govt_quote_id = p_quote OR source_quote_id = p_quote) AND is_active;
  DELETE FROM public.work_tasks WHERE source_quote_id = p_quote AND status <> 'finished';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $function$;

CREATE OR REPLACE FUNCTION public.tg_quote_delete_close_tasks()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  BEGIN
    PERFORM public.work_close_quote_tasks(OLD.id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'work_close_quote_tasks failed for quote %: %', OLD.id, SQLERRM;   -- never block the delete
  END;
  RETURN OLD;
END $function$;
DROP TRIGGER IF EXISTS trg_quote_delete_close_tasks ON public.quotes;
CREATE TRIGGER trg_quote_delete_close_tasks BEFORE DELETE ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.tg_quote_delete_close_tasks();

-- ---------- fixes 2 + 3: the government rule ----------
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
    -- report making: due the day after the campaign ends (made at Won; follows the dates afterwards)
    IF p_on_won OR EXISTS (SELECT 1 FROM public.work_tasks WHERE source_quote_id = q.id AND source_kind = 'report') THEN
      PERFORM public.work__govt_task(q.id, 'report', 'Report making - ' || v_label,
        CASE WHEN q.campaign_end_date IS NULL THEN NULL
             WHEN p_on_won THEN GREATEST(q.campaign_end_date + 1, v_today + 1)
             ELSE q.campaign_end_date + 1 END, v_to, v_creator, v_proj);
    END IF;
    -- vendor follow-up, 3 times a day, until the campaign start date. A quote marked Won close
    -- to or after its start still gets 3 days of them (it used to get none).
    v_end := CASE WHEN p_on_won THEN GREATEST(COALESCE(q.campaign_start_date, v_today), v_today + 3)
                  WHEN q.campaign_start_date >= v_today THEN q.campaign_start_date END;
    IF v_end IS NOT NULL THEN   -- (running campaigns edited later: their follow-ups are left as they are)
      v_start := GREATEST(v_today, COALESCE(q.won_at::date, v_today));
      PERFORM public.work__govt_tpl(q.id, 'vendor_1', 'Vendor work follow-up (11 AM) - ' || v_label, 'daily', NULL, TIME '11:00', v_start, v_end, v_to, v_creator, v_proj);
      PERFORM public.work__govt_tpl(q.id, 'vendor_2', 'Vendor work follow-up (3 PM) - '  || v_label, 'daily', NULL, TIME '15:00', v_start, v_end, v_to, v_creator, v_proj);
      PERFORM public.work__govt_tpl(q.id, 'vendor_3', 'Vendor work follow-up (6 PM) - '  || v_label, 'daily', NULL, TIME '18:00', v_start, v_end, v_to, v_creator, v_proj);
    END IF;
  ELSE
    IF q.campaign_start_date IS NOT NULL THEN
      PERFORM public.work__govt_task(q.id, 'start_report', 'Start-date report: send by email and WhatsApp - ' || v_label,
        CASE WHEN p_on_won THEN GREATEST(q.campaign_start_date, v_today) ELSE q.campaign_start_date END, v_rep, v_creator, v_proj);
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

REVOKE ALL ON FUNCTION public.work_close_quote_tasks(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tg_quote_delete_close_tasks() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';

-- VERIFY
SELECT (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_quote_delete_close_tasks')::int AS delete_trigger_expect_1,
       (SELECT count(*) FROM public.work_rule_settings WHERE key IN ('govt_invoice_assignee', 'govt_gsrtc_report_assignee'))::int AS job_settings_expect_2,
       has_function_privilege('authenticated', 'public.work_close_quote_tasks(uuid)', 'EXECUTE')::int AS client_can_call_expect_0;
