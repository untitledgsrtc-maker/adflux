-- Phase 963.76 (owner 27 Dec 2026, "Yes, fix all 5"): three AI-tip numbers now match what people see.
--   quotes_sent       drafts left out
--   overdue_followups Lost and parked (Nurture) leads left out, same rule as the person's own list
--   avg_uptime_pct_7d the real % of screens on (it was the pay score)
-- Full copy of the live coach_tip_facts (577 + 692) with only those three lines changed. No score or pay change.

CREATE OR REPLACE FUNCTION public.coach_tip_facts(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_role  text;
  v_from  timestamptz := now() - interval '28 days';
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_done  numeric;
  f       jsonb;
BEGIN
  SELECT role INTO v_role FROM public.users WHERE id = p_user AND is_active;
  IF v_role IS NULL THEN RETURN NULL; END IF;

  SELECT round(100.0 * count(*) FILTER (WHERE done) / NULLIF(count(*) FILTER (WHERE checked_at IS NOT NULL), 0))
    INTO v_done FROM public.coach_actions WHERE user_id = p_user AND for_date > v_today - 14;

  IF v_role IN ('sales','telecaller') THEN
    SELECT jsonb_build_object(
      'days_worked',          (SELECT count(*) FROM public.work_sessions w WHERE w.user_id = p_user AND w.check_in_at >= v_from),
      'avg_checkin',          (SELECT to_char(avg((w.check_in_at AT TIME ZONE 'Asia/Kolkata')::time), 'HH24:MI') FROM public.work_sessions w WHERE w.user_id = p_user AND w.check_in_at >= v_from),
      'real_calls',           (SELECT count(*) FROM public.call_logs c WHERE c.user_id = p_user AND COALESCE(c.call_at, c.created_at) >= v_from AND c.duration_seconds >= 10 AND COALESCE(c.direction,'') <> 'missed'),
      'all_call_logs',        (SELECT count(*) FROM public.call_logs c WHERE c.user_id = p_user AND COALESCE(c.call_at, c.created_at) >= v_from),
      'done_meetings',        (SELECT count(DISTINCT (a.created_at AT TIME ZONE 'Asia/Kolkata')::date::text || COALESCE(a.lead_id::text, a.id::text))
                                 FROM public.lead_activities a WHERE a.created_by = p_user AND a.activity_type IN ('meeting','site_visit') AND a.created_at >= v_from
                                  AND COALESCE(a.notes,'') NOT LIKE 'Meeting scheduled%' AND COALESCE(a.notes,'') NOT LIKE 'I''m here · auto-check-in%'),
      'quotes_sent',          (SELECT count(*) FROM public.quotes q WHERE q.created_by = p_user AND q.created_at >= v_from AND q.status <> 'draft'),
      'quotes_won',           (SELECT count(*) FROM public.quotes q WHERE q.created_by = p_user AND q.status = 'won' AND q.updated_at >= v_from),
      'open_quotes_silent_5d',(SELECT count(*) FROM public.quotes q WHERE q.created_by = p_user AND q.status IN ('sent','negotiating')
                                  AND q.created_at >= now() - interval '90 days'
                                  AND NOT EXISTS (SELECT 1 FROM public.lead_activities a WHERE a.lead_id = q.lead_id AND a.created_by = p_user AND a.created_at > now() - interval '5 days')),
      'overdue_followups',    (SELECT count(*) FROM public.follow_ups fu WHERE fu.assigned_to = p_user AND NOT fu.is_done AND fu.follow_up_date < v_today
                                  -- same rule as keepInFollowupQueue: what the person sees on their own list
                                  AND NOT EXISTS (SELECT 1 FROM public.leads l WHERE l.id = fu.lead_id
                                                   AND (l.stage = 'Lost' OR (l.stage = 'Nurture' AND fu.cadence_type IS DISTINCT FROM 'nurture')))),
      'avg_score_pct',        (SELECT round(avg(dp.score_pct)) FROM public.daily_performance dp WHERE dp.user_id = p_user AND dp.work_date > v_today - 28)
    ) INTO f;
  ELSIF v_role IN ('operation_executive','operation_head') THEN
    SELECT jsonb_build_object(
      'open_screen_faults',   (SELECT count(*) FROM public.ops_screen_faults x JOIN public.ops_depots d ON d.id = x.depot_id WHERE d.assigned_to = p_user AND x.status = 'open' AND x.kind IN ('offline','manual')),
      'cameras_off',          (SELECT count(*) FROM public.ops_screen_faults x JOIN public.ops_depots d ON d.id = x.depot_id WHERE d.assigned_to = p_user AND x.status = 'open' AND x.kind = 'camera'),
      'tickets_stuck_48h',    (SELECT count(*) FROM public.ops_tickets t WHERE t.assigned_to = p_user AND t.status = 'in_progress' AND t.opened_at < now() - interval '48 hours' AND t.updated_at < now() - interval '24 hours'),
      'faults_fixed_28d',     (SELECT count(*) FROM public.ops_screen_faults x WHERE x.fixed_by = p_user AND x.status = 'fixed' AND x.fixed_at >= v_from),
      'avg_uptime_pct_7d',    (SELECT round(avg(o.uptime_pct)) FROM public.ops_uptime_daily o WHERE o.user_id = p_user AND o.work_date > v_today - 7 AND o.screens_total > 0),
      'days_worked',          (SELECT count(*) FROM public.work_sessions w WHERE w.user_id = p_user AND w.check_in_at >= v_from)
    ) INTO f;
  ELSIF v_role IN ('staff','hr','accounts','office_admin') THEN
    SELECT jsonb_build_object(
      'tasks_finished_28d',   (SELECT count(*) FROM public.work_task_parts p WHERE p.assignee_id = p_user AND p.status = 'finished' AND p.finished_at >= v_from),
      'tasks_overdue_now',    (SELECT count(*) FROM public.work_task_parts p WHERE p.assignee_id = p_user AND p.status IN ('assigned','in_process') AND p.due_date < v_today
                                  AND (p.postponed_until IS NULL OR p.postponed_until <= v_today)),
      'tasks_stuck_3d',       (SELECT count(*) FROM public.work_task_parts p WHERE p.assignee_id = p_user AND p.status = 'in_process' AND p.started_at < now() - interval '3 days'),
      'work_score_month',     (SELECT jsonb_build_object(
                                   'score_out_of_100', s.score,
                                   'tasks_given_on_time_points_out_of_20', s.task_pts,
                                   'hours_points_out_of_50', s.hours_pts,
                                   'in_by_10_15_points_out_of_30', s.punct_pts,
                                   'tasks_given_by_others', s.given,
                                   'tasks_given_done_on_time', s.given_on_time,
                                   'hours_on_tasks', s.hours,
                                   'target_hours', s.work_days * 8,
                                   'days_in_by_10_15', s.on_time_days,
                                   'working_days', s.full_days)
                                 FROM public.work_office_score(p_user, date_trunc('month', v_today)::date, v_today - 1) s
                                WHERE v_today - 1 >= date_trunc('month', v_today)::date),
      'hours_tracked_7d',     (SELECT round(sum(EXTRACT(EPOCH FROM (COALESCE(e.ended_at, now()) - e.started_at)) - COALESCE(e.break_seconds, 0)) / 3600)
                                 FROM public.work_time_entries e WHERE e.user_id = p_user AND e.status = 'approved' AND e.started_at >= now() - interval '7 days')
    ) INTO f;
  ELSE
    RETURN NULL;
  END IF;

  RETURN f || jsonb_build_object('role', v_role, 'actions_done_pct_14d', v_done);
END $function$;

NOTIFY pgrst, 'reload schema';

-- VERIFY (all true):
-- SELECT d LIKE '%status <> ''draft''%' AS drafts_out, d LIKE '%IS DISTINCT FROM ''nurture''%' AS parked_out, d LIKE '%ops_uptime_daily%' AS real_uptime
--   FROM (SELECT pg_get_functiondef('public.coach_tip_facts(uuid)'::regprocedure) d) x;
