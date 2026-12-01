-- Phase 747 - publish app 0.97.1 (97001): internet-off recorded by the app in the background.
-- Same signing key as 0.97.0, so it is a normal in-app update (Update, then Install). Not mandatory. Idempotent.
INSERT INTO public.app_version (version_code, version_name, apk_url, changelog, mandatory, is_active)
SELECT 97001, '0.97.1', 'https://app.untitledad.in/apk',
       'Internet-off is now recorded by the app in the background. Tap Update, then Install.',
       false, true
WHERE NOT EXISTS (SELECT 1 FROM public.app_version WHERE version_code = 97001);

-- VERIFY
SELECT version_code, version_name, mandatory, is_active FROM public.app_version WHERE is_active ORDER BY version_code DESC LIMIT 1;
