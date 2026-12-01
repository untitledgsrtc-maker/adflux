-- Phase 741 - a dedicated upload key for the new app (found on the first real phones, 1 Dec 2026).
-- The app's uploads (location, calls, recordings, phone report) were authorised by the
-- phone's notification token. After a reinstall no new token was registered, and for
-- several people the old one had been removed, so their phones could not upload at all.
-- Uploading must not depend on notifications. Each person now gets one stable random
-- key; the website hands it to the app after sign-in; the upload endpoints resolve it.
-- The old app's notification token still resolves, so nothing changes for it.
-- Bonus: a key (or old token) of a person who has left no longer resolves.
-- Tests: db/tests/device_keys.test.sql. Idempotent.

CREATE TABLE IF NOT EXISTS public.device_keys (
  user_id    uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  key        text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.device_keys ENABLE ROW LEVEL SECURITY;
-- No policies on purpose: nobody reads or writes this table directly.
REVOKE ALL ON public.device_keys FROM PUBLIC, anon, authenticated;

-- The signed-in person's own key (made on first use). The website passes it to the app.
CREATE OR REPLACE FUNCTION public.my_device_key()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE v_uid uuid := auth.uid(); v_key text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.device_keys (user_id, key)
  VALUES (v_uid, 'dk_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
  ON CONFLICT (user_id) DO NOTHING;
  SELECT key INTO v_key FROM public.device_keys WHERE user_id = v_uid;
  RETURN v_key;
END;
$function$;

-- Used by the upload endpoints: which active person does this key belong to?
-- Device key first, then the old app's notification token.
CREATE OR REPLACE FUNCTION public.user_for_device_token(p_token text)
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT x.user_id FROM (
    SELECT k.user_id, 0 AS pri, NULL::timestamptz AS seen FROM public.device_keys k
     WHERE p_token IS NOT NULL AND p_token <> '' AND k.key = p_token
    UNION ALL
    SELECT p.user_id, 1, p.last_seen_at FROM public.push_subscriptions p
     WHERE p_token IS NOT NULL AND p_token <> '' AND p.fcm_token = p_token
  ) x
  JOIN public.users u ON u.id = x.user_id AND u.is_active
  ORDER BY x.pri, x.seen DESC NULLS LAST
  LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION public.my_device_key() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_device_key() TO authenticated;
REVOKE ALL ON FUNCTION public.user_for_device_token(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.user_for_device_token(text) TO service_role;

NOTIFY pgrst, 'reload schema';

-- VERIFY
SELECT has_function_privilege('authenticated', 'public.my_device_key()', 'EXECUTE')::int             AS own_key_expect_1,
       has_function_privilege('authenticated', 'public.user_for_device_token(text)', 'EXECUTE')::int AS resolve_expect_0,
       has_table_privilege('authenticated', 'public.device_keys', 'SELECT')::int                     AS table_read_expect_0;
