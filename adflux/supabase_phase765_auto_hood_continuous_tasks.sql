-- Phase 765 - Auto Hood vendor follow-ups and report making run every working day for the
-- whole campaign (owner, 2 Dec 2026: "vendor follow-ups and report making are a continuous
-- process"; report making as one task per day). Before: follow-ups stopped at the campaign
-- START date (a quote won on its start day got none, e.g. UA/AUTO/2026-27/0287), and report
-- making was one task that could be closed on day 1.
-- Same function as Phase 755 otherwise (job-wise assignees, late-won invoice, admin alert).
-- Running Auto Hood campaigns are brought onto the new rule at the end of this file; their
-- earlier single "Report making" task is left as it is. Tests: db/tests/won_task_rule.test.sql.
-- Idempotent.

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

-- running Auto Hood campaigns: extend follow-ups to the end date and start daily report making
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT id FROM public.quotes WHERE status = 'won' AND segment = 'GOVERNMENT' AND media_type = 'AUTO_HOOD'
             AND campaign_end_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date LOOP
    PERFORM public.work_make_govt_tasks(r.id, false);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

-- VERIFY: every running Auto Hood campaign has 3 follow-ups + daily report making, all ending on its end date
SELECT q.quote_number,
       count(*) FILTER (WHERE t.govt_kind LIKE 'vendor_%' AND t.is_active AND t.end_date = q.campaign_end_date) AS followups_expect_3,
       count(*) FILTER (WHERE t.govt_kind = 'report_daily' AND t.is_active AND t.end_date = q.campaign_end_date) AS report_daily_expect_1
  FROM public.quotes q LEFT JOIN public.work_templates t ON t.govt_quote_id = q.id
 WHERE q.status = 'won' AND q.segment = 'GOVERNMENT' AND q.media_type = 'AUTO_HOOD'
   AND q.campaign_end_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date
 GROUP BY q.quote_number ORDER BY 1;
