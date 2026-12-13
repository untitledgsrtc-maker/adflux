-- ============================================================================
-- supabase_phase848_followup_flow_fixes.sql  (12-12-2026, owner approved)
-- ============================================================================
-- Sales follow-up audit fixes (reports/Sales follow up flow audit.md):
--  1. Quote follow-ups no longer born OPEN on Lost/Won leads: the Phase 814 lead fill
--     now runs BEFORE the Lost/Won check (trigger renamed _z_ -> _a_). Payment rows are
--     still skipped by the fill, so they stay quote-only and open until paid.
--  2. Rep books a date on a Lost lead -> lead reopens to Working + reopened_at/by tag
--     (canonical db/functions/followup_block_on_lost_lead.sql). No 9-row intro cadence
--     on such a reopen (canonical db/functions/lead_stage_change_cadence.sql).
--  3. Nurture check-in 30 -> 15 days ('Auto: 15-day check-in').
--  4. One lost quote no longer kills a lead while another quote on it is sent/negotiating.
--  5. Heal: close the open follow-ups already sitting on Lost/Won leads (15 on 12-12).
-- Idempotent. Canonical function bodies are copied below; edit the canonical files.
-- ============================================================================

ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS reopened_at timestamptz;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS reopened_by uuid;

-- (canonical) db/functions/followup_block_on_lost_lead.sql
CREATE OR REPLACE FUNCTION public.followup_block_on_lost_lead()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_stage text; v_dnc boolean; v_reopened boolean := false;
BEGIN
  IF NEW.lead_id IS NULL OR NEW.is_done IS TRUE THEN
    RETURN NEW;
  END IF;
  BEGIN
    SELECT l.stage, l.do_not_call INTO v_stage, v_dnc FROM public.leads l WHERE l.id = NEW.lead_id;
    IF v_stage = 'Lost' THEN
      -- Phase 848 (owner 12-12-2026): a date the rep books HIMSELF on a Lost lead reopens it
      -- (stage Working + reopened_at/by tag) instead of vanishing. System/auto rows stay born-closed.
      IF auth.uid() IS NOT NULL AND NEW.assigned_to = auth.uid()
         AND COALESCE(NEW.auto_generated, false) = false
         AND COALESCE(v_dnc, false) = false
         AND COALESCE(NEW.note, '') NOT LIKE 'Auto%'
         AND COALESCE(NEW.note, '') NOT LIKE 'HOT —%'
         AND COALESCE(NEW.note, '') NOT LIKE 'New lead handed to you%'
         AND COALESCE(NEW.note, '') NOT LIKE 'Payment collection%' THEN
        BEGIN
          PERFORM set_config('app.lead_reopen', '1', true);   -- lead_stage_change_cadence: no lead_intro spawn
          UPDATE public.leads
             SET stage = 'Working', reopened_at = now(), reopened_by = auth.uid(), updated_at = now()
           WHERE id = NEW.lead_id;
          PERFORM set_config('app.lead_reopen', '', true);
          v_reopened := true;
        EXCEPTION WHEN OTHERS THEN
          RAISE WARNING 'followup_block_on_lost_lead reopen failed for lead %: %', NEW.lead_id, SQLERRM;
        END;
      END IF;
      IF NOT v_reopened THEN
        NEW.is_done   := true;
        NEW.done_at   := COALESCE(NEW.done_at, now());
        NEW.done_note := COALESCE(NEW.done_note, 'Auto-closed: lead is Lost (Phase 174)');
      END IF;
    ELSIF v_stage = 'Won'
          AND COALESCE(NEW.note, '') NOT LIKE 'HOT —%'
          AND COALESCE(NEW.note, '') NOT LIKE 'New lead handed to you%' THEN
      -- Phase 356: Won = done. HOT tasks (WhatsApp buying intent) are exempt.
      NEW.is_done   := true;
      NEW.done_at   := COALESCE(NEW.done_at, now());
      NEW.done_note := COALESCE(NEW.done_note, 'Auto-closed: lead is Won (Phase 356)');
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'followup_block_on_lost_lead skipped for lead %: %', NEW.lead_id, SQLERRM;
  END;
  RETURN NEW;
END $function$;

-- (canonical) db/functions/lead_stage_change_cadence.sql
CREATE OR REPLACE FUNCTION public.lead_stage_change_cadence()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  -- Phase 333: owner = assigned_to, THEN telecaller_id, THEN created_by (see header). A telecaller-
  -- owned lead has assigned_to NULL; falling straight to created_by gave every cadence follow-up to
  -- the ORIGINAL CREATOR (admin importer / the TC it was reassigned away from).
  v_owner uuid := COALESCE(NEW.assigned_to, NEW.telecaller_id, NEW.created_by);
BEGIN
  IF NEW.stage = OLD.stage THEN RETURN NEW; END IF;
  IF v_owner IS NULL THEN RETURN NEW; END IF;

  IF NEW.stage = 'Won' THEN
    PERFORM public.cancel_lead_cadence(NEW.id,
      ARRAY['lead_intro','quote_chase','nurture','lost_nurture']);
    RETURN NEW;
  END IF;

  -- PHASE-128.3: cleanup first, unconditionally (pause must never
  -- preserve stale chase rows).
  IF NEW.stage = 'QuoteSent' AND OLD.stage IN ('New','Working') THEN
    PERFORM public.cancel_lead_cadence(NEW.id, ARRAY['lead_intro']);
  ELSIF NEW.stage = 'Nurture' AND OLD.stage <> 'Nurture' THEN
    PERFORM public.cancel_lead_cadence(NEW.id,
      ARRAY['lead_intro','quote_chase','lost_nurture']);
  ELSIF NEW.stage = 'Lost' AND OLD.stage <> 'Lost' THEN
    PERFORM public.cancel_lead_cadence(NEW.id,
      ARRAY['lead_intro','quote_chase','nurture']);
  ELSIF NEW.stage IN ('New','Working') AND OLD.stage IN ('Nurture','Lost') THEN
    PERFORM public.cancel_lead_cadence(NEW.id, ARRAY['nurture','lost_nurture']);
  END IF;

  -- Spawns stay pause-gated (33D.6 contract).
  IF NEW.cadence_paused THEN RETURN NEW; END IF;

  IF NEW.stage = 'QuoteSent' AND OLD.stage IN ('New','Working') THEN
    PERFORM public.spawn_quote_chase_cadence(NEW.id, v_owner, CURRENT_DATE);
  ELSIF NEW.stage = 'Nurture' AND OLD.stage <> 'Nurture' THEN
    PERFORM public.spawn_nurture_followup(NEW.id, v_owner, CURRENT_DATE, 'nurture');
  ELSIF NEW.stage = 'Lost' AND OLD.stage <> 'Lost' THEN
    PERFORM public.spawn_nurture_followup(NEW.id, v_owner, CURRENT_DATE, 'lost_nurture');
  ELSIF NEW.stage IN ('New','Working') AND OLD.stage IN ('Nurture','Lost')
        AND COALESCE(current_setting('app.lead_reopen', true), '') <> '1' THEN   -- Phase 848: rep-booked reopen keeps only his own date
    PERFORM public.spawn_lead_intro_cadence(NEW.id, v_owner, CURRENT_DATE);
  END IF;

  RETURN NEW;
END $function$;


-- 1. Fill lead_id from the quote FIRST (BEFORE triggers fire in name order).
DROP TRIGGER IF EXISTS trg_followup_z_fill_lead ON public.follow_ups;
DROP TRIGGER IF EXISTS trg_followup_a_fill_lead ON public.follow_ups;
CREATE TRIGGER trg_followup_a_fill_lead
  BEFORE INSERT ON public.follow_ups
  FOR EACH ROW EXECUTE FUNCTION public.followup_fill_lead_from_quote();

-- 3. Nurture check-in at 15 days.
CREATE OR REPLACE FUNCTION public.spawn_nurture_followup(p_lead_id uuid, p_owner uuid, p_base date, p_cadence_type text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_prev_seq int;
BEGIN
  SELECT COALESCE(MAX(sequence), 0) INTO v_prev_seq
    FROM public.follow_ups
   WHERE lead_id = p_lead_id AND cadence_type = p_cadence_type;

  INSERT INTO public.follow_ups (
    lead_id, assigned_to, follow_up_date, follow_up_time,
    note, auto_generated, sequence, cadence_type, action_hint
  ) VALUES (
    p_lead_id, p_owner,
    public.next_workday(p_base + INTERVAL '15 days'),   -- Phase 848: was 30
    '10:00:00',
    'Auto: 15-day check-in',
    true, v_prev_seq + 1, p_cadence_type, 'General check-in'
  );
END $function$;

-- 4. Quote lost -> lead Lost only when no OTHER quote on the lead is still sent/negotiating.
CREATE OR REPLACE FUNCTION public.quote_status_propagate_to_lead()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF NEW.lead_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.status = 'won' THEN
    UPDATE public.leads
       SET stage          = 'Won',
           expected_value = COALESCE(NEW.total_amount, expected_value),
           updated_at     = now()
     WHERE id = NEW.lead_id
       AND stage NOT IN ('Won', 'Lost');
  ELSIF NEW.status = 'lost' THEN
    UPDATE public.leads
       SET stage       = 'Lost',
           lost_reason = COALESCE(lost_reason, 'NoNeed'),
           updated_at  = now()
     WHERE id = NEW.lead_id
       AND stage NOT IN ('Won', 'Lost')
       AND NOT EXISTS (SELECT 1 FROM public.quotes q2                       -- Phase 848
                        WHERE q2.lead_id = NEW.lead_id AND q2.id <> NEW.id
                          AND q2.status IN ('sent', 'negotiating'));
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.quote_status_propagate_on_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.lead_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.status = 'won' THEN
    UPDATE public.leads
       SET stage='Won',
           expected_value = COALESCE(NEW.total_amount, expected_value),
           updated_at = now()
     WHERE id = NEW.lead_id AND stage NOT IN ('Won','Lost');
  ELSIF NEW.status = 'lost' THEN
    UPDATE public.leads
       SET stage='Lost',
           lost_reason = COALESCE(lost_reason, 'NoNeed'),
           updated_at = now()
     WHERE id = NEW.lead_id AND stage NOT IN ('Won','Lost')
       AND NOT EXISTS (SELECT 1 FROM public.quotes q2                       -- Phase 848
                        WHERE q2.lead_id = NEW.lead_id AND q2.id <> NEW.id
                          AND q2.status IN ('sent', 'negotiating'));
  END IF;
  RETURN NEW;
END; $function$;

-- 5. Heal: open follow-ups already on Lost / Won leads (payment rows are quote-only, untouched).
UPDATE public.follow_ups f
   SET is_done = true, done_at = now(),
       done_note = 'Auto-closed: lead is ' || l.stage || ' (Phase 848 heal)'
  FROM public.leads l
 WHERE l.id = f.lead_id AND f.is_done = false
   AND l.stage IN ('Lost', 'Won')
   AND COALESCE(f.note, '') NOT LIKE 'HOT —%'
   AND COALESCE(f.note, '') NOT LIKE 'New lead handed to you%'
   AND COALESCE(f.note, '') NOT LIKE 'Payment collection%'
   AND COALESCE(f.note, '') NOT LIKE 'Renewal:%';  -- Phase 880.4

NOTIFY pgrst, 'reload schema';

-- VERIFY (expect: 1 / 0 / true,true / true / 0)
-- SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_followup_a_fill_lead';                -- 1
-- SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_followup_z_fill_lead';                -- 0
-- SELECT prosrc LIKE '%app.lead_reopen%' FROM pg_proc WHERE proname IN ('followup_block_on_lost_lead','lead_stage_change_cadence'); -- true,true
-- SELECT prosrc LIKE '%15 days%' FROM pg_proc WHERE proname = 'spawn_nurture_followup';     -- true
-- SELECT count(*) FROM follow_ups f JOIN leads l ON l.id = f.lead_id
--  WHERE NOT f.is_done AND l.stage IN ('Lost','Won')
--    AND COALESCE(f.note,'') NOT LIKE 'HOT —%' AND COALESCE(f.note,'') NOT LIKE 'New lead handed to you%'; -- 0
