-- Phase 741: the new app's upload key. One stable key per person, handed out only to
-- that signed-in person, and resolved to the user by the upload endpoints. Rolled back.
-- Run: bash scripts/run-sql-test.sh db/tests/device_keys.test.sql
BEGIN;
DO $$
DECLARE u uuid; u2 uuid; k1 text; k2 text; k3 text; n int;
BEGIN
  SELECT id INTO u  FROM public.users WHERE role = 'telecaller' AND is_active ORDER BY created_at LIMIT 1;
  SELECT id INTO u2 FROM public.users WHERE role = 'sales' AND is_active ORDER BY created_at LIMIT 1;
  DELETE FROM public.device_keys WHERE user_id IN (u, u2);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  k1 := public.my_device_key();
  k2 := public.my_device_key();
  -- the table itself is not readable by signed-in users
  BEGIN
    SELECT count(*) INTO n FROM public.device_keys;
    IF n <> 0 THEN EXECUTE 'RESET ROLE'; RAISE EXCEPTION 'keys_table_readable: % rows', n; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  EXECUTE 'RESET ROLE';
  IF k1 IS NULL OR length(k1) < 32 OR k1 <> k2 THEN RAISE EXCEPTION 'key_is_stable: % / %', k1, k2; END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  k3 := public.my_device_key();
  EXECUTE 'RESET ROLE';
  IF k3 = k1 THEN RAISE EXCEPTION 'each_person_has_own_key'; END IF;

  IF public.user_for_device_token(k1) IS DISTINCT FROM u OR public.user_for_device_token(k3) IS DISTINCT FROM u2
    THEN RAISE EXCEPTION 'key_resolves_to_its_user'; END IF;
  IF public.user_for_device_token('not-a-real-key') IS NOT NULL OR public.user_for_device_token('') IS NOT NULL
     OR public.user_for_device_token(NULL) IS NOT NULL THEN RAISE EXCEPTION 'unknown_key_resolves_to_nobody'; END IF;

  -- the old app's key (its notification token) still resolves, so phones on the old app keep working
  IF EXISTS (SELECT 1 FROM public.push_subscriptions WHERE fcm_token IS NOT NULL) THEN
    IF (SELECT public.user_for_device_token(p.fcm_token) FROM public.push_subscriptions p
         WHERE p.fcm_token IS NOT NULL ORDER BY p.last_seen_at DESC NULLS LAST LIMIT 1) IS NULL
      THEN RAISE EXCEPTION 'old_notification_token_still_resolves'; END IF;
  END IF;

  -- a person who has left gets no upload
  UPDATE public.users SET is_active = false WHERE id = u2;
  IF public.user_for_device_token(k3) IS NOT NULL THEN RAISE EXCEPTION 'inactive_user_key_refused'; END IF;
END $$;
ROLLBACK;
SELECT 'device_keys tests passed' AS result;
