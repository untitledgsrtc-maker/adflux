-- Phase 968 - the app's admin manages the website (untitledad.in): articles and enquiries, page /a/website.
-- The website_* tables came from the website's own script (untitledad-website: flash/supabase/website.sql).
-- Before: a separate list, website_admins (empty, never used). Now: anyone with an active admin login here.
-- No table of this app is changed. Safe to run again.
BEGIN;

CREATE OR REPLACE FUNCTION public.website_is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.users WHERE id = (SELECT auth.uid()) AND role = 'admin' AND is_active) $$;
REVOKE ALL ON FUNCTION public.website_is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.website_is_admin() TO authenticated;

DROP TABLE IF EXISTS public.website_admins;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY: expect list_gone = true, anon_can_ask = false, admins = the number of active admin logins, rules = 4
SELECT to_regclass('public.website_admins') IS NULL AS list_gone,
       has_function_privilege('anon', 'public.website_is_admin()', 'execute') AS anon_can_ask,
       (SELECT count(*) FROM public.users WHERE role = 'admin' AND is_active) AS admins,
       (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename LIKE 'website\_%') AS rules;
