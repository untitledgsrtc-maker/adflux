-- Phase 733 - one push telling everyone still on the old app to install the new one
-- (owner, 1 Dec 2026: "keep banner on, send push notification too").
-- Sent ONCE at 9:00 am IST on 1 Dec 2026 (03:30 UTC): pushes are not allowed between
-- 9 pm and 9 am (is_push_allowed_now), and check-in is by 9:30. The job removes itself
-- after it runs. Only active people whose phone reports an app older than 97000.
-- Idempotent: re-running before 9:00 just re-creates the same single job.
SELECT cron.unschedule('app-update-push-97000') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'app-update-push-97000');

SELECT cron.schedule('app-update-push-97000', '30 3 1 12 *', $job$
DO $do$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT DISTINCT u.id FROM public.users u
      JOIN public.push_subscriptions p ON p.user_id = u.id
     WHERE u.is_active AND u.app_version_code BETWEEN 1 AND 96999
  LOOP
    BEGIN
      PERFORM public.enqueue_push(
        r.id,
        'Install the new Untitled OS app',
        'Before you check in today: open the app, tap Download on the yellow banner, uninstall the old app, then install the new one and log in.',
        '/work',
        'app-update-97000');
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Phase 733 push failed for %: %', r.id, SQLERRM;
    END;
  END LOOP;
  PERFORM cron.unschedule('app-update-push-97000');
END
$do$;
$job$);

-- VERIFY: the one job is scheduled.
SELECT jobname, schedule, active FROM cron.job WHERE jobname = 'app-update-push-97000';
