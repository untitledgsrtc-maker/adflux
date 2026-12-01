-- Phase 742 - one-time push to field staff and telecallers (owner request, 1 Dec 2026):
-- turn on call recording in the phone's own Phone app. Safe to re-run (it just sends again).
DO $do$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT DISTINCT u.id FROM public.users u
      JOIN public.push_subscriptions p ON p.user_id = u.id
     WHERE u.is_active AND u.role IN ('sales', 'telecaller', 'agency')
  LOOP
    BEGIN
      PERFORM public.enqueue_push(
        r.id,
        'Turn on call recording today',
        'Open your Phone app, tap the 3 dots, Settings, Call recording, and turn on Record all calls. Then open Untitled OS once and allow every permission it asks for.',
        '/work',
        'call-recording-on');
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Phase 742 push failed for %: %', r.id, SQLERRM;
    END;
  END LOOP;
END
$do$;

-- VERIFY: who it was queued for
SELECT u.name, to_char(l.enqueued_at AT TIME ZONE 'Asia/Kolkata', 'HH24:MI') AS at
  FROM public.push_log l JOIN public.users u ON u.id = l.user_id
 WHERE l.tag = 'call-recording-on' AND l.enqueued_at > now() - interval '10 minutes'
 ORDER BY u.name;
