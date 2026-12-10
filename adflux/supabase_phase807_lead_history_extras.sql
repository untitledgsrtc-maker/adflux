-- Phase 807 - a lead's current owner sees the FULL call + presentation history on that lead.
-- call_logs / presentation_sessions RLS stays "own rows only" on purpose: the telecaller's
-- calls-today count, connect rate and score read call_logs through RLS, so widening the
-- table would count another rep's calls as hers. This read-only function answers only for
-- one lead, only to its current owner (telecaller_id / assigned_to) or admin / co_owner.
-- Idempotent: CREATE OR REPLACE + REVOKE/GRANT. No table, column, trigger or policy change.

CREATE OR REPLACE FUNCTION public.get_lead_history_extras(p_lead_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid  uuid := auth.uid();
  v_role text;
BEGIN
  IF v_uid IS NULL OR p_lead_id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT role INTO v_role FROM public.users WHERE id = v_uid AND is_active = true;
  IF v_role IS NULL THEN
    RETURN NULL;
  END IF;
  IF v_role NOT IN ('admin', 'co_owner') AND NOT EXISTS (
       SELECT 1 FROM public.leads l
        WHERE l.id = p_lead_id
          AND (l.telecaller_id = v_uid OR l.assigned_to = v_uid)) THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'calls', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'call_at', c.call_at, 'duration_seconds', c.duration_seconds,
               'direction', c.direction, 'user_name', u.name) ORDER BY c.call_at DESC)
        FROM (SELECT * FROM public.call_logs
               WHERE lead_id = p_lead_id AND duration_seconds >= 10
               ORDER BY call_at DESC LIMIT 200) c
        LEFT JOIN public.users u ON u.id = c.user_id), '[]'::jsonb),
    'presentations', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', p.id, 'ended_at', p.ended_at, 'duration_seconds', p.duration_seconds,
               'user_name', u.name) ORDER BY p.ended_at DESC)
        FROM (SELECT * FROM public.presentation_sessions
               WHERE lead_id = p_lead_id
               ORDER BY ended_at DESC NULLS LAST LIMIT 20) p
        LEFT JOIN public.users u ON u.id = p.user_id), '[]'::jsonb)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_lead_history_extras(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_lead_history_extras(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect 1 row, prosecdef = true, anon_can_execute = false
SELECT p.proname, p.prosecdef,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_execute
  FROM pg_proc p
 WHERE p.proname = 'get_lead_history_extras' AND p.pronamespace = 'public'::regnamespace;
