-- Phase 764 - publish app 0.97.4 (97004): recordings paired by the start time in the file name,
-- one file per call (Phase 763). Same signing key, normal in-app update. Not mandatory. Idempotent.
INSERT INTO public.app_version (version_code, version_name, apk_url, changelog, mandatory, is_active)
SELECT 97004, '0.97.4', 'https://kompjctmisnitjpbjalh.supabase.co/storage/v1/object/public/apk/untitled-os-0.97.4.apk',
       'Call recordings are matched to the right call. Tap Update, then Install.',
       false, true
WHERE NOT EXISTS (SELECT 1 FROM public.app_version WHERE version_code = 97004);

-- VERIFY
SELECT version_code, version_name, right(apk_url, 24) AS file, mandatory, is_active FROM public.app_version WHERE is_active ORDER BY version_code DESC LIMIT 1;
