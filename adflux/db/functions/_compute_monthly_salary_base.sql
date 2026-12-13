-- ============================================================================
-- db/functions/_compute_monthly_salary_base.sql — CANONICAL HOME (Phase 178 / Stage 2)
-- ============================================================================
--
-- ⭐ The ONE place _compute_monthly_salary_base is allowed to live. EDIT THIS FILE
--    to change it; never re-paste it into a new phaseN file (§71). It lived in 2
--    files (phase42.1 hotfix, phase97.2). It is the CORE of compute_monthly_salary
--    (the wrapper in db/functions/compute_monthly_salary.sql calls this).
--
-- 💰 MONEY FUNCTION — computes the monthly NET PAYABLE. A change here moves real
--    payroll. Per §71 rule 3, any future CHANGE needs shadow-compare + owner-verify
--    + a one-command revert, never mid-workday. THIS commit is a CAPTURE, not a
--    change — byte-for-byte the live function (dumped 2026-06-23), zero DB run.
--
-- WHAT IT DOES: returns a jsonb salary breakdown for (user, year, month):
--    base + variable (from monthly_score) + incentive (incentive_payouts) +
--    ta_da (daily_ta) − leave deduction.
--    ⚠ Phase 184 Rule 2 (2026-07-02): EVERY approved leave deducts (no free paid
--    quota) at the FULL monthly-salary daily rate:
--       unpaid_deduction = round(monthly_salary / unpaid_divisor[26] × leave_days).
--    (Was: paid up to salary_policy.paid_quota_days[12], rest unpaid, at base/26.)
--    Half-days count 0.5. paid_quota / paid_used_ytd remain in the return for
--    display only — they no longer reduce pay.
--
-- 🔒 GUARDS (do NOT remove): _assert_self_or_admin(p_user_id) — blocks cross-user
--    salary reads (42501 for anyone else). STABLE SECURITY DEFINER + pg_temp.
--
-- PROVENANCE: captured byte-for-byte from the LIVE DB 2026-06-23 (the phase97.2
--    version). Single signature (uuid, int, int). Running this file is a NO-OP.
--
-- SUPERSEDES (Phase 178 removed the body from both):
--      supabase_phase42_1_hotfix_base_rpc.sql
--      supabase_phase97_2_rpc_role_gates.sql  (real def + a commented rollback copy)
--
-- LOCKED CONTRACTS (a diff that changes any is owner-sign-off): the net_payable
--    formula (base+variable+incentive+ta_da−unpaid_deduction); half-day 0.5; the
--    auth gate; and the Phase 184 Rule 2 leave math (every leave deducts at
--    monthly_salary/divisor — no free quota).
--
-- PROVENANCE: Phase 184 (2026-07-02) CHANGE — Rule 2 leave math on the byte-
--    captured phase97.2 body. Owner-approved, shadow-compared. To revert to the
--    old 12-free-days + base/26 math, restore the pre-184 leave block from git.
--
-- PHASE 534 CHANGE (3 Nov 2026): rejected TA days excluded from ta_da from 2026-10. To revert, remove the
--    `AND (v_month_year < '2026-10' OR status IS DISTINCT FROM 'rejected')` line from the ta_da query and re-run.
--
-- PHASE 893 CHANGE (13 Dec 2026, owner rules of 13 Dec): two new rules, both with a start month so paid months never move.
--    (a) From 2027-01, office + operations staff (every role except sales, telecaller, admin, co_owner, agency): a working day
--        (not Sunday / holiday, after joining, before leaving, up to YESTERDAY, no approved leave) with no check-in = 1 day cut,
--        first check-in after 12:00 IST = half a day cut, at the leave daily rate (monthly salary / 30). Late after 10:15 cuts nothing.
--        First check-in = earliest of work_sessions.check_in_at and work_time_entries.started_at (hand-added entries before 07:00 skipped, Phase 522).
--    (b) From 2027-04, approved leave days taken on or after the 12-month work anniversary are free, 6 per April-March year
--        (counted over all approved leave, paid or unpaid request). Days beyond 6 cut as before. Sales late-half and (a) never use the 6.
--    Joining day = hr_people.joined_on, else the login's created_at (IST). To revert: re-run the pre-893 version from git.
-- REVERT: re-run this file. TRIPWIRE: VERIFY block at the bottom.
-- ============================================================================

CREATE OR REPLACE FUNCTION public._compute_monthly_salary_base(p_user_id uuid, p_year integer, p_month integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_month_start    date;
  v_month_end      date;
  v_month_year     text;
  v_fy             text;
  v_paid_quota     numeric;
  v_unpaid_divisor int;
  v_div_new        int;
  v_div_from       text;
  v_monthly_salary numeric := 0;
  v_base           numeric := 0;
  v_variable       numeric := 0;
  v_score_pct      numeric := 0;
  v_working_days   int     := 0;
  v_incentive      numeric := 0;
  v_ta_da          numeric := 0;
  v_ta_claims_rej  numeric := 0;
  v_leave_total       numeric := 0;
  v_leave_paid_req    numeric := 0;
  v_leave_unpaid_req  numeric := 0;
  v_paid_used_ytd     numeric := 0;
  v_leave_paid        numeric := 0;
  v_leave_unpaid      numeric := 0;
  v_unpaid_deduction  numeric := 0;
  v_late_half         numeric := 0;
  v_fy_start       date;
  v_net            numeric;
  v_score_row      record;
  v_role           text;
  v_joined         date;
  v_left           date;
  v_last_day       date;
  v_office_half    numeric := 0;
  v_office_absent  numeric := 0;
  v_leave_free     numeric := 0;
  v_used_elig      numeric := 0;
  v_elig_month     numeric := 0;
BEGIN
  PERFORM public._assert_self_or_admin(p_user_id);

  v_month_start := make_date(p_year, p_month, 1);
  v_month_end   := (v_month_start + INTERVAL '1 month' - INTERVAL '1 day')::date;
  v_month_year  := to_char(v_month_start, 'YYYY-MM');
  v_fy          := public.fy_for_date(v_month_start);
  v_fy_start    := CASE WHEN p_month >= 4
                          THEN make_date(p_year, 4, 1)
                          ELSE make_date(p_year - 1, 4, 1) END;

  SELECT paid_quota_days, unpaid_divisor, unpaid_divisor_new, unpaid_divisor_from
    INTO v_paid_quota, v_unpaid_divisor, v_div_new, v_div_from
    FROM public.salary_policy WHERE fy = v_fy;
  v_paid_quota     := COALESCE(v_paid_quota, 12);
  v_unpaid_divisor := COALESCE(v_unpaid_divisor, 26);
  -- Phase 390 (owner 16 Oct 2026): from the policy's `unpaid_divisor_from` month the daily rate is salary / 30 (was 26).
  -- Earlier months keep the old divisor so months already paid do not move. Lexical 'YYYY-MM' compare.
  -- a new FY row without the new-divisor columns must not silently drop back to 26: use the latest row that has them
  IF v_div_new IS NULL THEN
    SELECT unpaid_divisor_new, unpaid_divisor_from INTO v_div_new, v_div_from
      FROM public.salary_policy WHERE unpaid_divisor_new IS NOT NULL ORDER BY effective_from DESC LIMIT 1;
  END IF;
  IF v_div_from IS NOT NULL AND v_div_new IS NOT NULL AND v_month_year >= v_div_from THEN
    v_unpaid_divisor := v_div_new;
  END IF;
  -- Phase 477 (owner 23 Oct 2026): the 30-day rate is for the Work team only. Sales + telecaller stay on 26.
  IF EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_user_id AND u.role IN ('sales','telecaller')) THEN
    v_unpaid_divisor := 26;
  END IF;

  -- joining day: HR's date, else the pay profile's join_date (what base pro-rating uses), else the login day
  SELECT u.role, COALESCE(h.joined_on, sp.join_date, (u.created_at AT TIME ZONE 'Asia/Kolkata')::date), h.left_on
    INTO v_role, v_joined, v_left
    FROM public.users u LEFT JOIN public.hr_people h ON h.user_id = u.id
    LEFT JOIN public.staff_incentive_profiles sp ON sp.user_id = u.id
   WHERE u.id = p_user_id;

  SELECT * INTO v_score_row
    FROM public.monthly_score(p_user_id, v_month_start)
    LIMIT 1;
  v_monthly_salary := COALESCE(v_score_row.monthly_salary, 0);
  v_base           := COALESCE(v_score_row.base_amount, 0);
  v_variable       := COALESCE(v_score_row.variable_earned, 0);
  v_score_pct      := COALESCE(v_score_row.avg_score_pct, 0);
  v_working_days   := COALESCE(v_score_row.working_days, 0);

  -- HR D1 (§290, 2026-09-14): from the cutover month, net's `incentive` = EARNED
  -- (public.earned_incentive_for mirrors src/utils/incentiveCalc.js calculateIncentive
  -- EXACTLY) so ONE Salary payout pays base+variable+EARNED-incentive+TA once — the
  -- old separate Incentive Payout flow is retired. Months BEFORE the cutover stay
  -- = incentive PAID (SUM incentive_payouts) so already-settled/paid months (Aug &
  -- earlier, where incentive was disbursed via the button) NEVER move → no double-pay.
  -- Cutover shadow-verified 2026-09-14 (owner). Lexical 'YYYY-MM' compare is correct.
  -- ⚠ requires earned_incentive_for() (supabase_hr_d1_earned_incentive_shadow.sql).
  IF v_month_year >= '2026-09' THEN
    v_incentive := public.earned_incentive_for(p_user_id, v_month_year);
  ELSE
    SELECT COALESCE(SUM(amount_paid), 0) INTO v_incentive
      FROM public.incentive_payouts
     WHERE staff_id = p_user_id
       AND month_year = v_month_year;
  END IF;

  -- Phase 534 (owner 3 Nov 2026): a TA day the admin REJECTED is not paid in salary. From Oct 2026 on;
  -- earlier months keep counting every day so months already paid never move (same cutover idea as incentive / divisor).
  SELECT COALESCE(SUM(total_amount), 0) INTO v_ta_da
    FROM public.daily_ta
   WHERE user_id = p_user_id
     AND ta_date BETWEEN v_month_start AND v_month_end
     AND (v_month_year < '2026-10' OR status IS DISTINCT FROM 'rejected');

  -- Phase 536 (owner 3 Nov 2026): an APPROVED claim is paid even when the admin rejected that day's GPS travel.
  -- The day row is skipped above, so add the approved claims on rejected days straight from ta_da_requests:
  -- ta_override = claim_km at the day's per-km rate (3 when unknown); other / da_night / hotel = claim_amount.
  -- Days that are pending / approved already carry their claims inside daily_ta, so nothing is counted twice.
  IF v_month_year >= '2026-10' THEN
    SELECT COALESCE(SUM(CASE WHEN r.kind = 'ta_override'
                             THEN COALESCE(r.claim_km, 0) * COALESCE(d.bike_amount / NULLIF(d.km_traveled, 0), 3)
                             ELSE COALESCE(r.claim_amount, 0) END), 0)
      INTO v_ta_claims_rej
      FROM public.ta_da_requests r
      JOIN public.daily_ta d ON d.user_id = r.user_id AND d.ta_date = r.claim_date AND d.status = 'rejected'
     WHERE r.user_id = p_user_id
       AND r.status = 'approved'
       AND r.claim_date BETWEEN v_month_start AND v_month_end;
    v_ta_da := v_ta_da + round(v_ta_claims_rej);
  END IF;

  -- Phase 535 (owner 3 Nov 2026): operations staff are paid their travel by hand, so TA never goes in their salary
  -- (their days only sat at 'rejected' by admin habit; a new pending/approved day would have been paid). From Oct 2026.
  IF v_month_year >= '2026-10'
     AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_user_id AND u.role IN ('operation_executive', 'operation_head')) THEN
    v_ta_da := 0;
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN is_paid_request AND is_half_day  THEN 0.5
                      WHEN is_paid_request                  THEN 1
                      ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN NOT is_paid_request AND is_half_day THEN 0.5
                      WHEN NOT is_paid_request                  THEN 1
                      ELSE 0 END), 0)
  INTO v_leave_paid_req, v_leave_unpaid_req
    FROM public.leaves
   WHERE user_id = p_user_id
     AND status = 'approved'
     AND leave_date BETWEEN v_month_start AND v_month_end;

  -- Phase 478 (owner 23 Oct 2026): sales + telecaller who check in after 11:30 IST
  -- (work_sessions.check_in_status='half_day') lose half a day. Skipped on a day that already has an
  -- approved leave (no double deduction). Counted as unpaid, same daily rate as leave.
  -- Phase 539 (owner 3 Nov 2026): the rule starts with October 2026, so months already paid (Sept and earlier) never move.
  IF v_month_year >= '2026-10'
     AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_user_id AND u.role IN ('sales','telecaller')) THEN
    SELECT COUNT(*) * 0.5 INTO v_late_half
      FROM public.work_sessions w
     WHERE w.user_id = p_user_id
       AND w.check_in_status = 'half_day'
       AND w.work_date BETWEEN v_month_start AND v_month_end
       AND NOT EXISTS (SELECT 1 FROM public.leaves l
                        WHERE l.user_id = p_user_id AND l.status = 'approved' AND l.leave_date = w.work_date);
    v_leave_unpaid_req := v_leave_unpaid_req + v_late_half;
  END IF;

  v_leave_total := v_leave_paid_req + v_leave_unpaid_req;

  -- Phase 893 (a): office + operations half day / absent, from January 2027.
  IF v_month_year >= '2027-01' AND v_role NOT IN ('sales', 'telecaller', 'admin', 'co_owner', 'agency') THEN
    v_last_day := LEAST(v_month_end, (now() AT TIME ZONE 'Asia/Kolkata')::date - 1, COALESCE(v_left, v_month_end));
    -- a half-day leave day: no check-in at all = the other half absent; late check-in is not cut that day
    SELECT COALESCE(SUM(CASE WHEN f.t IS NULL THEN (CASE WHEN hl.half THEN 0.5 ELSE 1 END) ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN f.t > time '12:00' AND NOT hl.half THEN 1 ELSE 0 END), 0)
      INTO v_office_absent, v_office_half
      FROM generate_series(GREATEST(v_month_start, COALESCE(v_joined, v_month_start)), v_last_day, interval '1 day') g(d)
      LEFT JOIN LATERAL (
        SELECT MIN(z.t) t FROM (
          SELECT (w.check_in_at AT TIME ZONE 'Asia/Kolkata')::time t FROM public.work_sessions w
           WHERE w.user_id = p_user_id AND w.check_in_at IS NOT NULL
             AND (w.check_in_at AT TIME ZONE 'Asia/Kolkata')::date = g.d::date
          UNION ALL
          SELECT (e.started_at AT TIME ZONE 'Asia/Kolkata')::time FROM public.work_time_entries e
           WHERE e.user_id = p_user_id
             AND e.started_at >= (g.d::date::timestamp AT TIME ZONE 'Asia/Kolkata')
             AND e.started_at <  ((g.d::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
             AND NOT (e.source = 'added_later' AND (e.started_at AT TIME ZONE 'Asia/Kolkata')::time < time '07:00')
        ) z
      ) f ON true
      CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM public.leaves l WHERE l.user_id = p_user_id AND l.status = 'approved'
                                          AND l.leave_date = g.d::date AND l.is_half_day) half) hl
     WHERE NOT public.is_off_day(g.d::date)
       AND NOT EXISTS (SELECT 1 FROM public.leaves l
                        WHERE l.user_id = p_user_id AND l.status = 'approved' AND l.leave_date = g.d::date
                          AND NOT COALESCE(l.is_half_day, false));
  END IF;

  -- Phase 893 (b): 6 free leave days a year after 12 months of work, from April 2027.
  IF v_month_year >= '2027-04' AND v_joined IS NOT NULL THEN
    SELECT COALESCE(SUM(CASE WHEN is_half_day THEN 0.5 ELSE 1 END)
                      FILTER (WHERE leave_date < v_month_start), 0),
           COALESCE(SUM(CASE WHEN is_half_day THEN 0.5 ELSE 1 END)
                      FILTER (WHERE leave_date >= v_month_start), 0)
      INTO v_used_elig, v_elig_month
      FROM public.leaves
     WHERE user_id = p_user_id AND status = 'approved'
       AND leave_date >= v_fy_start AND leave_date <= v_month_end
       AND leave_date >= (v_joined + interval '12 months')::date;
    v_leave_free := LEAST(GREATEST(6 - v_used_elig, 0), v_elig_month);
  END IF;

  SELECT COALESCE(SUM(CASE WHEN is_half_day THEN 0.5 ELSE 1 END), 0)
    INTO v_paid_used_ytd
    FROM public.leaves
   WHERE user_id = p_user_id
     AND status = 'approved'
     AND is_paid_request = true
     AND leave_date >= v_fy_start
     AND leave_date <  v_month_start;

  -- Phase 184 Rule 2 (2026-07-02): EVERY approved leave deducts — no free paid
  -- quota — and the daily rate is the FULL monthly salary / divisor (was base /
  -- divisor). v_leave_total already = all approved leave days (paid + unpaid
  -- requests, half-day aware). paid_quota / paid_used_ytd stay in the return for
  -- display only; they no longer reduce the deduction.
  v_leave_paid   := v_leave_free;      -- 0 before April 2027 (Phase 893 b)
  v_leave_unpaid := v_leave_total - v_leave_free + v_office_absent + 0.5 * v_office_half;

  IF v_monthly_salary > 0 AND v_unpaid_divisor > 0 THEN
    v_unpaid_deduction := round((v_monthly_salary / v_unpaid_divisor) * v_leave_unpaid);
  ELSE
    v_unpaid_deduction := 0;
  END IF;

  v_net := round(v_base + v_variable + v_incentive + v_ta_da - v_unpaid_deduction);

  RETURN jsonb_build_object(
    'user_id',            p_user_id,
    'year',               p_year,
    'month',              p_month,
    'fy',                 v_fy,
    'monthly_salary',     v_monthly_salary,
    'base',               round(v_base),
    'variable',           round(v_variable),
    'score_pct',          round(v_score_pct, 1),
    'working_days',       v_working_days,
    'incentive',          v_incentive,
    'ta_da',              v_ta_da,
    'leave_days_total',   v_leave_total,
    'leave_days_paid',    v_leave_paid,
    'leave_days_unpaid',  v_leave_unpaid,
    'leave_paid_req',     v_leave_paid_req,
    'leave_unpaid_req',   v_leave_unpaid_req,
    'paid_quota',         v_paid_quota,
    'paid_used_ytd',      v_paid_used_ytd,
    'late_half_days',     v_late_half,
    'office_half_days',   v_office_half,
    'office_absent_days', v_office_absent,
    'unpaid_divisor',     v_unpaid_divisor,
    'unpaid_deduction',   v_unpaid_deduction,
    'net_payable',        v_net
  );
END $function$;

GRANT EXECUTE ON FUNCTION public._compute_monthly_salary_base(uuid, integer, integer) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- VERIFY / TRIPWIRE — read-only, run any time. All seven must be TRUE.
-- ============================================================================
-- SELECT
--   pg_get_functiondef(p.oid) LIKE '%_assert_self_or_admin%'   AS auth_gate,
--   pg_get_functiondef(p.oid) LIKE '%monthly_score%'           AS reads_score,
--   pg_get_functiondef(p.oid) LIKE '%unpaid_divisor%'          AS unpaid_divisor_logic,
--   pg_get_functiondef(p.oid) LIKE '%v_monthly_salary / v_unpaid_divisor%' AS rule2_full_salary_leave,
--   pg_get_functiondef(p.oid) LIKE '%unpaid_divisor_from%'      AS divisor_30_from_oct_2026,
--   pg_get_functiondef(p.oid) LIKE '%unpaid_deduction%'        AS unpaid_deduction,
--   pg_get_functiondef(p.oid) LIKE '%is_half_day%'             AS half_day_aware,
--   pg_get_functiondef(p.oid) LIKE '%net_payable%'             AS returns_net,
--   pg_get_functiondef(p.oid) LIKE '%v_office_absent%'         AS phase893_office,
--   pg_get_functiondef(p.oid) LIKE '%v_leave_free%'            AS phase893_free_leave
-- FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
-- WHERE n.nspname = 'public' AND p.proname = '_compute_monthly_salary_base';
