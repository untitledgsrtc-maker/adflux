-- Phase 906: a training list closes by itself when every step is done.
-- Steps are ticked in 3 screens (MyOnboardingV2, HROnboardingV2, OfferSheets joining list),
-- so the rule lives here once. Unticking a step opens the list again.
-- "Every step" = every ACTIVE step of the run's template has a progress row with status 'done'.
-- Idempotent: CREATE OR REPLACE + DROP TRIGGER IF EXISTS.

CREATE OR REPLACE FUNCTION public.onboarding_run_sync_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_run   uuid := COALESCE(NEW.run_id, OLD.run_id);
  v_total int;
  v_done  int;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE p.status = 'done')
    INTO v_total, v_done
    FROM public.onboarding_runs r
    JOIN public.onboarding_steps s ON s.template_id = r.template_id AND s.is_active
    LEFT JOIN public.onboarding_progress p ON p.run_id = r.id AND p.step_id = s.id
   WHERE r.id = v_run;

  UPDATE public.onboarding_runs
     SET status = CASE WHEN v_total > 0 AND v_done = v_total THEN 'complete' ELSE 'active' END
   WHERE id = v_run
     AND status IS DISTINCT FROM CASE WHEN v_total > 0 AND v_done = v_total THEN 'complete' ELSE 'active' END;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_onboarding_progress_sync_run ON public.onboarding_progress;
CREATE TRIGGER trg_onboarding_progress_sync_run
  AFTER INSERT OR UPDATE OF status OR DELETE ON public.onboarding_progress
  FOR EACH ROW EXECUTE FUNCTION public.onboarding_run_sync_status();

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect trigger_present = 1, and no active run with every step done (stuck = 0).
-- SELECT count(*) AS trigger_present FROM pg_trigger WHERE tgname = 'trg_onboarding_progress_sync_run';
-- SELECT count(*) AS stuck FROM onboarding_runs r
--  WHERE r.status = 'active'
--    AND EXISTS (SELECT 1 FROM onboarding_steps s WHERE s.template_id = r.template_id AND s.is_active)
--    AND NOT EXISTS (SELECT 1 FROM onboarding_steps s
--                     LEFT JOIN onboarding_progress p ON p.run_id = r.id AND p.step_id = s.id
--                     WHERE s.template_id = r.template_id AND s.is_active AND p.status IS DISTINCT FROM 'done');
