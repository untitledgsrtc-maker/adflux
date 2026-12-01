-- Phase 751 - publish app 0.97.2 (97002). Same signing key, normal in-app update. Not mandatory. Idempotent.
-- Adds: Location-off recorded in the background (for the 3-times lock), call recording
-- diagnostics, retry for a recorder file that is saved late.
INSERT INTO public.app_version (version_code, version_name, apk_url, changelog, mandatory, is_active)
SELECT 97002, '0.97.2', 'https://kompjctmisnitjpbjalh.supabase.co/storage/v1/object/public/apk/untitled-os-0.97.2.apk',
       'GPS-off and internet-off are recorded in the background. Call recording fixes. Tap Update, then Install.',
       false, true
WHERE NOT EXISTS (SELECT 1 FROM public.app_version WHERE version_code = 97002);

-- VERIFY
SELECT version_code, version_name, right(apk_url, 24) AS file, mandatory, is_active FROM public.app_version WHERE is_active ORDER BY version_code DESC LIMIT 1;
