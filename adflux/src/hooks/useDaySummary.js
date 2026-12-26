// src/hooks/useDaySummary.js
//
// Phase 76 — load today's plan + actuals + tracking events for the
// signed-in rep, return a shape the DaySummaryCard + WhatsApp
// formatter both consume.
//
// IST date anchored via src/utils/istDate.js. All "today" windows
// computed in IST so the card matches the rep's local day even when
// the device clock is UTC.
//
// Queries (8 in parallel):
//   1) work_sessions.{planned_meetings, planned_calls, planned_leads,
//                     daily_counters} for today
//   2) lead_activities count by activity_type for today
//   3) call_logs count for today
//   4) leads count where created_by + created_at today
//   5) follow_ups count: total assigned today + done today
//   6) quotes count: sent today, won today
//   7) voice_logs count for today
//   8) gps_pings today (for uptime computation)
//   9) gps_off_events + network_off_events + force_stop_events today
//  10) daily_ta.km_traveled today
//
// Re-fetch is manual via the returned `refresh()` callback. The
// DaySummaryCard calls refresh on mount + every 5 min while visible.

import { useEffect, useState, useCallback } from 'react'
import { isSystemClose, keepInFollowupQueue } from '../utils/followups'
import { supabase } from '../lib/supabase'
import { scoreTarget, scorePct, followUpClients, sentQuotes, clientsMet } from '../utils/dayReport'
import { useAuthStore } from '../store/authStore'
import { istTodayISO, istTodayPlusDays } from '../utils/istDate'

// Phase 182 — chunked gps_pings read. A high-mileage rep logs ~1,400-1,900
// pings/day (§73), so a single unpaginated .select() silently capped at the
// PostgREST 1000-row limit → uptime UNDER-counted on exactly the days that
// matter. Loops .range() to pull the full day. Returns { data } so it stays a
// drop-in for the Promise.all element it replaces. Timestamps only (no lat/lng)
// → cannot affect km (km stays single-source on daily_ta, §51/§124).
async function fetchAllPingTimestamps(userId, startISO, endISO) {
  const PAGE = 1000
  let all = []
  let from = 0
  for (;;) {
    const { data, error } = await supabase
      .from('gps_pings')
      .select('captured_at')
      .eq('user_id', userId)
      .gte('captured_at', startISO)
      .lte('captured_at', endISO)
      .order('captured_at', { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) return { data: all, error }
    all = all.concat(data || [])
    if (!data || data.length < PAGE) break
    from += PAGE
    if (from >= 20000) break   // safety backstop
  }
  return { data: all }
}

/**
 * Convert a YYYY-MM-DD IST date into UTC ISO strings bracketing the
 * IST day (00:00 IST → 23:59:59.999 IST). IST = UTC+5:30.
 */
function istDayBracketUTC(dateISO) {
  // IST midnight in UTC = previous day 18:30Z.
  const [y, m, d] = dateISO.split('-').map(Number)
  const istMidnightUtc = new Date(Date.UTC(y, m - 1, d, -5, -30, 0))
  const istEndUtc = new Date(istMidnightUtc.getTime() + 24 * 60 * 60 * 1000 - 1)
  return {
    startISO: istMidnightUtc.toISOString(),
    endISO:   istEndUtc.toISOString(),
  }
}

/**
 * Compute "uptime" from raw GPS pings:
 *   walk pings ordered by captured_at; sum gaps <= maxGapSeconds.
 *   gaps larger than maxGapSeconds are treated as "off" intervals.
 *
 * Result: total online seconds during the day.
 */
function computeUptimeSeconds(pings, maxGapSeconds = 600) {
  if (!Array.isArray(pings) || pings.length < 2) return 0
  const sorted = [...pings].sort((a, b) =>
    new Date(a.captured_at).getTime() - new Date(b.captured_at).getTime()
  )
  let total = 0
  for (let i = 1; i < sorted.length; i++) {
    const gap = (new Date(sorted[i].captured_at).getTime() -
                 new Date(sorted[i - 1].captured_at).getTime()) / 1000
    if (gap <= maxGapSeconds) total += gap
  }
  return Math.round(total)
}

/**
 * Main hook.
 */
export default function useDaySummary({ dateISO } = {}) {
  const profile = useAuthStore(s => s.profile)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [data, setData] = useState(null)

  const targetDate = dateISO || istTodayISO()

  const refresh = useCallback(async () => {
    if (!profile?.id) return
    setLoading(true)
    setError('')
    const { startISO, endISO } = istDayBracketUTC(targetDate)
    // Quote ₹ figures are MONTH-TO-DATE (owner 2026-06-02: "quote sent/won
    // with amount, this month"). Month start = 1st of targetDate's month at
    // IST midnight (UTC+5:30 → previous-day 18:30Z).
    const [_qy, _qm] = targetDate.split('-').map(Number)
    const monthStartISO = new Date(Date.UTC(_qy, _qm - 1, 1, -5, -30, 0)).toISOString()
    // Phase 238 — 'YYYY-MM' of the target month for the won-this-month RPC.
    const wonMonthStr = `${_qy}-${String(_qm).padStart(2, '0')}`
    // Phase 91a — tomorrow preview. Anchored to IST regardless of
    // device clock (istTodayPlusDays guarantees that). Only needed
    // when targetDate is "today" — historical dates don't show a
    // tomorrow preview.
    const isToday = targetDate === istTodayISO()

    try {
      const [
        wsRes, actRes, callRes, leadRes, fuTotalRes, fuDoneRes,
        qSentRes, qWonRes, voiceRes, pingsRes,
        gpsOffRes, netOffRes, forceStopRes, daRes, dtRes,
        overdueRes, renewalRes, callLeadsRes, chaseRes,
        monthRes, waitingRes,
      ] = await Promise.all([
        // 1) Today's work_sessions row
        supabase.from('work_sessions')
          .select('planned_meetings, planned_calls, planned_leads, daily_counters, check_in_at, evening_summary_sent_at')
          .eq('user_id', profile.id)
          .eq('work_date', targetDate)
          .maybeSingle(),

        // 2) lead_activities counts grouped client-side.
        // Phase 76.4 guardian fix: column is `created_by` (Phase 12
        // schema), not `user_id` — the latter does not exist on this
        // table and the query was silently returning 0 rows.
        supabase.from('lead_activities')
          .select('id, lead_id, activity_type, outcome, notes, lead:leads(company, name)')
          .eq('created_by', profile.id)
          .gte('created_at', startISO)
          .lte('created_at', endISO)
          .order('created_at'),

        // 3) call_logs count
        // Phase 76.2.2 (2026-05-23) — owner directive: only count
        // calls with duration_seconds >= 10s. Excludes misdials,
        // ringing-hangups, immediate-cuts. Applies to sales reps on
        // /work + TC reps on /telecaller (this hook feeds
        // DaySummaryCard, mounted on both). NULL durations excluded
        // until Phase 65 60-second auto-patch fills the field.
        // Phase 93.1 — also exclude direction='missed' so the count
        // matches GpsTrack's "qualified" bucket. Was overstating by
        // any missed-inbound row whose duration somehow landed ≥10
        // (legacy patch paths). .or() preserves NULL-direction rows.
        // Phase 93.24 — lead-tied calls only. KPI semantic = "calls
        // to clients today", not "every tel-tap captured by native
        // dialer ingest".
        supabase.from('call_logs')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', profile.id)
          .gte('call_at', startISO)
          .lte('call_at', endISO)
          .gte('duration_seconds', 10)
          .or('direction.is.null,direction.neq.missed')
          .not('lead_id', 'is', null),

        // 4) leads created by this rep today
        // Phase 330 — CSV self-imports are "quiet": the daily counter trigger
        // skips them (lead_is_self_import), so the live count must skip them
        // too (import_id IS NULL) or the report would disagree with the
        // dashboard. One-by-one leads have import_id NULL -> unchanged.
        supabase.from('leads')
          .select('id', { count: 'exact', head: true })
          .eq('created_by', profile.id)
          .is('import_id', null)
          .gte('created_at', startISO)
          .lte('created_at', endISO),

        // 5a) follow_ups still OPEN and due today (Phase 215). Was "all rows
        // dated today" (open + done + system-auto-closed + stacked duplicate
        // callbacks) → an inflated denominator that made the report read
        // "175/209" while the admin Team-Dashboard card read "175/175". Now
        // counts only still-open due-today rows; the report total below =
        // real-done + this (a proper superset of the numerator), matching the
        // Team-Dashboard "Today F-up" definition.
        // Phase 355 — the open-due count now applies keepInFollowupQueue (§71 /
        // §200 / §276): a Nurture lead's near-term "cnp / call back" row stays
        // OPEN in the DB but is HIDDEN on the rep's Follow-ups page, so counting
        // it made the report read "89/100" (11 "pending") for a rep who had
        // cleared her whole visible list (Dhara 10 Oct: all 11 were Nurture-lead
        // rows). Fetch the rows + their lead stage and filter below, exactly like
        // the overdue count (§276).
        supabase.from('follow_ups')
          .select('id, lead_id, cadence_type, lead:leads(stage)') // cap-ok: one rep, one day (worst seen ~240)
          .eq('assigned_to', profile.id)
          .eq('follow_up_date', targetDate)
          .eq('is_done', false),

        // 5b) follow_ups done by rep today — Phase 118: return lead_id
        // rows (not just a count) so we can gate "real follow-ups" on a
        // real call + qualify. data.length = the old done count.
        supabase.from('follow_ups')
          .select('id, lead_id, done_note')
          .eq('assigned_to', profile.id)
          .eq('is_done', true)
          .gte('done_at', startISO)
          .lte('done_at', endISO),

        // 6a) quotes created by rep THIS MONTH (sent) — rows for count + ₹.
        // status also selected (Phase 270) so the conversion denominator can
        // exclude drafts, matching QuotesV2 Phase 277 (quotes_sent count/₹ below
        // still count ALL created — that existing metric is unchanged).
        supabase.from('quotes')
          .select('total_amount, status, created_at')
          .eq('created_by', profile.id)
          .gte('created_at', monthStartISO)
          .lte('created_at', endISO),

        // 6b) quotes WON this month — via the self-scoped DEFINER RPC
        // my_quotes_won_month('YYYY-MM'). The TRUE win = a FINAL APPROVED payment
        // in the month (matches rebuild_monthly_sales / incentive). The old
        // `status='won' AND updated_at this month` re-dated OLD wins on any later
        // touch (a July payment on a June deal → false July win) AND counted
        // status='won' quotes with NO payment — both over-counted (owner 15 Jul:
        // Dhara "won ₹1.3L" was 2 June wins + a no-payment quote). RPC (not a raw
        // payments read) because a telecaller may lack a direct payments policy
        // — same pattern as my_chase_counts. Returns [{ won_count, won_amount }].
        supabase.rpc('my_quotes_won_month', { p_month: wonMonthStr }),

        // 7) voice_logs count
        supabase.from('voice_logs')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', profile.id)
          .gte('created_at', startISO)
          .lte('created_at', endISO),

        // 8) gps_pings for uptime — Phase 182: chunked (was capped at 1000,
        // under-counting uptime on high-mileage days, §73). Same { data } shape.
        fetchAllPingTimestamps(profile.id, startISO, endISO),

        // 9a) gps_off_events today
        supabase.from('gps_off_events')
          .select('duration_seconds, toggled_off_at, toggled_on_at')
          .eq('user_id', profile.id)
          .gte('toggled_off_at', startISO)
          .lte('toggled_off_at', endISO),

        // 9b) network_off_events today
        supabase.from('network_off_events')
          .select('duration_seconds, lost_at, regained_at')
          .eq('user_id', profile.id)
          .gte('lost_at', startISO)
          .lte('lost_at', endISO),

        // 9c) force_stop_events today
        supabase.from('force_stop_events')
          .select('gap_seconds, last_seen_at, relaunched_at, during_work_hours')
          .eq('user_id', profile.id)
          .gte('relaunched_at', startISO)
          .lte('relaunched_at', endISO),

        // 10) daily_ta.km_traveled for today
        supabase.from('daily_ta')
          .select('km_traveled')
          .eq('user_id', profile.id)
          .eq('ta_date', targetDate)
          .maybeSingle(),

        // policy row for plan defaults — daily_targets
        supabase.from('daily_targets')
          .select('min_calls, min_meetings, min_qualified_weekly')
          .eq('user_id', profile.id)
          .is('effective_to', null)
          .maybeSingle(),

        // Phase 118 — overdue follow-ups (date < target, still open). Phase 316/§71:
        // fetch lead.stage + cadence_type and apply keepInFollowupQueue below so this
        // MATCHES the FollowUpsV2 list + TeamDashboard card. A raw count over-counted
        // follow-ups on Lost / non-nurture-cadence-on-Nurture leads → summary showed
        // "Overdue N" while the rep's screen showed 0 (owner 2026-09-02).
        supabase.from('follow_ups')
          .select('id, cadence_type, lead:leads ( stage )')
          .eq('assigned_to', profile.id)
          .eq('is_done', false)
          .lt('follow_up_date', targetDate),

        // Phase 118 — renewals: won quotes whose campaign ends within 30
        // days (same source as RenewalReminderBanner).
        supabase.from('quotes')
          .select('id', { count: 'exact', head: true })
          .eq('created_by', profile.id)
          .eq('status', 'won')
          .gte('campaign_end_date', targetDate)
          .lte('campaign_end_date', istTodayPlusDays(30)),

        // Phase 128.3 — lead_ids the rep CALLED today (ANY attempt; a
        // no-answer / tapped-Call counts — owner rule "called = dialed,
        // pickup not required", matching the Phase 128 Done-gate). NO >=10s
        // filter (that gates the calls-toward-50 metric, a different thing).
        // Gates "real follow-ups" = done + the lead was actually called.
        supabase.from('call_logs')
          .select('lead_id')
          .eq('user_id', profile.id)
          .gte('call_at', startISO)
          .lte('call_at', endISO)
          .not('lead_id', 'is', null),

        // Phase 118 — quote outstanding (count + ₹) via the self-scoped
        // SECURITY DEFINER RPC (sales-only payments RLS forbids a client
        // join). Line stays hidden when 0.
        supabase.rpc('my_chase_counts'),

        // Phase 963.77 — own monthly target + next working day (own row only, any role)
        supabase.rpc('my_month_target'),

        // Phase 963.77 — every quote still waiting for the client's answer
        supabase.from('quotes')
          .select('total_amount')   // cap-ok: one rep's open quotes (worst seen 61)
          .eq('created_by', profile.id)
          .in('status', ['sent', 'negotiating']),
      ])

      // Tally activity types client-side.
      let whatsapp_sent = 0, qualified = 0
      // Phase 127.1 — dedupe meetings + site-visits BY LEAD (one company /
      // lead per day = 1 visit), matching §33 + the live counter
      // (recompute_daily_meetings) + the GPS-track + the pay score. The old
      // code counted EACH row, so a lead visited twice the same day (kirti's
      // Devam) read 2 on the report while every other screen read 1.
      // COALESCE(lead_id, id) keeps walk-ins (no lead) each unique.
      const meetingLeads = new Set()
      const siteVisitLeads = new Set()
      ;(actRes.data || []).forEach(r => {
        const t = (r.activity_type || '').toLowerCase()
        // Phase 110 — apply the CLAUDE.md §33 "done meeting" exclusions so
        // the evening report's count matches the dashboard counter. A
        // SCHEDULED (future) meeting or an auto-check-in companion row is
        // NOT a completed meeting/visit and must not inflate the tally.
        const note = r.notes || ''
        const isScheduled  = note.startsWith('Meeting scheduled')
        const isAutoCheckin = note.startsWith("I'm here") || note.startsWith('Over monthly limit')   // Phase 633
        const key = r.lead_id || `walkin_${r.id}`
        if (t === 'meeting'    && !isScheduled && !isAutoCheckin) meetingLeads.add(key)
        if (t === 'site_visit' && !isScheduled && !isAutoCheckin) siteVisitLeads.add(key)
        if (t === 'whatsapp')   whatsapp_sent += 1
        // "qualified" = positive-outcome call/meeting (rough proxy)
        if (r.outcome === 'positive') qualified += 1
      })
      const meetings = meetingLeads.size
      const site_visits = siteVisitLeads.size
      // Owner 2026-10-06 - a site visit counts like a meeting for the SCORE
      // (compute_daily_score counts IN ('meeting','site_visit'), deduped by lead).
      // The two report lines above stay separate; only the day-score component
      // uses the union so the report score matches the pay score.
      const meetingsForScore = new Set([...meetingLeads, ...siteVisitLeads]).size

      // PLAN — prefer the morning planner row, fall back to daily_targets,
      // then to the same defaults V2Hero / TeamDashboard use.
      const ws = wsRes.data || null
      const dt = dtRes?.data || null
      const role = (profile.role || '').toLowerCase()
      const isTC = role === 'telecaller'
      // Phase 122 — align the report's meeting TARGET with the admin card +
      // the pay score (compute_daily_score), both of which use the real
      // target: users.daily_targets.meetings || 5. The old code used the
      // morning-planner COUNT, which is 0 when the rep didn't pre-plan any
      // meetings → pctOf() returned 100% → the report's DAY SCORE over-
      // counted meetings (Abhinav: 4/0 = full 50, report 81; the pay score
      // correctly used 4/5 = 80%). Now: use the rep's morning plan if they
      // entered one (count > 0), else fall back to the target. TC = 0 (no
      // field meetings). DISPLAY-ONLY — the pay score is untouched.
      const morningMeetingCount = Array.isArray(ws?.planned_meetings)
        ? ws.planned_meetings.filter(m => m && (m.client || m.time)).length
        : 0
      const targetForScore = scoreTarget(role, dt, profile?.daily_targets)
      const planMeetings = morningMeetingCount > 0
        ? morningMeetingCount
        : (isTC ? 0 : targetForScore)
      const planCalls = ws?.planned_calls
        ?? (dt?.min_calls ?? (isTC ? 50 : 20))
      const planLeads = ws?.planned_leads ?? 10

      // ─── Phase 118 — Sales Day Summary extras ──────────────────────
      // Real follow-ups: marked done today AND the lead got a real
      // (>=10s) call today AND a positive outcome today. A done flag with
      // no real call doesn't count (owner: "only if they really call and
      // qualified").
      const calledLeadIds = new Set(
        (callLeadsRes.data || []).map(r => r.lead_id).filter(Boolean))
      // Phase 175 — exclude system-closed rows (auto-closed on Lost/Won,
      // auto-skipped, healed) so a rep is never credited for the system closing
      // a follow-up. Same isSystemClose rule the team report uses.
      const doneFu = (fuDoneRes.data || []).filter(r => !isSystemClose(r.done_note))
      // Phase 128.3 — a follow-up counts as "real" when it was CLOSED and the
      // rep CALLED the lead today (any attempt). Dropped the qualifiedLeadIds
      // gate: a no-answer call still counts (owner: "called = follow-up done").
      // Phase 963.76 — counted per client, not per row (one call closes all of a client's rows).
      // Phase 215 — total plate = real-done today + still-open-due-today
      // (fuTotalRes = open rows still in the queue). A proper superset of followUpsReal
      // so the ratio can never read "175 of 209 undone" when the rep cleared
      // everything; mirrors the admin Team-Dashboard "Today F-up" total.
      const { done: followUpsReal, total: followUpsTotal } =
        followUpClients(doneFu, (fuTotalRes.data || []).filter(keepInFollowupQueue), calledLeadIds)

      // Revisit tiers: for each lead met today (real, non-scheduled,
      // non-auto-checkin meeting/visit), what visit number is it over the
      // lead's lifetime. One follow-up query, only when meetings exist.
      const todayMeetLeadIds = [...new Set(
        (actRes.data || [])
          .filter(r => ['meeting', 'site_visit'].includes((r.activity_type || '').toLowerCase())
            && r.lead_id
            && !(r.notes || '').startsWith('Meeting scheduled')
            && !(r.notes || '').startsWith("I'm here"))
          .map(r => r.lead_id))]
      const revisitTiers = {}
      if (todayMeetLeadIds.length > 0) {
        const { data: priorMeets } = await supabase.from('lead_activities')
          .select('lead_id, notes')
          .in('lead_id', todayMeetLeadIds)
          .in('activity_type', ['meeting', 'site_visit'])
          .lt('created_at', startISO)
          .limit(1000)   // Phase 118 — cap (scoped to today's met-leads, tiny in practice; NULL-notes kept via client filter)
        const priorCount = {}
        ;(priorMeets || []).forEach(r => {
          const n = r.notes || ''
          if (n.startsWith('Meeting scheduled') || n.startsWith("I'm here")) return
          priorCount[r.lead_id] = (priorCount[r.lead_id] || 0) + 1
        })
        todayMeetLeadIds.forEach(lid => {
          const nth = (priorCount[lid] || 0) + 1
          if (nth >= 2) revisitTiers[nth] = (revisitTiers[nth] || 0) + 1
        })
      }

      // Quote outstanding (won, not fully paid) from the self-scoped RPC.
      const chase = (chaseRes?.data && chaseRes.data[0]) || {}
      const quoteOutstandingCount = Number(chase.pay_chase || 0)
      const quoteOutstandingAmount = Number(chase.pay_outstanding || 0)

      // Phase 963.76 — the DAY SCORE is the same score the office sees on Team > Evening
      // (compute_daily_score): calls or meetings against the target. It was a separate
      // 50/20/15/15 mix, so one day had two scores. A sales head's score is his team's
      // average + checklist, which only the server works out, so read his saved row.
      const scoreDone = isTC ? (callRes.count || 0) : meetingsForScore
      const isHead = profile.team_role === 'sales_manager'
      const { data: dp } = await supabase.from('daily_performance')
        .select('score_pct, is_excluded').eq('user_id', profile.id).eq('work_date', targetDate).maybeSingle()
      // off day / full-day leave: not a scored day, so no score line in the report
      const dayScore = dp?.is_excluded ? null
        : !isHead ? scorePct(scoreDone, targetForScore)
        : dp?.score_pct == null ? null : Math.round(Number(dp.score_pct))

      const tracking = {
        gps_uptime_seconds:         computeUptimeSeconds(pingsRes.data),
        gps_off_count:              (gpsOffRes.data || []).length,
        gps_off_duration_seconds:   (gpsOffRes.data || [])
                                      .reduce((s, r) => s + (Number(r.duration_seconds) || 0), 0),
        network_off_count:          (netOffRes.data || []).length,
        network_off_duration_seconds:(netOffRes.data || [])
                                      .reduce((s, r) => s + (Number(r.duration_seconds) || 0), 0),
        force_stop_count:           (forceStopRes.data || []).length,
        km_traveled:                daRes?.data?.km_traveled ?? 0,
      }

      // Phase 963.77 — what is lined up for the NEXT WORKING day (a Saturday report used to show
      // Sunday). Follow-ups per client, same queue rule as the rep's own page.
      const month = monthRes?.data || null
      const nextISO = (isToday && month?.next_workday) || null   // unknown day: no line, never a guess
      const [nextFuRes, nextWsRes] = nextISO ? await Promise.all([
        supabase.from('follow_ups')
          .select('id, lead_id, cadence_type, lead:leads(stage)') // cap-ok: one rep, one day
          .eq('assigned_to', profile.id).eq('follow_up_date', nextISO).eq('is_done', false),
        supabase.from('work_sessions').select('planned_meetings')
          .eq('user_id', profile.id).eq('work_date', nextISO).maybeSingle(),
      ]) : [{}, {}]
      const nextPlan = nextWsRes.data?.planned_meetings
      const tomorrow = {
        dateISO:   nextISO,
        followUps: followUpClients([], (nextFuRes.data || []).filter(keepInFollowupQueue), new Set()).total,
        meetings:  Array.isArray(nextPlan) ? nextPlan.filter(m => m && (m.client || m.time || m.location)).length : 0,
      }

      // Phase 238 — won-this-month straight from the self-scoped RPC result.
      const quotesWonCount  = Number(qWonRes.data?.[0]?.won_count) || 0
      const quotesWonAmount = Number(qWonRes.data?.[0]?.won_amount) || 0

      // Phase 270 — Quote→Won conversion % (by amount). Numerator uses won_at
      // (deals CLOSED this month), NOT the payment-date RPC above: a deal won a
      // prior month but paid this month would inflate the ratio against a
      // same-period SENT denominator. Separate query so the big Promise.all
      // destructuring above stays byte-untouched (frozen-sales safety, §28).
      const _wonAtRes = await supabase.from('quotes')
        .select('total_amount')
        .eq('created_by', profile.id).eq('status', 'won')
        .gte('won_at', monthStartISO).lte('won_at', endISO)
      const _wonAtAmount = (_wonAtRes.data || []).reduce((s, q) => s + (Number(q.total_amount) || 0), 0)
      // denominator EXCLUDES drafts — matches QuotesV2 Phase 277 ("drafts aren't
      // sent"), so the day-summary Conversion % and the dashboard's use ONE definition.
      const _sent = sentQuotes(qSentRes.data)
      const _sentAmount  = _sent.reduce((s, q) => s + (Number(q.total_amount) || 0), 0)
      const conversionPct = _sentAmount > 0 ? Math.round((_wonAtAmount / _sentAmount) * 100) : 0

      // Phase 277 — "Cash in" = ALL approved payments this month (partials + finals),
      // via the self-scoped my_cash_in_month RPC. Separate from "Collected"
      // (my_quotes_won_month = FULL wins only) so a partial installment is visible.
      const _cashRes = await supabase.rpc('my_cash_in_month', { p_month: wonMonthStr })
      const cashInCount  = Number(_cashRes.data?.[0]?.cash_count) || 0
      const cashInAmount = Number(_cashRes.data?.[0]?.cash_amount) || 0

      const _summary = {
        repName: profile.name,
        role,
        dateISO: targetDate,
        plan: {
          meetings:   planMeetings,
          calls:      planCalls,
          leads:      planLeads,
        },
        actual: {
          meetings,
          calls:             callRes.count || 0,
          leads:             leadRes.count || 0,
          follow_ups_total:  followUpsTotal,   // Phase 215 — real-done + open-due (was all-dated-today)
          follow_ups_done:   doneFu.length,   // Phase 175 — excludes system-closed rows (isSystemClose)
          site_visits,
          whatsapp_sent,
          voice_notes:       voiceRes.count || 0,
          // Phase 110b (2026-06-02) — quotes are MONTH-TO-DATE now, with ₹.
          quotes_sent:        _sent.length,   // Phase 963.76 — drafts left out
          quotes_sent_amount: _sentAmount,
          quotes_won:         quotesWonCount,
          quotes_won_amount:  quotesWonAmount,
          quote_conversion_pct: conversionPct,   // Phase 270 — won₹(won_at) ÷ sent₹, this month
          cash_in_count:        cashInCount,     // Phase 277 — all approved payments this month
          cash_in_amount:       cashInAmount,
          qualified,
          // Phase 118 — Sales Day Summary extras.
          follow_ups_real:          followUpsReal,
          overdue_follow_ups:       (overdueRes.data || []).filter(keepInFollowupQueue).length,
          renewal_due:              renewalRes.count || 0,
          quote_outstanding_count:  quoteOutstandingCount,
          quote_outstanding_amount: quoteOutstandingAmount,
          revisit_tiers:            revisitTiers,
          day_score:                dayScore,
          score_done:               isHead ? null : scoreDone,
          score_target:             isHead ? null : targetForScore,
          // Phase 963.77 — WhatsApp evening report
          clients_met:    clientsMet(actRes.data),
          quotes_today:   _sent.filter(q => new Date(q.created_at) >= new Date(startISO)).length,
          // null = could not be read, so the line is left out instead of showing 0
          won_count:      _wonAtRes.error ? null : (_wonAtRes.data || []).length,
          won_amount:     _wonAtAmount,
          waiting_count:  waitingRes.error ? null : (waitingRes.data || []).length,
          waiting_amount: (waitingRes.data || []).reduce((s, q) => s + (Number(q.total_amount) || 0), 0),
        },
        month: isToday ? month : null,
        tracking,
        tomorrow,
        sentAt:    ws?.evening_summary_sent_at || null,
        checkedIn: !!ws?.check_in_at,
      }
      setData(_summary)
      // Phase 109.2 — return the assembled object so a caller (the
      // share button) can build the WhatsApp text from THIS fetch
      // instead of stale React state.
      return _summary
    } catch (e) {
      console.warn('[useDaySummary] load failed:', e?.message || e)
      setError(e?.message || 'Load failed')
      return null
    } finally {
      setLoading(false)
    }
  }, [profile?.id, profile?.name, profile?.role, targetDate])

  useEffect(() => {
    refresh()
  }, [refresh])

  return { data, loading, error, refresh }
}
