-- ============================================================================
-- db/functions/call_log_rescore.sql — CANONICAL HOME (Phase 833, 2026-12-12)
-- ============================================================================
-- Owner decision 12 Dec 2026: a telecaller's daily score counts answered calls only
-- (call_logs >= 10 s, not missed, tied to a lead; see compute_daily_score.sql). The
-- phone's call scan can write or fill in that row AFTER the outcome was saved, so a
-- call_logs insert, or an update of duration / direction / lead, re-scores the
-- telecaller for that IST day. Sales reps are skipped (their score counts meetings).
-- Never blocks a call_logs write: any scoring error is swallowed.
-- REVERT: DROP TRIGGER IF EXISTS trg_call_log_rescore ON public.call_logs;
-- ============================================================================

CREATE OR REPLACE FUNCTION public.call_log_rescore()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.user_id IS NULL OR NEW.call_at IS NULL THEN RETURN NEW; END IF;
  -- an insert under 10 s cannot change the count (tel-tap audit rows land here at 0 s)
  IF TG_OP = 'INSERT' AND COALESCE(NEW.duration_seconds, 0) < 10 THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = NEW.user_id AND u.team_role = 'telecaller') THEN
    RETURN NEW;
  END IF;
  BEGIN
    PERFORM public.compute_daily_score(NEW.user_id, (NEW.call_at AT TIME ZONE 'Asia/Kolkata')::date);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'call_log_rescore skipped: %', SQLERRM;
  END;
  RETURN NEW;
END $function$;

DROP TRIGGER IF EXISTS trg_call_log_rescore ON public.call_logs;
CREATE TRIGGER trg_call_log_rescore
  AFTER INSERT OR UPDATE OF duration_seconds, direction, lead_id ON public.call_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.call_log_rescore();

NOTIFY pgrst, 'reload schema';

-- VERIFY:
-- SELECT tgname FROM pg_trigger WHERE tgname = 'trg_call_log_rescore';   -- 1 row
