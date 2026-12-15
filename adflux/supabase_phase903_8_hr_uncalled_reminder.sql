-- supabase_phase903_8_hr_uncalled_reminder.sql (15-12-2026)
-- Owner yes 15-12-2026: daily reminder to HR for candidates never called.
-- "Never called" = same as Hiring's "Not called yet": stage 'applied', no call saved, no offer, no login.
-- 10:30 AM IST Mon-Sat; skips holidays and HR's full-day leave; nothing sent when the count is 0.
-- Reads only; writes nothing but the push (enqueue_push, same as the other morning reminders).

CREATE OR REPLACE FUNCTION public.push_hr_uncalled_candidates()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_n     int;
  v_days  int;
  v_sent  int := 0;
  v_hr    record;
BEGIN
  IF EXTRACT(DOW FROM v_today) = 0 THEN RETURN 0; END IF;
  IF EXISTS (SELECT 1 FROM public.holidays WHERE holiday_date = v_today AND COALESCE(is_active, true)) THEN RETURN 0; END IF;

  SELECT count(*), max(v_today - (c.created_at AT TIME ZONE 'Asia/Kolkata')::date)
    INTO v_n, v_days
    FROM public.hr_candidates c
   WHERE c.stage = 'applied' AND c.converted_user_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.hr_candidate_calls k WHERE k.candidate_id = c.id)
     AND NOT EXISTS (SELECT 1 FROM public.hr_offers o WHERE o.candidate_id = c.id);
  IF v_n = 0 THEN RETURN 0; END IF;

  FOR v_hr IN
    SELECT u.id FROM public.users u
     WHERE u.role = 'hr' AND u.is_active
       AND NOT EXISTS (SELECT 1 FROM public.leaves l
                        WHERE l.user_id = u.id AND l.leave_date = v_today
                          AND l.status = 'approved' AND NOT COALESCE(l.is_half_day, false))
  LOOP
    PERFORM public.enqueue_push(
      v_hr.id,
      v_n || CASE WHEN v_n = 1 THEN ' candidate' ELSE ' candidates' END || ' not called yet',
      CASE WHEN v_days > 0 THEN 'Oldest is waiting ' || v_days || CASE WHEN v_days = 1 THEN ' day' ELSE ' days' END || '. ' ELSE '' END
        || 'Call them from Hiring.',
      '/h/hiring',
      'hr-uncalled-' || to_char(v_today, 'YYYY-MM-DD'));
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END $function$;

REVOKE EXECUTE ON FUNCTION public.push_hr_uncalled_candidates() FROM PUBLIC, anon, authenticated;

-- 05:00 UTC = 10:30 AM IST, Monday to Saturday. Re-run safe: unschedule first.
SELECT cron.unschedule('hr-uncalled-candidates') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'hr-uncalled-candidates');
SELECT cron.schedule('hr-uncalled-candidates', '0 5 * * 1-6', 'SELECT public.push_hr_uncalled_candidates();');

-- VERIFY: expect fn = 1, job = '0 5 * * 1-6'
SELECT (SELECT count(*) FROM pg_proc WHERE proname = 'push_hr_uncalled_candidates') AS fn,
       (SELECT schedule FROM cron.job WHERE jobname = 'hr-uncalled-candidates') AS job;
