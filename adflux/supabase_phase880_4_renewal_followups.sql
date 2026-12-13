-- Phase 880.4 · Renewal follow-up 30 days before a won campaign ends (owner, 13-12-2026)
--
-- One follow_ups row per won quote, made the day its campaign_end_date is 30 days away
-- (or today for campaigns already inside the 30 days), for whoever made the quote
-- (if they have left: the lead's owner). Shows on the Today page that day (Phase 880.3
-- NoLeadFollowUps) and on Follow-ups until marked done.
--
-- Kept WITHOUT lead_id, like payment collection rows (Phase 814): the lead is Won, so the
-- Today queue (Won leads skipped) would hide it, and the block-on-won / auto-close rules
-- would close it. With lead_id NULL: no instant push (tg_push_on_followup_due needs a lead),
-- followup_after_done and close_followups_after_real_call skip it.
--
-- Idempotent: one renewal row per quote ever (NOT EXISTS on quote_id + 'Renewal:' note);
-- cron re-schedule drops the old job first.

-- 1. The fill-lead trigger must not give renewal rows a lead (same as payment rows).
CREATE OR REPLACE FUNCTION public.followup_fill_lead_from_quote()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.lead_id IS NOT NULL OR NEW.quote_id IS NULL
     OR COALESCE(NEW.note, '') LIKE 'Payment collection%'
     OR COALESCE(NEW.note, '') LIKE 'Renewal:%' THEN
    RETURN NEW;
  END IF;
  BEGIN
    SELECT q.lead_id INTO NEW.lead_id FROM public.quotes q WHERE q.id = NEW.quote_id;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'followup_fill_lead_from_quote skipped for quote %: %', NEW.quote_id, SQLERRM;
  END;
  RETURN NEW;
END $function$;

-- 2. Daily maker.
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
       AND q.campaign_end_date BETWEEN v_today AND v_today + 30
       AND COALESCE(cu.id, ou.id) IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.follow_ups f
                        WHERE f.quote_id = q.id AND f.note LIKE 'Renewal:%')
    RETURNING 1)
  SELECT count(*) INTO v_n FROM c;
  RETURN v_n;
END $function$;

REVOKE EXECUTE ON FUNCTION public.spawn_renewal_followups() FROM PUBLIC, anon, authenticated;

-- 3. Every day 7:00 AM IST (01:30 UTC), before the 9:00 AM follow-up digest.
DO $$
BEGIN
  PERFORM cron.unschedule('renewal-followups') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'renewal-followups');
  PERFORM cron.schedule('renewal-followups', '30 1 * * *', 'SELECT public.spawn_renewal_followups();');
END $$;

-- 4. First run now (campaigns already inside the 30 days).
SELECT public.spawn_renewal_followups() AS renewal_rows_made;

NOTIFY pgrst, 'reload schema';

-- VERIFY:
-- SELECT count(*) FROM follow_ups WHERE note LIKE 'Renewal:%' AND lead_id IS NULL;      -- = rows made (13-14 on 13 Dec)
-- SELECT count(*) FROM follow_ups WHERE note LIKE 'Renewal:%' AND lead_id IS NOT NULL;  -- 0
-- SELECT jobname, schedule FROM cron.job WHERE jobname = 'renewal-followups';            -- 1 row, '30 1 * * *'
-- SELECT public.spawn_renewal_followups();                                               -- 0 on a second run
