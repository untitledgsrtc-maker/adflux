-- supabase_phase780_salary_history.sql
--
-- Phase 780 (05-12-2026) — "Change salary from a month". Owner decision 05-12-2026.
--
-- Before: one live number (staff_incentive_profiles.monthly_salary). Changing it
-- re-priced EVERY month, paid ones included.
-- After:
--   * salary_history: one row per (person, month it starts from).
--   * salary_for_month(user, month): the history row in force for that month;
--     no history -> the profile salary, exactly as before (so nobody's pay moves
--     until a salary is actually changed).
--   * monthly_score + earned_incentive_for read salary_for_month instead of the
--     profile (compute_monthly_salary / _compute_monthly_salary_base / score_history
--     / pay_regression_check all go through monthly_score, so they follow).
--   * set_salary_from_month(): the one way the app sets a dated salary. Refuses a
--     month that is already paid (or any later paid month) and more than 3 months
--     ahead. Keeps the profile's "current salary" in step for screens that read it.
--   * Any other screen that edits the profile salary directly keeps working: a
--     trigger records it as "from this month" (old salary kept for earlier months).
--   * sync_current_salaries(): daily 00:10 IST, moves the profile salary when a
--     future-dated change reaches its month.
--
-- Idempotent. Owner can re-run safely.

BEGIN;

CREATE TABLE IF NOT EXISTS public.salary_history (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  monthly_salary numeric NOT NULL CHECK (monthly_salary >= 0),
  effective_from date NOT NULL CHECK (EXTRACT(DAY FROM effective_from) = 1),
  note           text,
  created_by     uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, effective_from)
);
ALTER TABLE public.salary_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sh_read ON public.salary_history;
CREATE POLICY sh_read ON public.salary_history FOR SELECT
  USING (user_id = auth.uid() OR public.get_my_role() IN ('admin', 'accounts', 'hr'));
-- No write policy on purpose: rows are written only by the SECURITY DEFINER
-- functions below.

-- Salary in force for a month. SECURITY INVOKER: callers see only what RLS lets
-- them see; the pay functions that use it are SECURITY DEFINER.
-- NULL when the person has neither history nor a profile (same as the old
-- SELECT ... INTO finding no row).
CREATE OR REPLACE FUNCTION public.salary_for_month(p_user_id uuid, p_month_start date)
RETURNS numeric
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (SELECT h.monthly_salary FROM public.salary_history h
      WHERE h.user_id = p_user_id
        AND h.effective_from <= date_trunc('month', p_month_start)::date
      ORDER BY h.effective_from DESC LIMIT 1),
    (SELECT COALESCE(sip.monthly_salary, 0) FROM public.staff_incentive_profiles sip
      WHERE sip.user_id = p_user_id)
  )
$$;

-- Direct edits of the profile salary (team form, incentive profiles, HR) count
-- from the current IST month; earlier months keep the old salary.
CREATE OR REPLACE FUNCTION public.sip_salary_to_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_month date := date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata'))::date;
BEGIN
  IF COALESCE(current_setting('app.salary_history_rpc', true), '') = 'on' THEN RETURN NEW; END IF;
  IF NEW.monthly_salary IS NOT DISTINCT FROM OLD.monthly_salary THEN RETURN NEW; END IF;
  IF OLD.monthly_salary IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.salary_history WHERE user_id = NEW.user_id) THEN
    INSERT INTO public.salary_history (user_id, monthly_salary, effective_from, note)
    VALUES (NEW.user_id, OLD.monthly_salary, DATE '2000-01-01', 'Salary before history started')
    ON CONFLICT (user_id, effective_from) DO NOTHING;
  END IF;
  INSERT INTO public.salary_history (user_id, monthly_salary, effective_from, note, created_by)
  VALUES (NEW.user_id, COALESCE(NEW.monthly_salary, 0), v_month, 'Changed on the profile', auth.uid())
  ON CONFLICT (user_id, effective_from)
    DO UPDATE SET monthly_salary = EXCLUDED.monthly_salary, note = EXCLUDED.note,
                  created_by = EXCLUDED.created_by, created_at = now();
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- fail-open: never block a profile save because history could not be written
  RAISE WARNING 'sip_salary_to_history: %', SQLERRM;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_sip_salary_to_history ON public.staff_incentive_profiles;
CREATE TRIGGER trg_sip_salary_to_history
  AFTER UPDATE OF monthly_salary ON public.staff_incentive_profiles
  FOR EACH ROW EXECUTE FUNCTION public.sip_salary_to_history();

CREATE OR REPLACE FUNCTION public.set_salary_from_month(
  p_user_id uuid, p_month date, p_salary numeric, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role  text := public.get_my_role();
  v_trole text;
  v_month date := date_trunc('month', p_month)::date;
  v_now   date := date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata'))::date;
  v_cur   numeric;
  v_paid  text;
BEGIN
  -- co_owner is the government desk: no org-wide pay (section 153)
  IF v_role IS NULL OR v_role NOT IN ('admin', 'accounts', 'hr') THEN
    RAISE EXCEPTION 'Only admin, accounts or HR can change a salary' USING ERRCODE = '42501';
  END IF;
  SELECT role INTO v_trole FROM public.users WHERE id = p_user_id;
  IF v_trole IS NULL THEN RAISE EXCEPTION 'Person not found'; END IF;
  IF v_role IN ('hr', 'accounts') AND v_trole IN ('admin', 'co_owner') THEN
    RAISE EXCEPTION 'HR cannot change this salary' USING ERRCODE = '42501';
  END IF;
  IF p_month IS NULL THEN RAISE EXCEPTION 'Pick the month the salary starts from'; END IF;
  IF p_salary IS NULL OR p_salary < 0 THEN RAISE EXCEPTION 'Enter a salary of 0 or more'; END IF;
  IF v_month > (v_now + INTERVAL '3 months')::date THEN
    RAISE EXCEPTION 'Pick a month within the next 3 months';
  END IF;
  SELECT max(month_year) INTO v_paid FROM public.salary_payouts
   WHERE user_id = p_user_id AND month_year >= to_char(v_month, 'YYYY-MM');
  IF v_paid IS NOT NULL THEN
    RAISE EXCEPTION 'Salary for % is already paid. Pick a month after it.', v_paid;
  END IF;

  SELECT monthly_salary INTO v_cur FROM public.staff_incentive_profiles WHERE user_id = p_user_id;
  IF v_cur IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.salary_history WHERE user_id = p_user_id) THEN
    INSERT INTO public.salary_history (user_id, monthly_salary, effective_from, note, created_by)
    VALUES (p_user_id, v_cur, DATE '2000-01-01', 'Salary before history started', auth.uid())
    ON CONFLICT (user_id, effective_from) DO NOTHING;
  END IF;

  INSERT INTO public.salary_history (user_id, monthly_salary, effective_from, note, created_by)
  VALUES (p_user_id, p_salary, v_month, NULLIF(btrim(COALESCE(p_note, '')), ''), auth.uid())
  ON CONFLICT (user_id, effective_from)
    DO UPDATE SET monthly_salary = EXCLUDED.monthly_salary, note = EXCLUDED.note,
                  created_by = EXCLUDED.created_by, created_at = now();

  -- Keep the profile's current salary in step (screens and forecasts read it).
  PERFORM set_config('app.salary_history_rpc', 'on', true);
  PERFORM set_config('app' || '.salary_source', 'set_salary_from_month', true);
  UPDATE public.staff_incentive_profiles
     SET monthly_salary = public.salary_for_month(p_user_id, v_now)
   WHERE user_id = p_user_id
     AND monthly_salary IS DISTINCT FROM public.salary_for_month(p_user_id, v_now);
  PERFORM set_config('app.salary_history_rpc', '', true);

  RETURN jsonb_build_object('ok', true, 'month', v_month, 'salary', p_salary);
END;
$$;
REVOKE ALL ON FUNCTION public.set_salary_from_month(uuid, date, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_salary_from_month(uuid, date, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.sync_current_salaries()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now date := date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata'))::date;
  v_n   integer;
BEGIN
  PERFORM set_config('app.salary_history_rpc', 'on', true);
  PERFORM set_config('app' || '.salary_source', 'sync_current_salaries', true);
  UPDATE public.staff_incentive_profiles sip
     SET monthly_salary = public.salary_for_month(sip.user_id, v_now)
   WHERE EXISTS (SELECT 1 FROM public.salary_history h WHERE h.user_id = sip.user_id)
     AND sip.monthly_salary IS DISTINCT FROM public.salary_for_month(sip.user_id, v_now);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_current_salaries() FROM PUBLIC, anon, authenticated;

-- ── pay functions: read the salary for the month ─────────────────────────────
-- Patched from the LIVE definitions (only the salary lookup changes). Canonical
-- monthly_score lives in db/functions/monthly_score.sql (updated in the same commit).
DO $mig$
DECLARE
  d text;
BEGIN
  d := pg_get_functiondef('public.monthly_score(uuid,date)'::regprocedure);
  IF position('salary_for_month' IN d) = 0 THEN
    IF position(E'SELECT COALESCE(sip.monthly_salary, 0) INTO v_salary\n    FROM staff_incentive_profiles sip\n   WHERE sip.user_id = p_user_id;' IN d) = 0 THEN
      RAISE EXCEPTION 'monthly_score: salary lookup not found, not patching';
    END IF;
    d := replace(d,
      E'SELECT COALESCE(sip.monthly_salary, 0) INTO v_salary\n    FROM staff_incentive_profiles sip\n   WHERE sip.user_id = p_user_id;',
      E'v_salary := public.salary_for_month(p_user_id, p_month_start);  -- Phase 780: salary in force for the month');
    EXECUTE d;
  END IF;

  d := pg_get_functiondef('public.earned_incentive_for(uuid,text)'::regprocedure);
  IF position('salary_for_month' IN d) = 0 THEN
    IF position('v_salary := COALESCE(sip.monthly_salary, 0);' IN d) = 0 THEN
      RAISE EXCEPTION 'earned_incentive_for: salary lookup not found, not patching';
    END IF;
    d := replace(d, 'v_salary := COALESCE(sip.monthly_salary, 0);',
      'v_salary := COALESCE(public.salary_for_month(p_user_id, to_date(p_month_year || ''-01'', ''YYYY-MM-DD'')), 0);  -- Phase 780');
    EXECUTE d;
  END IF;
END
$mig$;

-- daily 00:10 IST
DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sync-current-salaries') THEN
    PERFORM cron.unschedule('sync-current-salaries');
  END IF;
  PERFORM cron.schedule('sync-current-salaries', '40 18 * * *', 'SELECT public.sync_current_salaries();');
END
$cron$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- VERIFY:
-- SELECT to_regclass('public.salary_history') IS NOT NULL                                   AS table_ok,
--        position('salary_for_month' IN pg_get_functiondef('public.monthly_score(uuid,date)'::regprocedure)) > 0        AS score_patched,
--        position('salary_for_month' IN pg_get_functiondef('public.earned_incentive_for(uuid,text)'::regprocedure)) > 0 AS incentive_patched,
--        EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_sip_salary_to_history')        AS trigger_ok,
--        EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sync-current-salaries')             AS cron_ok;
-- Expected: all true. SELECT public.pay_regression_check(); -> no paid month changed.
