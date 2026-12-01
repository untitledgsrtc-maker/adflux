-- Phase 743 - Google was refusing notification sign-ups from the new app (its key only
-- allowed the old app's signature; fixed in Google Cloud console 1 Dec 2026, 12:45 IST).
-- Phones now register when the app is reopened. Send the call recording reminder to each
-- field/telecaller person once, after their new-app phone registers. Runs every 30 min
-- until 19:00 IST today, then removes itself. Safe to re-run.
CREATE OR REPLACE FUNCTION public.send_call_recording_reminder()
 RETURNS int
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r record; n int := 0;
BEGIN
  FOR r IN
    SELECT u.id, max(p.created_at) AS reg_at
      FROM public.users u JOIN public.push_subscriptions p ON p.user_id = u.id
     WHERE u.is_active AND u.role IN ('sales', 'telecaller', 'agency')
       AND p.platform = 'android' AND p.created_at >= '2026-12-01 07:15:00+00'
     GROUP BY u.id
  LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.push_log l
                           WHERE l.user_id = r.id AND l.tag = 'call-recording-on' AND l.enqueued_at > r.reg_at);
    BEGIN
      PERFORM public.enqueue_push(r.id, 'Turn on call recording today',
        'Open your Phone app, tap the 3 dots, Settings, Call recording, and turn on Record all calls. Then open Untitled OS once and allow every permission it asks for.',
        '/work', 'call-recording-on');
      n := n + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Phase 743 push failed for %: %', r.id, SQLERRM;
    END;
  END LOOP;
  RETURN n;
END;
$function$;
REVOKE ALL ON FUNCTION public.send_call_recording_reminder() FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule('call-recording-reminder') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'call-recording-reminder');
SELECT cron.schedule('call-recording-reminder', '*/30 * * * *', $job$
  SELECT CASE WHEN now() < '2026-12-01 13:30:00+00' THEN public.send_call_recording_reminder()
              ELSE (SELECT count(*)::int FROM (SELECT cron.unschedule('call-recording-reminder')) x) END;
$job$);

-- VERIFY: send to whoever has registered so far
SELECT public.send_call_recording_reminder() AS sent_now_expect_2_or_more,
       (SELECT count(*) FROM cron.job WHERE jobname = 'call-recording-reminder') AS job_expect_1;
