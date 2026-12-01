-- Phase 748: 3 GPS / internet switch-offs in a working day lock the app until an admin unlocks. Rolled back.
-- Run: bash scripts/run-sql-test.sh db/tests/app_lock.test.sql
BEGIN;
DO $$
DECLARE u uuid; adm uuid; d date := '2020-03-02'; ci timestamptz := '2020-03-02 04:00:00+00'; -- 09:30 IST
        nowt timestamptz := '2020-03-02 10:00:00+00'; l uuid; n int; ms bigint;
BEGIN
  SELECT id INTO u FROM public.users WHERE role = 'sales' AND team_role IS DISTINCT FROM 'sales_manager' AND is_active ORDER BY created_at LIMIT 1;
  SELECT id INTO adm FROM public.users WHERE role = 'admin' AND is_active ORDER BY created_at LIMIT 1;
  DELETE FROM public.app_locks WHERE user_id = u;
  INSERT INTO public.work_sessions (user_id, work_date, plan_submitted_at, planned_calls, check_in_at) VALUES (u, d, ci, 10, ci);

  -- before check-in, under 2 minutes, and a page-guess row never count
  INSERT INTO public.gps_off_events (user_id, toggled_off_at, toggled_on_at, duration_seconds, source) VALUES
    (u, ci - interval '30 min', ci - interval '20 min', 600, 'native_receiver'),
    (u, ci + interval '10 min', ci + interval '11 min', 60, 'native_receiver'),
    (u, ci + interval '20 min', ci + interval '30 min', 600, 'foreground_probe');
  IF public.evaluate_off_lock(u, nowt) THEN RAISE EXCEPTION 'nothing_counts_yet'; END IF;

  -- two real ones: still not locked
  INSERT INTO public.gps_off_events (user_id, toggled_off_at, toggled_on_at, duration_seconds, source)
  VALUES (u, ci + interval '1 hour', ci + interval '1 hour 5 min', 300, 'native_receiver');
  INSERT INTO public.network_off_events (user_id, lost_at, regained_at, duration_seconds)
  VALUES (u, ci + interval '2 hours', ci + interval '2 hours 9 min', 540);
  IF EXISTS (SELECT 1 FROM public.app_locks WHERE user_id = u) THEN RAISE EXCEPTION 'two_is_not_locked'; END IF;

  -- the third one locks (evaluated at the test clock; the live trigger uses now())
  INSERT INTO public.network_off_events (user_id, lost_at, regained_at, duration_seconds)
  VALUES (u, ci + interval '3 hours', ci + interval '3 hours 4 min', 240);
  IF NOT public.evaluate_off_lock(u, nowt) THEN RAISE EXCEPTION 'third_locks'; END IF;
  SELECT id, off_count INTO l, n FROM public.app_locks WHERE user_id = u AND unlocked_at IS NULL;
  IF l IS NULL OR n <> 3 THEN RAISE EXCEPTION 'lock_row: % %', l, n; END IF;
  IF (SELECT detail FROM public.app_locks WHERE id = l) NOT LIKE '%GPS off%Internet off%Internet off%' THEN RAISE EXCEPTION 'detail_lists_the_three'; END IF;
  -- evaluating again does not make a second lock
  PERFORM public.evaluate_off_lock(u, nowt);
  IF (SELECT count(*) FROM public.app_locks WHERE user_id = u) <> 1 THEN RAISE EXCEPTION 'one_lock_only'; END IF;

  -- the rep cannot unlock; an admin can; the rep sees the lock only while it is open
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  IF (public.my_app_lock()->>'id')::uuid IS DISTINCT FROM l THEN RAISE EXCEPTION 'rep_sees_own_lock'; END IF;
  BEGIN
    PERFORM public.unlock_app(l, 'self');
    RAISE EXCEPTION 'rep_must_not_unlock';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  PERFORM public.unlock_app(l, 'ok');
  IF (SELECT unlocked_by FROM public.app_locks WHERE id = l) IS DISTINCT FROM adm THEN RAISE EXCEPTION 'admin_unlocks'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  IF public.my_app_lock() IS NOT NULL THEN RAISE EXCEPTION 'unlocked_rep_sees_nothing'; END IF;

  -- after an unlock the count starts again: the old three do not re-lock
  IF public.evaluate_off_lock(u, nowt) THEN RAISE EXCEPTION 'old_events_do_not_relock'; END IF;

  -- the app's own GPS-off upload is stored once, and a repeat is ignored
  ms := (extract(epoch FROM ci + interval '4 hours') * 1000)::bigint;
  IF public.record_gps_gaps(u, jsonb_build_array(jsonb_build_array(ms, ms + 300000), jsonb_build_array(ms + 5000, ms + 300000), '"junk"'::jsonb)) <> 1
    THEN RAISE EXCEPTION 'gps_gap_stored_once'; END IF;

  -- the sales head and office roles are never locked
  IF public.evaluate_off_lock(adm, nowt) THEN RAISE EXCEPTION 'admin_never_locked'; END IF;
END $$;
ROLLBACK;
SELECT 'app_lock tests passed' AS result;
