-- ============================================================================
-- Phase 799 (owner 2026-12-07) - sales head score + team sales target
-- ============================================================================
-- 1. head_checklist insert/delete re-scores the head for that day
--    (his score = 50% team + 50% checklist, see db/functions/compute_daily_score.sql).
-- 2. team_sales_target(month): each person's target = monthly salary x their
--    incentive multiplier; achieved = the incentive sales figure
--    (monthly_sales_data new + renewal). Admin sees every sales head's
--    team; a sales head sees his own team. Nobody else.
-- 3. 8:05 PM push to admins: team target progress (Mon-Sat).
-- Run AFTER db/functions/compute_daily_score.sql. Idempotent.
-- ============================================================================

-- 1 ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.head_checklist_rescore()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  BEGIN
    PERFORM public.compute_daily_score(COALESCE(NEW.user_id, OLD.user_id), COALESCE(NEW.day, OLD.day));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Phase 799 head rescore failed: %', SQLERRM;   -- never block the tick
  END;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_head_checklist_rescore ON public.head_checklist;
CREATE TRIGGER trg_head_checklist_rescore
  AFTER INSERT OR DELETE ON public.head_checklist
  FOR EACH ROW EXECUTE FUNCTION public.head_checklist_rescore();

-- 2 ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.team_sales_target(p_month text DEFAULT NULL)
RETURNS TABLE (user_id uuid, name text, role text, is_head boolean, head_id uuid,
               target numeric, achieved numeric, days_total int, days_left int)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_month text := COALESCE(p_month, to_char(v_today, 'YYYY-MM'));
  v_first date := (v_month || '-01')::date;
  v_role  text := public.get_my_role();
  v_total int;
  v_left  int;
BEGIN
  -- admin only (not co_owner: the co_owner is government-scoped, section 42); heads see their own team
  IF v_role IS DISTINCT FROM 'admin'
     AND NOT EXISTS (SELECT 1 FROM users WHERE id = auth.uid() AND team_role = 'sales_manager') THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  SELECT count(*) FILTER (WHERE NOT public.is_off_day(d::date)),
         count(*) FILTER (WHERE NOT public.is_off_day(d::date) AND d::date >= v_today)
    INTO v_total, v_left
    FROM generate_series(v_first, (v_first + interval '1 month' - interval '1 day')::date, interval '1 day') d;

  RETURN QUERY
  WITH heads AS (
    SELECT h.id FROM users h
     WHERE h.is_active AND h.team_role = 'sales_manager'
       AND (v_role = 'admin' OR h.id = auth.uid())
  ), members AS (
    SELECT h.id AS uid, true AS head, h.id AS hid FROM heads h
    UNION ALL
    SELECT u.id, false, u.manager_id FROM users u JOIN heads h ON u.manager_id = h.id WHERE u.is_active
  )
  SELECT u.id, u.name, u.role, m.head, m.hid,
         COALESCE(p.monthly_salary, 0) * COALESCE(p.sales_multiplier, s.default_multiplier, 5),
         COALESCE(md.new_client_revenue, 0) + COALESCE(md.renewal_revenue, 0),
         v_total, v_left
    FROM members m
    JOIN users u ON u.id = m.uid
    LEFT JOIN staff_incentive_profiles p ON p.user_id = u.id
    LEFT JOIN LATERAL (SELECT default_multiplier FROM incentive_settings LIMIT 1) s ON true
    LEFT JOIN monthly_sales_data md ON md.staff_id = u.id AND md.month_year = v_month
   ORDER BY m.hid, m.head DESC, u.name;
END $$;

REVOKE ALL ON FUNCTION public.team_sales_target(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.team_sales_target(text) TO authenticated;

-- 3 ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.push_team_target_owner()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_t numeric; v_a numeric; v_left int; v_body text; r record; v_n int := 0;
BEGIN
  BEGIN
    IF NOT public.is_push_allowed_now() OR public.is_off_day(v_today) THEN RETURN 0; END IF;
    -- same numbers as team_sales_target, computed without the caller check (cron has no user)
    SELECT sum(COALESCE(p.monthly_salary, 0) * COALESCE(p.sales_multiplier, (SELECT default_multiplier FROM incentive_settings LIMIT 1), 5)),
           sum(COALESCE(md.new_client_revenue, 0) + COALESCE(md.renewal_revenue, 0))
      INTO v_t, v_a
      FROM users u
      LEFT JOIN staff_incentive_profiles p ON p.user_id = u.id
      LEFT JOIN monthly_sales_data md ON md.staff_id = u.id AND md.month_year = to_char(v_today, 'YYYY-MM')
     WHERE u.is_active
       AND (u.team_role = 'sales_manager'
            OR u.manager_id IN (SELECT id FROM users WHERE is_active AND team_role = 'sales_manager'));
    IF COALESCE(v_t, 0) = 0 THEN RETURN 0; END IF;
    SELECT count(*) INTO v_left FROM generate_series(v_today,
           (date_trunc('month', v_today) + interval '1 month' - interval '1 day')::date, interval '1 day') d
     WHERE NOT public.is_off_day(d::date);
    v_body := 'Rs ' || to_char(v_a, 'FM99,99,99,999') || ' of Rs ' || to_char(v_t, 'FM99,99,99,999')
              || ' (' || round(v_a * 100 / v_t) || '%)'
              || CASE WHEN v_a < v_t AND v_left > 0
                      THEN ' · need Rs ' || to_char(ceil((v_t - v_a) / v_left), 'FM99,99,99,999') || '/day · ' || v_left || ' working days left'
                      ELSE '' END;
    FOR r IN SELECT id FROM users WHERE is_active AND role = 'admin' LOOP
      IF NOT EXISTS (SELECT 1 FROM push_log WHERE user_id = r.id AND tag = 'team-target-' || v_today) THEN
        PERFORM public.enqueue_push(r.id, 'Sales team target · this month', v_body, '/dashboard', 'team-target-' || v_today);
        v_n := v_n + 1;
      END IF;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'push_team_target_owner failed: %', SQLERRM;
  END;
  RETURN v_n;
END $$;

REVOKE ALL ON FUNCTION public.push_team_target_owner() FROM public, anon, authenticated;

SELECT cron.unschedule('team-target-owner') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'team-target-owner');
SELECT cron.schedule('team-target-owner', '35 14 * * 1-6', $$SELECT public.push_team_target_owner();$$);   -- 8:05 PM IST

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect trigger_present=1, rpc_present=1, cron_present=1
-- SELECT
--   (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_head_checklist_rescore') AS trigger_present,
--   (SELECT count(*) FROM pg_proc WHERE proname = 'team_sales_target') AS rpc_present,
--   (SELECT count(*) FROM cron.job WHERE jobname = 'team-target-owner') AS cron_present;
