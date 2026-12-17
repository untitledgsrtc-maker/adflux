-- Phase 922 (17-12-2026): Team Evening shows each person's actions for the picked day.
-- coach_team_view returned only next-day actions, which are made at 6:45 pm, so from morning to 6:45 pm
-- every card said "No actions" while each person had 3 actions for today. Adds one key, today_actions.
-- Everything else is the live function byte-for-byte (captured 17-12-2026). Read-only function, no data change.
CREATE OR REPLACE FUNCTION public.coach_team_view(p_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_admin boolean := COALESCE(public.get_my_role() IN ('admin', 'hr'), false);   -- Phase 686: HR sees the page like the admin
        v_mgr   boolean := COALESCE(public.is_sales_manager(), false);
        v_next  date := public.coach_next_workday(p_date);
        v_month date := date_trunc('month', p_date)::date;
BEGIN
  IF auth.uid() IS NULL OR NOT (v_admin OR v_mgr) THEN
    RAISE EXCEPTION 'admin or sales manager only' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(r ORDER BY r.done_rate_14d NULLS FIRST, r.name)
      FROM (
        SELECT u.id, u.name, u.role,
               CASE WHEN u.role IN ('sales','telecaller') THEN 'day'
                    WHEN u.role IN ('operation_executive','operation_head') THEN 'uptime' ELSE 'ontime' END AS score_kind,
               CASE WHEN u.role IN ('sales','telecaller','operation_executive','operation_head') THEN
                      (SELECT round(dp.score_pct) FROM public.daily_performance dp WHERE dp.user_id = u.id AND dp.work_date = p_date)
                    ELSE
                      (SELECT round(100.0 * s.on_time / NULLIF(s.counted, 0)) FROM public.work_ontime_stats(u.id, v_month) s)
               END AS score_today,
               (SELECT count(*) FILTER (WHERE c.done) FROM public.coach_actions c WHERE c.user_id = u.id AND c.for_date = p_date) AS done_today,
               (SELECT count(*) FROM public.coach_actions c WHERE c.user_id = u.id AND c.for_date = p_date) AS actions_today,
               (SELECT round(100.0 * count(*) FILTER (WHERE c.done) / NULLIF(count(*) FILTER (WHERE c.checked_at IS NOT NULL), 0))
                  FROM public.coach_actions c WHERE c.user_id = u.id AND c.for_date > p_date - 14 AND c.for_date <= p_date) AS done_rate_14d,
               (SELECT jsonb_agg(jsonb_build_object('kind', c.kind, 'detail', c.detail, 'lead_id', c.lead_id, 'quote_id', c.quote_id, 'part_id', c.part_id, 'ticket_id', c.ticket_id, 'depot_id', c.depot_id) ORDER BY c.rank)
                  FROM public.coach_actions c WHERE c.user_id = u.id AND c.for_date = v_next) AS next_actions,
               -- Phase 922: today's actions (made last evening), so the page is not empty during the day
               (SELECT jsonb_agg(jsonb_build_object('kind', c.kind, 'detail', c.detail, 'lead_id', c.lead_id, 'quote_id', c.quote_id, 'part_id', c.part_id, 'ticket_id', c.ticket_id, 'depot_id', c.depot_id, 'done', c.done, 'checked', c.checked_at IS NOT NULL) ORDER BY c.rank)
                  FROM public.coach_actions c WHERE c.user_id = u.id AND c.for_date = p_date) AS today_actions
          FROM public.users u
         WHERE u.is_active
           AND ((v_admin AND u.role IN ('sales','telecaller','staff','hr','accounts','office_admin','operation_executive','operation_head'))
             OR (NOT v_admin AND u.role IN ('sales','telecaller') AND u.manager_id = auth.uid()))
      ) r), '[]'::jsonb);
END $function$;

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect has_today_actions = true
SELECT position('today_actions' in pg_get_functiondef('public.coach_team_view(date)'::regprocedure)) > 0 AS has_today_actions;
