-- Phase 731 - register app version 0.97.0 (97000) so the update banner shows (owner, 30-11-2026:
-- "switch it on for everyone now"). Not mandatory: the banner can be dismissed.
-- From an older app the banner shows the one-time reinstall steps (new signing key);
-- the file is served at https://app.untitledad.in/apk. Idempotent.
INSERT INTO public.app_version (version_code, version_name, apk_url, changelog, mandatory, is_active)
SELECT 97000, '0.97.0', 'https://app.untitledad.in/apk',
       'New app: accurate location and km, calls saved with the app closed, call recordings. One-time fresh install: download, uninstall the old app, install.',
       false, true
WHERE NOT EXISTS (SELECT 1 FROM public.app_version WHERE version_code = 97000);

-- VERIFY: 97000 is the latest active version.
SELECT version_code, version_name, mandatory, is_active FROM public.app_version WHERE is_active ORDER BY version_code DESC LIMIT 1;
