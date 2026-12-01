-- Phase 720 - call recordings from the phone's own recorder (tracking rebuild, spec section 8).
-- Spec: docs/superpowers/specs/2026-11-30-field-tracking-rebuild-design.md
-- Tests: db/tests/call_recordings.test.sql
-- Only calls linked to a lead or client are uploaded (personal calls stay on the
-- phone). Audio is private: admin and co_owner play it through short-lived links.
-- Idempotent. Nothing uploads until the new app is installed.

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('call-recordings', 'call-recordings', false, 26214400)      -- 25 MB per file
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS call_recordings_admin_read ON storage.objects;
CREATE POLICY call_recordings_admin_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'call-recordings' AND (SELECT public.get_my_role()) IN ('admin','co_owner'));
-- (No insert/update/delete policy: files arrive only through signed upload links
--  issued by the ingest-recording function, which runs as the service role.)

-- Does the server want the recording of this call? (the phone asks before uploading)
CREATE OR REPLACE FUNCTION public.call_recording_target(p_user_id uuid, p_device_call_id text, p_date_ms bigint)
 RETURNS TABLE(call_id uuid, wanted boolean)
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT c.id,
         (c.lead_id IS NOT NULL OR c.client_id IS NOT NULL)
         AND COALESCE(c.duration_seconds, 0) >= 5
         AND c.recording_url IS NULL
    FROM public.call_logs c
   WHERE c.user_id = p_user_id
     AND c.device_call_id = p_device_call_id
     -- Phase 736: matched by the phone's call id only (it already contains the phone's call
     -- time). A call dialled from the app is stored at the TAP time, which is a little
     -- earlier, so comparing times here made every app-dialled lead call "not wanted".
   LIMIT 1;
$function$;

-- Records where the uploaded file is. Only the caller's own call, only inside
-- the caller's own folder, and never over an existing recording.
CREATE OR REPLACE FUNCTION public.attach_call_recording(p_user_id uuid, p_call_id uuid, p_path text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  UPDATE public.call_logs
     SET recording_url = p_path
   WHERE id = p_call_id
     AND user_id = p_user_id
     AND recording_url IS NULL
     AND p_path LIKE p_user_id::text || '/%'
     AND p_path NOT LIKE '%..%';
$function$;

REVOKE ALL ON FUNCTION public.call_recording_target(uuid, text, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.attach_call_recording(uuid, uuid, text)  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.call_recording_target(uuid, text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.attach_call_recording(uuid, uuid, text)  TO service_role;

NOTIFY pgrst, 'reload schema';

-- VERIFY: private bucket exists, functions are service-only.
SELECT (SELECT count(*) FROM storage.buckets WHERE id = 'call-recordings' AND public = false)                          AS bucket_expect_1,
       has_function_privilege('authenticated', 'public.attach_call_recording(uuid, uuid, text)', 'EXECUTE')::int      AS authenticated_expect_0;
