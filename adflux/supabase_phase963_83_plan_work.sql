-- Phase 963.83 - "Who will do this work?" after an Other Media quote is Won (owner, 31 Dec 2026).
-- Additive: one new function, owner's login only. Uses the same helpers as the Govt Auto quote.
-- No table, trigger, rule or existing task is changed. The invoice task is made by the old rule, as before.
BEGIN;

CREATE OR REPLACE FUNCTION public.work_give_plan(p_quote uuid, p_items jsonb)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  q public.quotes%ROWTYPE; r record; v_uid uuid := auth.uid(); v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_client text; v_label text; v_proj uuid; v_start date; v_name text; v_day int; v_first date; n int := 0;
BEGIN
  IF v_uid IS NULL OR public.get_my_role() IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'Only the owner can give this work.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO q FROM public.quotes WHERE id = p_quote FOR UPDATE;   -- a double tap waits here, then finds the work already given
  IF NOT FOUND OR q.status <> 'won' OR q.segment <> 'PRIVATE' OR q.media_type <> 'OTHER_MEDIA' THEN RAISE EXCEPTION 'Mark this quote Won first.'; END IF;
  IF q.campaign_start_date IS NULL OR q.campaign_end_date IS NULL THEN RAISE EXCEPTION 'Add the campaign dates first.'; END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) = 0 THEN RAISE EXCEPTION 'No work to give.'; END IF;
  IF EXISTS (SELECT 1 FROM public.work_tasks WHERE source_quote_id = q.id AND source_kind LIKE 'plan\_%')
     OR EXISTS (SELECT 1 FROM public.work_templates WHERE govt_quote_id = q.id AND govt_kind LIKE 'plan\_%') THEN
    RAISE EXCEPTION 'This work is already given.';
  END IF;

  v_client := btrim(COALESCE(NULLIF(btrim(q.client_company), ''), q.client_name, 'Client'));
  v_label  := left(v_client, 80) || ' (' || COALESCE(q.quote_number, 'quote') || ')';
  SELECT id INTO v_proj FROM public.work_projects WHERE lower(btrim(name)) = lower(v_client);
  IF v_proj IS NULL THEN
    INSERT INTO public.work_projects (name, kind, created_by) VALUES (left(v_client, 120), 'client', v_uid) ON CONFLICT DO NOTHING RETURNING id INTO v_proj;
    IF v_proj IS NULL THEN SELECT id INTO v_proj FROM public.work_projects WHERE lower(btrim(name)) = lower(v_client); END IF;
  END IF;
  v_start := GREATEST(v_today, q.campaign_start_date);

  FOR r IN SELECT x.k, x."to" AS who, x.due FROM jsonb_to_recordset(p_items) AS x(k text, "to" uuid, due date) LOOP
    IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = r.who AND is_active) THEN RAISE EXCEPTION 'Pick a person for every work.'; END IF;
    v_name := CASE r.k
      WHEN 'plan_design'  THEN 'Design approved'             WHEN 'plan_qty'     THEN 'Quantity approved'
      WHEN 'plan_vendor'  THEN 'Work given to vendor'        WHEN 'plan_video'   THEN 'Approve video from client'
      WHEN 'plan_start'   THEN 'Share start-date campaign photos and report'
      WHEN 'plan_end'     THEN 'End-date report and remove campaign'
      WHEN 'plan_digital' THEN 'Start the online work' END;
    IF v_name IS NOT NULL THEN
      IF r.due IS NULL OR r.due < v_today THEN RAISE EXCEPTION 'Due date must be today or later.'; END IF;
      PERFORM public.work__govt_task(q.id, r.k, v_name || ' - ' || v_label, r.due, r.who, v_uid, v_proj);
    ELSIF r.k = 'plan_follow' THEN
      PERFORM public.work__govt_tpl(q.id, 'plan_follow_1', 'Vendor work follow-up (11 AM) - ' || v_label, 'daily', NULL, TIME '11:00', v_today, q.campaign_end_date, r.who, v_uid, v_proj);
      PERFORM public.work__govt_tpl(q.id, 'plan_follow_2', 'Vendor work follow-up (3 PM) - '  || v_label, 'daily', NULL, TIME '15:00', v_today, q.campaign_end_date, r.who, v_uid, v_proj);
      PERFORM public.work__govt_tpl(q.id, 'plan_follow_3', 'Vendor work follow-up (6 PM) - '  || v_label, 'daily', NULL, TIME '18:00', v_today, q.campaign_end_date, r.who, v_uid, v_proj);
    ELSIF r.k = 'plan_report' THEN
      PERFORM public.work__govt_tpl(q.id, r.k, 'Report making - ' || v_label, 'daily', NULL, NULL, v_start, q.campaign_end_date, r.who, v_uid, v_proj);
    ELSIF r.k = 'plan_log' THEN
      PERFORM public.work__govt_tpl(q.id, r.k, 'Share log report - ' || v_label, 'weekly', 1, NULL, v_start, q.campaign_end_date, r.who, v_uid, v_proj);
    ELSIF r.k = 'plan_monthly' THEN
      -- on the campaign's last day of each month; starts on the first such day, or a 10 Jan start would get a report on 10 Jan
      v_day := LEAST(28, EXTRACT(day FROM q.campaign_end_date)::int);
      v_first := date_trunc('month', v_start)::date + v_day - 1;
      IF v_first <= v_start THEN v_first := (date_trunc('month', v_start) + interval '1 month')::date + v_day - 1; END IF;
      v_first := LEAST(v_first, q.campaign_end_date);
      PERFORM public.work__govt_tpl(q.id, r.k, 'Monthly online report - ' || v_label, 'monthly', NULL, NULL, v_first, q.campaign_end_date, r.who, v_uid, v_proj);
      UPDATE public.work_templates SET month_day = v_day WHERE govt_quote_id = q.id AND govt_kind = r.k;
    ELSE RAISE EXCEPTION 'Unknown work: %', r.k; END IF;
    INSERT INTO public.work_members (user_id, added_by) VALUES (r.who, v_uid) ON CONFLICT (user_id) DO NOTHING;
    n := n + 1;
  END LOOP;

  FOR r IN SELECT DISTINCT x."to" AS who FROM jsonb_to_recordset(p_items) AS x("to" uuid) LOOP
    PERFORM public.work_push(r.who, 'New work for you', left(v_label, 80), '/my-work', 'work-plan-' || q.id::text);
  END LOOP;
  RETURN n;
END $$;

REVOKE ALL ON FUNCTION public.work_give_plan(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.work_give_plan(uuid, jsonb) TO authenticated;
COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY: 1 row, secdef = true, anon = false, staff = true (the function itself refuses everyone but admin)
SELECT p.prosecdef AS secdef, has_function_privilege('anon', p.oid, 'execute') AS anon, has_function_privilege('authenticated', p.oid, 'execute') AS staff
  FROM pg_proc p WHERE p.proname = 'work_give_plan';
