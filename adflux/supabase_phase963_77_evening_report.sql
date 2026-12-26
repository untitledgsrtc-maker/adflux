-- Phase 963.77 - two read-only lookups for the WhatsApp evening report.
-- Each returns ONLY the signed-in person's own rows. No table, policy or data is changed.

-- 1) Own monthly sales target (same maths as team_sales_target), days left AFTER today, next working day.
CREATE OR REPLACE FUNCTION public.my_month_target()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
  WITH t AS (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS d),
  days AS (
    SELECT g::date AS day FROM t, generate_series(date_trunc('month', t.d)::date,
      (date_trunc('month', t.d) + interval '1 month - 1 day')::date, interval '1 day') g
     WHERE NOT public.is_off_day(g::date)
  )
  SELECT jsonb_build_object(
    'target', COALESCE((SELECT COALESCE(p.monthly_salary, 0) * COALESCE(p.sales_multiplier,
                (SELECT default_multiplier FROM incentive_settings LIMIT 1), 5)
                FROM staff_incentive_profiles p WHERE p.user_id = auth.uid() LIMIT 1), 0),
    'achieved', COALESCE((SELECT COALESCE(m.new_client_revenue, 0) + COALESCE(m.renewal_revenue, 0)
                FROM monthly_sales_data m WHERE m.staff_id = auth.uid() AND m.month_year = to_char(t.d, 'YYYY-MM')), 0),
    'days_total', (SELECT count(*) FROM days),
    'days_left', (SELECT count(*) FROM days WHERE day > t.d),
    'next_workday', (SELECT min(g::date) FROM generate_series(t.d + 1, t.d + 14, interval '1 day') g
                      WHERE NOT public.is_off_day(g::date)))
  FROM t
$fn$;

-- 2) Own photo tasks: still open, or finished today. On time = within 48 hours of asking,
--    the same rule as ops_fault_score.
CREATE OR REPLACE FUNCTION public.ops_my_photo_tasks()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'station', station, 'client', client, 'asked', (opened_at AT TIME ZONE 'Asia/Kolkata')::date,
           'due', (due AT TIME ZONE 'Asia/Kolkata')::date, 'done', done, 'late', ref > due,
           'late_days', GREATEST(0, (ref AT TIME ZONE 'Asia/Kolkata')::date - (due AT TIME ZONE 'Asia/Kolkata')::date))
         ORDER BY done, opened_at), '[]'::jsonb)
    FROM (
      SELECT d.name AS station, COALESCE(NULLIF(btrim(q.client_company), ''), q.client_name) AS client, t.opened_at,
             t.opened_at + interval '48 hours' AS due, t.status IN ('resolved','approved') AS done,
             CASE WHEN t.status IN ('resolved','approved') THEN t.resolved_at ELSE now() END AS ref
        FROM ops_tickets t
        LEFT JOIN ops_depots d ON d.id = t.depot_id
        LEFT JOIN quotes q ON q.id = t.quote_id
       WHERE t.type = 'photo_request' AND t.assigned_to = auth.uid() AND t.status <> 'cancelled'
         AND (t.status NOT IN ('resolved','approved')
              OR (t.resolved_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date)
    ) x
$fn$;

REVOKE ALL ON FUNCTION public.my_month_target() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ops_my_photo_tasks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_month_target() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ops_my_photo_tasks() TO authenticated;
NOTIFY pgrst, 'reload schema';

-- VERIFY: expect 2 rows, definer = true, anon = false, staff = true
SELECT proname, prosecdef AS definer, has_function_privilege('anon', oid, 'EXECUTE') AS anon,
       has_function_privilege('authenticated', oid, 'EXECUTE') AS staff
  FROM pg_proc WHERE proname IN ('my_month_target', 'ops_my_photo_tasks');
