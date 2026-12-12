// src/pages/v2/SalesTodayV2.jsx
//
// New sales Today page (design _design_reference/sales_minimal.html, plan SALES_NEW_PAGES_PLAN.md
// step 1). Trial reps only (utils/salesTrial); the old /work page is not changed. Additive (§45):
// - Check-in stays on the existing /check-in gate (record_checkin), so no check-in code here.
// - Calls use the telecallers' shared chain (hooks/useTcCallChain = frozen §28 chain copy).
// - "I'm here" and "Log meeting" open MeetingSheet (Phase 851, design flow); its saves are the same
//   as the old popups, so score, the 3-per-lead limit and TA are unchanged.
// - Meetings done = daily_performance.meetings_done (the score's own count, §33 exclusions applied).
// - A booked meeting shows as done when a real meeting on that lead was saved today (display only).

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Phone, MapPin, Navigation, Plus, ChevronRight, CheckCircle2, MessageSquare, Loader2, Sun, Clock, WifiOff } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import DaySummaryCard from '../../components/work/DaySummaryCard'
import MorningGreetGate from '../../components/work/MorningGreetGate'
import EveningWrapBanner from '../../components/work/EveningWrapBanner'
import GpsOffBanner from '../../components/work/GpsOffBanner'
import OffsiteCheckinPrompt from '../../components/work/OffsiteCheckinPrompt'
import { fenceErrorKind } from '../../utils/checkinFence'
import ProposedIncentiveCard from '../../components/incentives/ProposedIncentiveCard'
import TcBar from '../../components/tc/TcBar'
import MeetingSheet from '../../components/tc/MeetingSheet'
import Modal from '../../components/tc/TcSheet'
import { scheduleFollowUpAlarm, cancelFollowUpAlarm } from '../../utils/scheduleFollowUpAlarm'
import usePendingOutcomes from '../../hooks/usePendingOutcomes'
import useTcCallChain from '../../hooks/useTcCallChain'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import useGpsLock from '../../hooks/useGpsLock'
import { pushToast } from '../../components/v2/Toast'
import { openExternalUrl } from '../../utils/openExternal'
import { istTodayISO, istTodayPlusDays } from '../../utils/istDate'
import { greetingFor } from '../../components/v2/V2AppShell'
import { fetchLeadChances, BAND_COLOR } from '../../utils/leadChances'
import { snoozeDate } from '../../utils/tcFollowUpActions'
import '../../styles/tc-new.css'

const NOT_DONE = ["I'm here · auto-check-in", 'Meeting scheduled', 'Over monthly limit']   // §33 + Phase 633
const isMeetingFu = (f) => /^Meeting/i.test(f.note || '')

function time12(t) {
  if (!t) return ''
  const [h, m] = String(t).split(':').map(Number)
  if (Number.isNaN(h)) return ''
  return `${h % 12 || 12}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
const shortDay = (ymd) => new Date(ymd + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
const leadName = (l) => l?.name || l?.company || 'Lead'
const placeOf = (f) => (f?.note || '').replace(/^Meeting\s*[\u2014-]\s*/, '').replace(/^booked after meeting$/, '')
const FRESH_MS = 30 * 60000, FRESH_GOAL_MS = 5 * 60000   // same as TcTodayV2: urgent for 30 min, goal 5 min
const MOVE_TIMES = ['12:00', '15:00', '16:00', '18:00']   // design resched()
const skipKey = uid => `sales-skip-${uid}-${istTodayISO()}`   // Skip for now: this phone, today only (no DB write)
const readSkips = uid => { try { return JSON.parse(localStorage.getItem(skipKey(uid)) || '[]') } catch { return [] } }
const hourIst = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(new Date()))

function FreshBar({ age }) {
  const [start] = useState(() => ({ w0: Math.min(100, age / FRESH_GOAL_MS * 100), rem: Math.max(0, FRESH_GOAL_MS - age) }))
  return <i className="smooth" style={{ width: `${Math.min(100, age / FRESH_GOAL_MS * 100)}%`, '--w0': `${start.w0}%`, animationDuration: `${start.rem}ms` }} />
}
// Buying chance ring (design ring()); score loads after the card.
const Ring = ({ c }) => (
  <span className="bc-ring" style={{ '--p': c?.score || 0, '--c': c ? BAND_COLOR[c.band] : 'var(--v2-line)' }}
    aria-label={c ? `Buying chance ${c.score}, ${c.band}` : 'Buying chance loading'}><b className="num">{c ? c.score : ''}</b></span>
)

// Same as WorkV2 captureGps / logGpsPing (checkout stamps the end-of-day location).
async function captureGps() {
  if (!navigator.geolocation) return null
  try {
    const pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: false, timeout: 5000, maximumAge: 60000 }))
    return { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy) }
  } catch { return null }
}

export default function SalesTodayV2() {
  const navigate = useNavigate()
  const profile = useAuthStore(s => s.profile)
  const { gpsOn, requestEnable, isNative: gpsIsNative } = useGpsLock()

  const [fus, setFus] = useState([])
  const [doneLeads, setDoneLeads] = useState(new Set())
  const [meetDone, setMeetDone] = useState(0)
  const [meetTarget, setMeetTarget] = useState(5)
  const [callsToday, setCallsToday] = useState(0)
  const [callTarget, setCallTarget] = useState(20)
  const [rejected, setRejected] = useState(null)
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [logOpen, setLogOpen] = useState(false)
  const [here, setHere] = useState(null)   // { lead, fu } for I'm here
  const [move, setMove] = useState(null)   // { fu, date, time } for Move this meeting
  const [cancelFu, setCancelFu] = useState(null)   // Cancel this meeting? sheet
  const [dirFu, setDirFu] = useState(null)   // Directions sheet
  const [skips, setSkips] = useState([])
  const [chance, setChance] = useState({})
  const [now, setNow] = useState(Date.now())
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine)
  const [moveBusy, setMoveBusy] = useState(false)
  const [checkingOut, setCheckingOut] = useState(false)
  // Start day (design: today() not started). Same rules as WorkV2 doCheckIn: late reason after 9:30, office fence.
  const [lateReason, setLateReason] = useState('')
  const [startBusy, setStartBusy] = useState(false)
  const [startErr, setStartErr] = useState('')
  const [fenceMsg, setFenceMsg] = useState('')
  const startingRef = useRef(false)
  const [pendingBump, setPendingBump] = useState(0)

  const { quickLogCall, openOutcome, callModals } = useTcCallChain({
    onSaved: () => { setPendingBump(b => b + 1); load(true); setTimeout(() => load(true), 2500) },
  })
  const { items: pendingItems, count: pendingCount } = usePendingOutcomes(profile?.id, pendingBump)

  async function load(silent = false) {
    if (!silent) setLoading(true)
    const today = istTodayISO()
    const [fuRes, dpRes, dtRes, callsRes, actRes, payRes, wsRes] = await Promise.all([
      supabase.from('follow_ups')
        .select('id, follow_up_date, follow_up_time, note, lead_id, cadence_type, leads(id, name, phone, company, city, segment, stage, source, heat, do_not_call, wa_opt_out, notes, last_contact_at, created_at)')
        .eq('assigned_to', profile.id).eq('is_done', false).lte('follow_up_date', today)
        .order('follow_up_date', { ascending: true })
        .order('follow_up_time', { ascending: true, nullsFirst: false })
        .limit(500),
      supabase.from('daily_performance').select('meetings_done, meetings_target')
        .eq('user_id', profile.id).eq('work_date', today).maybeSingle(),
      supabase.from('daily_targets').select('min_meetings, min_calls')
        .eq('user_id', profile.id).is('effective_to', null).maybeSingle(),
      // Real calls only: same rule as the telecaller pages and the score (>= 10 s, not missed, on a lead).
      supabase.from('call_logs').select('id', { count: 'exact', head: true })
        .eq('user_id', profile.id).gte('call_at', `${today}T00:00:00+05:30`)
        .gte('duration_seconds', 10).or('direction.is.null,direction.neq.missed').not('lead_id', 'is', null),
      supabase.from('lead_activities').select('lead_id, notes')
        .eq('created_by', profile.id).in('activity_type', ['meeting', 'site_visit'])
        .gte('created_at', `${today}T00:00:00+05:30`),
      supabase.from('payments').select('id, rejection_reason, quote_id')
        .eq('received_by', profile.id).eq('approval_status', 'rejected')
        .gte('created_at', `${istTodayPlusDays(-7)}T00:00:00+05:30`)
        .order('created_at', { ascending: false }).limit(1),
      supabase.from('work_sessions').select('check_in_at, check_out_at')
        .eq('user_id', profile.id).eq('work_date', today).maybeSingle(),
    ])
    if (fuRes.error) setLoadError(fuRes.error.message || 'Could not load your day.')
    else { setLoadError(null); setFus((fuRes.data || []).filter(f => f.leads && !['Won', 'Lost'].includes(f.leads.stage))) }
    setDoneLeads(new Set((actRes.data || []).filter(a => a.lead_id && !NOT_DONE.some(p => (a.notes || '').startsWith(p))).map(a => a.lead_id)))
    setMeetDone(dpRes.data?.meetings_done || 0)
    setMeetTarget(dpRes.data?.meetings_target || Number(dtRes.data?.min_meetings) || Number(profile?.daily_targets?.meetings) || 5)
    setCallTarget(Number(dtRes.data?.min_calls) || 20)
    setCallsToday(callsRes.count || 0)
    setRejected(payRes.data?.[0] || null)
    if (!wsRes.error) setSession(wsRes.data || null)   // a failed read must not show Start day to a checked-in rep
    setLoading(false)
  }
  useEffect(() => { if (profile?.id) load() /* eslint-disable-next-line */ }, [profile?.id])
  useAutoRefresh(() => load(true), { enabled: !!profile?.id, pollSeconds: 30, userId: profile?.id })
  useEffect(() => { if (profile?.id) setSkips(readSkips(profile.id)) }, [profile?.id])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t) }, [])
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  function skip(lead) {
    const next = [...skips.filter(id => id !== lead.id), lead.id]
    setSkips(next)
    try { localStorage.setItem(skipKey(profile.id), JSON.stringify(next)) } catch { /* private mode */ }
    pushToast(`${leadName(lead)} moved to the end of your list.`, 'info')
  }

  // Copy of WorkV2.doCheckOut (end-of-day location + source stamp).
  async function doCheckOut(source = 'manual') {
    if (checkingOut) return
    const safeSource = (source === 'manual' || source === 'auto_share' || source === 'auto_cron') ? source : 'manual'
    setCheckingOut(true)
    const today = istTodayISO()
    const gps = await captureGps()
    const { error } = await supabase.from('work_sessions')
      .update({ check_out_at: new Date().toISOString(), check_out_gps_lat: gps?.lat || null, check_out_gps_lng: gps?.lng || null })
      .eq('user_id', profile.id).eq('work_date', today)
    if (!error) {
      try { await supabase.from('work_sessions').update({ check_out_source: safeSource }).eq('user_id', profile.id).eq('work_date', today) } catch { /* column optional */ }
      if (gps?.lat) supabase.from('gps_pings').insert([{ user_id: profile.id, lat: gps.lat, lng: gps.lng, accuracy_m: gps.accuracy || null, source: 'checkout' }]).then(() => {}, () => {})
    }
    setCheckingOut(false)
    if (error) { pushToast(error.message || 'Could not check out - try again.', 'danger'); return }
    load(true)
  }

  // After the meeting result is saved, close its booking. Skipped when the result's next date
  // re-dated this same row (lead_activity_aftermath step 5): it is then the next step, keep it.
  async function saveMove() {
    const d = move?.date, time = (move?.time || '').slice(0, 5)
    if (!d || !time) { pushToast('Pick a day and time first.', 'danger'); return }
    if (new Date(`${d}T${time}:00+05:30`).getTime() <= Date.now()) { pushToast('That time has already gone. Pick a later time.', 'danger'); return }
    setMoveBusy(true)
    const { data: upd, error } = await supabase.from('follow_ups').update({ follow_up_date: d, follow_up_time: time }).eq('id', move.fu.id).select('id')
    setMoveBusy(false)
    if (error || !upd?.length) { pushToast(error?.message || 'Could not move the meeting.', 'danger'); return }
    cancelFollowUpAlarm(move.fu.id).catch(() => {})
    scheduleFollowUpAlarm({ id: move.fu.id, lead_id: move.fu.lead_id, lead_name: leadName(move.fu.leads), follow_up_date: d, follow_up_time: time, note: move.fu.note }).catch(() => {})
    pushToast(d === istTodayISO() ? `Moved to ${time12(time)} today.` : `Meeting moved to ${shortDay(d)}, ${time12(time)}.`, 'success')
    setMove(null); load(true)
  }

  // Design cancelAsk: the booking closes; the "Meeting scheduled" history row stays on the lead.
  async function cancelMeeting() {
    const fu = cancelFu
    setMoveBusy(true)
    const { error } = await supabase.from('follow_ups').update({ is_done: true, done_at: new Date().toISOString() }).eq('id', fu.id)
    if (!error) {
      cancelFollowUpAlarm(fu.id).catch(() => {})
      const { error: nErr } = await supabase.from('lead_activities').insert([{ lead_id: fu.lead_id, activity_type: 'note', notes: `Meeting cancelled \u00B7 was ${fu.follow_up_date} ${(fu.follow_up_time || '').slice(0, 5)}`.trim(), created_by: profile.id }])
      if (nErr) pushToast('Meeting cancelled, but the history note could not be saved.', 'danger')
    }
    setMoveBusy(false)
    if (error) { pushToast(error.message || 'Could not cancel the meeting.', 'danger'); return }
    pushToast('Meeting cancelled. It stays in the lead\'s history.', 'success')
    setCancelFu(null); load(true)
  }

  const today = istTodayISO()
  // Today's booked meetings (a lead met today counts as done).
  const meetings = useMemo(() => fus.filter(f => isMeetingFu(f) && f.follow_up_date === today)
    .map(f => ({ ...f, done: doneLeads.has(f.lead_id) })), [fus, doneLeads, today])
  // Calls to make: one row per lead. An overdue booked meeting becomes a call to re-book it.
  const calls = useMemo(() => {
    const seen = new Set(meetings.map(m => m.lead_id)); const out = []
    for (const f of fus) {
      if (seen.has(f.lead_id) || (isMeetingFu(f) && f.follow_up_date === today)) continue
      seen.add(f.lead_id)
      const late = f.follow_up_date < today
      out.push({ ...f, late, why: f.cadence_type === 'nurture' ? 'Nurture check-in · after hot leads'
        : late ? `${isMeetingFu(f) ? 'Meeting' : 'Call-back'} was due ${shortDay(f.follow_up_date)}`
        : f.follow_up_time ? `Call-back · ${time12(f.follow_up_time)}` : 'Call-back · today' })
    }
    // Phase 848: Nurture check-ins wait until the real call-backs are done.
    return out.sort((a, b) => (a.cadence_type === 'nurture') - (b.cadence_type === 'nurture'))
  }, [fus, meetings, today])

  async function startDay(gpsOverride) {
    if (startingRef.current) return
    const hm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())
    const late = hm > '09:30'
    if (late && !lateReason.trim()) { setStartErr('Please add a reason - check-in is past 9:30 AM.'); return }
    startingRef.current = true; setStartBusy(true); setStartErr('')
    // never overwrite a check-in made on another phone or before a stale refresh
    const { data: cur } = await supabase.from('work_sessions').select('check_in_at').eq('user_id', profile.id).eq('work_date', istTodayISO()).maybeSingle()
    if (cur?.check_in_at) { startingRef.current = false; setStartBusy(false); load(true); return }
    const gps = (gpsOverride && typeof gpsOverride.lat === 'number') ? gpsOverride : await captureGps()
    // upsert: the day's row may not exist yet (the old page made it with the plan)
    const { error } = await supabase.from('work_sessions').upsert({
      user_id: profile.id, work_date: istTodayISO(), check_in_at: new Date().toISOString(),
      check_in_gps_lat: gps?.lat || null, check_in_gps_lng: gps?.lng || null, check_in_gps_accuracy_m: gps?.accuracy ?? null,
      check_in_late_reason: late ? lateReason.trim() : null,
    }, { onConflict: 'user_id,work_date' })
    startingRef.current = false; setStartBusy(false)
    if (error && fenceErrorKind(error.message)) { setFenceMsg(error.message); return }
    if (error) { setStartErr(error.message); return }
    if (gps?.lat) supabase.from('gps_pings').insert([{ user_id: profile.id, lat: gps.lat, lng: gps.lng, accuracy_m: gps.accuracy || null, source: 'checkin' }]).then(() => {}, () => {})
    load(true)
  }

  // Design today(): one focus card. New lead (under 30 min, never called) -> late call-back -> next meeting -> all done.
  const nextMeeting = meetings.find(m => !m.done)
  const freshFu = calls.find(c => c.leads.stage === 'New' && !c.leads.last_contact_at && !skips.includes(c.lead_id)
    && now - Date.parse(c.leads.created_at) >= 0 && now - Date.parse(c.leads.created_at) < FRESH_MS)
  const lateCall = !freshFu && calls.find(c => c.late && !skips.includes(c.lead_id))
  const focusLead = freshFu?.leads || lateCall?.leads || nextMeeting?.leads || null
  useEffect(() => {
    if (!focusLead?.id || chance[focusLead.id]) return
    let live = true
    fetchLeadChances([{ id: focusLead.id, stage: focusLead.stage }]).then(c => { if (live) setChance(p => ({ ...p, ...c })) })
    return () => { live = false }
  }, [focusLead?.id, focusLead?.stage]) // eslint-disable-line react-hooks/exhaustive-deps

  const bar = <TcBar eye="Sales console" title={greetingFor(profile).replace(/[^\p{L}]+$/u, '')} />
  const offbar = !online && <div className="offbar" role="status"><WifiOff size={14} strokeWidth={1.6} />No internet. Changes will save when you're back online.</div>

  if (loading) {
    return (
      <div className="tcn tcn-sales" aria-busy="true">
        {bar}
        <div className="skel skel-bar" /><div className="skel skel-row" /><div className="skel skel-bar" /><div className="skel skel-row" /><div className="skel skel-row" />
      </div>
    )
  }

  const mPct = meetTarget > 0 ? Math.min(100, Math.round(meetDone / meetTarget * 100)) : 0
  const firstPending = pendingItems[0]
  const evening = hourIst() >= 19
  const cta = `cta${evening ? ' soft' : ''}`
  const listCount = meetings.filter(m => !m.done).length + calls.length
  const mapsUrl = (l, place) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([place || l.company || l.name, l.city].filter(Boolean).join(', '))}`
  const whoHead = (l) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
      <Ring c={chance[l.id]} />
      <div style={{ minWidth: 0 }}><h2 style={{ fontSize: 18 }}>{leadName(l)}</h2><div className="meta">{[l.company !== l.name && l.company, l.city].filter(Boolean).join(' · ')}</div></div>
    </div>
  )
  const moveDays = [istTodayISO(), snoozeDate(istTodayISO())]
  while (moveDays.length < 3) moveDays.push(snoozeDate(moveDays[moveDays.length - 1]))
  const tomorrowIso = (() => { const t = new Date(`${istTodayISO()}T00:00:00`); t.setDate(t.getDate() + 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}` })()
  const dayName = (d, i) => i === 0 ? 'Today' : d === tomorrowIso ? 'Tomorrow' : new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' })
  const pendingTime = firstPending?.created_at ? new Date(firstPending.created_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : ''

  return (
    <div className="tcn tcn-sales">
      <EveningWrapBanner />
      <MorningGreetGate />
      {bar}
      {offbar}
      {session?.check_in_at && <ProposedIncentiveCard variant="tc" onOpen={() => navigate('/tc/dashboard')} />}

      {!session?.check_in_at ? (
        <div className="focus">
          <span className="tag t-new">{new Date().toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'Asia/Kolkata' })} · {meetings.length} {meetings.length === 1 ? 'meeting' : 'meetings'} booked</span>
          <div className="head"><div><h2>Start your day</h2><div className="meta">Your location turns on for the day. It stops when you check out.</div></div></div>
          {new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()) > '09:30' && (
            <>
              <label className="fl" htmlFor="st-late">Why late today?</label>
              <input id="st-late" className="tin" value={lateReason} onChange={e => setLateReason(e.target.value)} placeholder="Reason" style={{ marginBottom: 12 }} />
            </>
          )}
          {startErr && <div className="err" role="alert" style={{ marginBottom: 10 }}>{startErr}</div>}
          <button type="button" className="cta" disabled={startBusy} onClick={() => startDay()}>{startBusy ? <><Clock size={18} strokeWidth={1.6} />Turning on location…</> : <><Sun size={18} strokeWidth={1.6} />Start day</>}</button>
        </div>
      ) : <>
      <div className={`dayline${meetDone >= meetTarget ? ' met' : ''}`}>
        <b className="num">{meetDone}</b>
        <span>of {meetTarget} meetings · <b className="num" style={{ fontSize: 13 }}>{callsToday}</b> of {callTarget} calls</span>
        <div className="track" role="progressbar" aria-valuenow={mPct} aria-valuemin={0} aria-valuemax={100} aria-label="Meetings done today"><i style={{ width: `${mPct}%` }} /></div>
      </div>

      {gpsOn === false && <GpsOffBanner onEnable={requestEnable} isNative={gpsIsNative} />}

      {rejected && (
        <div className="alertrow rose">
          <div className="tx"><b>Payment rejected</b><span>{rejected.rejection_reason ? `Admin: "${rejected.rejection_reason}"` : 'Admin sent this back - check the payment.'}</span></div>
          <button type="button" onClick={() => navigate(`/tc/quote/${rejected.quote_id}`)}>Re-record</button>
        </div>
      )}

      {pendingCount > 0 && firstPending && (
        <div className="alertrow amber">
          <div className="tx"><b>{pendingCount} call{pendingCount > 1 ? 's' : ''} need{pendingCount > 1 ? '' : 's'} an outcome</b><span>{[leadName(firstPending.lead), pendingTime].filter(Boolean).join(' · ')}</span></div>
          <button type="button" onClick={() => openOutcome(firstPending.lead, firstPending.activityId)}>Set outcome</button>
        </div>
      )}

      {loadError ? (
        <div className="err" role="alert">
          <span>Couldn't load your meetings. Check your internet and try again.</span>
          <button type="button" onClick={() => load()}>Retry</button>
        </div>
      ) : <>

      {freshFu ? (() => {
        const l = freshFu.leads, age = now - Date.parse(l.created_at)
        const mins = Math.max(1, Math.round(age / 60000)), left = Math.ceil((FRESH_GOAL_MS - age) / 60000)
        return (
          <>
            <div key={l.id} className="focus urgent">
              <span className="tag t-fresh"><i className="live-dot" aria-hidden="true" />New lead · {mins} min ago</span>
              <button type="button" className="head" style={{ width: '100%', textAlign: 'left' }} onClick={() => navigate(`/tc/lead/${l.id}`)}>
                <Ring c={chance[l.id]} />
                <div style={{ minWidth: 0 }}><h2>{leadName(l)}</h2><div className="meta">{[l.city, l.source].filter(Boolean).join(' · ')}</div></div>
              </button>
              <div className="urg-timer" role="status">
                <Clock size={16} strokeWidth={1.6} />Call within 5 min
                <span className="tr"><FreshBar key={l.id} age={age} /></span>
                {left > 0 ? `${left} min left` : `waiting ${mins} min`}
              </div>
              {l.notes && <div className="info"><MessageSquare size={16} strokeWidth={1.6} /><span>{l.notes}</span></div>}
              <button type="button" className={cta} onClick={() => quickLogCall(l)}><Phone size={18} strokeWidth={1.6} />Call now</button>
              <button type="button" className="linkbtn" onClick={() => skip(l)}>Skip for now</button>
            </div>
            {nextMeeting && (
              <button type="button" className="nextup" style={{ width: '100%', textAlign: 'left' }} onClick={() => navigate(`/tc/lead/${nextMeeting.lead_id}`)}>
                <span className="tag t-cb">Next</span><span><b>{leadName(nextMeeting.leads)}</b> · {nextMeeting.follow_up_time ? time12(nextMeeting.follow_up_time) : 'today'} meeting</span>
              </button>
            )}
          </>
        )
      })() : lateCall ? (
        <div className="focus">
          <span className="tag t-ni">{lateCall.why.replace(/ was due /, ' was due · ')}</span>
          <button type="button" className="head" style={{ width: '100%', textAlign: 'left' }} onClick={() => navigate(`/tc/lead/${lateCall.lead_id}`)}>
            <Ring c={chance[lateCall.lead_id]} />
            <div style={{ minWidth: 0 }}><h2>{leadName(lateCall.leads)}</h2><div className="meta">{lateCall.note || [lateCall.leads.company, lateCall.leads.city].filter(Boolean).join(' · ')}</div></div>
          </button>
          <button type="button" className={cta} onClick={() => quickLogCall(lateCall.leads)}><Phone size={18} strokeWidth={1.6} />Call now</button>
          <button type="button" className="linkbtn" onClick={() => skip(lateCall.leads)}>Skip for now</button>
        </div>
      ) : nextMeeting ? (
        <div className="focus">
          <span className="tag t-cb">Next meeting · {nextMeeting.follow_up_time ? time12(nextMeeting.follow_up_time) : 'today'}</span>
          <button type="button" className="head" style={{ width: '100%', textAlign: 'left' }} onClick={() => navigate(`/tc/lead/${nextMeeting.lead_id}`)}>
            <Ring c={chance[nextMeeting.lead_id]} />
            <div style={{ minWidth: 0 }}><h2>{leadName(nextMeeting.leads)}</h2><div className="meta">{[nextMeeting.leads.company, nextMeeting.leads.city].filter(Boolean).join(' · ')}</div></div>
          </button>
          {placeOf(nextMeeting) && <div className="info"><MapPin size={16} strokeWidth={1.6} /><span>{placeOf(nextMeeting)}</span></div>}
          <button type="button" className={cta} onClick={() => setHere({ lead: nextMeeting.leads, fu: nextMeeting })}><MapPin size={18} strokeWidth={1.6} />I'm here</button>
          <div className="two">
            <button type="button" className="sec" onClick={() => setDirFu(nextMeeting)}><Navigation size={16} strokeWidth={1.6} />Directions</button>
            <button type="button" className="sec" onClick={() => quickLogCall(nextMeeting.leads)}><Phone size={16} strokeWidth={1.6} />Call</button>
          </div>
          <button type="button" className="linkbtn" onClick={() => setMove({ fu: nextMeeting, date: nextMeeting.follow_up_date, time: (nextMeeting.follow_up_time || '').slice(0, 5) })}>Move this meeting</button>
        </div>
      ) : (
        <div className="focus done">
          <span className="ok"><CheckCircle2 size={22} strokeWidth={1.6} /></span>
          <b>All booked meetings done</b>
          <span>Log any walk-in with Log meeting.</span>
        </div>
      )}

      {listCount > 1 && <button type="button" className="linkbtn" onClick={() => navigate('/tc/leads')}>{listCount - 1} more in your list <ChevronRight size={14} strokeWidth={1.6} /></button>}
      </>}

      <button type="button" className="sec" style={{ width: '100%', marginTop: 12, height: 52 }} onClick={() => setLogOpen(true)}>
        <Plus size={16} strokeWidth={1.6} />Log meeting
      </button>
      </>}

      <DaySummaryCard onCheckOut={doCheckOut} checkedOut={!!session?.check_out_at} checkOutBusy={checkingOut} />

      {fenceMsg && <OffsiteCheckinPrompt message={fenceMsg} onClose={() => setFenceMsg('')} onRetry={(gps) => { setFenceMsg(''); startDay(gps) }} />}
      {(logOpen || here) && <MeetingSheet lead={here?.lead} booking={here?.fu} booked={meetings.filter(m => !m.done)} onClose={() => { setLogOpen(false); setHere(null) }} onSaved={() => load(true)} />}

      <Modal open={!!dirFu} onClose={() => setDirFu(null)} size="sm">
        {dirFu && <div className="tcn tcl-sheet">
          <h4>{leadName(dirFu.leads)}</h4>
          <p className="lead-in">{[placeOf(dirFu) || dirFu.leads.company, dirFu.leads.city].filter(Boolean).join(' · ')}</p>
          <button type="button" className="cta" onClick={() => { openExternalUrl(mapsUrl(dirFu.leads, placeOf(dirFu))); setDirFu(null) }}><Navigation size={18} strokeWidth={1.6} />Open in Google Maps</button>
        </div>}
      </Modal>

      <Modal open={!!move} onClose={() => !moveBusy && setMove(null)} size="sm">
        {move && <div className="tcn tcl-sheet">
          {whoHead(move.fu.leads)}
          <h4>Move this meeting</h4>
          <label className="fl">Day</label>
          <div className="pick">
            {moveDays.map((d, i) => <button type="button" key={d} className={move.date === d ? 'on' : ''} onClick={() => setMove(m => ({ ...m, date: d }))}>{dayName(d, i)}</button>)}
            <input type="date" className="tin" style={{ width: 160, height: 40 }} aria-label="Pick a date" min={istTodayISO()} value={moveDays.includes(move.date) ? '' : move.date} onChange={e => e.target.value && setMove(m => ({ ...m, date: e.target.value }))} />
          </div>
          <label className="fl">Time</label>
          <div className="pick">
            {MOVE_TIMES.map(t => <button type="button" key={t} className={move.time === t ? 'on' : ''} onClick={() => setMove(m => ({ ...m, time: t }))}>{time12(t)}</button>)}
            <input type="time" className="tin" style={{ width: 130, height: 40 }} aria-label="Pick a time" value={MOVE_TIMES.includes(move.time) ? '' : move.time} onChange={e => e.target.value && setMove(m => ({ ...m, time: e.target.value }))} />
          </div>
          <button type="button" className="cta" disabled={moveBusy} onClick={saveMove}>{moveBusy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Save'}</button>
          <button type="button" className="linkbtn" disabled={moveBusy} onClick={() => { setCancelFu(move.fu); setMove(null) }}>Cancel meeting</button>
        </div>}
      </Modal>

      <Modal open={!!cancelFu} onClose={() => !moveBusy && setCancelFu(null)} size="sm">
        {cancelFu && <div className="tcn tcl-sheet">
          <h4>Cancel this meeting?</h4>
          <p className="lead-in">It stays in the lead's history. You can book again any time.</p>
          <button type="button" className="cta danger" disabled={moveBusy} onClick={cancelMeeting}>{moveBusy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Cancel meeting'}</button>
          <button type="button" className="linkbtn" disabled={moveBusy} onClick={() => setCancelFu(null)}>Keep it</button>
        </div>}
      </Modal>
      {callModals}
    </div>
  )
}
