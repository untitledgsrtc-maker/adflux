-- Phase 749 - call recording diagnostics from the phone (app 0.97.2).
-- Recordings arrive from one phone only and nothing on the server says why the others
-- do not. The app now reports, with its settings report: which folders on the phone hold
-- audio from the last week, the newest recorder files it sees, and what its last
-- recording run did (found no file / call not wanted / send failed / sent). Stored as
-- plain text on the phone's device_health row. Idempotent.
ALTER TABLE public.device_health ADD COLUMN IF NOT EXISTS diag text;

CREATE OR REPLACE FUNCTION public.record_device_diag(p_user_id uuid, p_device_id text, p_diag text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  UPDATE public.device_health SET diag = left(p_diag, 2000)
   WHERE user_id = p_user_id AND device_id = left(p_device_id, 80);
$function$;
REVOKE ALL ON FUNCTION public.record_device_diag(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_device_diag(uuid, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';

-- VERIFY
SELECT (SELECT count(*) FROM information_schema.columns WHERE table_name = 'device_health' AND column_name = 'diag')::int AS column_expect_1,
       has_function_privilege('authenticated', 'public.record_device_diag(uuid, text, text)', 'EXECUTE')::int AS client_can_call_expect_0;
