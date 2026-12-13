// src/pages/v2/TcTodayV2.jsx
//
// New telecaller Today page, built to match _design_reference/telecaller_minimal.html
// (TELECALLER_REDESIGN_PLAN.md step 1). Lives at its own address (/tc/today) beside
// the current /telecaller page, which is NOT changed. Additive only (CLAUDE.md §45):
// - Same reads as TelecallerV2 (a subset), no new table, no trigger, no SQL.
// - The call chain lives in hooks/useTcCallChain (a COPY of TelecallerV2.quickLogCall,
//   frozen §28 chain: tel: -> audit -> activity row -> 1.5s -> PostCallOutcomeModal).
//   Keep it identical to TelecallerV2 until the switch (step 8).
// - "Skip for now" is view-only (kept on this phone for today), it writes nothing.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Phone, MessageSquare, ChevronRight, CheckCircle2, AlertTriangle, Clock } from 'lucide-react'
import NoLeadFollowUps from '../../components/tc/NoLeadFollowUps'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { formatRelative } from '../../utils/formatters'
import DaySummaryCard from '../../components/work/DaySummaryCard'
import MorningGreetGate from '../../components/work/MorningGreetGate'
import EveningWrapBanner from '../../components/work/EveningWrapBanner'
import usePendingOutcomes from '../../hooks/usePendingOutcomes'
import { readPendingCall } from '../../utils/pendingCall'
import useTcCallChain from '../../hooks/useTcCallChain'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { pushToast } from '../../components/v2/Toast'
import { istTodayISO, istTodayPlusDays } from '../../utils/istDate'
import { REST_NOTE_PREFIX } from '../../utils/tcTries'
import TcBar from '../../components/tc/TcBar'
import { fetchLeadChances, BAND_COLOR } from '../../utils/leadChances'
import ProposedIncentiveCard from '../../components/incentives/ProposedIncentiveCard'
import { greetingFor } from '../../components/v2/V2AppShell'
import '../../styles/tc-new.css'

const QUEUE_EXCLUDED = '("Won","Lost","QuoteSent","Negotiating","MeetingScheduled")'
// Owner 10 Dec 2026 (design _design_reference/tc_new_lead_card.html, red card picked):
// call-back due now -> new lead under 30 min (urgent red card) -> other call-backs -> older new -> interested -> try again.
const GROUP_ORDER = ['cbnow', 'fresh', 'cb', 'new', 'int', 'old']
const FRESH_MS = 30 * 60000        // a never-called new lead is urgent for its first 30 min
const FRESH_GOAL_MS = 5 * 60000    // "call within 5 min"
const DUE_SOON_MS = 15 * 60000     // a promised call-back within 15 min counts as due now

// "15:30:00" -> "3:30 PM"
function time12(t) {
  if (!t) return ''
  const [h, m] = String(t).split(':').map(Number)
  if (Number.isNaN(h)) return ''
  return `${h % 12 || 12}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
// 'Yesterday ' / '9 Dec ' before the time when the call was not today (India date)
function istDayLabel(iso) {
  const d = new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  if (d === istTodayISO()) return ''
  if (d === istTodayPlusDays(-1)) return 'Yesterday '
  return new Date(d + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) + ' '
}
function istTime12(iso) {
  try {
    return new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase()
  } catch { return '' }
}

// Calls-today number counts up when it changes after a call. The first loaded value shows
// at once (no count from 0 on page open); skipped when the phone asks for less motion.
function useCountUp(value, ready) {
  const [shown, setShown] = useState(value)
  const prev = useRef(null)
  useEffect(() => {
    if (!ready) return
    const from = prev.current; prev.current = value
    if (from === null || from === value || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setShown(value); return }
    const t0 = performance.now(); let raf
    const step = t => { const k = Math.min(1, (t - t0) / 400); setShown(Math.round(from + (value - from) * k)); if (k < 1) raf = requestAnimationFrame(step) }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [value, ready])
  return prev.current === null ? value : shown  // first loaded render: real value, no 0 flash
}

// "Call within 5 min" bar: fills smoothly to the 5-minute mark instead of jumping every 30 s.
// Start point is frozen at mount (keyed by lead), so re-renders don't restart it.
function FreshBar({ age }) {
  const [start] = useState(() => ({ w0: Math.min(100, age / FRESH_GOAL_MS * 100), rem: Math.max(0, FRESH_GOAL_MS - age) }))
  return <i className="smooth" style={{ width: `${Math.min(100, age / FRESH_GOAL_MS * 100)}%`, '--w0': `${start.w0}%`, animationDuration: `${start.rem}ms` }} />
}

// 'today', 'yesterday' or '8 Dec' (India time), for "Quote waiting since ...".
function sinceDay(iso) {
  if (!iso) return 'recently'
  const d = new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  if (d === istTodayISO()) return 'today'
  if (d === istTodayPlusDays(-1)) return 'yesterday'
  return new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

// Today's skipped leads live on this phone only (no DB write).
const skipKey = uid => `tcn-skip-${uid}-${istTodayISO()}`
const readSkips = uid => { try { return JSON.parse(localStorage.getItem(skipKey(uid)) || '[]') } catch { return [] } }

export default function TcTodayV2() {
  const navigate = useNavigate()
  const profile = useAuthStore(s => s.profile)

  const [leads, setLeads] = useState([])
  const [callbacks, setCallbacks] = useState([])
  const [callsToday, setCallsToday] = useState(0)
  const [callTarget, setCallTarget] = useState(50)
  const [rejected, setRejected] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [skips, setSkips] = useState([])
  // Clock for the queue: moves a new lead out of 'urgent' after 30 min and a call-back into 'due now'.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t) }, [])
  const [tcSession, setTcSession] = useState(null)
  const [checkingOut, setCheckingOut] = useState(false)

  const [pendingBump, setPendingBump] = useState(0)
  // Call chain shared with the other new pages (copy of TelecallerV2's frozen chain).
  const { quickLogCall, openOutcome, callModals } = useTcCallChain({
    // Reload again after 2.5s: the follow-up writes finish in the background, and a lead rested
    // on its 5th try must drop off the list (step 5).
    onSaved: () => { setPendingBump(b => b + 1); load(true); setTimeout(() => load(true), 2500) },
  })

  const { items: pendingItems, count: pendingCount } = usePendingOutcomes(profile?.id, pendingBump)

  useEffect(() => { if (profile?.id) setSkips(readSkips(profile.id)) }, [profile?.id])

  async function load(silent = false) {
    if (!silent) setLoading(true)
    const today = istTodayISO()
    const weekAgo = istTodayPlusDays(-7)
    const [leadsRes, callsRes, targetRes, cbRes, payRes, wsRes, quoteRes] = await Promise.all([
      // Same queue query as TelecallerV2 (oldest contact first, 50 rows).
      supabase.from('leads')
        .select('*')
        .eq('telecaller_id', profile.id)
        .not('stage', 'in', QUEUE_EXCLUDED)
        .order('last_contact_at', { ascending: true, nullsFirst: true })
        .limit(80),  // step 5: 80 so 50 remain after resting leads are hidden
      // Same "real call" rule as TelecallerV2 (>= 10s, not missed, tied to a lead).
      supabase.from('call_logs')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', profile.id)
        .gte('call_at', `${today}T00:00:00`)
        .gte('duration_seconds', 10)
        .or('direction.is.null,direction.neq.missed')
        .not('lead_id', 'is', null),
      supabase.from('daily_targets')
        .select('min_calls')
        .eq('user_id', profile.id)
        .is('effective_to', null)
        .maybeSingle(),
      // Every open call-back due up to today, same rows as the Follow-ups page (owner 10 Dec 2026: was 30 rows, 7 days).
      supabase.from('follow_ups')
        .select('id, follow_up_date, follow_up_time, note, lead_id, quote_id, cadence_type, created_at, leads(id, name, phone, email, company, city, segment, stage, qualified_at, source, heat, last_contact_at, do_not_call, wa_opt_out, created_at, notes)')
        .eq('assigned_to', profile.id)
        .eq('is_done', false)
        .lte('follow_up_date', today)
        .order('follow_up_date', { ascending: true })
        .order('follow_up_time', { ascending: true, nullsFirst: true })
        .limit(500),
      // Same source as the sales Home "Payment rejected" banner, last 7 days only.
      supabase.from('payments')
        .select('id, approval_status, rejection_reason, created_at, quote_id')
        .eq('received_by', profile.id)
        .eq('approval_status', 'rejected')
        .gte('created_at', `${weekAgo}T00:00:00+05:30`)
        .order('created_at', { ascending: false })
        .limit(1),
      supabase.from('work_sessions')
        .select('check_out_at')
        .eq('user_id', profile.id)
        .eq('work_date', today)
        .maybeSingle(),
      // Owner 10 Dec 2026 (design): leads waiting on a quote come back to Today, in the Interested group.
      supabase.from('leads')
        .select('*, quote:quotes!leads_quote_id_fkey(created_at)')
        .eq('telecaller_id', profile.id)
        .eq('stage', 'QuoteSent')
        .order('updated_at', { ascending: false })
        .limit(20),
    ])
    if (leadsRes.error) {
      setLoadError(leadsRes.error.message || 'Could not load your list.')
    } else {
      setLoadError(null)
      // Step 5: hide leads resting after 5 tries not answered (open rest follow-up dated after today).
      // Same for a lead parked with Maybe later: hidden until its Nurture check-in comes due.
      const quoteRows = quoteRes.data || []   // a failed read only leaves them off, as before
      let rows = [...quoteRows, ...(leadsRes.data || [])]
      if (rows.length) {
        const { data: rest } = await supabase.from('follow_ups').select('lead_id, note, cadence_type, assigned_to')
          .in('lead_id', rows.map(l => l.id)).eq('is_done', false)
          .gt('follow_up_date', today)
        const resting = new Set((rest || [])
          .filter(r => String(r.note || '').startsWith(REST_NOTE_PREFIX) || (r.cadence_type === 'nurture' && r.assigned_to === profile.id))
          .map(r => r.lead_id))
        rows = rows.filter(l => !resting.has(l.id))
      }
      const waiting = rows.filter(l => l.stage === 'QuoteSent')
      setLeads([...waiting, ...rows.filter(l => l.stage !== 'QuoteSent').slice(0, 50)])
    }
    setCallsToday(callsRes.count || 0)
    setCallTarget(Number(targetRes?.data?.min_calls) || 50)
    setCallbacks(cbRes?.data || [])
    setRejected(payRes?.data?.[0] || null)
    setTcSession(wsRes?.data || null)
    setLoading(false)
  }
  useEffect(() => { if (profile?.id) load() /* eslint-disable-next-line */ }, [profile?.id])
  useAutoRefresh(() => load(true), { enabled: !!profile?.id, pollSeconds: 20, userId: profile?.id })

  // Owner 10 Dec 2026: a new lead given to her shows the moment it is created (not on the 20 s poll).
  // INSERT only, filtered to her own rows (leads is already in the realtime publication).
  const loadRef = useRef(load); loadRef.current = load
  useEffect(() => {
    if (!profile?.id) return
    const seenNew = new Set()
    const onNew = ({ new: l }) => {
      if (!l || l.stage !== 'New' || seenNew.has(l.id)) return   // both filters can match one lead
      seenNew.add(l.id)
      loadRef.current(true)
      pushToast(`New lead: ${l.name || l.company || l.phone || 'just came in'}`, 'info')
      try { navigator.vibrate?.(200) } catch { /* not supported */ }
    }
    const ch = supabase.channel(`tc-new-leads-${profile.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'leads', filter: `telecaller_id=eq.${profile.id}` }, onNew)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'leads', filter: `assigned_to=eq.${profile.id}` }, onNew)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [profile?.id])

  // Phase 250 restore (copy of TelecallerV2): reopen the outcome box for a call
  // the app was killed during.
  const restoredRef = useRef(false)
  useEffect(() => {
    if (restoredRef.current || !profile?.id || loading) return
    restoredRef.current = true
    const p = readPendingCall(profile.id)
    if (!p) return
    ;(async () => {
      let actId = p.activityId || null
      if (!actId) {
        const { data: orphan } = await supabase
          .from('lead_activities')
          .select('id')
          .eq('lead_id', p.leadId)
          .eq('created_by', profile.id)
          .eq('activity_type', 'call')
          .is('outcome', null)
          .gte('created_at', new Date(p.at - 60_000).toISOString())
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        actId = orphan?.id || null
      }
      const fromQueue = leads.find(l => l.id === p.leadId)
      openOutcome(fromQueue || { id: p.leadId, name: p.leadName, company: p.leadCompany, phone: p.phone }, actId)
    })()
    /* eslint-disable-next-line */
  }, [profile?.id, loading])

  // Copy of TelecallerV2.doCheckOut (used by the evening DaySummaryCard).
  async function doCheckOut(source = 'manual') {
    if (checkingOut) return
    const safeSource = (source === 'manual' || source === 'auto_share' || source === 'auto_cron') ? source : 'manual'
    setCheckingOut(true)
    const today = istTodayISO()
    const { error } = await supabase.from('work_sessions')
      .update({ check_out_at: new Date().toISOString() })
      .eq('user_id', profile.id).eq('work_date', today)
    if (!error) {
      try {
        await supabase.from('work_sessions').update({ check_out_source: safeSource })
          .eq('user_id', profile.id).eq('work_date', today)
      } catch (_) { /* column may not exist yet */ }
    }
    setCheckingOut(false)
    if (error) { pushToast('Could not check out — try again.', 'danger'); return }
    if (source === 'manual') { const t = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date()).toUpperCase(); pushToast(`Checked out at ${t}. You can still share your report.`, 'success') }
    load(true)
  }

  // One list in design order: call-backs promised, new leads, interested, try again.
  const queue = useMemo(() => {
    const seen = new Set()
    const out = []
    for (const cb of callbacks) {
      const l = cb.leads
      if (!l || seen.has(l.id) || ['Won', 'Lost'].includes(l.stage)) continue
      seen.add(l.id)
      const late = cb.follow_up_date < istTodayISO()
      // never-called new lead: its call-back is the app's automatic first call, not a promise she made
      const neverCalled = l.stage === 'New' && !l.last_contact_at
      // quote follow-ups are booked by the app when a quote is sent, not promised by her either
      const quoteChk = cb.cadence_type === 'quote_chase' || /^Auto follow-up after quote/.test(cb.note || '')
      const why = neverCalled ? `New lead, not called yet · ${formatRelative(l.created_at)}`
        : quoteChk && !late ? (cb.follow_up_time ? `Quote follow-up · ${time12(cb.follow_up_time)}` : 'Quote follow-up · today')
        : late
        ? `Call-back was due ${new Date(cb.follow_up_date + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
        : (cb.follow_up_time ? `Promised ${time12(cb.follow_up_time)} call-back` : 'Call-back due today')
      // Every new lead gets an automatic 'first call (5 min)' follow-up, so a fresh never-called
      // lead arrives here, not in the leads loop below: give it the urgent card.
      const age = now - Date.parse(l.created_at)
      if (l.stage === 'New' && !l.last_contact_at && age >= 0 && age < FRESH_MS) {
        out.push({ lead: l, g: 'fresh', age, why: `New lead · ${formatRelative(l.created_at)}`, note: l.notes })
        continue
      }
      const dueAt = !late && cb.follow_up_time ? Date.parse(`${cb.follow_up_date}T${String(cb.follow_up_time).slice(0, 5)}:00+05:30`) : NaN
      // Maybe later (Nurture) check-in: own violet tag so she pitches again, not chases.
      const nurture = cb.cadence_type === 'nurture'
      const parked = nurture ? new Date(cb.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : ''
      out.push({ lead: l, g: dueAt <= now + DUE_SOON_MS ? 'cbnow' : 'cb', tag: nurture ? 'nurture' : undefined,
        why: nurture ? `Nurture check-in · parked ${parked}` : why, note: nurture || /^Auto-scheduled/.test(cb.note || '') ? undefined : cb.note })
    }
    for (const l of leads) {
      if (seen.has(l.id)) continue
      seen.add(l.id)
      if (l.stage === 'New' && !l.last_contact_at) {
        const age = now - Date.parse(l.created_at)
        const fresh = age >= 0 && age < FRESH_MS
        out.push({ lead: l, g: fresh ? 'fresh' : 'new', age, why: `New lead · ${formatRelative(l.created_at)}`, note: fresh ? l.notes : undefined })
      }
      else if (l.stage === 'QuoteSent') out.push({ lead: l, g: 'int', why: `Quote waiting since ${sinceDay(l.quote?.created_at || l.updated_at)}` })
      // Owner 10 Dec 2026: Interested = Follow-up stage (Working) and hot, same rule as the Leads page.
      else if (l.stage === 'Working' && l.heat === 'hot') out.push({ lead: l, g: 'int', why: 'Interested' })
      else out.push({ lead: l, g: 'old', why: l.last_contact_at ? `Try again · last call ${formatRelative(l.last_contact_at)}` : 'Try again' })
    }
    const rank = x => GROUP_ORDER.indexOf(x.g) + (skips.includes(x.lead.id) ? 10 : 0)
    return out
      .map((x, i) => ({ ...x, i, why: skips.includes(x.lead.id) ? 'Skipped today · call later' : x.why, g: skips.includes(x.lead.id) ? 'old' : x.g, tag: skips.includes(x.lead.id) ? undefined : x.tag, r: rank(x) }))
      .sort((a, b) => a.r - b.r || a.i - b.i)
  }, [callbacks, leads, skips, now])

  const shownCalls = useCountUp(callsToday, !loading)

  function skip(lead) {
    const next = [...skips.filter(id => id !== lead.id), lead.id]
    setSkips(next)
    try { localStorage.setItem(skipKey(profile.id), JSON.stringify(next)) } catch { /* private mode */ }
    pushToast(`${lead.name || 'Lead'} moved to the end of your list.`)
  }

  // Buying chance ring on the next-call card (Phase 812), same score as the lead page
  const [chance, setChance] = useState({})
  const nextLead = queue[0]?.lead
  const nextId = nextLead?.id
  useEffect(() => {
    if (!nextId) return
    let live = true
    fetchLeadChances([{ id: nextId, stage: nextLead.stage }]).then(c => { if (live) setChance(p => ({ ...p, ...c })) })
    return () => { live = false }
  }, [nextId, callbacks, leads]) // eslint-disable-line react-hooks/exhaustive-deps
  const nc = nextId ? chance[nextId] : null

  if (loading) {
    return (
      <div className="tcn" aria-busy="true">
        <span className="sr-only" role="status">Loading your list…</span>
        <div className="skel skel-bar" aria-hidden="true" />
        <div className="skel skel-row" aria-hidden="true" />
        <div className="focus skel-card" aria-hidden="true">
          <div className="skel skel-tag" />
          <div className="skel-head"><div className="skel skel-ini" /><div className="skel skel-name" /></div>
          <div className="skel skel-cta" />
        </div>
      </div>
    )
  }

  const next = queue[0]
  const pct = callTarget > 0 ? Math.min(100, Math.round((callsToday / callTarget) * 100)) : 0
  const firstPending = pendingItems[0]

  return (
    <div className="tcn">
      <EveningWrapBanner />
      <MorningGreetGate />

      <TcBar eye="Telecaller console" title={greetingFor(profile)} />
      <div className="tcn-grid">
      <div className="tcn-main">
      <ProposedIncentiveCard variant="tc" onOpen={() => navigate('/tc/dashboard')} />
      {/* Owner 11 Dec 2026 (Rima): green once the target is met; above it, say how many extra. */}
      <div className={`dayline${callsToday >= callTarget ? ' met' : ''}`}>
        <b className="num">{shownCalls}</b>
        <span>{callsToday > callTarget ? `calls today · target ${callTarget}` : `of ${callTarget} calls today`}{callsToday < callTarget ? ` · ${callTarget - callsToday} to go` : callsToday === callTarget ? ' · target done' : ''}</span>
        {callsToday > callTarget && <span className="tag sm t-int num" style={{ whiteSpace: 'nowrap' }}>+{callsToday - callTarget} extra</span>}
        <div className="track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Calls done today">
          <i style={{ width: `${pct}%` }} />
        </div>
      </div>

      {rejected && (
        <div className="alertrow rose">
          <div className="tx">
            <b>Payment rejected</b>
            <span>{rejected.rejection_reason ? `Admin: "${rejected.rejection_reason}"` : 'Admin sent this back — check the payment.'}</span>
          </div>
          <button type="button" onClick={() => navigate(`/tc/quote/${rejected.quote_id}`)}>Re-record</button>
        </div>
      )}
      <NoLeadFollowUps rows={callbacks.filter(c => !c.lead_id)} today={istTodayISO()} />

      {pendingCount > 0 && firstPending && (
        <div className="alertrow amber">
          <div className="tx">
            <b>{pendingCount} call{pendingCount > 1 ? 's' : ''} need{pendingCount > 1 ? '' : 's'} an outcome</b>
            <span>{firstPending.lead?.name || firstPending.lead?.company || 'Lead'} · {istDayLabel(firstPending.created_at)}{istTime12(firstPending.created_at)}</span>
          </div>
          <button type="button" onClick={() => openOutcome(firstPending.lead, firstPending.activityId)}>Set outcome</button>
        </div>
      )}

      {loadError && (
        <div className="err" role="alert">
          <AlertTriangle size={16} strokeWidth={1.6} />
          <span>Could not load your list. {loadError}</span>
          <button type="button" onClick={() => load()}>Try again</button>
        </div>
      )}

      {next ? (
        <>
          <div key={next.lead.id} className={`focus${next.g === 'fresh' ? ' urgent' : ''}`}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}><span className={`tag t-${next.tag || next.g}`}>{next.g === 'fresh' && <i className="live-dot" aria-hidden="true" />}{next.why}</span>{next.lead.source && <span className="tag t-new" style={{ whiteSpace: 'nowrap' }}>{next.lead.source}</span>}</div>
            <div className="head">
              <span className="bc-ring" style={{ '--p': nc?.score || 0, '--c': nc ? BAND_COLOR[nc.band] : 'var(--v2-line)' }}
                aria-label={nc ? `Buying chance ${nc.score}, ${nc.band}` : 'Buying chance loading'}><b className="num">{nc ? nc.score : ''}</b></span>
              <div style={{ minWidth: 0 }}>
                <h2>{next.lead.name || next.lead.company || 'Lead'}</h2>
                <div className="meta">{[next.lead.company, next.lead.city].filter(Boolean).join(' · ')}</div>
              </div>
            </div>
            {next.g === 'fresh' && (() => {
              const mins = Math.floor(next.age / 60000)
              const left = Math.ceil((FRESH_GOAL_MS - next.age) / 60000)
              return (
                <div className="urg-timer" role="status">
                  <Clock size={16} strokeWidth={1.6} />Call within 5 min
                  <span className="tr"><FreshBar key={next.lead.id} age={next.age} /></span>
                  {left > 0 ? `${left} min left` : `waiting ${mins} min`}
                </div>
              )
            })()}
            {next.note && (
              <div className="info"><MessageSquare size={16} strokeWidth={1.6} /><span>{next.note}</span></div>
            )}
            <button type="button" className="cta" onClick={() => quickLogCall(next.lead)}>
              <Phone size={18} strokeWidth={1.6} />Call now
            </button>
            <button type="button" className="linkbtn" onClick={() => skip(next.lead)}>Skip for now</button>
          </div>
          {next.g === 'fresh' && queue[1] && (
            <div className="nextup"><span className={`tag t-${queue[1].tag || queue[1].g}`}>Next</span><span><b>{queue[1].lead.name || queue[1].lead.company || 'Lead'}</b> · {queue[1].why}</span></div>
          )}
          {queue.length > 1 && (
            <button type="button" className="linkbtn" onClick={() => navigate('/tc/leads')}>
              {queue.length - 1} more in your list <ChevronRight size={16} strokeWidth={1.6} />
            </button>
          )}
        </>
      ) : !loadError && (
        <div className="focus done">
          <span className="ok"><CheckCircle2 size={22} strokeWidth={1.6} /></span>
          <b>List done for today</b>
          <span>New leads will show up here.</span>
        </div>
      )}

      </div>

      {/* Evening report (self-gated to 7 PM+). Phone: below the call card. Wide screen: right column. */}
      <div className="tcn-side">
        <DaySummaryCard onCheckOut={doCheckOut} checkedOut={!!tcSession?.check_out_at} checkOutBusy={checkingOut} />
      </div>
      </div>

      {callModals}
    </div>
  )
}
