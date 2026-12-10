-- supabase_phase810_leads_chance_facts.sql  (Phase 810, 10 Dec 2026)
--
-- Owner: show the Buying chance ring on every row of the telecaller Leads list (/tc/leads).
-- The lead page works the score out from many lookups per lead; for a list of 50 that would
-- be hundreds of calls. This read-only function returns the same facts for up to 200 leads in
-- one call. The score itself stays in src/utils/buyingChance.js (one rule set for both pages).
--
-- Facts mirror TcLeadV2.load() exactly:
--   activities = the lead's latest 40 lead_activities, status_change excluded (any rep)
--   calls      = every rep's call_logs on the lead, >= 10 s, not missed (latest 200)
--   quotes     = every quote on the lead
-- Gate (same as Phase 807 get_lead_history_extras): rows only for leads the caller owns
-- (telecaller_id / assigned_to) or for admin / co_owner. Display only; never feeds pay.
-- Additive: new function, no table, trigger or policy touched.

CREATE OR REPLACE FUNCTION public.get_leads_chance_facts(p_ids uuid[])
RETURNS TABLE (
  lead_id uuid, quotes int, interested boolean, longest_talk int, talked_7d boolean,
  email boolean, wa boolean, present boolean, no_answers int, not_interested boolean)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid  uuid := auth.uid();
  v_role text;
BEGIN
  IF v_uid IS NULL OR p_ids IS NULL THEN RETURN; END IF;
  SELECT u.role INTO v_role FROM public.users u WHERE u.id = v_uid AND u.is_active = true;
  IF v_role IS NULL THEN RETURN; END IF;

  RETURN QUERY
  WITH ids AS (
    SELECT l.id FROM public.leads l
     WHERE l.id = ANY (p_ids[1:200])
       AND (v_role IN ('admin', 'co_owner') OR l.telecaller_id = v_uid OR l.assigned_to = v_uid)
  ), acts AS (
    SELECT a.lead_id, a.activity_type, a.outcome, a.created_at,
           row_number() OVER (PARTITION BY a.lead_id ORDER BY a.created_at DESC) AS rn
      FROM public.lead_activities a
     WHERE a.lead_id IN (SELECT id FROM ids) AND a.activity_type <> 'status_change'
  ), a40 AS (SELECT * FROM acts WHERE rn <= 40),
  calout AS (
    SELECT a40.*, row_number() OVER (PARTITION BY a40.lead_id ORDER BY a40.created_at DESC) AS crn
      FROM a40 WHERE a40.activity_type = 'call' AND a40.outcome IS NOT NULL
  ), cl AS (
    SELECT c.lead_id, c.duration_seconds, c.call_at, c.direction,
           row_number() OVER (PARTITION BY c.lead_id ORDER BY c.call_at DESC) AS rn
      FROM public.call_logs c
     WHERE c.lead_id IN (SELECT id FROM ids) AND c.duration_seconds >= 10
  ), cl200 AS (SELECT * FROM cl WHERE rn <= 200 AND direction IS DISTINCT FROM 'missed')
  SELECT i.id,
    (SELECT count(*)::int FROM public.quotes q WHERE q.lead_id = i.id),
    EXISTS (SELECT 1 FROM calout x WHERE x.lead_id = i.id AND x.outcome = 'positive'),
    COALESCE((SELECT max(y.duration_seconds)::int FROM cl200 y WHERE y.lead_id = i.id), 0),
    EXISTS (SELECT 1 FROM cl200 y WHERE y.lead_id = i.id AND y.call_at >= now() - interval '7 days')
      OR EXISTS (SELECT 1 FROM calout x WHERE x.lead_id = i.id AND x.outcome <> 'no_answer' AND x.created_at >= now() - interval '7 days'),
    EXISTS (SELECT 1 FROM a40 WHERE a40.lead_id = i.id AND a40.activity_type = 'email'),
    EXISTS (SELECT 1 FROM a40 WHERE a40.lead_id = i.id AND a40.activity_type = 'whatsapp'),
    EXISTS (SELECT 1 FROM public.presentation_sessions p WHERE p.lead_id = i.id),
    (SELECT count(*)::int FROM calout x WHERE x.lead_id = i.id AND x.outcome = 'no_answer'),
    EXISTS (SELECT 1 FROM calout x WHERE x.lead_id = i.id AND x.crn = 1 AND x.outcome = 'negative')
  FROM ids i;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_leads_chance_facts(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_leads_chance_facts(uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect 1 row, prosecdef = true, anon_can_execute = false
SELECT p.proname, p.prosecdef, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_execute
  FROM pg_proc p
 WHERE p.proname = 'get_leads_chance_facts' AND p.pronamespace = 'public'::regnamespace;
