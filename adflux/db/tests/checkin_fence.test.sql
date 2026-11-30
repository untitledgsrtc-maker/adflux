-- Phase 707: office check-in fence. Year-2020 sessions for one telecaller, rolled back.
-- Run: bash scripts/run-sql-test.sh db/tests/checkin_fence.test.sql
BEGIN;
DO $$
DECLARE
  u uuid; adm uuid; site uuid; st text; msg text; rid uuid; ci timestamptz;
  -- site 22.3132, 73.1641, 150 m.  0.001 deg lat = 111.19 m
  in_lat numeric := 22.3133; far_lat numeric := 22.3300;
BEGIN
  SELECT id INTO u   FROM public.users WHERE role = 'telecaller' AND is_active ORDER BY created_at LIMIT 1;
  SELECT id INTO adm FROM public.users WHERE role = 'admin' AND is_active ORDER BY created_at LIMIT 1;
  SELECT id INTO site FROM public.checkin_sites WHERE name = 'Vadodara Office';
  IF site IS NULL THEN RAISE EXCEPTION 'seed_site_missing'; END IF;

  -- user with no site: nothing is checked, even with no location
  INSERT INTO public.work_sessions (user_id, work_date, check_in_at) VALUES (u, '2020-03-02', now())
    RETURNING check_in_site_status INTO st;
  IF st IS NOT NULL THEN RAISE EXCEPTION 'unsited_user_unaffected: %', st; END IF;

  INSERT INTO public.user_tracking_settings (user_id, checkin_site_id) VALUES (u, site)
    ON CONFLICT (user_id) DO UPDATE SET checkin_site_id = EXCLUDED.checkin_site_id;

  INSERT INTO public.work_sessions (user_id, work_date, check_in_at, check_in_gps_lat, check_in_gps_lng)
    VALUES (u, '2020-03-03', now(), in_lat, 73.1642) RETURNING check_in_site_status INTO st;
  IF st IS DISTINCT FROM 'inside' THEN RAISE EXCEPTION 'inside_ok: %', st; END IF;

  BEGIN
    INSERT INTO public.work_sessions (user_id, work_date, check_in_at, check_in_gps_lat, check_in_gps_lng)
      VALUES (u, '2020-03-04', now(), far_lat, 73.1641);
    RAISE EXCEPTION 'outside_refused: insert was allowed';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT;
    IF msg NOT LIKE 'CHECKIN_OUTSIDE_SITE%' THEN RAISE EXCEPTION 'outside_refused: wrong error %', msg; END IF;
  END;

  BEGIN
    INSERT INTO public.work_sessions (user_id, work_date, check_in_at) VALUES (u, '2020-03-05', now());
    RAISE EXCEPTION 'no_fix_refused: insert was allowed';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT;
    IF msg NOT LIKE 'CHECKIN_NO_FIX%' THEN RAISE EXCEPTION 'no_fix_refused: wrong error %', msg; END IF;
  END;

  BEGIN  -- a fix that is too vague (accuracy 400 m) is not a fix
    INSERT INTO public.work_sessions (user_id, work_date, check_in_at, check_in_gps_lat, check_in_gps_lng, check_in_gps_accuracy_m)
      VALUES (u, '2020-03-05', now(), in_lat, 73.1642, 400);
    RAISE EXCEPTION 'vague_fix_refused: insert was allowed';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT;
    IF msg NOT LIKE 'CHECKIN_NO_FIX%' THEN RAISE EXCEPTION 'vague_fix_refused: wrong error %', msg; END IF;
  END;

  -- edge of the 150 m circle (measured along latitude)
  INSERT INTO public.work_sessions (user_id, work_date, check_in_at, check_in_gps_lat, check_in_gps_lng)
    VALUES (u, '2020-03-06', now(), 22.3132 + 149/111190.0, 73.1641) RETURNING check_in_site_status INTO st;
  IF st IS DISTINCT FROM 'inside' THEN RAISE EXCEPTION 'edge_149m_inside: %', st; END IF;
  BEGIN
    INSERT INTO public.work_sessions (user_id, work_date, check_in_at, check_in_gps_lat, check_in_gps_lng)
      VALUES (u, '2020-03-07', now(), 22.3132 + 152/111190.0, 73.1641);
    RAISE EXCEPTION 'edge_152m_outside: insert was allowed';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT;
    IF msg NOT LIKE 'CHECKIN_OUTSIDE_SITE%' THEN RAISE EXCEPTION 'edge_152m_outside: wrong error %', msg; END IF;
  END;

  -- a pending request lets the same outside check-in through, marked pending
  INSERT INTO public.offsite_checkin_requests (user_id, work_date, reason, lat, lng)
    VALUES (u, '2020-03-08', 'client visit first', far_lat, 73.1641) RETURNING id INTO rid;
  INSERT INTO public.work_sessions (user_id, work_date, check_in_at, check_in_gps_lat, check_in_gps_lng)
    VALUES (u, '2020-03-08', now(), far_lat, 73.1641) RETURNING check_in_site_status, check_in_at INTO st, ci;
  IF st IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'pending_allows: %', st; END IF;

  -- only admin / co_owner may decide; a telecaller may not
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.decide_offsite_checkin(rid, true);
    RAISE EXCEPTION 'non_admin_cannot_decide: was allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  EXECUTE 'RESET ROLE';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.decide_offsite_checkin(rid, true);
  EXECUTE 'RESET ROLE';
  SELECT check_in_site_status INTO st FROM public.work_sessions WHERE user_id = u AND work_date = '2020-03-08';
  IF st IS DISTINCT FROM 'approved' OR (SELECT check_in_at FROM public.work_sessions WHERE user_id = u AND work_date = '2020-03-08') <> ci
    THEN RAISE EXCEPTION 'approve_flows: %', st; END IF;

  -- reject: session stays, marked rejected
  INSERT INTO public.offsite_checkin_requests (user_id, work_date, reason, lat, lng)
    VALUES (u, '2020-03-09', 'late', far_lat, 73.1641) RETURNING id INTO rid;
  INSERT INTO public.work_sessions (user_id, work_date, check_in_at, check_in_gps_lat, check_in_gps_lng)
    VALUES (u, '2020-03-09', now(), far_lat, 73.1641);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.decide_offsite_checkin(rid, false);
  EXECUTE 'RESET ROLE';
  SELECT check_in_site_status INTO st FROM public.work_sessions WHERE user_id = u AND work_date = '2020-03-09';
  IF st IS DISTINCT FROM 'rejected' THEN RAISE EXCEPTION 'reject_flows: %', st; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.work_sessions WHERE user_id = u AND work_date = '2020-03-09' AND check_in_at IS NOT NULL)
    THEN RAISE EXCEPTION 'reject_flows: session lost'; END IF;

  -- I4: the person cannot rewrite their own site status (2020-03-09 was rejected above)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  UPDATE public.work_sessions SET check_in_site_status = 'inside' WHERE user_id = u AND work_date = '2020-03-09';
  EXECUTE 'RESET ROLE';
  SELECT check_in_site_status INTO st FROM public.work_sessions WHERE user_id = u AND work_date = '2020-03-09';
  IF st IS DISTINCT FROM 'rejected' THEN RAISE EXCEPTION 'self_cannot_overwrite_site_status: %', st; END IF;
  -- ... and a user with no site cannot plant one on insert
  DELETE FROM public.user_tracking_settings WHERE user_id = u;
  INSERT INTO public.work_sessions (user_id, work_date, check_in_at, check_in_site_status)
    VALUES (u, '2020-03-11', now(), 'approved') RETURNING check_in_site_status INTO st;
  IF st IS NOT NULL THEN RAISE EXCEPTION 'unsited_cannot_plant_status: %', st; END IF;
  INSERT INTO public.user_tracking_settings (user_id, checkin_site_id) VALUES (u, site);

  -- check-out (or any other update) of an existing session is never re-checked
  UPDATE public.work_sessions SET check_out_at = now(), check_out_gps_lat = far_lat, check_out_gps_lng = 73.1641,
         evening_report_submitted_at = now()
   WHERE user_id = u AND work_date = '2020-03-03';

  -- two-step check-in (row made by the morning plan, check-in set later) is checked at the update
  INSERT INTO public.work_sessions (user_id, work_date) VALUES (u, '2020-03-10');
  BEGIN
    UPDATE public.work_sessions SET check_in_at = now(), check_in_gps_lat = far_lat, check_in_gps_lng = 73.1641
     WHERE user_id = u AND work_date = '2020-03-10';
    RAISE EXCEPTION 'update_checkin_checked: was allowed';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT;
    IF msg NOT LIKE 'CHECKIN_OUTSIDE_SITE%' THEN RAISE EXCEPTION 'update_checkin_checked: wrong error %', msg; END IF;
  END;

  -- the person asks for an off-site check-in themselves (today, IST)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  rid := public.request_offsite_checkin('at client office', far_lat, 73.1641, 20);
  EXECUTE 'RESET ROLE';
  IF NOT EXISTS (SELECT 1 FROM public.offsite_checkin_requests WHERE id = rid AND user_id = u AND status = 'pending'
                   AND work_date = (now() AT TIME ZONE 'Asia/Kolkata')::date)
    THEN RAISE EXCEPTION 'request_offsite_checkin_self'; END IF;
END $$;
ROLLBACK;
SELECT CASE WHEN (SELECT count(*) FROM public.work_sessions WHERE work_date < '2020-12-31') = 0
             AND (SELECT count(*) FROM public.user_tracking_settings WHERE checkin_site_id IS NOT NULL) = 0 AND (SELECT count(*) FROM public.work_sessions WHERE work_date < '2020-12-31') = 0
       THEN 'checkin_fence tests passed' ELSE 'LEFTOVER ROWS - rollback failed' END AS result;
