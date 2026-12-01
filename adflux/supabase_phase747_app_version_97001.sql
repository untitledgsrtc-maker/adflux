-- Phase 747 - publish app 0.97.1 (97001): internet-off recorded by the app in the background.
-- Same signing key as 0.97.0, so it is a normal in-app update (Update, then Install). Not mandatory. Idempotent.
INSERT INTO public.app_version (version_code, version_name, apk_url, changelog, mandatory, is_active)
SELECT 97001, '0.97.1', 'https://kompjctmisnitjpbjalh.supabase.co/storage/v1/object/public/apk/untitled-os-0.97.1.apk',
       'Internet-off is now recorded by the app in the background. Tap Update, then Install.',
       false, true
WHERE NOT EXISTS (SELECT 1 FROM public.app_version WHERE version_code = 97001);

-- The fleet link /apk still serves 0.97.0 (replacing that file needs a delete the owner must approve);
-- a fresh install from /apk then updates in-app. Keep the row pointing at the 0.97.1 file.
UPDATE public.app_version SET apk_url = 'https://kompjctmisnitjpbjalh.supabase.co/storage/v1/object/public/apk/untitled-os-0.97.1.apk'
 WHERE version_code = 97001 AND apk_url <> 'https://kompjctmisnitjpbjalh.supabase.co/storage/v1/object/public/apk/untitled-os-0.97.1.apk';

-- VERIFY
SELECT version_code, version_name, right(apk_url, 24) AS file, mandatory, is_active FROM public.app_version WHERE is_active ORDER BY version_code DESC LIMIT 1;
