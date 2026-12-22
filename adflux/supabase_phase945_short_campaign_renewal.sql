-- Phase 945 · Renewal reminder 7 days before end for short campaigns (owner, 22-12-2026)
--
-- Phase 880.4 made a renewal reminder once a won campaign's end was 30 days away.
-- A one-month campaign is inside that window the day it is won, so a fresh renewal
-- (e.g. UA-2026-1057, UA-2026-1097) showed "Renewal due" straight away.
-- New rule: campaigns of 45 days or less get the reminder 7 days before they end;
-- longer campaigns keep 30 days. Unknown start date = 30 days (old behaviour).
-- Idempotent: CREATE OR REPLACE + an UPDATE that only moves rows still too early.

-- 1. Daily maker with the new window.
CREATE OR REPLACE FUNCTION public.spawn_renewal_followups()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date; v_n integer;
BEGIN
  WITH c AS (
    INSERT INTO public.follow_ups (quote_id, assigned_to, follow_up_date, note, is_done, auto_generated)
    SELECT q.id,
           COALESCE(cu.id, ou.id),
           v_today,
           'Renewal: campaign ends ' || to_char(q.campaign_end_date, 'DD Mon YYYY')
             || ' (' || COALESCE(q.quote_number, 'quote') || ') · '
             || COALESCE(NULLIF(q.client_company, ''), NULLIF(q.client_name, ''), 'client'),
           false, true
      FROM public.quotes q
      LEFT JOIN public.users cu ON cu.id = q.created_by AND cu.is_active
      LEFT JOIN public.leads l ON l.id = q.lead_id
      LEFT JOIN public.users ou ON ou.id = COALESCE(l.assigned_to, l.telecaller_id) AND ou.is_active
     WHERE q.status = 'won'
       AND q.campaign_end_date BETWEEN v_today AND v_today +
           CASE WHEN q.campaign_start_date IS NOT NULL
                 AND q.campaign_end_date - q.campaign_start_date <= 45 THEN 7 ELSE 30 END
       AND COALESCE(cu.id, ou.id) IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.follow_ups f
                        WHERE f.quote_id = q.id AND f.note LIKE 'Renewal:%')
    RETURNING 1)
  SELECT count(*) INTO v_n FROM c;
  RETURN v_n;
END $function$;

REVOKE EXECUTE ON FUNCTION public.spawn_renewal_followups() FROM PUBLIC, anon, authenticated;

-- 2. Open reminders on short campaigns made too early: move them to 7 days before end.
UPDATE public.follow_ups f
   SET follow_up_date = q.campaign_end_date - 7
  FROM public.quotes q
 WHERE q.id = f.quote_id
   AND f.note LIKE 'Renewal:%'
   AND NOT f.is_done
   AND q.campaign_start_date IS NOT NULL
   AND q.campaign_end_date - q.campaign_start_date <= 45
   AND f.follow_up_date < q.campaign_end_date - 7;

NOTIFY pgrst, 'reload schema';

-- VERIFY:
-- SELECT q.quote_number, f.follow_up_date FROM follow_ups f JOIN quotes q ON q.id = f.quote_id
--  WHERE f.note LIKE 'Renewal:%' AND q.quote_number IN ('UA-2026-1057','UA-2026-1097');
--   -- 1057 -> 2027-01-07, 1097 -> 2027-01-14
-- SELECT public.spawn_renewal_followups();  -- 0 (both quotes already have a row)
