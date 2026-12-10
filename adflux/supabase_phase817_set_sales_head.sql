-- ============================================================================
-- supabase_phase817_set_sales_head.sql  (10-12-2026, owner: "make all rules for
-- sales head so a future head needs no setup time")
-- ============================================================================
-- One action to make / remove a Sales Head. Sales Head = users.team_role
-- 'sales_manager'; everything else already follows that one value:
--   menu + landing        V2AppShell MANAGER_NAV, RootRedirect
--   score                 compute_daily_score: team average of his reports (from 1 Nov 2026)
--   pay                   compute_monthly_salary: + incentive_override_pct x team revenue (if set)
--   sees his team         is_team_head_of + RLS, team dashboards, head checklist
--   new hires             users_auto_team_head: new Private sales/telecaller -> the one active head
-- set_sales_head(user, true):  team_role sales_manager, designation 'Sales Head', and every
--   active non-Government sales/telecaller who reports to nobody or to an admin moves under him.
-- set_sales_head(user, false): team_role sales, designation 'Sr. Sales Executive' (only if it
--   was 'Sales Head'), his reports move to the first active admin.
-- Score switch applies to future days only (stored days are not recomputed), as Phase 816.
-- Who: admin, co_owner, hr (hr cannot touch an admin/co_owner row), like set_user_ta_da.
-- Returns how many people moved.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.set_sales_head(p_user_id uuid, p_on boolean)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_role text; t record; v_admin uuid; v_moved int := 0;
BEGIN
  v_role := public.get_my_role();
  IF v_role IS NULL OR v_role NOT IN ('admin', 'co_owner', 'hr') THEN
    RAISE EXCEPTION 'Only HR or admin can change the Sales Head' USING ERRCODE = '42501';
  END IF;
  SELECT id, role, team_role, segment_access, is_active INTO t FROM public.users WHERE id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Person not found' USING ERRCODE = 'P0002'; END IF;
  IF t.role <> 'sales' THEN
    RAISE EXCEPTION 'Only a sales person can be Sales Head' USING ERRCODE = '22023';
  END IF;
  IF p_on IS TRUE AND t.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'This person is not active' USING ERRCODE = '22023';
  END IF;

  IF p_on IS TRUE THEN
    IF t.team_role = 'sales_manager' THEN RETURN 0; END IF;
    UPDATE public.users SET team_role = 'sales_manager', designation = 'Sales Head' WHERE id = p_user_id;
    UPDATE public.users u SET manager_id = p_user_id
     WHERE u.id <> p_user_id
       AND u.is_active = true
       AND u.role IN ('sales', 'telecaller')
       AND COALESCE(u.team_role, '') <> 'sales_manager'
       AND COALESCE(u.segment_access, 'PRIVATE') <> 'GOVERNMENT'   -- Private + both-segment staff (Kirti, Rima); Govt team stays out
       AND (u.manager_id IS NULL
            OR u.manager_id IN (SELECT a.id FROM public.users a WHERE a.role = 'admin'));
    GET DIAGNOSTICS v_moved = ROW_COUNT;
  ELSE
    IF COALESCE(t.team_role, '') <> 'sales_manager' THEN RETURN 0; END IF;
    SELECT id INTO v_admin FROM public.users WHERE role = 'admin' AND is_active ORDER BY created_at LIMIT 1;
    UPDATE public.users SET manager_id = v_admin WHERE manager_id = p_user_id;
    GET DIAGNOSTICS v_moved = ROW_COUNT;
    UPDATE public.users
       SET team_role = 'sales',
           designation = CASE WHEN designation = 'Sales Head' THEN 'Sr. Sales Executive' ELSE designation END
     WHERE id = p_user_id;
  END IF;
  RETURN v_moved;
END $function$;

REVOKE EXECUTE ON FUNCTION public.set_sales_head(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_sales_head(uuid, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- VERIFY:
-- SELECT proname, prosecdef FROM pg_proc WHERE proname = 'set_sales_head';   -- 1 row, t
-- SELECT has_function_privilege('anon', 'public.set_sales_head(uuid,boolean)', 'execute');  -- f
