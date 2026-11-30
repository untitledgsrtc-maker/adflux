-- Phase 708 - daily city visits + outstation mark (tracking rebuild, spec section 5).
-- Spec: docs/superpowers/specs/2026-11-30-field-tracking-rebuild-design.md
-- Tests: db/tests/city_visits.test.sql
-- RUN ORDER: after phase703, phase707 (user_tracking_settings) and db/functions/compute_daily_ta.sql.
-- SAFE TO RUN LIVE: does nothing for a user with no home city or a day with no
-- native_v2 points, and this file sets a home city for NOBODY. Idempotent.
-- A label only: it never changes km, DA or any amount.

ALTER TABLE public.user_tracking_settings
  ADD COLUMN IF NOT EXISTS home_city_id uuid REFERENCES public.city_da_ceilings(id) ON DELETE SET NULL;

ALTER TABLE public.daily_ta ADD COLUMN IF NOT EXISTS is_outstation      boolean;
ALTER TABLE public.daily_ta ADD COLUMN IF NOT EXISTS outstation_minutes int;

CREATE TABLE IF NOT EXISTS public.daily_city_visits (
  user_id    uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  visit_date date NOT NULL,
  city_name  text NOT NULL,
  first_in   timestamptz NOT NULL,
  last_out   timestamptz NOT NULL,
  minutes    int NOT NULL,
  PRIMARY KEY (user_id, visit_date, city_name)
);
ALTER TABLE public.daily_city_visits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS dcv_self_read ON public.daily_city_visits;
CREATE POLICY dcv_self_read ON public.daily_city_visits FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS dcv_admin ON public.daily_city_visits;
CREATE POLICY dcv_admin ON public.daily_city_visits FOR ALL TO authenticated
  USING ((SELECT public.get_my_role()) IN ('admin','co_owner'))
  WITH CHECK ((SELECT public.get_my_role()) IN ('admin','co_owner'));
DROP POLICY IF EXISTS dcv_staff_read ON public.daily_city_visits;
CREATE POLICY dcv_staff_read ON public.daily_city_visits FOR SELECT TO authenticated
  USING ((SELECT public.get_my_role()) IN ('accounts','hr') OR (SELECT public.is_sales_head()));

-- Which cities was the person in, and for how long (native points only).
-- Time between two points is given to the first point's city, capped at 10 min
-- per step so a silent phone does not count as hours in a city.
CREATE OR REPLACE FUNCTION public.compute_city_visits(p_user_id uuid, p_date date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_home text;
  v_out  int;
BEGIN
  PERFORM public._assert_self_or_admin(p_user_id);

  SELECT c.city_name INTO v_home
    FROM public.user_tracking_settings t
    JOIN public.city_da_ceilings c ON c.id = t.home_city_id
   WHERE t.user_id = p_user_id;
  IF v_home IS NULL THEN RETURN; END IF;

  IF NOT EXISTS (SELECT 1 FROM public.gps_pings
                  WHERE user_id = p_user_id AND source = 'native_v2'
                    AND captured_at >= (p_date::timestamp AT TIME ZONE 'Asia/Kolkata')
                    AND captured_at <  ((p_date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')) THEN
    RETURN;
  END IF;

  DELETE FROM public.daily_city_visits WHERE user_id = p_user_id AND visit_date = p_date;

  WITH pts AS (
    SELECT gp.captured_at,
           COALESCE((SELECT dc.city_name FROM public.detect_city(gp.lat, gp.lng) dc), 'Outside listed cities') AS city,
           LEAD(gp.captured_at) OVER (ORDER BY gp.captured_at) AS next_at
      FROM public.gps_pings gp
     WHERE gp.user_id = p_user_id AND gp.source = 'native_v2'
       AND gp.captured_at >= (p_date::timestamp AT TIME ZONE 'Asia/Kolkata')
       AND gp.captured_at <  ((p_date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
       AND (gp.accuracy_m IS NULL OR gp.accuracy_m <= 50)
       AND COALESCE(gp.is_mock, false) = false
       AND gp.provider IS DISTINCT FROM 'network'
  )
  INSERT INTO public.daily_city_visits (user_id, visit_date, city_name, first_in, last_out, minutes)
  SELECT p_user_id, p_date, city, min(captured_at), max(captured_at),
         -- (LEAST ignores NULL, so the day's last point needs the explicit 0)
         round(COALESCE(sum(CASE WHEN next_at IS NULL THEN 0
                                 ELSE LEAST(EXTRACT(EPOCH FROM (next_at - captured_at)), 600) END), 0) / 60.0)::int
    FROM pts GROUP BY city;

  SELECT COALESCE(sum(minutes), 0) INTO v_out
    FROM public.daily_city_visits
   WHERE user_id = p_user_id AND visit_date = p_date AND city_name <> v_home;

  UPDATE public.daily_ta
     SET outstation_minutes = v_out, is_outstation = (v_out >= 30)
   WHERE user_id = p_user_id AND ta_date = p_date;
END;
$function$;
REVOKE ALL ON FUNCTION public.compute_city_visits(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_city_visits(uuid, date) TO authenticated, service_role;

-- The 10-minute TA cron also refreshes city visits. Same body as Phase 663 plus
-- one guarded call; a city-visit failure never re-queues or blocks the TA recompute.
-- (If supabase_phase663_ta_batch_10min.sql is ever re-run, re-run this file after it.)
CREATE OR REPLACE FUNCTION public.recompute_ta_dirty()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r record;
  n int := 0;
BEGIN
  -- Take the batch first: pings arriving during this run re-mark their day for next time.
  FOR r IN DELETE FROM public.ta_dirty RETURNING user_id, work_date LOOP
    BEGIN
      PERFORM public.compute_daily_ta(r.user_id, r.work_date);
      n := n + 1;
    EXCEPTION WHEN OTHERS THEN
      -- keep it for the next run; one bad day must not block the rest
      INSERT INTO public.ta_dirty (user_id, work_date) VALUES (r.user_id, r.work_date)
      ON CONFLICT (user_id, work_date) DO NOTHING;
      RAISE WARNING 'Phase 663 recompute_ta_dirty failed for % %: %', r.user_id, r.work_date, SQLERRM;
    END;
    BEGIN
      PERFORM public.compute_city_visits(r.user_id, r.work_date);      -- Phase 708
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Phase 708 compute_city_visits failed for % %: %', r.user_id, r.work_date, SQLERRM;
    END;
  END LOOP;
  RETURN n;
END $function$;

NOTIFY pgrst, 'reload schema';

-- VERIFY: columns exist, nobody has a home city yet, cron function carries the new call.
SELECT (SELECT count(*) FROM information_schema.columns WHERE table_name='daily_ta' AND column_name IN ('is_outstation','outstation_minutes')) AS ta_cols_expect_2,
       (SELECT count(*) FROM public.user_tracking_settings WHERE home_city_id IS NOT NULL)                                              AS home_city_users_expect_0,
       (SELECT (pg_get_functiondef('public.recompute_ta_dirty()'::regprocedure) LIKE '%compute_city_visits%')::int)                      AS cron_fn_expect_1;
