-- Phase 732: the CURRENT check-in / check-out flow, exactly as the app writes it, run as
-- real signed-in users of each role (row-level rules, column permissions and every
-- trigger apply, as they do through the app). Proves the tracking rebuild did not
-- change it for people on the old app with no office site. Rolled back.
-- Run: bash scripts/run-sql-test.sh db/tests/current_flow_checkin.test.sql
BEGIN;
DO $$
DECLARE
  r record; d date := '2020-08-03'; n int; st text; ci timestamptz;
BEGIN
  FOR r IN
    SELECT DISTINCT ON (role) id, role, name FROM public.users
     WHERE is_active AND role IN ('sales', 'telecaller', 'operation_executive')
     ORDER BY role, created_at
  LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', r.id, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    -- morning plan creates the day's row (as the app does)
    INSERT INTO public.work_sessions (user_id, work_date, plan_submitted_at, planned_calls)
    VALUES (r.id, d, now(), 10);

    -- check-in: the exact columns WorkV2.doCheckIn writes, with a rough location
    UPDATE public.work_sessions
       SET check_in_at = now(), check_in_gps_lat = 22.5000, check_in_gps_lng = 72.9000,
           check_in_gps_accuracy_m = 800, check_in_late_reason = NULL
     WHERE user_id = r.id AND work_date = d;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN EXECUTE 'RESET ROLE'; RAISE EXCEPTION 'checkin_blocked for role %: % rows', r.role, n; END IF;

    -- check-in with NO location at all (GPS off) must also still work for people with no office site
    UPDATE public.work_sessions SET check_in_at = NULL WHERE user_id = r.id AND work_date = d;
    UPDATE public.work_sessions
       SET check_in_at = now(), check_in_gps_lat = NULL, check_in_gps_lng = NULL, check_in_gps_accuracy_m = NULL
     WHERE user_id = r.id AND work_date = d;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN EXECUTE 'RESET ROLE'; RAISE EXCEPTION 'checkin_without_location_blocked for role %', r.role; END IF;

    -- the old app's own location point at check-in
    INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source)
    VALUES (r.id, (d::timestamp + time '09:31') AT TIME ZONE 'Asia/Kolkata', 22.5, 72.9, 20, 'checkin');
    INSERT INTO public.gps_pings (user_id, captured_at, lat, lng, accuracy_m, source)
    VALUES (r.id, (d::timestamp + time '09:36') AT TIME ZONE 'Asia/Kolkata', 22.501, 72.9, 20, 'interval');

    -- evening report then check-out
    UPDATE public.work_sessions
       SET evening_report_submitted_at = now(), evening_summary = '{"blockers":""}'::jsonb
     WHERE user_id = r.id AND work_date = d;
    UPDATE public.work_sessions
       SET check_out_at = now(), check_out_gps_lat = 22.5, check_out_gps_lng = 72.9, check_out_source = 'manual'
     WHERE user_id = r.id AND work_date = d;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN EXECUTE 'RESET ROLE'; RAISE EXCEPTION 'checkout_blocked for role %', r.role; END IF;

    EXECUTE 'RESET ROLE';

    SELECT check_in_site_status, check_in_at INTO st, ci FROM public.work_sessions WHERE user_id = r.id AND work_date = d;
    IF st IS NOT NULL OR ci IS NULL THEN RAISE EXCEPTION 'unexpected fence status % for role %', st, r.role; END IF;
  END LOOP;

  -- the day's km for the old-app points still comes from the OLD rule (111 m between the two points)
  FOR r IN SELECT DISTINCT ON (role) id, role FROM public.users WHERE is_active AND role = 'sales' ORDER BY role, created_at LOOP
    PERFORM set_config('app.score_for', r.id::text, true);
    PERFORM public.compute_daily_ta(r.id, d);
    IF (SELECT km_traveled FROM public.daily_ta WHERE user_id = r.id AND ta_date = d) NOT BETWEEN 0.10 AND 0.12
      THEN RAISE EXCEPTION 'old_rule_km_changed: %', (SELECT km_traveled FROM public.daily_ta WHERE user_id = r.id AND ta_date = d); END IF;
  END LOOP;
END $$;
ROLLBACK;
SELECT CASE WHEN (SELECT count(*) FROM public.work_sessions WHERE work_date < '2020-12-31') = 0
             AND (SELECT count(*) FROM public.gps_pings WHERE captured_at < '2020-12-31') = 0
       THEN 'current_flow_checkin tests passed' ELSE 'LEFTOVER ROWS - rollback failed' END AS result;
