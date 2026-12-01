-- Phase 754 - publish app 0.97.3 (97003): call recordings are found whatever the phone names its folder.
-- Same signing key, normal in-app update. Not mandatory. Idempotent.
INSERT INTO public.app_version (version_code, version_name, apk_url, changelog, mandatory, is_active)
SELECT 97003, '0.97.3', 'https://kompjctmisnitjpbjalh.supabase.co/storage/v1/object/public/apk/untitled-os-0.97.3.apk',
       'Call recordings now upload from more phones. Tap Update, then Install.',
       false, true
WHERE NOT EXISTS (SELECT 1 FROM public.app_version WHERE version_code = 97003);

-- VERIFY
SELECT version_code, version_name, right(apk_url, 24) AS file, mandatory, is_active FROM public.app_version WHERE is_active ORDER BY version_code DESC LIMIT 1;
