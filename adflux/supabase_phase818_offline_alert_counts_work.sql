-- ============================================================================
-- supabase_phase818_offline_alert_counts_work.sql  (11-12-2026)
-- ============================================================================
-- Owner: admin gets "Vankar phone offline" every 30 min while Aarti is working.
-- Cause: tick_attendance 7c took the FIRST non-null of (push last_seen, last GPS
-- ping). Aarti has no push registration and telecallers have no GPS, so it was
-- always NULL -> 'offline'. Now: the LATEST of push last_seen, GPS ping, own call
-- (call_logs.call_at) and own lead activity. Both new lookups use existing indexes
-- (idx_call_logs_user_at, idx_lead_activities_created_by_time). Only block 7c
-- changes; the rest is the live function byte-for-byte.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.tick_attendance()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_ist     timestamp := public.ist_now();
  v_date    date := v_ist::date;
  v_hhmm    int  := EXTRACT(hour FROM v_ist)::int * 100 + EXTRACT(minute FROM v_ist)::int;
  v_dow     int  := EXTRACT(dow FROM v_date)::int;
  v_row     record;
  v_name    text;
  v_pushed  int := 0;
  v_skipped int := 0;
  v_admin   record;
BEGIN
  -- Sunday short-circuit.
  IF v_dow = 0 THEN
    RETURN jsonb_build_object('skipped','sunday');
  END IF;

  -- Holiday short-circuit (all users — saves loop work).
  IF EXISTS (SELECT 1 FROM public.holidays WHERE holiday_date = v_date) THEN
    RETURN jsonb_build_object('skipped','holiday');
  END IF;

  -- 7a. Rep reminders. Fires at 9:30 / 10:00 / 10:15 / 10:30 IST.
  IF v_hhmm IN (930, 1000, 1015, 1030) THEN
    FOR v_row IN
      SELECT u.id AS user_id, u.name
        FROM public.users u
       WHERE u.is_active = true
         AND u.role IN ('sales','telecaller')
         AND public.is_workday_for(u.id, v_date)
         AND NOT EXISTS (
           SELECT 1 FROM public.work_sessions w
            WHERE w.user_id = u.id
              AND w.work_date = v_date
              AND w.check_in_at IS NOT NULL
         )
    LOOP
      v_name := split_part(COALESCE(v_row.name, 'there'), ' ', 1);
      IF v_hhmm = 930 THEN
        IF public.enqueue_attendance_reminder(
          v_row.user_id, 'no_checkin', 1,
          'Good morning, ' || v_name,
          v_name || ', swipe to check-in when you''re ready. We''re rooting for you.',
          '/check-in'
        ) THEN v_pushed := v_pushed + 1; ELSE v_skipped := v_skipped + 1; END IF;
      ELSIF v_hhmm = 1000 THEN
        IF public.enqueue_attendance_reminder(
          v_row.user_id, 'no_checkin', 2,
          v_name || ', a quick reminder',
          'Hope all''s well. A check-in helps us plan your day together.',
          '/check-in'
        ) THEN v_pushed := v_pushed + 1; ELSE v_skipped := v_skipped + 1; END IF;
      ELSIF v_hhmm = 1015 THEN
        IF public.enqueue_attendance_reminder(
          v_row.user_id, 'no_checkin', 3,
          v_name || ', friendly nudge',
          'Check-in is still open. Tap when you can.',
          '/check-in'
        ) THEN v_pushed := v_pushed + 1; ELSE v_skipped := v_skipped + 1; END IF;
      ELSIF v_hhmm = 1030 THEN
        IF public.enqueue_attendance_reminder(
          v_row.user_id, 'no_checkin', 4,
          v_name || ', heads-up',
          'Past 11:30 IST counts as half-day. Tap soon — we care about your day.',
          '/check-in'
        ) THEN v_pushed := v_pushed + 1; ELSE v_skipped := v_skipped + 1; END IF;

        FOR v_admin IN
          SELECT id FROM public.users WHERE role IN ('admin','co_owner') AND is_active = true
        LOOP
          PERFORM public.enqueue_attendance_reminder(
            v_admin.id, 'admin_escalation',
            (EXTRACT(EPOCH FROM v_ist - v_date::timestamp)::int / 60),
            'Heads up: ' || v_name || ' not checked in',
            v_name || ' has missed check-in. A quick nudge from you helps.',
            '/people?tab=team'
          );
        END LOOP;
      END IF;
    END LOOP;
  END IF;

  -- 7b. GPS-off scan — every 15 min between 9:30 and 19:45 IST.
  IF v_hhmm BETWEEN 930 AND 1945
     AND (EXTRACT(minute FROM v_ist)::int % 15 = 0) THEN
    FOR v_row IN
      SELECT u.id AS user_id, u.name
        FROM public.users u
        JOIN public.work_sessions w
          ON w.user_id = u.id AND w.work_date = v_date
       WHERE u.is_active = true
         -- Phase 217 — TC EXCLUDED. Telecallers are NOT GPS-tracked, so
         -- this scan always fired for them. Field sales only here.
         AND u.role = 'sales'
         AND w.check_in_at IS NOT NULL
         AND w.check_out_at IS NULL
         AND public.is_workday_for(u.id, v_date)
         AND NOT EXISTS (
           SELECT 1 FROM public.gps_pings g
            WHERE g.user_id = u.id
              AND g.created_at > now() - interval '30 minutes'
         )
    LOOP
      v_name := split_part(COALESCE(v_row.name, 'there'), ' ', 1);
      PERFORM public.enqueue_attendance_reminder(
        v_row.user_id, 'gps_off',
        EXTRACT(hour FROM v_ist)::int * 100 + EXTRACT(minute FROM v_ist)::int,
        v_name || ', your GPS is off',
        'Turning it on helps us count your kms for TA accurately.',
        '/work'
      );
      v_pushed := v_pushed + 1;
    END LOOP;
  END IF;

  -- 7c. Internet-off admin scan — every 30 min, 3 h+ staleness.
  IF (EXTRACT(minute FROM v_ist)::int % 30 = 0) THEN
    FOR v_row IN
      SELECT u.id AS user_id, u.name,
             -- Phase 818: GREATEST (ignores NULLs) + the person's own calls and lead
             -- activity, so a telecaller working with no push registration / no GPS
             -- (Aarti, 10 Dec: 148 calls, flagged offline every 30 min) is not 'offline'.
             GREATEST(
               (SELECT max(last_seen_at) FROM public.push_subscriptions ps WHERE ps.user_id = u.id),
               (SELECT max(created_at) FROM public.gps_pings g WHERE g.user_id = u.id),
               (SELECT max(call_at) FROM public.call_logs c WHERE c.user_id = u.id),
               (SELECT max(created_at) FROM public.lead_activities a WHERE a.created_by = u.id)
             ) AS last_seen
        FROM public.users u
        JOIN public.work_sessions w
          ON w.user_id = u.id AND w.work_date = v_date
       WHERE u.is_active = true
         AND u.role IN ('sales','telecaller')
         AND w.check_in_at IS NOT NULL
         AND w.check_out_at IS NULL
         AND public.is_workday_for(u.id, v_date)
    LOOP
      IF v_row.last_seen IS NULL OR v_row.last_seen < now() - interval '3 hours' THEN
        v_name := split_part(COALESCE(v_row.name, 'there'), ' ', 1);
        FOR v_admin IN
          SELECT id FROM public.users WHERE role IN ('admin','co_owner') AND is_active = true
        LOOP
          PERFORM public.enqueue_attendance_reminder(
            v_admin.id, 'internet_off',
            (EXTRACT(EPOCH FROM v_ist - v_date::timestamp)::int / 60),
            'Heads up: ' || v_name || ' phone offline',
            v_name || '''s phone has been offline 3+ hrs. A quick check helps.',
            '/people?tab=team'
          );
        END LOOP;
        v_pushed := v_pushed + 1;
      END IF;
    END LOOP;
  END IF;

  -- 7d. Auto-checkout at 20:00 IST.
  IF v_hhmm = 2000 THEN
    FOR v_row IN
      SELECT w.id, w.user_id, w.daily_counters, u.name
        FROM public.work_sessions w
        JOIN public.users u ON u.id = w.user_id
       WHERE w.work_date = v_date
         AND w.check_in_at IS NOT NULL
         AND w.check_out_at IS NULL
    LOOP
      UPDATE public.work_sessions
         SET check_out_at = now(),
             auto_checked_out = true
       WHERE id = v_row.id;

      v_name := split_part(COALESCE(v_row.name, 'there'), ' ', 1);
      PERFORM public.enqueue_attendance_reminder(
        v_row.user_id, 'auto_checkout', 1,
        'Day complete, ' || v_name,
        'Rest up. We''ll see you tomorrow.',
        '/my-performance'
      );
      v_pushed := v_pushed + 1;
    END LOOP;
  END IF;

  -- 7e. Mark-absent at 20:30 IST.
  IF v_hhmm = 2030 THEN
    FOR v_row IN
      SELECT u.id AS user_id, u.name
        FROM public.users u
       WHERE u.is_active = true
         AND u.role IN ('sales','telecaller')
         AND public.is_workday_for(u.id, v_date)
         AND NOT EXISTS (
           SELECT 1 FROM public.work_sessions w
            WHERE w.user_id = u.id
              AND w.work_date = v_date
              AND w.check_in_at IS NOT NULL
         )
         AND NOT EXISTS (
           SELECT 1 FROM public.leaves l
            WHERE l.user_id = u.id
              AND l.leave_type = 'unpaid_absent'
              AND l.leave_date = v_date
         )
    LOOP
      INSERT INTO public.leaves (
        user_id, leave_date, leave_type, status, is_paid_request, is_half_day, reason, admin_note
      )
      VALUES (
        v_row.user_id, v_date, 'unpaid_absent', 'approved', false, false,
        'No check-in by 20:30 IST',
        'Auto-created by tick_attendance() — Phase 60.'
      );

      INSERT INTO public.work_sessions (user_id, work_date, check_in_status, is_off_day, off_reason)
      VALUES (v_row.user_id, v_date, 'absent', true, 'No check-in (auto-absent)')
      ON CONFLICT (user_id, work_date) DO UPDATE
        SET check_in_status = 'absent',
            is_off_day      = true,
            off_reason      = 'No check-in (auto-absent)';

      v_name := split_part(COALESCE(v_row.name, 'there'), ' ', 1);
      PERFORM public.enqueue_attendance_reminder(
        v_row.user_id, 'marked_absent', 1,
        v_name || ', today logged as unpaid absent',
        'No check-in recorded. Please reach your manager if this is a mistake.',
        '/my-performance'
      );
      v_pushed := v_pushed + 1;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('pushed', v_pushed, 'skipped', v_skipped, 'ist_hhmm', v_hhmm);
END $function$;

NOTIFY pgrst, 'reload schema';

-- VERIFY:
-- SELECT pg_get_functiondef('public.tick_attendance'::regproc) ILIKE '%Phase 818%';  -- t
