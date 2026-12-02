-- Phase 755 + 765: won-quote task rule. Uses two real won government quotes inside a
-- transaction that is rolled back, so nothing real changes.
-- Run: bash scripts/run-sql-test.sh db/tests/won_task_rule.test.sql
BEGIN;
DO $$
DECLARE qa uuid; qg uuid; diya uuid; safika uuid; dix uuid; today date := (now() AT TIME ZONE 'Asia/Kolkata')::date; n int; d date; w uuid;
BEGIN
  SELECT id INTO qa FROM public.quotes WHERE quote_number = 'UA/AUTO/2026-27/0277';    -- Auto Hood, campaign already started
  SELECT id INTO qg FROM public.quotes WHERE quote_number = 'UA/GSRTC/2026-27/0185';   -- GSRTC, campaign already ended
  SELECT user_id INTO dix    FROM public.work_rule_settings WHERE key = 'govt_tasks_assignee';
  SELECT user_id INTO diya   FROM public.work_rule_settings WHERE key = 'govt_invoice_assignee';
  SELECT user_id INTO safika FROM public.work_rule_settings WHERE key = 'govt_gsrtc_report_assignee';
  IF (SELECT campaign_end_date FROM public.quotes WHERE id = qa) < today THEN RAISE NOTICE 'fixture campaign ended - pick a running Auto Hood quote'; END IF;
  IF qa IS NULL OR qg IS NULL OR dix IS NULL OR diya IS NULL OR safika IS NULL THEN RAISE EXCEPTION 'fixtures_missing'; END IF;

  -- start clean for both quotes, then let the rule run as if they were won just now
  DELETE FROM public.work_tasks WHERE source_quote_id IN (qa, qg);
  DELETE FROM public.work_templates WHERE govt_quote_id IN (qa, qg);
  PERFORM public.work_make_govt_tasks(qa, true);
  PERFORM public.work_make_govt_tasks(qg, true);

  -- Phase 765: vendor follow-ups and daily report making run until the campaign END date
  SELECT count(*), min(end_date) INTO n, d FROM public.work_templates WHERE govt_quote_id = qa AND govt_kind LIKE 'vendor_%' AND is_active;
  IF n <> 3 OR d IS DISTINCT FROM (SELECT campaign_end_date FROM public.quotes WHERE id = qa) THEN RAISE EXCEPTION 'followups_till_end: % ending %', n, d; END IF;
  SELECT count(*), min(end_date) INTO n, d FROM public.work_templates WHERE govt_quote_id = qa AND govt_kind = 'report_daily' AND is_active AND repeat_kind = 'daily';
  IF n <> 1 OR d IS DISTINCT FROM (SELECT campaign_end_date FROM public.quotes WHERE id = qa) THEN RAISE EXCEPTION 'report_daily_till_end: % ending %', n, d; END IF;
  IF EXISTS (SELECT 1 FROM public.work_tasks WHERE source_quote_id = qa AND source_kind = 'report') THEN RAISE EXCEPTION 'no_single_report_task'; END IF;

  -- invoice and hard copy go to accounts; the other Auto Hood steps stay with the campaign person
  IF (SELECT count(*) FROM public.work_tasks t JOIN public.work_task_parts p ON p.task_id = t.id
       WHERE t.source_quote_id = qa AND t.source_kind IN ('invoice', 'hardcopy') AND p.assignee_id = diya) <> 2 THEN RAISE EXCEPTION 'invoice_to_accounts'; END IF;
  IF (SELECT count(*) FROM public.work_tasks t JOIN public.work_task_parts p ON p.task_id = t.id
       WHERE t.source_quote_id = qa AND t.source_kind IN ('design', 'qty', 'vendor') AND p.assignee_id = dix) <> 3 THEN RAISE EXCEPTION 'steps_stay_with_campaign_person'; END IF;

  -- GSRTC won after the campaign ended: invoice and hard copy are still made (due from tomorrow), start report due today
  SELECT t.due_date INTO d FROM public.work_tasks t WHERE t.source_quote_id = qg AND t.source_kind = 'invoice';
  IF d IS DISTINCT FROM today + 1 THEN RAISE EXCEPTION 'invoice_after_campaign_end: %', d; END IF;
  SELECT t.due_date INTO d FROM public.work_tasks t WHERE t.source_quote_id = qg AND t.source_kind = 'hardcopy';
  IF d IS DISTINCT FROM today + 2 THEN RAISE EXCEPTION 'hardcopy_after_campaign_end: %', d; END IF;
  IF (SELECT count(*) FROM public.work_tasks t JOIN public.work_task_parts p ON p.task_id = t.id
       WHERE t.source_quote_id = qg AND t.source_kind = 'start_report' AND p.assignee_id = safika AND t.due_date = today) <> 1 THEN RAISE EXCEPTION 'gsrtc_start_report_to_report_person'; END IF;

  -- a later date edit (not the Won moment) must not push an ended campaign's dates forward again
  UPDATE public.work_tasks SET due_date = today + 9 WHERE source_quote_id = qg AND source_kind = 'invoice';
  PERFORM public.work_make_govt_tasks(qg, false);
  IF (SELECT due_date FROM public.work_tasks WHERE source_quote_id = qg AND source_kind = 'invoice') IS DISTINCT FROM (SELECT campaign_end_date + 1 FROM public.quotes WHERE id = qg)
    THEN RAISE EXCEPTION 'date_edit_keeps_real_dates'; END IF;

  -- deleting the quote: unfinished tasks go, finished ones stay, repeating tasks stop
  UPDATE public.work_tasks SET status = 'finished', finished_at = now() WHERE source_quote_id = qa AND source_kind = 'design' RETURNING id INTO w;
  UPDATE public.work_task_parts SET status = 'finished' WHERE task_id = w;
  PERFORM public.work_close_quote_tasks(qa);
  IF EXISTS (SELECT 1 FROM public.work_tasks WHERE source_quote_id = qa AND status <> 'finished') THEN RAISE EXCEPTION 'unfinished_tasks_removed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.work_tasks WHERE id = w) THEN RAISE EXCEPTION 'finished_task_kept'; END IF;
  IF EXISTS (SELECT 1 FROM public.work_templates WHERE govt_quote_id = qa AND is_active) THEN RAISE EXCEPTION 'repeating_tasks_stopped'; END IF;
END $$;
ROLLBACK;
SELECT 'won_task_rule tests passed' AS result;
