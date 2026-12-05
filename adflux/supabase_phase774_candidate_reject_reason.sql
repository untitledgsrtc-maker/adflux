-- Phase 774 (05-12-2026) - owner: rejecting a candidate needs a reason, shown on the card and editable.
-- Additive: three nullable columns + a guard. Existing rejected candidates keep working (no reason needed
-- until their stage changes again or the reason is edited).
BEGIN;
ALTER TABLE public.hr_candidates ADD COLUMN IF NOT EXISTS reject_reason text;
ALTER TABLE public.hr_candidates ADD COLUMN IF NOT EXISTS rejected_at   timestamptz;
ALTER TABLE public.hr_candidates ADD COLUMN IF NOT EXISTS rejected_by   uuid REFERENCES public.users(id) ON DELETE SET NULL;

-- Moving a candidate INTO 'rejected' needs a reason (at least 3 characters); who / when are stamped here.
CREATE OR REPLACE FUNCTION public.hr_candidate_reject_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.stage = 'rejected' AND (TG_OP = 'INSERT' OR OLD.stage IS DISTINCT FROM 'rejected') THEN
    IF length(btrim(COALESCE(NEW.reject_reason, ''))) < 3 THEN
      RAISE EXCEPTION 'Write why this candidate is rejected.' USING ERRCODE = '23514';
    END IF;
    NEW.rejected_at := now();
    NEW.rejected_by := auth.uid();
  END IF;
  RETURN NEW;
END $function$;

DROP TRIGGER IF EXISTS trg_hr_candidate_reject_guard ON public.hr_candidates;
CREATE TRIGGER trg_hr_candidate_reject_guard BEFORE INSERT OR UPDATE OF stage ON public.hr_candidates
  FOR EACH ROW EXECUTE FUNCTION public.hr_candidate_reject_guard();
COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY (expect cols = 3, trigger = 1):
-- SELECT (SELECT count(*) FROM information_schema.columns WHERE table_name='hr_candidates' AND column_name IN ('reject_reason','rejected_at','rejected_by')) cols,
--        (SELECT count(*) FROM pg_trigger WHERE tgname='trg_hr_candidate_reject_guard') trg;
