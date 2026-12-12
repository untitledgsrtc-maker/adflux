-- ============================================================================
-- db/functions/compute_daily_score.sql  —  THE CANONICAL HOME (Phase 178 / Stage 2)
-- ============================================================================
--
-- ⭐ This is the ONE place compute_daily_score is allowed to live.
--    To change the daily score, EDIT THIS FILE (re-paste the whole body here)
--    and run it once in Supabase Studio. NEVER write a new phaseN file that
--    re-pastes compute_daily_score — that is exactly what made this function
--    live in 10 files and silently revert itself (§69 / §70 / §71).
--
-- WHY this exists: compute_daily_score → daily_performance.score_pct → monthly
--    incentive. It is a MONEY function (audit risk-score 5). It was previously
--    CREATE OR REPLACE'd in 10 different SQL files; re-running an OLDER one
--    stripped a newer fix and broke incentive. See DUPLICATION_AUDIT_2026-06-17.md.
--
-- PROVENANCE: captured byte-for-byte from the LIVE staging database on
--    2026-06-23 via  pg_get_functiondef('public.compute_daily_score'::regprocedure).
--    Running this file now is a NO-OP (it reinstalls the identical body already
--    running). It changes ZERO numbers. That is the point — capture, don't change.
--
-- SUPERSEDES (do NOT re-run the compute_daily_score block in any of these —
--    Phase 178 removed that block from each; their OTHER functions stay live):
--      supabase_phase33e_performance_score.sql
--      supabase_phase33g_leaves_table.sql
--      supabase_phase33i_fixes.sql
--      supabase_phase34z66_daily_performance_autocompute.sql
--      supabase_phase34z70_audit_round2_fixes.sql
--      supabase_phase52_score_tc_aware.sql
--      supabase_phase97_2_rpc_role_gates.sql
--      supabase_phase110_score_real_calls.sql
--      supabase_phase113_score_target_and_meeting_fix.sql
--      supabase_phase127_meeting_revisit_dedup_fix.sql
--
-- LOCKED CONTRACTS baked into the body below (a diff that removes any of these
--    is a BLOCK per §71 — they are the fixes that took months to land):
--      • Phase 97.2 F-102   — _assert_self_or_admin(p_user_id) self/admin gate.
--      • Phase 113 (#1)     — telecaller target reads daily_targets.min_calls
--                             (the table the screen shows), NOT users.daily_targets
--                             JSONB. No JSONB fallback. (§44.8 / §49 / §115)
--      • Phase 110 (#5)     — a call earns score only if it really happened
--                             (outcome NOT NULL, or a call_logs row ≥10s and not
--                             'missed'). A tapped-but-not-dialed call earns nothing.
--      • Phase 113 (#2)+127 — meeting branch applies the §33 done-meeting
--                             exclusions ('Meeting scheduled%' + auto-check-in)
--                             AND dedupes by lead (a revisit = 1 meeting).
--
--      • B-ops (5 Oct 2026) — operation_executive / operation_head / hr / accounts /
--                             office_staff / staff RETURN before any write (never scored
--                             by this fn; ops pay = the p4 uptime trigger only).
--
--      • Site visits (6 Oct 2026) — a logged SITE VISIT earns the same score as a
--                             meeting. The meeting branch counts activity_type
--                             IN ('meeting','site_visit') with the SAME exclusions and
--                             the SAME per-lead dedupe (a meeting + a site visit to the
--                             same lead the same day = 1). This matches the live
--                             counter (lead_activity_bump_counter) + recompute_daily_meetings,
--                             which already counted both. Owner decision 2026-10-06
--                             (section 291 remainder #2). At the time of the change NO rep
--                             had ever logged a site visit, so no existing score moved.
--
--      • Approved leave (12 Oct 2026, Phase 358) - from 1 SEP 2026 an APPROVED FULL-DAY leave
--                             (public.leaves status='approved', is_half_day false) EXCLUDES that day
--                             from the score, exactly like a Sunday / holiday (reason = the leave's own
--                             text if it has one, else 'Approved leave (<type>)'). This is the Phase 33G design (is_leave_day) that Phase 34Z.66
--                             (15 May 2026) silently dropped, so a leave day used to count as a 0% day on
--                             top of the salary deduction (section 78). Days BEFORE 2026-09-01 are left as
--                             they were (August stays as paid - same cut-off rule as the section 290
--                             earned-incentive change). Half-day leaves are NOT excluded (the rep worked).
--                             Owner decision 2026-10-12. Re-score of past Sept+ leave days =
--                             supabase_phase358_leave_score_and_oct2.sql.
--
--      • Phase 665 (24 Nov 2026) - sales meeting target reads daily_targets.min_meetings
--                             (active row; blank/0 -> old JSONB 'meetings' -> 5, so nobody's
--                             target changes until HR edits it). Agency is no longer scored
--                             (added to the not-scored early return; agency salary is 0).
--      • Sales head (23 Nov 2026, Phase 658) - a user with team_role 'sales_manager' who has
--                             at least one active rep (users.manager_id = him) is scored on his TEAM,
--                             not his own meetings: score_pct = the average score_pct of his active
--                             reps' NON-excluded daily_performance rows that day. meetings_done = reps
--                             counted, meetings_target = his active team size. His own Sunday / holiday
--                             / leave exclusions still apply; a day with no rep score yet is excluded
--                             ('No team score yet'). Applies from 1 NOV 2026 (owner chose to re-score
--                             all of November - no November salary was paid to him). After a rep's row
--                             is written, the head's row for that date is recomputed (cascade, via the
--                             Phase 644 app.score_for GUC; wrapped so a cascade error can never block a
--                             rep's save). Owner decision 2026-11-23.
--      • Phase 799 (owner 2026-12-07) - from 7 DEC 2026 the head's score = 50% team average
--                             + 50% his daily checklist (head_checklist rows for the day, 10 items x 10).
--                             Same exclusions as above. A head_checklist insert/delete re-scores
--                             him (trigger in supabase_phase799_head_score_targets.sql).
--
-- OWNER DECISION 2026-12-12 (Phase 833): the CALL branch counts ANSWERED calls only —
--    call_logs rows >= 10 s, not missed, tied to a lead (the same rule the telecaller
--    Today / Dashboard screens show). Replaces the looser 'outcome IS NOT NULL OR >= 10 s'
--    rule (§65 / §67, Jun 2026). A call_logs insert/update re-scores the telecaller
--    (db/functions/call_log_rescore.sql), since the scan can land after the outcome.
--
-- REVERT: re-run this file. It is the single source of truth.
-- TRIPWIRE: the VERIFY block at the bottom proves the live function still
--    contains every locked fix. Run it any time. Any FALSE = an old copy was
--    re-run → re-run this file to restore.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.compute_daily_score(p_user_id uuid, p_date date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_role       text;
  v_targets    jsonb;
  v_target     int;
  v_done       int;
  v_pct        numeric;
  v_excluded   boolean := false;
  v_reason     text    := NULL;
  v_off_day    boolean := false;
  v_dow        int;
  v_activity   text;
  v_lv_type    text;
  v_lv_reason  text;
  v_team_role  text;   -- Phase 658
  v_head       uuid;   -- Phase 658
  v_prev_for   text;   -- Phase 658
  v_check      int;    -- Phase 799
BEGIN
  -- Phase 97.2 F-102 — caller may only compute their own score (admin/
  -- co_owner exempt). PRESERVED.
  PERFORM public._assert_self_or_admin(p_user_id);

  v_dow := EXTRACT(ISODOW FROM p_date);

  IF v_dow = 7 THEN
    v_excluded := true;
    v_reason   := 'Sunday';
  END IF;

  IF NOT v_excluded AND EXISTS (
    SELECT 1 FROM holidays WHERE holiday_date = p_date AND is_active = true
  ) THEN
    v_excluded := true;
    SELECT name INTO v_reason FROM holidays
      WHERE holiday_date = p_date AND is_active = true LIMIT 1;
    v_reason := COALESCE('Holiday: ' || v_reason, 'Holiday');
  END IF;

  -- Phase 358 (owner 2026-10-12): an APPROVED full-day leave is not a scored day, from
  -- 2026-09-01 on. See the header contract. Half-day leaves keep their score.
  IF NOT v_excluded AND p_date >= DATE '2026-09-01' THEN
    SELECT l.leave_type, l.reason
      INTO v_lv_type, v_lv_reason
      FROM public.leaves l
     WHERE l.user_id = p_user_id
       AND l.leave_date = p_date
       AND l.status = 'approved'
       AND COALESCE(l.is_half_day, false) = false
     LIMIT 1;
    IF FOUND THEN
      v_excluded := true;
      v_reason   := COALESCE(NULLIF(v_lv_reason, ''), 'Approved leave (' || v_lv_type || ')');
    END IF;
  END IF;

  IF NOT v_excluded THEN
    SELECT COALESCE(is_off_day, false), COALESCE(off_reason, '')
      INTO v_off_day, v_reason
      FROM work_sessions
     WHERE user_id = p_user_id AND work_date = p_date;
    IF v_off_day THEN
      v_excluded := true;
      v_reason   := COALESCE(NULLIF(v_reason, ''), 'Approved leave');
    END IF;
  END IF;

  SELECT role, daily_targets, team_role
    INTO v_role, v_targets, v_team_role
    FROM users
   WHERE id = p_user_id;

  -- B-ops (owner 2026-10-05, CLAUDE.md 304 #3): roles that are NOT meeting/call
  -- scored never get a score row from this function. Without this, ANY caller
  -- (leave approve/reject, the Sales-Head path, ops_approve_leave, the nightly
  -- recompute) wrote a NON-excluded score-0 row for an ops tech - overwriting
  -- the uptime score the p4 trigger put there - or for hr/accounts/office staff,
  -- who have no score rows by design (0 counted days = full salary). Either way
  -- the monthly average became 0 -> variable wiped. Ops pay is written ONLY by
  -- the ops_uptime_to_daily_performance trigger. Sales/telecaller/agency/admin
  -- are unchanged (they fall through).
  -- Phase 665 (owner 2026-11-24): agency is not scored either (no score, no meeting target).
  IF v_role IN ('operation_executive', 'operation_head', 'hr', 'accounts', 'office_staff', 'staff', 'agency') THEN
    RETURN;
  END IF;

  -- Phase 658 (owner 2026-11-23): sales head = his team's average score. See header.
  IF v_team_role = 'sales_manager' AND p_date >= DATE '2026-11-01'
     AND EXISTS (SELECT 1 FROM users r WHERE r.manager_id = p_user_id AND COALESCE(r.is_active, true)) THEN
    SELECT COUNT(*) INTO v_target
      FROM users r WHERE r.manager_id = p_user_id AND COALESCE(r.is_active, true);
    SELECT COUNT(*), AVG(d.score_pct)
      INTO v_done, v_pct
      FROM daily_performance d
      JOIN users r ON r.id = d.user_id
     WHERE r.manager_id = p_user_id
       AND COALESCE(r.is_active, true)
       AND d.work_date = p_date
       AND d.is_excluded = false;
    IF v_done = 0 AND NOT v_excluded THEN
      v_excluded := true;
      v_reason   := 'No team score yet';
    END IF;
    v_pct := LEAST(100, COALESCE(v_pct, 0));

    -- Phase 799 (owner 2026-12-07): from 7 Dec his score = half team average,
    -- half his daily checklist (10 items, 10 points each; rows in head_checklist).
    IF p_date >= DATE '2026-12-07' THEN
      SELECT COUNT(DISTINCT item) INTO v_check
        FROM head_checklist
       WHERE user_id = p_user_id AND day = p_date
         AND item IN ('checkin','meeting','approvals','followups','mtg_1230','joint','mtg_4pm','review','stalled','wa_report');
      v_pct := 0.5 * v_pct + 0.5 * LEAST(100, v_check * 10);
    END IF;

    INSERT INTO daily_performance (
      user_id, work_date, meetings_done, meetings_target,
      score_pct, is_excluded, excluded_reason, calculated_at
    ) VALUES (
      p_user_id, p_date, v_done, v_target,
      v_pct, v_excluded, v_reason, now()
    )
    ON CONFLICT (user_id, work_date) DO UPDATE
      SET meetings_done   = EXCLUDED.meetings_done,
          meetings_target = EXCLUDED.meetings_target,
          score_pct       = EXCLUDED.score_pct,
          is_excluded     = EXCLUDED.is_excluded,
          excluded_reason = EXCLUDED.excluded_reason,
          calculated_at   = now();
    RETURN;
  END IF;

  IF v_role = 'telecaller' THEN
    -- Phase 113 (#1) — read the SAME target the rep's screen shows: the
    -- daily_targets TABLE min_calls (active row, effective_to IS NULL),
    -- NOT the abandoned users.daily_targets JSONB. NULLIF(min_calls,0)
    -- mirrors the screen's `min_calls || 50` so 0/blank → 50, never the
    -- v_target=0 → 100% guard. No JSONB fallback (screen has none).
    SELECT NULLIF(dt.min_calls, 0)
      INTO v_target
      FROM daily_targets dt
     WHERE dt.user_id = p_user_id AND dt.effective_to IS NULL
     LIMIT 1;
    v_target   := COALESCE(v_target, 50);
    v_activity := 'call';
  ELSE
    -- Phase 665 (owner 2026-11-24): the sales meeting target is editable per person in
    -- daily_targets.min_meetings (active row). Blank/0 falls back to the old JSONB value,
    -- then 5, so everyone not edited keeps exactly today's target.
    SELECT NULLIF(dt.min_meetings, 0)
      INTO v_target
      FROM daily_targets dt
     WHERE dt.user_id = p_user_id AND dt.effective_to IS NULL
     LIMIT 1;
    v_target   := COALESCE(v_target, (v_targets->>'meetings')::int, 5);
    v_activity := 'meeting';
  END IF;

  -- Phase 833 (owner 2026-12-12) — count answered calls only: call_logs rows >= 10 s,
  -- not missed, tied to a lead, on this IST day. Same rule as the telecaller Today /
  -- Dashboard 'calls today' (TcTodayV2, TcDashboardV2), so ring % = score %.
  -- Was Phase 110: lead_activities calls with an outcome OR a >= 10 s call_logs row.
  IF v_activity = 'call' THEN
    SELECT COUNT(*)
      INTO v_done
      FROM call_logs cl
     WHERE cl.user_id = p_user_id
       AND cl.call_at >= (p_date::timestamp AT TIME ZONE 'Asia/Kolkata')
       AND cl.call_at <  ((p_date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
       AND cl.duration_seconds >= 10
       AND (cl.direction IS NULL OR cl.direction <> 'missed')
       AND cl.lead_id IS NOT NULL;
  ELSE
    -- Phase 113 (#2) — apply the §33 done-meeting exclusions so the
    -- SCORE matches the live counter + GPS-track + evening-report
    -- counts. Scheduled future meetings ("Meeting scheduled · <date>")
    -- and auto-check-in companion rows ("I'm here · auto-check-in…")
    -- are NOT done meetings → must not earn score → incentive. The
    -- (notes IS NULL OR …) guard keeps null-note real meetings counted.
    --
    -- Phase 127 — DEDUPE by lead. A rep who meets the SAME lead twice in
    -- a day = 1 done meeting (owner rule: a revisit is not a new meeting),
    -- matching recompute_daily_meetings + the GPS-track headline + the
    -- evening report. COUNT(*) over-counted revisits → inflated score →
    -- inflated incentive. COALESCE(lead_id,id) keeps walk-ins unique.
    --
    -- Site visits (owner 2026-10-06) — a site visit counts as a meeting, so
    -- the type test is IN ('meeting','site_visit') (this ELSE branch is only
    -- reached for non-telecallers; v_activity is 'meeting' here).
    SELECT COUNT(DISTINCT COALESCE(la.lead_id::text, la.id::text))
      INTO v_done
      FROM lead_activities la
     WHERE la.created_by    = p_user_id
       AND la.activity_type IN ('meeting', 'site_visit')
       AND (la.created_at AT TIME ZONE 'Asia/Kolkata')::date = p_date
       AND (la.notes IS NULL OR la.notes NOT LIKE 'Meeting scheduled%')
       AND (la.notes IS NULL OR la.notes NOT LIKE 'I''m here · auto-check-in%')
       AND (la.notes IS NULL OR la.notes NOT LIKE 'Over monthly limit%');   -- Phase 633
  END IF;

  IF v_target = 0 THEN
    v_pct := 100;
  ELSE
    v_pct := LEAST(100, (v_done::numeric / v_target::numeric) * 100);
  END IF;

  INSERT INTO daily_performance (
    user_id, work_date, meetings_done, meetings_target,
    score_pct, is_excluded, excluded_reason, calculated_at
  ) VALUES (
    p_user_id, p_date, v_done, v_target,
    v_pct, v_excluded, v_reason, now()
  )
  ON CONFLICT (user_id, work_date) DO UPDATE
    SET meetings_done   = EXCLUDED.meetings_done,
        meetings_target = EXCLUDED.meetings_target,
        score_pct       = EXCLUDED.score_pct,
        is_excluded     = EXCLUDED.is_excluded,
        excluded_reason = EXCLUDED.excluded_reason,
        calculated_at   = now();

  -- Phase 658: refresh this rep's sales head for the same day (his score = team average).
  IF p_date >= DATE '2026-11-01' THEN
    SELECT h.id INTO v_head
      FROM users r JOIN users h ON h.id = r.manager_id
     WHERE r.id = p_user_id
       AND h.team_role = 'sales_manager'
       AND COALESCE(h.is_active, true)
       AND COALESCE(r.is_active, true);
    IF v_head IS NOT NULL AND v_head <> p_user_id THEN
      v_prev_for := current_setting('app.score_for', true);
      BEGIN
        PERFORM set_config('app.score_for', v_head::text, true);
        PERFORM public.compute_daily_score(v_head, p_date);
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'Phase 658 head score refresh failed for %: %', v_head, SQLERRM;
      END;
      PERFORM set_config('app.score_for', COALESCE(v_prev_for, ''), true);
    END IF;
  END IF;
END $function$;

GRANT EXECUTE ON FUNCTION public.compute_daily_score(uuid, date) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- VERIFY / TRIPWIRE — read-only, run any time. All thirteen must be TRUE.
-- A FALSE means an older copy of compute_daily_score was re-run and stripped a
-- locked fix → re-run this file to restore the canonical version.
-- ============================================================================
-- SELECT
--   pg_get_functiondef(p.oid) LIKE '%_assert_self_or_admin%'              AS has_97_2_self_gate,
--   pg_get_functiondef(p.oid) LIKE '%min_calls%'                          AS has_113_tc_target,
--   pg_get_functiondef(p.oid) LIKE '%duration_seconds >= 10%'             AS has_110_call_gate,
--   pg_get_functiondef(p.oid) LIKE '%Meeting scheduled%'                  AS has_33_sched_excl,
--   pg_get_functiondef(p.oid) LIKE '%auto-check-in%'                      AS has_33_autocheckin_excl,
--   pg_get_functiondef(p.oid) LIKE '%COUNT(DISTINCT COALESCE(la.lead_id%' AS has_127_lead_dedup,
--   pg_get_functiondef(p.oid) LIKE '%IF v_role IN (''operation_executive''%' AS has_bops_early_return,
--   pg_get_functiondef(p.oid) LIKE '%IN (''meeting'', ''site_visit'')%'      AS has_site_visit_scored,
--   (pg_get_functiondef(p.oid) LIKE '%l.status = ''approved''%'
--     AND pg_get_functiondef(p.oid) LIKE '%is_half_day, false) = false%'
--     AND pg_get_functiondef(p.oid) LIKE '%DATE ''2026-09-01''%')            AS has_358_leave_excl,
--   pg_get_functiondef(p.oid) LIKE '%No team score yet%'                   AS has_658_head_team_score,
--   pg_get_functiondef(p.oid) LIKE '%dt.min_meetings%'                     AS has_665_meeting_target,
--   pg_get_functiondef(p.oid) LIKE '%''staff'', ''agency'')%'               AS has_665_agency_unscored,
--   pg_get_functiondef(p.oid) LIKE '%head_checklist%'                      AS has_799_head_checklist,
--   pg_get_functiondef(p.oid) LIKE '%Phase 833%'                            AS has_833_answered_calls
-- FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
-- WHERE n.nspname = 'public' AND p.proname = 'compute_daily_score';
