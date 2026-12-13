// src/pages/v2/FollowUpsV2.jsx
//
// Phase 31K (10 May 2026) — owner directive.
//
// What this is:
//   A dedicated "today's follow-ups" page for sales reps. The
//   follow_ups table has been around since Phase 1 and the auto-
//   creation trigger fires when a quote.status flips to 'sent'
//   (Phase 31C wired SECURITY DEFINER + extended RLS). But there
//   was no SCREEN where a rep could see "what follow-ups do I owe
//   today" in one list. They had to go lead-by-lead. That's the gap.
//
// Layout (mobile-first, single column):
//   • Overdue   — follow_up_date < today, sorted oldest first (red)
//   • Due today — follow_up_date = today                     (yellow)
//   • Tomorrow  — follow_up_date = today+1                   (neutral)
//   • This week — follow_up_date in [today+2, today+7]       (neutral)
//
// Each row shows:
//   client name (linked to /quotes/:id) · due date+time · note
//   inline action buttons: Call · WhatsApp · Mark done
//
// Empty states are explicit per CLAUDE.md UI checklist §6 — never
// render a blank box.

import { useEffect, useState, useMemo, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Phone, MessageCircle, CheckCircle2, Loader2,
  Inbox, AlertTriangle, Clock, RefreshCw, Flame,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../hooks/useAuth'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import V2Hero from '../../components/v2/V2Hero'
import { logCallAudit } from '../../utils/callAudit'
import { dialPhone, openExternalUrl } from '../../utils/openExternal'
import PostCallOutcomeModal from '../../components/leads/PostCallOutcomeModal'
import WhatsAppPromptModal from '../../components/leads/WhatsAppPromptModal'
import { toastError } from '../../components/v2/Toast'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { istTodayISO } from '../../utils/istDate'
// Phase 130 (batch 4) — cancel/reschedule the native local alarm when a
// follow-up is closed or snoozed here. Before this, only the outcome-modal
// path cancelled alarms; a manual Done/Snooze left the old alarm armed →
// phantom reminder fired for work already finished.
import { scheduleFollowUpAlarm, cancelFollowUpAlarm } from '../../utils/scheduleFollowUpAlarm'
import { keepInFollowupQueue } from '../../utils/followups'

const TODAY_ISO = () => new Date().toISOString().slice(0, 10)
const ADD_DAYS  = (iso, n) => {
  const d = new Date(iso)
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

// Phase 310 — which open follow-ups belong in the ACTIVE queue.
//   • Lost lead        → never (frontend backstop; DB triggers close them too).
//   • Nurture lead     → only its 'nurture'-cadence check-in. When a rep parks a
//                        lead, the call-outcome / stage-change flow leaves TWO open
//                        rows on it: the 30-day auto "nurture" check-in AND a
//                        near-term "After call" next-action (cadence_type ≠ 'nurture').
//                        That near-term row dragged the parked lead back into the
//                        queue within days — the owner's "put it in nurture but it
//                        comes back before 30 days" bug. Keeping only the nurture
//                        row means the date-bucketing (>today+7 not surfaced) hides
//                        the lead until its ~30-day check-in comes due, so it
//                        reappears on time. The near-term row stays OPEN in the DB
//                        (unchanged, no data mutation); the lead is never hidden from
//                        the app — it stays in the Nurture stage + the dedicated
//                        Nurture-revisits section (revisit_date). Same row shape in
//                        the own-view select and the team RPCs (both carry
//                        cadence_type + lead.stage), so this is safe at every
//                        setRows() site.
//   • Everything else  → keep.
// keepInFollowupQueue moved to src/utils/followups.js (Phase 316, §71 one
// definition — the TeamDashboard overdue count + the team RPC now share it, so
// the list and the card can never disagree again). Imported above.

export default function FollowUpsV2() {
  const { profile, isPrivileged } = useAuth()
  const navigate = useNavigate()
  const [rows, setRows]             = useState([])
  // Phase 31S — Nurture leads ready to revisit. Separate query off
  // the leads table since they're a distinct concept from follow_ups
  // (no scheduled note, no time, just "this lead's parked-revisit
  // date has arrived"). Rendered as their own section below the
  // follow-up sections.
  const [nurtureRows, setNurtureRows] = useState([])
  const [loading, setLoading]       = useState(true)
  const [error, setError]           = useState('')
  const [busyId, setBusyId]         = useState(null)
  // Phase 34Z.63 — outcome-modal state mirroring WorkV2 + LeadDetailV2.
  // Tap Call on a follow-up row → tel: opens → activity row inserted
  // → outcome modal opens 1.5s later. After save the same modal
  // refetches the queue + WhatsApp prompt fires.
  const [postCallOpen, setPostCallOpen] = useState(false)
  const [pendingActivityId, setPendingActivityId] = useState(null)
  const [callLead, setCallLead] = useState(null)
  const [waPrompt, setWaPrompt] = useState(null)

  // Owner directive (15 May 2026): TodaySummaryCard cells should
  // filter this page so a tap on "Scheduled meetings" only shows
  // meeting rows. ?filter=meetings restricts to follow_ups whose
  // note starts with "Meeting" (Phase 34Z.60 prefix).
  const [searchParams, setSearchParams] = useSearchParams()
  const filterParam = searchParams.get('filter') || ''
  // Phase 122 — admin drill: ?rep=<user id> filters the (admin-wide)
  // follow-up + nurture lists to one rep. No-op for non-admins, who are
  // already scoped to their own assigned_to.
  const repParam = searchParams.get('rep') || ''
  // Phase 194 — a per-user team viewer (can_view_team_dashboard) drilling into
  // ANOTHER rep's follow-ups from the dashboard. Own-only RLS would show her own
  // rows, so she reads the target rep's list via the gated team_rep_followups
  // RPC — and the view is READ-ONLY (no Call/WhatsApp/Done/Snooze; she monitors,
  // she can't act as the rep). Never true for admin (isPrivileged) or when she's
  // on her own /follow-ups (no rep param, or rep == herself).
  // Phase 595 - the sales head (team_role sales_manager) gets the same read-only team
  // view, but read through normal RLS (fu manager policy = his reps), not the
  // company-wide team_all_followups / team_rep_followups RPCs.
  const isManager = !isPrivileged && profile?.team_role === 'sales_manager'
  const canViewTeam = profile?.can_view_team_dashboard === true || isManager
  const viewingOther = !isPrivileged && canViewTeam && !!repParam && repParam !== profile?.id
  // Phase 247 — the team viewer can flip to the WHOLE team's open follow-ups
  // (READ-ONLY) via a toggle; default stays her own actionable list. Not the
  // ?rep drill (viewingOther) and never for admin (they already see all).
  const [teamView, setTeamView] = useState(false)
  const teamViewing = canViewTeam && !isPrivileged && teamView && !repParam
  const viewReadOnly = viewingOther || teamViewing

  const load = useCallback(async () => {
    if (!profile?.id) return
    setLoading(true)
    setError('')
    // Phase 194 — team viewer drilling into another rep: read that rep's
    // follow-ups + nurture leads via the gated RPC (own-only RLS otherwise),
    // apply the same Lost-lead frontend backstop, and stop (read-only view).
    // Phase 194 (drill one rep) OR Phase 247 (team viewer sees ALL) → read the
    // team's follow-ups via a gated SECURITY DEFINER RPC (own-only RLS would
    // return just her own). Read-only view — the actions are hidden downstream.
    if ((viewingOther || teamViewing) && !isManager) {
      const { data: b, error: bErr } = teamViewing
        ? await supabase.rpc('team_all_followups')
        : await supabase.rpc('team_rep_followups', { p_rep_id: repParam })
      if (bErr) { setError(bErr.message); setLoading(false); return }
      setRows(((b?.follow_ups) || []).filter(keepInFollowupQueue))
      setNurtureRows((b?.nurture_leads) || [])
      setLoading(false)
      return
    }
    // Privileged users (admin / co_owner) see ALL pending follow-ups
    // so they can spot-check the team. Sales reps see their own.
    // Phase 33D.4 — pull both quote-linked AND lead-linked follow-ups
    // in one query. Lead-linked rows have lead_id set (and quote_id
    // NULL); quote-linked rows are the reverse. The join keeps both
    // join targets available; whichever is null is ignored in render.
    // Phase 33I (B3 fix) — pulled quotes.total_amount + payments so the
    // payment-collection FU rows can show LIVE outstanding instead of
    // the snapshot the trigger wrote at Won time. Payments that landed
    // after the FU was created are subtracted from total_amount when
    // the row renders.
    // Phase 595.3 - built per page: the API returns at most 1000 rows, so the list was
    // cut at 1000 (team view 876 of 1197; admin 1000 of 1862). Read in 1000-row pages.
    const fuQuery = () => {
    let q = supabase.from('follow_ups')
      .select(`
        id, follow_up_date, follow_up_time, note, is_done, auto_generated,
        cadence_type, sequence,
        quote_id, lead_id,
        quote:quotes (
          id, client_name, client_company, client_phone, segment,
          total_amount, status,
          payments ( amount_received, approval_status )
        ),
        lead:leads   ( id, name, company, phone, segment, stage, heat )
      `)
      .eq('is_done', false)
      .order('follow_up_date', { ascending: true })
      .order('follow_up_time', { ascending: true, nullsFirst: false })
      .order('id', { ascending: true })   // stable order across pages
    if (isManager && teamViewing) {
      // Phase 595 - whole team: RLS limits rows to his reps (+ his own)
    } else if (isManager && viewingOther) {
      q = q.eq('assigned_to', repParam)
    } else if (!isPrivileged) {
      q = q.eq('assigned_to', profile.id)
    } else if (repParam) {
      q = q.eq('assigned_to', repParam)   // Phase 122 — admin drill into one rep
    }
    return q
    }

    // Phase 31S — Nurture leads where revisit_date is within the
    // surfacing window (overdue + this week). Pull more than we'll
    // show (50) so admin spot-checks see context. Use the new
    // Phase 31N revisit_date column (NOT the legacy nurture_revisit_date
    // which lives on Lost rows).
    const today = TODAY_ISO()
    const weekEnd = ADD_DAYS(today, 7)
    let nq = supabase.from('leads')
      .select('id, name, company, phone, email, stage, revisit_date, segment, assigned_to')
      .eq('stage', 'Nurture')
      .not('revisit_date', 'is', null)
      .lte('revisit_date', weekEnd)
      .order('revisit_date', { ascending: true })
      .limit(50)
    if (isManager && teamViewing) {
      // Phase 595 - RLS (leads_manager_team, PRIVATE) limits to his team
    } else if (isManager && viewingOther) {
      nq = nq.eq('assigned_to', repParam)
    } else if (!isPrivileged) {
      nq = nq.eq('assigned_to', profile.id)
    } else if (repParam) {
      nq = nq.eq('assigned_to', repParam)   // Phase 122 — admin drill into one rep
    }

    const fetchAllFu = async () => {
      let all = []
      for (let from = 0; from < 10000; from += 1000) {   // cap-ok: chunked pages, 10000 backstop
        const { data, error } = await fuQuery().range(from, from + 999)
        if (error) return { data: null, error }
        all = all.concat(data || [])
        if (!data || data.length < 1000) break
      }
      return { data: all, error: null }
    }
    const [fuRes, nuRes] = await Promise.all([fetchAllFu(), nq])
    if (fuRes.error) { setError(fuRes.error.message); setLoading(false); return }
    if (nuRes.error) { setError(nuRes.error.message); setLoading(false); return }
    // Phase 176.1 — frontend backstop: never show a follow-up on a LOST lead,
    // whatever the DB triggers did (lead-linked rows carry lead.stage; quote-
    // linked rows have lead null and pass through, closed DB-side).
    setRows((fuRes.data || []).filter(keepInFollowupQueue))
    setNurtureRows(nuRes.data || [])
    setLoading(false)
  }, [profile?.id, isPrivileged, isManager, repParam, viewingOther, teamViewing])

  useEffect(() => { load() }, [load])
  // Phase 34Z.59 — refetch on tab-resume so completed follow-ups
  // disappear from the queue without a manual reload.
  // Phase 323 (audit M3) — scope the realtime sub to the rep's own rows so a
  // normal rep's Follow-ups page isn't reloaded on every OTHER rep's activity
  // org-wide. Admin + team-viewing modes legitimately need cross-rep rows, so
  // they keep the global sub (userId null).
  useAutoRefresh(load, { enabled: !!profile?.id, userId: (isPrivileged || teamViewing || viewingOther) ? null : profile?.id })

  // Bucket rows by date — labels chosen to read like a person would
  // describe them ("Overdue" not "<TODAY"; "Today" not "=TODAY").
  const buckets = useMemo(() => {
    const today    = TODAY_ISO()
    const tomorrow = ADD_DAYS(today, 1)
    const weekEnd  = ADD_DAYS(today, 7)
    const out = { hot: [], overdue: [], today: [], tomorrow: [], week: [] }
    // Phase 34Z.63 / 34Z.85 — filter modes from TodaySummaryCard
    // cell taps. Each restricts the queue to a specific bucket.
    //   meetings    → note starts with "Meeting" (Phase 34Z.60 prefix)
    //   quote_chase → cadence_type='quote_chase'
    //   payment     → linked won quote with outstanding amount
    const filtered = (() => {
      if (filterParam === 'meetings') {
        return rows.filter(r => /^meeting/i.test(String(r.note || '').trim()))
      }
      if (filterParam === 'quote_chase') {
        return rows.filter(r => r.cadence_type === 'quote_chase')
      }
      if (filterParam === 'payment') {
        return rows.filter(r => {
          const q = r.quote
          if (!q || q.status !== 'won') return false
          const paid = (q.payments || [])
            .filter(p => (p.approval_status || 'approved') === 'approved')
            .reduce((s, p) => s + Number(p.amount_received || 0), 0)
          return Number(q.total_amount || 0) - paid > 0
        })
      }
      return rows
    })()
    filtered.forEach(r => {
      // Phase 324 — additive HOT re-list: a hot lead's row ALSO shows in the pinned
      // Hot section (it stays in its date bucket too — this doesn't remove it elsewhere).
      if (r.lead?.heat === 'hot') out.hot.push(r)
      const d = r.follow_up_date
      if (!d) return
      if (d < today)            out.overdue.push(r)
      else if (d === today)     out.today.push(r)
      else if (d === tomorrow)  out.tomorrow.push(r)
      else if (d <= weekEnd)    out.week.push(r)
      // > week — not surfaced here. Rep can scroll their normal
      // queue if they want to plan further out.
    })
    return out
  }, [rows, filterParam])

  // Phase 31S — same date bucketing for Nurture revisits.
  const nurtureBuckets = useMemo(() => {
    const today    = TODAY_ISO()
    const tomorrow = ADD_DAYS(today, 1)
    const weekEnd  = ADD_DAYS(today, 7)
    const out = { overdue: [], today: [], tomorrow: [], week: [] }
    nurtureRows.forEach(l => {
      const d = l.revisit_date
      if (!d) return
      if (d < today)            out.overdue.push(l)
      else if (d === today)     out.today.push(l)
      else if (d === tomorrow)  out.tomorrow.push(l)
      else if (d <= weekEnd)    out.week.push(l)
    })
    return out
  }, [nurtureRows])

  async function markDone(row) {
    // Phase 128 / 150 / 154 — a follow-up can only be CLOSED BY HAND if the rep
    // logged a call to this lead today. Phase 150 tightened the gate to a
    // duration_seconds >= 10 call ("real talk"). REVERTED in Phase 154: device
    // duration capture is NOT reliable on the APK — genuine talks save duration
    // null/0 (confirmed live 16 Jun: kirti's real 36s + 10s calls to
    // Chandresh/Purvik both stored as duration null), so the >=10s gate blocked
    // honest reps from marking Done. Until the native onResume capture fix ships
    // (needs an APK rebuild), accept ANY call_logs row to this number today —
    // still blocks a Done with ZERO calls, just doesn't require a captured
    // duration the app can't reliably produce. RESTORE the >=10s check here once
    // capture is fixed + verified. The normal flow (tap Call → talk → the outcome
    // chain auto-closes the follow-up) is a DIFFERENT function (openCall +
    // PostCallOutcomeModal) and is untouched — this gate only fires on a manual
    // Done tap with no call on record today.
    // Phase 186 — payment-collection follow-ups are a money chase, not a call
    // ("call after 10 days"). The gate matches by the quote's phone (rowPhone →
    // quote.client_phone for these lead_id-NULL rows), so it would ALWAYS block
    // them. Exempt payment rows; every other row keeps the §128/§154 gate
    // byte-identical.
    const isPaymentRow = !!row.note && (row.note.startsWith('Payment collection') || row.note.startsWith('Renewal:'))  // Phase 880.4: renewal rows are quote-only too
    const clean = String(rowPhone(row) || '').replace(/\D/g, '').slice(-10)
    if (!isPaymentRow && clean.length === 10) {
      const { data: calls } = await supabase
        .from('call_logs')
        .select('client_phone')
        .eq('user_id', profile?.id)
        .gte('call_at', istTodayISO() + 'T00:00:00+05:30')
      const called = (calls || []).some(
        c => String(c.client_phone || '').replace(/\D/g, '').slice(-10) === clean
      )
      if (!called) {
        await confirmDialog({
          title: 'Call them first',
          message: `You haven't called ${rowName(row) || 'this lead'} today. Tap Call first — then you can mark this follow-up done.`,
          confirmLabel: 'OK',
        })
        return
      }
    } else if (!isPaymentRow && row.lead_id) {
      // Phase 234 — NO-PHONE HOLE (owner pick "Option A", 14 Jul). A lead with no
      // valid 10-digit phone skipped the call-gate above → Done was free. Require
      // ANY logged activity today for this lead (call / meeting / note / whatsapp /
      // site_visit) so a phone-less lead can't be closed with zero engagement. A
      // read-only check; payment + quote-chase-without-lead rows are untouched.
      const { data: acts } = await supabase
        .from('lead_activities')
        .select('id')
        .eq('created_by', profile?.id)
        .eq('lead_id', row.lead_id)
        .gte('created_at', istTodayISO() + 'T00:00:00+05:30')
        .limit(1)
      if (!acts || acts.length === 0) {
        await confirmDialog({
          title: 'Log something first',
          message: `${rowName(row) || 'This lead'} has no phone on file. Log a call, meeting or note for them today before you mark this follow-up done.`,
          confirmLabel: 'OK',
        })
        return
      }
    }
    setBusyId(row.id)
    const { error: err } = await supabase
      .from('follow_ups')
      .update({ is_done: true, done_at: new Date().toISOString() })
      .eq('id', row.id)
    setBusyId(null)
    if (err) { setError(err.message); return }
    // Phase 130 — kill the armed alarm for the closed row (fire-and-forget,
    // native-only no-op on web; stale cancel is benign).
    cancelFollowUpAlarm(row.id).catch(() => {})
    // Optimistic remove from local state — the realtime sync will
    // catch up but the rep shouldn't have to wait for it.
    setRows(prev => prev.filter(r => r.id !== row.id))
  }

  // Phase 33D.6 — Snooze pushes the FU date by 1 day. Stops the
  // queue from accumulating overdue items when rep has a rough day.
  async function snooze(row) {
    setBusyId(row.id)
    // Phase 132 — owner: snooze on an OVERDUE item did nothing visible.
    // Old math added 1 day to the FU's OWN date, so a yesterday-due row
    // became today-due → still on the plate. Now snooze = next workday
    // from MAX(today, its date): an overdue/today row always lands on
    // tomorrow (leaves today); a future row still pushes +1 from itself.
    // Local-date parts (not toISOString, which would shift the day back
    // ~5.5h on an IST device).
    const todayIso = istTodayISO()
    const base = (row.follow_up_date && row.follow_up_date > todayIso)
      ? row.follow_up_date
      : todayIso
    const d = new Date(base + 'T00:00:00')
    d.setDate(d.getDate() + 1)
    if (d.getDay() === 0) d.setDate(d.getDate() + 1)  // Sun → Mon
    const newDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const { error: err } = await supabase
      .from('follow_ups')
      .update({ follow_up_date: newDate })
      .eq('id', row.id)
    setBusyId(null)
    if (err) { setError(err.message); return }
    // Phase 130 — move the alarm WITH the date: cancel the old one and
    // arm the new day (same time). Fire-and-forget, native-only.
    cancelFollowUpAlarm(row.id)
      .then(() => scheduleFollowUpAlarm({ ...row, follow_up_date: newDate }))
      .catch(() => {})
    setRows(prev => prev.map(r => r.id === row.id ? { ...r, follow_up_date: newDate } : r))
  }

  // Phase 186 — reschedule a payment follow-up by N days WITHOUT a call
  // ("call after 10 days", owner directive). No call-gate (a payment chase
  // isn't a call). Mirrors snooze's IST-safe date math + alarm move; only
  // writes follow_up_date. Used by the +10d button on payment rows.
  async function pushDays(row, n) {
    setBusyId(row.id)
    const todayIso = istTodayISO()
    const base = (row.follow_up_date && row.follow_up_date > todayIso)
      ? row.follow_up_date
      : todayIso
    const d = new Date(base + 'T00:00:00')
    d.setDate(d.getDate() + n)
    if (d.getDay() === 0) d.setDate(d.getDate() + 1)  // Sun → Mon
    const newDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const { error: err } = await supabase
      .from('follow_ups')
      .update({ follow_up_date: newDate })
      .eq('id', row.id)
    setBusyId(null)
    if (err) { setError(err.message); return }
    cancelFollowUpAlarm(row.id)
      .then(() => scheduleFollowUpAlarm({ ...row, follow_up_date: newDate }))
      .catch(() => {})
    setRows(prev => prev.map(r => r.id === row.id ? { ...r, follow_up_date: newDate } : r))
  }

  // Phase 33D.4 — both quote-linked AND lead-linked follow-ups can
  // appear here. Resolve phone + name from whichever join is present.
  function rowPhone(row) {
    return row.lead_id ? row.lead?.phone : row.quote?.client_phone
  }
  function rowName(row) {
    return row.lead_id ? row.lead?.name : row.quote?.client_name
  }

  // Phase 35Z (14 May 2026) — auto-log a lead_activities row when the
  // rep taps Call or WhatsApp from a follow-up. Before this, owner saw
  // his reps tap Call → make the call → forget to log it → daily
  // counter stayed at 0 calls. Now the tap itself counts; rep can
  // refine the activity later via the lead detail page if needed.
  // Fire-and-forget insert — don't block the tel:/wa.me navigation.
  async function logFollowUpActivity(row, kind) {
    const leadId = row.lead_id || row.lead?.id
    if (!leadId) return
    const userId = (await supabase.auth.getUser()).data?.user?.id
    if (!userId) return
    supabase.from('lead_activities').insert([{
      lead_id:       leadId,
      activity_type: kind === 'whatsapp' ? 'whatsapp' : 'call',
      outcome:       'neutral',
      notes:         `${kind === 'whatsapp' ? 'WhatsApp' : 'Call'} from follow-ups · ${rowName(row) || ''}`.trim(),
      created_by:    userId,
    }]).then(() => {}, () => {})
  }

  function openWhatsApp(row) {
    const phone = rowPhone(row)
    if (!phone) {
      setError(`${rowName(row) || 'Contact'} has no phone on file.`)
      return
    }
    logFollowUpActivity(row, 'whatsapp')
    const clean = String(phone).replace(/\D/g, '')
    const e164  = clean.length === 10 ? `91${clean}` : clean
    const greet = row.note ? `Hi ${rowName(row) || ''}, following up on: ${row.note}` : `Hi ${rowName(row) || ''}`
    const url   = `https://wa.me/${e164}?text=${encodeURIComponent(greet)}`
    openExternalUrl(url)
  }

  // Phase 34Z.63 — Call now fires the same chain as WorkV2 +
  // LeadDetailV2: tel: on the user gesture, lead_activities insert
  // deferred one tick, PostCallOutcomeModal opens 1.5s later. Owner
  // reported: "I tap Call, output of that call window not coming."
  function openCall(row) {
    const phone = rowPhone(row)
    if (!phone) {
      setError(`${rowName(row) || 'Contact'} has no phone on file.`)
      return
    }
    const leadObj = row.lead || (row.quote
      ? {
          id:      row.lead_id || row.quote.id,
          name:    row.quote.client_name,
          company: row.quote.client_company,
          phone:   row.quote.client_phone || phone,
          stage:   null,
        }
      : null)
    const leadId = row.lead_id || row.lead?.id
    // Govt + lead-less rows fall back to the legacy tel: + cheap log.
    if (!leadId) {
      logFollowUpActivity(row, 'call')
      // Phase 35.0 pass 6 — call-tap audit (lead-less path).
      logCallAudit(supabase, { userId: profile?.id, leadId: null, phone })
      dialPhone(phone)
      return
    }
    setCallLead(leadObj || { id: leadId, phone, name: rowName(row) })
    // Fire dialer on the gesture, queue activity insert + modal.
    dialPhone(phone)
    // Phase 35.0 pass 6 — call-tap audit (modal-chain path).
    logCallAudit(supabase, { userId: profile?.id, leadId, phone })
    // Phase 34Z.69 — fix #5: hardened error path. The earlier
    // setTimeout body had no .catch so a network blip / RLS deny
    // left pendingActivityId null forever → modal never opened.
    // Now: explicit error toast AND fallback open of the modal in
    // manual-insert mode so the rep can still log the outcome.
    setTimeout(async () => {
      try {
        const { data: actRow, error: insErr } = await supabase
          .from('lead_activities')
          .insert([{
            lead_id:       leadId,
            activity_type: 'call',
            outcome:       null,
            notes:         `Call (follow-up) → ${rowName(row) || ''} · ${phone}`,
            created_by:    profile?.id,
          }])
          .select('id')
          .single()
        if (insErr) throw insErr
        setPendingActivityId(actRow?.id || null)
      } catch (err) {
        // Don't block the outcome modal — open it with no
        // pendingActivityId so it does a fresh insert on save.
        setPendingActivityId(null)
        // Phase 95.0 (27 May 2026) — silent on PG duplicate-key
        // (23505) from Phase 68.2's uniq_lead_activities_dedupe_min
        // constraint. The constraint is correct (rep tapped Call
        // twice within 60s on same lead = real dupe), but the red
        // banner reading "Call logged in fallback mode: duplicate
        // key value violates unique constraint…" terrified users
        // into thinking the whole app was broken. The FIRST tap DID
        // log + modal still opens for outcome capture. Suppress the
        // duplicate-key error specifically. Show banner only for
        // other unexpected errors (RLS, network, schema drift).
        const isDupKey =
          err?.code === '23505'
          || /duplicate key/i.test(err?.message || '')
        if (!isDupKey) {
          setError('Call logged in fallback mode: ' + (err?.message || err))
        }
      } finally {
        // Always open the modal so the rep can capture the outcome.
        setTimeout(() => setPostCallOpen(true), 1500)
      }
    }, 0)
  }

  // Phase 31S — Nurture row handlers. Lead has phone directly on the
  // row (no nested quote join), so the contact actions read lead.phone
  // / lead.name. Reactivate flips the stage back to Working, clears
  // revisit_date, and inserts a status_change activity for the timeline.
  // Phase 35Z — same auto-log for the nurture-row contact actions.
  async function logNurtureActivity(lead, kind) {
    if (!lead?.id) return
    const userId = (await supabase.auth.getUser()).data?.user?.id
    if (!userId) return
    supabase.from('lead_activities').insert([{
      lead_id:       lead.id,
      activity_type: kind === 'whatsapp' ? 'whatsapp' : 'call',
      outcome:       'neutral',
      notes:         `${kind === 'whatsapp' ? 'WhatsApp' : 'Call'} from nurture revisits · ${lead.name || ''}`.trim(),
      created_by:    userId,
    }]).then(() => {}, () => {})
  }

  function nurtureCall(lead) {
    if (!lead.phone) {
      setError(`${lead.name || 'Lead'} has no phone on file.`)
      return
    }
    logNurtureActivity(lead, 'call')
    // Phase 35.0 pass 6 — call-tap audit for nurture-row Call.
    logCallAudit(supabase, { userId: profile?.id, leadId: lead.id, phone: lead.phone })
    dialPhone(lead.phone)
  }
  function nurtureWhatsApp(lead) {
    if (!lead.phone) {
      setError(`${lead.name || 'Lead'} has no phone on file.`)
      return
    }
    logNurtureActivity(lead, 'whatsapp')
    const clean = String(lead.phone).replace(/\D/g, '')
    const e164  = clean.length === 10 ? `91${clean}` : clean
    const greet = `Hi ${lead.name || ''}, just checking back in as we discussed.`
    const url   = `https://wa.me/${e164}?text=${encodeURIComponent(greet)}`
    openExternalUrl(url)
  }
  async function reactivate(lead) {
    setBusyId(lead.id)
    const { error: err } = await supabase
      .from('leads')
      .update({ stage: 'Working', revisit_date: null })
      .eq('id', lead.id)
    if (!err) {
      // Status_change row for the timeline so the rep sees when this
      // happened and what stage flip drove it.
      await supabase.from('lead_activities').insert([{
        lead_id:       lead.id,
        activity_type: 'status_change',
        notes:         'Stage → Follow-up (reactivated from Nurture)',
        created_by:    profile.id,
      }])
    }
    setBusyId(null)
    if (err) { setError(err.message); return }
    setNurtureRows(prev => prev.filter(r => r.id !== lead.id))
  }

  if (loading) {
    return (
      <div className="lead-root">
        <div className="lead-card lead-card-pad" style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>
          <Loader2 size={20} style={{ animation: 'spin 1s linear infinite' }} />
          <div style={{ marginTop: 8 }}>Loading follow-ups…</div>
        </div>
      </div>
    )
  }

  const total = buckets.overdue.length + buckets.today.length + buckets.tomorrow.length + buckets.week.length
  // Phase 31S — Nurture totals included in the "anything to do?" check
  // so the empty state only shows when BOTH lists are clean.
  const nurtureTotal = nurtureBuckets.overdue.length + nurtureBuckets.today.length + nurtureBuckets.tomorrow.length + nurtureBuckets.week.length
  const grandTotal = total + nurtureTotal

  return (
    <div className="lead-root" style={{ paddingBottom: 24 }}>
      {/* Phase 247 — team viewer (can_view_team_dashboard) toggle: default is
          her own actionable list; "Team (all)" flips to the WHOLE team's open
          follow-ups, READ-ONLY. Hidden for admin + during a ?rep drill. */}
      {canViewTeam && !isPrivileged && !repParam && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'inline-flex', background: 'var(--v2-bg-2, #1a2742)', border: '1px solid var(--v2-line, #1f2b47)', borderRadius: 999, padding: 3 }}>
            {[{ v: false, t: 'My follow-ups' }, { v: true, t: 'Team (all)' }].map((o) => (
              <button key={o.t} type="button" onClick={() => setTeamView(o.v)}
                style={{
                  border: 0, cursor: 'pointer', borderRadius: 999, padding: '6px 14px', fontSize: 13, fontWeight: 600,
                  background: teamView === o.v ? 'var(--v2-yellow, #FFE600)' : 'transparent',
                  color: teamView === o.v ? 'var(--accent-fg, #0b1220)' : 'var(--v2-ink-1, #a9b3c7)',
                }}>
                {o.t}
              </button>
            ))}
          </div>
          {teamViewing && <span style={{ fontSize: 12, color: 'var(--v2-ink-2, #6a7590)' }}>Read-only &middot; whole team&rsquo;s open follow-ups</span>}
        </div>
      )}
      {/* Phase 34Z.63 — active filter banner. Shown only when
          ?filter=meetings (or future filter values). Tap "Show all"
          to drop the filter and see the full queue. */}
      {['meetings', 'quote_chase', 'payment'].includes(filterParam) && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 10,
          padding: '10px 14px', marginBottom: 12,
          background: 'var(--blue-soft, rgba(59,130,246,0.12))',
          border: '1px solid var(--blue, #3B82F6)',
          borderRadius: 10, fontSize: 12, color: 'var(--text)',
        }}>
          <span>
            Showing only{' '}
            {filterParam === 'meetings'    ? 'meetings'
             : filterParam === 'quote_chase' ? 'quote-sent follow-ups'
             :                                 'payment follow-ups (won quotes outstanding)'}.
          </span>
          <button
            type="button"
            onClick={() => { searchParams.delete('filter'); setSearchParams(searchParams) }}
            style={{
              marginLeft: 'auto',
              background: 'transparent', border: 0,
              color: 'var(--blue, #3B82F6)', cursor: 'pointer',
              fontSize: 12, textDecoration: 'underline',
            }}
          >
            Show all follow-ups
          </button>
        </div>
      )}

      {/* Phase 34Z.4 — V2Hero strip for cross-page consistency
          (same teal hero as /work, /leads, /quotes). Value = total
          due today + overdue; chip = overdue count to keep the
          rep honest about the red queue. */}
      {/* Phase 35.1 — design-rule rollout: ring shows %-on-track
          (non-overdue / total). footerStats surfaces overdue + due
          today as colored bullet stats, matching /work hero. */}
      {(() => {
        const overdueCount = buckets.overdue.length + nurtureBuckets.overdue.length
        const pct = grandTotal === 0 ? 100 : Math.round(((grandTotal - overdueCount) / grandTotal) * 100)
        return (
          <V2Hero
            eyebrow="Total"
            value={String(total + nurtureTotal)}
            label={
              grandTotal === 0
                ? 'Nothing on your plate today.'
                : `${total} follow-up${total === 1 ? '' : 's'}${nurtureTotal > 0 ? ` · ${nurtureTotal} nurture revisit${nurtureTotal === 1 ? '' : 's'}` : ''}`
            }
            percent={grandTotal > 0 ? pct : undefined}
            footerStats={grandTotal > 0 ? [
              { label: 'overdue',   value: overdueCount,                tint: '#FF6F61' },
              { label: 'upcoming',  value: total - overdueCount,        tint: 'var(--accent, #FFE600)' },
            ] : undefined}
            accent={grandTotal > 0 && overdueCount === 0}
          />
        )
      })()}

      {/* Phase 33D — empty-state CTA. Never a dead page; always show
          the next action. When no follow-ups, suggest logging a meeting. */}
      {grandTotal === 0 && !error && (
        <div className="lead-card lead-card-pad" style={{ textAlign: 'center', padding: 32, marginBottom: 14 }}>
          <div style={{ fontSize: 14, color: 'var(--text)', marginBottom: 10 }}>
            All caught up. Time to find a new lead.
          </div>
          <button
            className="lead-btn lead-btn-primary"
            onClick={() => navigate('/work')}
          >
            Go to Today
          </button>
        </div>
      )}

      {error && (
        <div
          style={{
            background: 'var(--danger-soft)', border: '1px solid var(--danger)',
            color: 'var(--danger)', borderRadius: 10, padding: '10px 14px',
            marginBottom: 12, fontSize: 13,
          }}
        >
          {error}
        </div>
      )}

      {grandTotal === 0 && (
        <div className="lead-card lead-card-pad" style={{ textAlign: 'center', padding: 32 }}>
          <Inbox size={28} strokeWidth={1.6} style={{ color: 'var(--text-muted)', marginBottom: 8 }} />
          <div style={{ fontWeight: 600, marginBottom: 4 }}>No follow-ups due</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', maxWidth: 280, margin: '0 auto' }}>
            Either you're caught up or no one's expecting a call this week.
            Send a quote — a follow-up will be auto-scheduled three days later.
          </div>
        </div>
      )}

      {/* Phase 324 — Hot-lead routing: AI-flagged buying-intent leads, pinned
          to the very top. Section hides itself when there are none (rows=[]). */}
      <Section
        title="Hot"
        rows={buckets.hot}
        tone="danger"
        icon={<Flame size={14} strokeWidth={2} />}
        defaultOpen={true}
        onCall={openCall} onWhatsApp={openWhatsApp} onDone={markDone} onSnooze={snooze} onPushDays={pushDays} busyId={busyId}
        navigate={navigate}
        readOnly={viewReadOnly}
      />
      <Section
        title="Overdue"
        rows={buckets.overdue}
        tone="danger"
        icon={<AlertTriangle size={14} strokeWidth={2} />}
        defaultOpen={true}
        onCall={openCall} onWhatsApp={openWhatsApp} onDone={markDone} onSnooze={snooze} onPushDays={pushDays} busyId={busyId}
        navigate={navigate}
        readOnly={viewReadOnly}
      />
      <Section
        title="Due today"
        rows={buckets.today}
        tone="warning"
        icon={<Clock size={14} strokeWidth={2} />}
        defaultOpen={true}
        onCall={openCall} onWhatsApp={openWhatsApp} onDone={markDone} onSnooze={snooze} onPushDays={pushDays} busyId={busyId}
        navigate={navigate}
        readOnly={viewReadOnly}
      />
      <Section
        title="Tomorrow"
        rows={buckets.tomorrow}
        tone="neutral"
        defaultOpen={false}
        onCall={openCall} onWhatsApp={openWhatsApp} onDone={markDone} onSnooze={snooze} onPushDays={pushDays} busyId={busyId}
        navigate={navigate}
        readOnly={viewReadOnly}
      />
      <Section
        title="This week"
        rows={buckets.week}
        tone="neutral"
        defaultOpen={false}
        onCall={openCall} onWhatsApp={openWhatsApp} onDone={markDone} onSnooze={snooze} onPushDays={pushDays} busyId={busyId}
        navigate={navigate}
        readOnly={viewReadOnly}
      />

      {/* Phase 31S — Nurture revisit sections. Distinct from follow-ups
          (Nurture = lead in parked stage, no scheduled note; revisit_date
          is set by the rep when moving to Nurture). Visually grouped
          UNDER the follow-up sections so reps see "what was scheduled"
          first, then "what's parked but ready to revisit." */}
      {nurtureTotal > 0 && (
        <div style={{
          marginTop: 24, marginBottom: 8, paddingTop: 16,
          borderTop: '1px dashed var(--border)',
          fontSize: 12, fontWeight: 700, letterSpacing: '.16em',
          textTransform: 'uppercase', color: 'var(--text-muted)',
        }}>
          Nurture · Ready to revisit
        </div>
      )}

      <NurtureSection
        title="Overdue revisit"
        rows={nurtureBuckets.overdue}
        tone="danger"
        icon={<AlertTriangle size={14} strokeWidth={2} />}
        onCall={nurtureCall} onWhatsApp={nurtureWhatsApp} onReactivate={reactivate}
        busyId={busyId} navigate={navigate}
        readOnly={viewReadOnly}
      />
      <NurtureSection
        title="Revisit today"
        rows={nurtureBuckets.today}
        tone="warning"
        icon={<Clock size={14} strokeWidth={2} />}
        onCall={nurtureCall} onWhatsApp={nurtureWhatsApp} onReactivate={reactivate}
        busyId={busyId} navigate={navigate}
        readOnly={viewReadOnly}
      />
      <NurtureSection
        title="Revisit tomorrow"
        rows={nurtureBuckets.tomorrow}
        tone="neutral"
        onCall={nurtureCall} onWhatsApp={nurtureWhatsApp} onReactivate={reactivate}
        busyId={busyId} navigate={navigate}
        readOnly={viewReadOnly}
      />
      <NurtureSection
        title="Revisit this week"
        rows={nurtureBuckets.week}
        tone="neutral"
        onCall={nurtureCall} onWhatsApp={nurtureWhatsApp} onReactivate={reactivate}
        busyId={busyId} navigate={navigate}
        readOnly={viewReadOnly}
      />

      {/* Phase 34Z.63 — outcome capture + WhatsApp prompt chain, same
          flow as WorkV2 + LeadDetailV2. Tap Call → tel: → activity
          row inserted → modal opens → save → WA prompt fires unless
          rep picked "Log a meeting now". */}
      <PostCallOutcomeModal
        open={postCallOpen}
        lead={callLead}
        pendingActivityId={pendingActivityId}
        onClose={() => {
          // Phase 34Z.69 — fix #6: clear callLead too so the next
          // open never renders stale data.
          setPostCallOpen(false)
          setPendingActivityId(null)
          setCallLead(null)
        }}
        onSaved={async ({ nextAction }) => {
          setPostCallOpen(false)
          setPendingActivityId(null)
          const lockedLead = callLead  // capture before clearing
          try { await load() } catch (err) {
            toastError(err, 'Saved, but list refresh failed.')
          }
          if (nextAction === 'meeting') {
            if (lockedLead?.id) navigate(`/leads/${lockedLead.id}`)
            setCallLead(null)
            return
          }
          if (lockedLead?.id) {
            const { data } = await supabase
              .from('leads').select('stage').eq('id', lockedLead.id).maybeSingle()
            setTimeout(() => {
              // Phase 126.4 — carry the lead INTO waPrompt so the popup is
              // self-contained. callLead is cleared just below (line ~662);
              // the popup must NOT depend on it.
              setWaPrompt({ stage: data?.stage || lockedLead.stage || 'post_call', lead: lockedLead })
            }, 200)
          }
          setCallLead(null)
        }}
        onLogMeeting={() => {
          setPostCallOpen(false)
          setPendingActivityId(null)
          const lockedLead = callLead
          setCallLead(null)
          if (lockedLead?.id) navigate(`/leads/${lockedLead.id}`)
        }}
      />

      <WhatsAppPromptModal
        open={!!waPrompt}
        stage={waPrompt?.stage}
        lead={waPrompt?.lead}
        profile={profile}
        onClose={() => setWaPrompt(null)}
      />
    </div>
  )
}

function Section({ title, rows, tone, icon, onCall, onWhatsApp, onDone, onSnooze, onPushDays, busyId, navigate, defaultOpen, readOnly }) {
  if (rows.length === 0) return null
  const toneColor =
    tone === 'danger'  ? 'var(--danger)'  :
    tone === 'warning' ? 'var(--warning)' :
                         'var(--text-muted)'
  // Phase 35Z (14 May 2026) — owner wanted sections to look "different"
  // from a flat heading list. Converted each section into a native
  // <details> accordion: tap the header to collapse / expand. Default
  // open for Overdue + Due today (high priority); collapsed for
  // Tomorrow + This week so the rep's screen isn't a wall of rows.
  return (
    <details
      open={defaultOpen}
      style={{
        marginBottom: 12,
        background: 'var(--surface)',
        border: `1px solid ${tone === 'danger' ? 'var(--danger)' : 'var(--border)'}`,
        borderLeft: `3px solid ${toneColor}`,
        borderRadius: 12,
        overflow: 'hidden',
      }}
    >
      <summary style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '12px 14px',
        cursor: 'pointer',
        userSelect: 'none',
        listStyle: 'none',
        fontSize: 12,
        fontWeight: 700,
        letterSpacing: '.1em',
        textTransform: 'uppercase',
        color: toneColor,
      }}>
        {icon}
        <span style={{ flex: 1 }}>{title}</span>
        <span style={{
          fontSize: 12, color: 'var(--text)',
          background: 'var(--surface-2)', padding: '2px 9px', borderRadius: 999,
          fontWeight: 700, letterSpacing: 0, textTransform: 'none',
        }}>
          {rows.length}
        </span>
        <span style={{ fontSize: 14, color: 'var(--text-muted)', marginLeft: 4 }}>▾</span>
      </summary>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '0 10px 12px' }}>
        {rows.map(r => (
          <Row
            key={r.id} row={r}
            onCall={onCall} onWhatsApp={onWhatsApp} onDone={onDone} onSnooze={onSnooze} onPushDays={onPushDays}
            busy={busyId === r.id}
            navigate={navigate}
            readOnly={readOnly}
          />
        ))}
      </div>
      <style>{`details[open] > summary > span:last-child { transform: rotate(180deg); display: inline-block; }`}</style>
    </details>
  )
}

function Row({ row, onCall, onWhatsApp, onDone, onSnooze, onPushDays, busy, navigate, readOnly }) {
  // Phase 33D.4 — follow-up rows can be quote-linked OR lead-linked.
  // Resolve client display + tap target from whichever join is present.
  const isLeadFu = !!row.lead_id
  const client = isLeadFu
    ? (row.lead?.name || 'Unknown lead')
    : (row.quote?.client_name || 'Unknown client')
  const company = isLeadFu ? row.lead?.company : row.quote?.client_company
  const time = row.follow_up_time ? row.follow_up_time.slice(0, 5) : null
  const dateLabel = formatDate(row.follow_up_date)
  const tapTo = isLeadFu
    ? (row.lead_id ? `/leads/${row.lead_id}` : null)
    : (row.quote_id ? `/quotes/${row.quote_id}` : null)

  return (
    <div
      className="lead-card"
      style={{
        padding: 12, display: 'flex', flexDirection: 'column', gap: 8,
      }}
    >
      <div
        onClick={() => tapTo && navigate(tapTo)}
        style={{ cursor: tapTo ? 'pointer' : 'default' }}
      >
        <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text)' }}>
          {client}
          {company && (
            <span style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: 13 }}> · {company}</span>
          )}
          {row.auto_generated && (
            <span style={{
              marginLeft: 8, fontSize: 12, fontWeight: 600,
              color: 'var(--accent-fg)', background: 'var(--accent)',
              padding: '2px 6px', borderRadius: 6,
            }}>
              AUTO
            </span>
          )}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
          {dateLabel}{time ? ` · ${time}` : ''}
          {/* Phase 33D.6 — show sequence + cadence type */}
          {row.sequence && row.cadence_type && (
            <span style={{ marginLeft: 8 }}>
              · {row.cadence_type === 'lead_intro' ? `Follow-up ${row.sequence} of 9`
                : row.cadence_type === 'quote_chase' ? `Quote chase ${row.sequence} of 8`
                : row.cadence_type === 'nurture' ? 'Nurture check-in'
                : row.cadence_type === 'lost_nurture' ? 'Lost · 30-day touch'
                : /* Phase 34Z.9 — fallback for unknown cadence types
                     so the chip still renders something sensible
                     instead of an empty " · " strand */
                  `${row.cadence_type} ${row.sequence}`}
            </span>
          )}
        </div>
        {row.action_hint && (
          <div style={{ fontSize: 12, color: 'var(--accent)', marginTop: 4, fontWeight: 500 }}>
            → {row.action_hint}
          </div>
        )}
        {row.note && !row.note.startsWith('Auto') && !row.note.startsWith('Payment collection') && (
          <div style={{ fontSize: 13, color: 'var(--text)', marginTop: 6, lineHeight: 1.4 }}>
            {row.note}
          </div>
        )}
        {/* Phase 33I (B3 fix) — payment-collection FU notes show LIVE
            outstanding, not the snapshot the trigger wrote at Won time.
            Recompute from total_amount + approved payments at render. */}
        {row.note?.startsWith('Payment collection') && row.quote && (() => {
          const total = Number(row.quote.total_amount) || 0
          const paid = (row.quote.payments || [])
            .filter(p => p.approval_status === 'approved')
            .reduce((s, p) => s + (Number(p.amount_received) || 0), 0)
          const outstanding = Math.max(0, total - paid)
          const cleared = outstanding === 0 && paid > 0
          // Pull the sequence hint (1st / 2nd reminder / final) from
          // the snapshotted note text so reps know which chase this is.
          const seq = row.note.includes('2nd reminder') ? '2nd reminder'
                    : row.note.includes('final reminder') ? 'Final reminder'
                    : '1st reminder'
          const fmt = n => '₹' + new Intl.NumberFormat('en-IN').format(Math.round(n))
          return (
            <div style={{
              fontSize: 13, marginTop: 6, lineHeight: 1.4,
              color: cleared ? 'var(--success, #10B981)' : 'var(--text)',
              padding: '8px 10px', borderRadius: 8,
              background: cleared ? 'rgba(16,185,129,.08)' : 'rgba(245,158,11,.08)',
              border: `1px solid ${cleared ? 'var(--success, #10B981)' : 'var(--warning, #F59E0B)'}`,
            }}>
              <div style={{ fontWeight: 600 }}>
                Payment collection · {seq}
              </div>
              <div style={{ fontSize: 12, marginTop: 3 }}>
                {cleared
                  ? `Fully paid — mark this follow-up done.`
                  : paid > 0
                    ? `Outstanding ${fmt(outstanding)} of ${fmt(total)} · ${fmt(paid)} received`
                    : `Outstanding ${fmt(total)} (no payments recorded yet)`}
              </div>
            </div>
          )
        })()}
      </div>

      {!readOnly && (
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="lead-btn lead-btn-sm"
          onClick={() => onCall(row)}
          disabled={busy}
          style={{ flex: 1, minWidth: 80 }}
        >
          <Phone size={13} /> Call
        </button>
        <button
          type="button"
          className="lead-btn lead-btn-sm"
          onClick={() => onWhatsApp(row)}
          disabled={busy}
          style={{ flex: 1, minWidth: 80 }}
        >
          <MessageCircle size={13} /> WhatsApp
        </button>
        <button
          type="button"
          className="lead-btn lead-btn-sm"
          onClick={() => onSnooze && onSnooze(row)}
          disabled={busy || !onSnooze}
          style={{ flex: 1, minWidth: 80, color: 'var(--text-muted)' }}
          title="Push to tomorrow"
        >
          <Clock size={13} /> Snooze
        </button>
        {row.note?.startsWith('Payment collection') && onPushDays && (
          <button
            type="button"
            className="lead-btn lead-btn-sm"
            onClick={() => onPushDays(row, 10)}
            disabled={busy}
            style={{ flex: 1, minWidth: 80, color: 'var(--text-muted)' }}
            title="Reschedule 10 days"
          >
            <Clock size={13} /> +10d
          </button>
        )}
        <button
          type="button"
          className="lead-btn lead-btn-sm lead-btn-primary"
          onClick={() => onDone(row)}
          disabled={busy}
          style={{ flex: 1, minWidth: 80 }}
        >
          {busy
            ? <><Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> Saving</>
            : <><CheckCircle2 size={13} /> Done</>}
        </button>
      </div>
      )}
    </div>
  )
}

/* ─────────────────────────────────────────────────────────────────
   Phase 31S — Nurture revisit section + row.
   Distinct from <Section> / <Row> because the data shape is
   different: lead row has phone/name directly, no nested quote join,
   and the action set is different (Reactivate moves stage, not
   "Mark done"). Visual style mirrors the follow-up rows so the page
   reads as one continuous list, just with a header divider.
   ───────────────────────────────────────────────────────────────── */
function NurtureSection({ title, rows, tone, icon, onCall, onWhatsApp, onReactivate, busyId, navigate, readOnly }) {
  if (rows.length === 0) return null
  const toneColor =
    tone === 'danger'  ? 'var(--danger)'  :
    tone === 'warning' ? 'var(--warning)' :
                         'var(--text-muted)'
  return (
    <section style={{ marginBottom: 16 }}>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 6,
        fontSize: 12, fontWeight: 700, letterSpacing: '.1em',
        textTransform: 'uppercase', color: toneColor,
        marginBottom: 8, padding: '0 4px',
      }}>
        {icon}
        <span>{title}</span>
        <span style={{
          fontSize: 12, color: 'var(--text-muted)',
          background: 'var(--surface-2)', padding: '1px 7px', borderRadius: 999,
        }}>
          {rows.length}
        </span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {rows.map(l => (
          <NurtureRow
            key={l.id} lead={l}
            onCall={onCall} onWhatsApp={onWhatsApp} onReactivate={onReactivate}
            busy={busyId === l.id}
            navigate={navigate}
            readOnly={readOnly}
          />
        ))}
      </div>
    </section>
  )
}

function NurtureRow({ lead, onCall, onWhatsApp, onReactivate, busy, navigate, readOnly }) {
  const dateLabel = formatDate(lead.revisit_date)
  return (
    <div
      className="lead-card"
      style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}
    >
      <div
        onClick={() => navigate(`/leads/${lead.id}`)}
        style={{ cursor: 'pointer' }}
      >
        <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text)' }}>
          {lead.name || 'Unknown lead'}
          {lead.company && (
            <span style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: 13 }}> · {lead.company}</span>
          )}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
          Nurture · revisit {dateLabel}
        </div>
      </div>

      {!readOnly && (
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="lead-btn lead-btn-sm"
          onClick={() => onCall(lead)}
          disabled={busy}
          style={{ flex: 1, minWidth: 80 }}
        >
          <Phone size={13} /> Call
        </button>
        <button
          type="button"
          className="lead-btn lead-btn-sm"
          onClick={() => onWhatsApp(lead)}
          disabled={busy}
          style={{ flex: 1, minWidth: 80 }}
        >
          <MessageCircle size={13} /> WhatsApp
        </button>
        <button
          type="button"
          className="lead-btn lead-btn-sm lead-btn-primary"
          onClick={() => onReactivate(lead)}
          disabled={busy}
          style={{ flex: 1, minWidth: 100 }}
          title="Move back to Follow-up stage"
        >
          {busy
            ? <><Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> Saving</>
            : <><RefreshCw size={13} /> Reactivate</>}
        </button>
      </div>
      )}
    </div>
  )
}

function formatDate(iso) {
  if (!iso) return ''
  const today = TODAY_ISO()
  if (iso === today)            return 'Today'
  if (iso === ADD_DAYS(today, 1)) return 'Tomorrow'
  if (iso === ADD_DAYS(today, -1)) return 'Yesterday'
  // For other dates show a short readable form (e.g. "Mon 12 May").
  const d = new Date(iso)
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
}
