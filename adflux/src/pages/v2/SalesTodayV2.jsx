// src/pages/v2/SalesTodayV2.jsx
//
// New sales Today page (design _design_reference/sales_minimal.html, plan SALES_NEW_PAGES_PLAN.md
// step 1). Trial reps only (utils/salesTrial); the old /work page is not changed. Additive (§45):
// - Check-in stays on the existing /check-in gate (record_checkin), so no check-in code here.
// - Calls use the telecallers' shared chain (hooks/useTcCallChain = frozen §28 chain copy).
// - "I'm here" opens the existing LogActivityModal (meeting), "Log meeting" the existing
//   LogMeetingModal: the same saves as today, so score, the 3-per-lead limit and TA are unchanged.
// - Meetings done = daily_performance.meetings_done (the score's own count, §33 exclusions applied).
// - A booked meeting shows as done when a real meeting on that lead was saved today (display only).

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Phone, MapPin, Navigation, Plus, ChevronRight, CheckCircle2, AlertTriangle, MessageSquare, Loader2, CalendarClock, Sun } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import RepMapPanel from '../../components/leads/RepMapPanel'
import DaySummaryCard from '../../components/work/DaySummaryCard'
import MorningGreetGate from '../../components/work/MorningGreetGate'
import EveningWrapBanner from '../../components/work/EveningWrapBanner'
import GpsOffBanner from '../../components/work/GpsOffBanner'
import OffsiteCheckinPrompt from '../../components/work/OffsiteCheckinPrompt'
import { fenceErrorKind } from '../../utils/checkinFence'
import LogMeetingModal from '../../components/leads/LogMeetingModal'
import LogActivityModal from '../../components/leads/LogActivityModal'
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
  const [move, setMove] = useState(null)   // { fu, pick } for Move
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
  async function closeBooking(fu) {
    if (!fu?.id) return
    const { data } = await supabase.from('follow_ups').select('follow_up_date, note, is_done').eq('id', fu.id).maybeSingle()
    if (!data || data.is_done || data.follow_up_date !== fu.follow_up_date || data.note !== fu.note) return
    const { data: upd, error } = await supabase.from('follow_ups').update({ is_done: true, done_at: new Date().toISOString() }).eq('id', fu.id).select('id')
    if (error || !upd?.length) pushToast('Meeting saved, but its booking stayed open - mark it done on Follow-ups.', 'warning')
    else cancelFollowUpAlarm(fu.id).catch(() => {})
  }
  async function saveMove() {
    const [d, t] = (move?.pick || '').split('T'); const time = (t || '').slice(0, 5)
    if (!d || !time) return
    if (new Date(`${d}T${time}:00+05:30`).getTime() <= Date.now()) { pushToast('That time has already gone. Pick a later time.', 'danger'); return }
    setMoveBusy(true)
    const { data: upd, error } = await supabase.from('follow_ups').update({ follow_up_date: d, follow_up_time: time }).eq('id', move.fu.id).select('id')
    setMoveBusy(false)
    if (error || !upd?.length) { pushToast(error.message || 'Could not move the meeting.', 'danger'); return }
    cancelFollowUpAlarm(move.fu.id).catch(() => {})
    scheduleFollowUpAlarm({ id: move.fu.id, lead_id: move.fu.lead_id, lead_name: leadName(move.fu.leads), follow_up_date: d, follow_up_time: time, note: move.fu.note }).catch(() => {})
    pushToast(`Meeting moved to ${shortDay(d)}, ${time12(time)}`, 'success')
    setMove(null); load(true)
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

  if (loading) {
    return (
      <div className="tcn" aria-busy="true">
        <div className="focus" style={{ display: 'flex', justifyContent: 'center', padding: 40 }}><Loader2 size={22} strokeWidth={1.6} className="spin" /></div>
      </div>
    )
  }

  const nextMeeting = meetings.find(m => !m.done)
  const lateCall = calls.find(c => c.late)
  const mPct = meetTarget > 0 ? Math.min(100, Math.round(meetDone / meetTarget * 100)) : 0
  const firstPending = pendingItems[0]
  const directions = (l) => openExternalUrl(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([l.company || l.name, l.city].filter(Boolean).join(', '))}`)

  return (
    <div className="tcn">
      <EveningWrapBanner />
      <MorningGreetGate />
      <div className="tcn-grid">
      <div className="tcn-main">
      <h1 style={{ font: '600 20px var(--v2-display, inherit)', margin: '4px 2px 0' }}>{greetingFor(profile)}</h1>

      {!session?.check_in_at ? (
        <div className="focus">
          <span className="tag t-int">{meetings.length} {meetings.length === 1 ? 'meeting' : 'meetings'} booked today</span>
          <h2 style={{ margin: '8px 0 4px' }}>Start your day</h2>
          <div className="meta" style={{ marginBottom: 12 }}>Your location turns on for the day. It stops when you check out.</div>
          {new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()) > '09:30' && (
            <>
              <label className="fl" htmlFor="st-late">Why late today?</label>
              <input id="st-late" className="tin" value={lateReason} onChange={e => setLateReason(e.target.value)} placeholder="Reason" style={{ marginBottom: 12 }} />
            </>
          )}
          {startErr && <div className="err" role="alert" style={{ marginBottom: 10 }}>{startErr}</div>}
          <button type="button" className="cta" disabled={startBusy} onClick={() => startDay()}>{startBusy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : <><Sun size={18} strokeWidth={1.6} />Start day</>}</button>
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
          <button type="button" onClick={() => navigate(`/quotes/${rejected.quote_id}`)}>Re-record</button>
        </div>
      )}

      {pendingCount > 0 && firstPending && (
        <div className="alertrow amber">
          <div className="tx"><b>{pendingCount} call{pendingCount > 1 ? 's' : ''} need{pendingCount > 1 ? '' : 's'} an outcome</b><span>{leadName(firstPending.lead)}</span></div>
          <button type="button" onClick={() => openOutcome(firstPending.lead, firstPending.activityId)}>Set outcome</button>
        </div>
      )}

      {loadError && (
        <div className="err" role="alert">
          <AlertTriangle size={16} strokeWidth={1.6} /><span>Could not load your day. {loadError}</span>
          <button type="button" onClick={() => load()}>Try again</button>
        </div>
      )}

      {lateCall ? (
        <div className="focus">
          <span className="tag t-ni">{lateCall.why}</span>
          <button type="button" className="head" style={{ width: '100%', textAlign: 'left' }} onClick={() => navigate(`/leads/${lateCall.lead_id}`)}>
            <div style={{ minWidth: 0 }}><h2>{leadName(lateCall.leads)}</h2><div className="meta">{[lateCall.leads.company, lateCall.leads.city].filter(Boolean).join(' · ')}</div></div>
          </button>
          {lateCall.note && <div className="info"><MessageSquare size={16} strokeWidth={1.6} /><span>{lateCall.note}</span></div>}
          <button type="button" className="cta" onClick={() => quickLogCall(lateCall.leads)}><Phone size={18} strokeWidth={1.6} />Call now</button>
        </div>
      ) : nextMeeting ? (
        <div className="focus">
          <span className="tag t-cb">Next meeting · {nextMeeting.follow_up_time ? time12(nextMeeting.follow_up_time) : 'today'}</span>
          <button type="button" className="head" style={{ width: '100%', textAlign: 'left' }} onClick={() => navigate(`/leads/${nextMeeting.lead_id}`)}>
            <div style={{ minWidth: 0 }}><h2>{leadName(nextMeeting.leads)}</h2><div className="meta">{[nextMeeting.leads.company, nextMeeting.leads.city].filter(Boolean).join(' · ')}</div></div>
          </button>
          {nextMeeting.note && <div className="info"><MessageSquare size={16} strokeWidth={1.6} /><span>{nextMeeting.note}</span></div>}
          <button type="button" className="cta" onClick={() => setHere({ lead: nextMeeting.leads, fu: nextMeeting })}><MapPin size={18} strokeWidth={1.6} />I'm here</button>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginTop: 8 }}>
            <button type="button" className="sec" onClick={() => directions(nextMeeting.leads)}><Navigation size={16} strokeWidth={1.6} />Directions</button>
            <button type="button" className="sec" onClick={() => quickLogCall(nextMeeting.leads)}><Phone size={16} strokeWidth={1.6} />Call</button>
            <button type="button" className="sec" onClick={() => setMove({ fu: nextMeeting, pick: `${nextMeeting.follow_up_date}T${(nextMeeting.follow_up_time || '11:00').slice(0, 5)}` })}><CalendarClock size={16} strokeWidth={1.6} />Move</button>
          </div>
        </div>
      ) : !loadError && (
        <div className="focus done">
          <span className="ok"><CheckCircle2 size={22} strokeWidth={1.6} /></span>
          <b>{meetings.length ? 'All booked meetings done' : 'No meetings booked for today'}</b>
          <span>Log any walk-in with Log meeting.</span>
        </div>
      )}

      <button type="button" className="sec" style={{ width: '100%', marginTop: 12, height: 52 }} onClick={() => setLogOpen(true)}>
        <Plus size={16} strokeWidth={1.6} />Log meeting
      </button>

      {meetings.length > 0 && (
        <>
          <div className="sh"><b>Today's meetings</b><span>{meetings.filter(m => m.done).length} of {meetings.length} done</span></div>
          <div className="list">
            {meetings.map(m => (
              <button type="button" key={m.id} className="row" style={{ width: '100%', textAlign: 'left' }} onClick={() => navigate(`/leads/${m.lead_id}`)}>
                <span className="num" style={{ minWidth: 64, fontSize: 13, color: m.done ? 'var(--v2-green)' : 'var(--v2-ink-1)' }}>{m.follow_up_time ? time12(m.follow_up_time) : 'Today'}</span>
                <span className="tx"><b>{leadName(m.leads)}</b><span>{m.done ? 'Done' : [m.leads.company, m.leads.city].filter(Boolean).join(' · ')}</span></span>
                {m.done ? <CheckCircle2 size={18} strokeWidth={1.6} style={{ color: 'var(--v2-green)' }} /> : <ChevronRight size={16} strokeWidth={1.6} />}
              </button>
            ))}
          </div>
        </>
      )}

      {calls.length > 0 && (
        <>
          <div className="sh"><b>Calls to make</b><span>{calls.length}</span></div>
          <div className="list">
            {calls.slice(0, 30).map(c => (
              <div key={c.id} className="row">
                <button type="button" className="tx" style={{ textAlign: 'left' }} onClick={() => navigate(`/leads/${c.lead_id}`)}>
                  <b>{leadName(c.leads)}</b><span style={c.late ? { color: 'var(--v2-rose)' } : undefined}>{c.why}</span>
                </button>
                <button type="button" className="sec" style={{ width: 44, flex: 'none' }} aria-label={`Call ${leadName(c.leads)}`} onClick={() => quickLogCall(c.leads)}><Phone size={16} strokeWidth={1.6} /></button>
              </div>
            ))}
          </div>
          {calls.length > 30 && <button type="button" className="linkbtn" onClick={() => navigate('/follow-ups')}>{calls.length - 30} more on Follow-ups <ChevronRight size={16} strokeWidth={1.6} /></button>}
        </>
      )}

      </>}

      <button type="button" className="linkbtn" onClick={() => navigate('/work', { state: { full: true } })}>Open the old Work page</button>
      </div>

      <div className="tcn-side">
        <DaySummaryCard onCheckOut={doCheckOut} checkedOut={!!session?.check_out_at} checkOutBusy={checkingOut} />
        <RepMapPanel userId={profile.id} />
      </div>
      </div>

      {fenceMsg && <OffsiteCheckinPrompt message={fenceMsg} onClose={() => setFenceMsg('')} onRetry={(gps) => { setFenceMsg(''); startDay(gps) }} />}
      {logOpen && <LogMeetingModal onClose={() => setLogOpen(false)} onSaved={() => { setLogOpen(false); load(true) }} />}
      {here && <LogActivityModal lead={here.lead} type="meeting" onClose={() => setHere(null)} onSaved={async () => { const fu = here.fu; setHere(null); await closeBooking(fu); load(true) }} />}
      <Modal open={!!move} onClose={() => !moveBusy && setMove(null)} title="Move meeting" size="sm">
        {move && <div className="tcn tcl-sheet">
          <p className="tcl-sub">{leadName(move.fu.leads)}</p>
          <label className="fl" htmlFor="st-move">New date and time</label>
          <input id="st-move" className="tin" type="datetime-local" value={move.pick} onChange={e => setMove(m => ({ ...m, pick: e.target.value }))} />
          <button type="button" className="cta" disabled={moveBusy || !move.pick} onClick={saveMove}>{moveBusy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Move meeting'}</button>
        </div>}
      </Modal>
      {callModals}
    </div>
  )
}
