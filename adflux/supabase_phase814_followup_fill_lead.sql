-- ============================================================================
-- supabase_phase814_followup_fill_lead.sql  (10-12-2026)
-- ============================================================================
-- Problem: quote follow-ups were saved with quote_id but no lead_id even when the
-- quote belongs to a lead (auto_create_followup's "Auto follow-up after quote sent"
-- row, rep-typed quote follow-ups from useFollowUps.createFollowUp). Without
-- lead_id the Call button only dials: no call log, no outcome sheet, no close.
--
-- Fix (every creator, now and future): BEFORE INSERT fills lead_id from
-- quotes.lead_id when it is missing. One-time backfill of the open rows.
--
-- EXCLUDED on purpose: 'Payment collection%' rows. With a lead_id they would be
-- closed at birth by trg_followup_block_on_lost_lead (lead is Won when payment
-- chasing starts) and by every call-outcome save on that lead. Payment reminders
-- must stay open until paid (Phase 130/134).
--
-- Trigger name starts with "trg_followup_z" so it runs AFTER
-- trg_followup_block_on_lost_lead (BEFORE triggers fire in name order): the
-- block rule keeps seeing lead_id NULL for these rows exactly as today, so no
-- new row is auto-closed that wasn't before. Cheap: returns at once when
-- lead_id is set (every call-outcome save) or quote_id is null.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.followup_fill_lead_from_quote()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.lead_id IS NOT NULL OR NEW.quote_id IS NULL
     OR COALESCE(NEW.note, '') LIKE 'Payment collection%'
     OR COALESCE(NEW.note, '') LIKE 'Renewal:%' THEN  -- Phase 880.4
    RETURN NEW;
  END IF;
  BEGIN
    SELECT q.lead_id INTO NEW.lead_id FROM public.quotes q WHERE q.id = NEW.quote_id;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'followup_fill_lead_from_quote skipped for quote %: %', NEW.quote_id, SQLERRM;
  END;
  RETURN NEW;
END $function$;

DROP TRIGGER IF EXISTS trg_followup_z_fill_lead ON public.follow_ups;
CREATE TRIGGER trg_followup_z_fill_lead
  BEFORE INSERT ON public.follow_ups
  FOR EACH ROW EXECUTE FUNCTION public.followup_fill_lead_from_quote();

-- One-time backfill: open, non-payment rows whose quote has a lead (122 on 10-12-2026).
UPDATE public.follow_ups f
   SET lead_id = q.lead_id
  FROM public.quotes q
 WHERE q.id = f.quote_id
   AND f.lead_id IS NULL
   AND q.lead_id IS NOT NULL
   AND f.is_done = false
   AND COALESCE(f.note, '') NOT LIKE 'Payment collection%'
   AND COALESCE(f.note, '') NOT LIKE 'Renewal:%';  -- Phase 880.4

NOTIFY pgrst, 'reload schema';

-- VERIFY (expect: trigger present; 0 open non-payment rows missing lead; payment rows untouched ~49)
-- SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_followup_z_fill_lead';                       -- 1
-- SELECT count(*) FROM follow_ups f JOIN quotes q ON q.id = f.quote_id
--  WHERE f.lead_id IS NULL AND NOT f.is_done AND q.lead_id IS NOT NULL
--    AND COALESCE(f.note,'') NOT LIKE 'Payment collection%'
   AND COALESCE(f.note, '') NOT LIKE 'Renewal:%';  -- Phase 880.4                                         -- 0
-- SELECT count(*) FROM follow_ups WHERE lead_id IS NULL AND NOT is_done AND note LIKE 'Payment collection%'; -- ~49
