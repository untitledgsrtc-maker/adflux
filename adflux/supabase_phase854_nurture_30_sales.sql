-- Phase 854 · Nurture check-in: 30 days for sales, 15 for telecallers (12-12-2026)
-- Owner decision (sales_minimal.html "Maybe later" = 30 days). Phase 848 set 15 for everyone;
-- telecallers keep 15. Only the interval + note change; the rest is byte-identical to Phase 848.
-- Idempotent (CREATE OR REPLACE). No schema change.

CREATE OR REPLACE FUNCTION public.spawn_nurture_followup(p_lead_id uuid, p_owner uuid, p_base date, p_cadence_type text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_prev_seq int;
  v_days int;
BEGIN
  SELECT COALESCE(MAX(sequence), 0) INTO v_prev_seq
    FROM public.follow_ups
   WHERE lead_id = p_lead_id AND cadence_type = p_cadence_type;

  -- Phase 854: telecallers 15 days, everyone else (sales) 30.
  SELECT CASE WHEN u.team_role = 'telecaller' THEN 15 ELSE 30 END INTO v_days
    FROM public.users u WHERE u.id = p_owner;
  v_days := COALESCE(v_days, 30);

  INSERT INTO public.follow_ups (
    lead_id, assigned_to, follow_up_date, follow_up_time,
    note, auto_generated, sequence, cadence_type, action_hint
  ) VALUES (
    p_lead_id, p_owner,
    public.next_workday(p_base + make_interval(days => v_days)),
    '10:00:00',
    'Auto: ' || v_days || '-day check-in',
    true, v_prev_seq + 1, p_cadence_type, 'General check-in'
  );
END $function$;

-- VERIFY: expect has_854 = true
SELECT pg_get_functiondef('public.spawn_nurture_followup'::regproc) LIKE '%Phase 854%' AS has_854;
