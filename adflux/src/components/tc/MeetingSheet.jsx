// src/components/tc/MeetingSheet.jsx
//
// Phase 851 - the sales meeting sheet (design: sales_minimal.html logMeeting / newClient / mOutcome /
// mInt / book). Replaces LogMeetingModal + LogActivityModal on the new sales pages only (SalesTodayV2,
// TcLeadV2); the old pages keep the old popups. The saves are the same as those two popups:
//   - one lead_activities row, activity_type 'meeting', with GPS. Notes start 'Meeting ·' or
//     'Field meeting ·', never a section 33 excluded prefix, so the meeting count, the 3-per-lead
//     cap, the score and TA work exactly as before.
//   - the same 100 m pin rule (Phase 535 / 759); a new client needs GPS (Phase 84.4).
//   - a new client is the same leads row LogMeetingModal makes (source 'Field Meeting'); person name
//     optional (owner 12 Dec 2026), the phone is checked against existing leads first.
//   - Meet again / Book the next meeting = the same two writes as TcLeadV2.saveMeeting.
//   - Maybe later = the TcOutcomeSheet nurture steps (close follow-ups, stage Nurture, check-in).
// The design's 10-minute I'm here timer is left out (owner dropped it, 12 Dec 2026).

import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, Plus, ChevronRight, ChevronLeft, CircleCheck, CircleX, CalendarDays, CalendarClock, FileText, Presentation, MessageSquare, MessageCircle, Loader2, MapPin, RefreshCw } from 'lucide-react'
import TcSheet from './TcSheet'
import WhatsAppPromptModal from '../leads/WhatsAppPromptModal'
import MeetingLocationBlock from '../leads/MeetingLocationBlock'
import VoiceInput from '../voice/VoiceInput'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { toastError, toastSuccess, pushToast } from '../v2/Toast'
import { findLeadByPhone } from '../../utils/leadDedup'
import { hasRealWord } from '../../utils/leadName'
import { getFollowUpPin, checkMeetingLocation, learnLeadPin } from '../../utils/meetingLocation'
import { closeMeetingBooking, snoozeDate } from '../../utils/tcFollowUpActions'
import { scheduleFollowUpAlarm, cancelFollowUpAlarm } from '../../utils/scheduleFollowUpAlarm'
import { callClosable } from '../../utils/followups'
import { nurtureCheckInDate } from '../../utils/tcSaveOutcome'
import { istTodayISO } from '../../utils/istDate'
import { fetchLeadChances, BAND_COLOR } from '../../utils/leadChances'

const LABEL = { int: 'Interested', again: 'Meet again', ni: 'Not interested', later: 'Maybe later' }
const OUT = { int: 'positive', again: 'neutral', ni: 'negative', later: 'neutral' }
const TIMES = ['10:00', '11:00', '14:00', '16:00']
const t12 = t => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }
const dayLabel = (d, i) => i === 0 && d === snoozeDate(istTodayISO()) && new Date(`${d}T00:00:00`).getDay() !== 1 ? 'Tomorrow'
  : new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' })
const initials = n => String(n || '').replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'
const nowIst = () => new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

// lead: open on this lead (I'm here); booking: its open 'Meeting ...' follow-up (closed on save);
// booked: today's open bookings [{ ...follow_up, leads }] listed on the Log meeting search.
export default function MeetingSheet({ lead: startLead = null, booking: startBooking = null, booked = [], onClose, onSaved }) {
  const navigate = useNavigate()
  const profile = useAuthStore(s => s.profile)
  const nDays = profile?.team_role === 'telecaller' ? 15 : 30   // sales trial: 30-day check-in (owner, 12 Dec 2026)
  const [view, setView] = useState(startLead ? 'out' : 'find')   // find | new | out | note | int | book
  const [lead, setLead] = useState(startLead)
  const [booking, setBooking] = useState(startBooking)
  const [draft, setDraft] = useState(null)   // new client, saved with the meeting
  const [waLead, setWaLead] = useState(null)   // design saveM: 'Send on WhatsApp?' after a saved meeting (not after Not interested)
  // Buying chance ring in the header (design); display only, initials until it loads
  const [chance, setChance] = useState(null)
  useEffect(() => {
    setChance(null)
    if (!lead?.id) return
    let off = false
    fetchLeadChances([{ id: lead.id, stage: lead.stage }]).then(m => { if (!off) setChance(m[lead.id] || null) }).catch(() => {})
    return () => { off = true }
  }, [lead?.id, lead?.stage])
  const [nc, setNc] = useState({ ph: '', co: '', name: '', city: profile?.city || '' })
  const [q, setQ] = useState('')
  const [found, setFound] = useState(null)
  const [note, setNote] = useState('')
  const [gps, setGps] = useState(null)
  const [gpsBusy, setGpsBusy] = useState(true)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  // Retry safety: once the meeting row is saved the sheet is locked to that lead (no Back), a retry
  // skips the saved row and redoes only the steps that did not finish; a booked next meeting is kept too.
  const savedRef = useRef(null)    // lead the meeting row is saved on
  const newRef = useRef(false)     // that lead was added here (new client)
  const stepsRef = useRef(false)   // stage change + booking close done
  const bookedRef = useRef(null)   // next-meeting follow-up already inserted
  const doneRef = useRef(false)    // finished; later ghost taps do nothing
  const viaPhoneRef = useRef(false) // lead found from the typed phone: GPS required, as in LogMeetingModal
  const [saved, setSaved] = useState(false)
  const [err, setErr] = useState('')
  const [locBlock, setLocBlock] = useState(null)
  const [book, setBook] = useState(null)   // { from: 'int' | 'again', date, time, place }

  async function getGps(fresh) {
    setGpsBusy(true)
    const { captureGps } = await import('../../utils/captureGps')
    const r = await captureGps(fresh ? { userId: profile?.id, skipLowAccuracy: true, highAccuracyTimeout: 20000 }
      : { userId: profile?.id, lowAccuracyTimeout: 8000, highAccuracyTimeout: 20000 })
    if (r.coords) setGps({ lat: r.coords.lat, lng: r.coords.lng, acc: r.coords.accuracy })
    setGpsBusy(false)
  }
  useEffect(() => { getGps(false) /* eslint-disable-next-line */ }, [])

  // Phase 865: warn BEFORE the result is picked when this lead already had counted meetings on 3 days
  // this month (same rule as the database's lead_activity_meeting_month_limit; a same-day revisit is not new).
  const [capped, setCapped] = useState(false)
  useEffect(() => {
    if (!lead?.id) { setCapped(false); return }
    let off = false
    const today = istTodayISO()
    supabase.from('lead_activities').select('created_at, notes').eq('lead_id', lead.id).in('activity_type', ['meeting', 'site_visit'])
      .gte('created_at', `${today.slice(0, 8)}01T00:00:00+05:30`)
      .then(({ data }) => {
        const days = new Set((data || []).filter(a => !/^(I'm here · auto-check-in|Meeting scheduled|Over monthly limit)/.test(a.notes || ''))
          .map(a => new Date(a.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })))
        if (!off) setCapped(!days.has(today) && days.size >= 3)
      })
    return () => { off = true }
  }, [lead?.id])

  // search my leads by mobile / name / company
  useEffect(() => {
    const words = q.replace(/[^\p{L}\p{N} ]/gu, '').trim()
    const digits = q.replace(/\D/g, '')
    if (words.length < 3) { setFound(null); return }
    let off = false
    const t = setTimeout(async () => {
      const ors = [`name.ilike.%${words}%`, `company.ilike.%${words}%`]
      if (digits.length >= 3) ors.push(`phone.ilike.%${digits}%`)
      const { data, error } = await supabase.from('leads').select('id, name, company, phone, city, stage, segment, email, notes, qualified_at')
        .eq('assigned_to', profile.id).or(ors.join(',')).order('updated_at', { ascending: false }).limit(8)
      if (!off) setFound(error ? [] : data || [])
    }, 300)
    return () => { off = true; clearTimeout(t) }
  }, [q, profile?.id])

  function pickLead(l, fu = null) {
    setLead(l); setBooking(fu || booked.find(b => b.lead_id === l.id) || null); setErr(''); setView('out')
  }
  async function nextFromNew() {
    const ph = nc.ph.replace(/\D/g, '').slice(-10)
    if (ph.length < 10) return setErr('Type the 10-digit mobile number.')
    if (!nc.co.trim()) return setErr('Type the company or shop name.')
    if (nc.name.trim() && !hasRealWord(nc.name)) return setErr('Type the person\'s real name, or leave it empty.')
    if (!nc.city.trim()) return setErr('Type the city.')
    setErr(''); setBusy(true)
    let dup = await findLeadByPhone(ph)
    if (dup) {   // the RPC returns a few columns; the stage step needs the full row (when it is ours)
      const { data } = await supabase.from('leads').select('id, name, company, phone, city, stage, segment, email, notes, qualified_at').eq('id', dup.id).maybeSingle()
      // Phase 932: someone else's lead (not readable) cannot take this rep's meeting - the save would be refused
      if (!data) { setBusy(false); return setErr(`This number is already a lead of ${String(dup.owner_name || 'another person').split(' ')[0]}. Ask the office to move it to you, then log the meeting.`) }
      dup = data
    }
    setBusy(false)
    if (dup) { viaPhoneRef.current = true; pushToast(`${dup.name || dup.company} is already a lead. Using that lead.`, 'info'); pickLead(dup); return }
    setDraft({ ...nc, ph }); setLead(null); setView('out')
  }

  // The meeting row (+ the new lead, + the stage change). Returns the lead, or null when it did not save.
  async function saveMeeting(kind) {
    if (busyRef.current || doneRef.current) return null
    busyRef.current = true; setBusy(true); setErr('')
    try {
      let l = savedRef.current
      if (!l) {
        if (gpsBusy) { setErr('Still finding your location. Wait a moment and try again.'); return null }
        l = lead
        const isNew = !l
        if (isNew) {
          if (!gps) { setErr('Your location is needed to log a meeting. Turn on Location and tap Refresh.'); return null }
          const stage = kind === 'ni' ? 'Lost' : kind === 'later' ? 'Nurture' : 'Working'
          const { data, error } = await supabase.from('leads').insert([{
            name: draft.name.trim() || draft.co.trim(), company: draft.co.trim(), phone: draft.ph, email: null,
            city: draft.city.trim(), segment: 'PRIVATE', source: 'Field Meeting', industry: null,
            heat: kind === 'int' ? 'warm' : 'cold', stage, lost_reason: kind === 'ni' ? 'NoNeed' : null,
            notes: note.trim() || null, assigned_to: profile.id, created_by: profile.id,
            revisit_date: stage === 'Nurture' ? new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10) : null,
          }]).select().single()
          if (error) { setErr('Could not add the client. ' + error.message); return null }
          l = data; setLead(data); setDraft(null)
        } else {
          // Phase 865: every meeting needs the rep's location (design: GPS off = meetings can't be counted)
          if (!gps) { setErr('Your location is needed to log a meeting. Turn on Location and tap Refresh.'); return null }
          const pin = await getFollowUpPin(l.id, l.company || l.name, { picked: !viaPhoneRef.current })
          if (pin) {
            if (!gps) { setErr('This client has a map location, so the meeting needs your location. Turn on Location and tap Refresh.'); return null }
            const chk = await checkMeetingLocation({ userId: profile.id, pin, gps })
            if (!chk.allow) { setLocBlock({ chk, pin }); setErr(`You are ${chk.distanceM} m from the client. A meeting must be logged within 100 m.`); return null }
          }
          setLocBlock(null)
        }
        const n = note.trim()
        const { data: act, error: aErr } = await supabase.from('lead_activities').insert([{
          lead_id: l.id, activity_type: 'meeting', outcome: OUT[kind],
          notes: `${isNew ? 'Field meeting' : 'Meeting'} \u00B7 ${LABEL[kind]}${n ? ' \u2014 ' + n : ''}`,
          created_by: profile.id, gps_lat: gps?.lat ?? null, gps_lng: gps?.lng ?? null, gps_accuracy_m: gps?.acc ?? null,
        }]).select('notes')
        if (aErr) { setErr('Could not save the meeting. ' + aErr.message); return null }
        savedRef.current = l; newRef.current = isNew; setSaved(true)
        learnLeadPin(l, gps).catch(() => {})   // no trusted pin yet: this spot becomes the pin (Phase 865)
        if (String(act?.[0]?.notes || '').startsWith('Over monthly limit')) {
          pushToast('Saved - but this lead already had 3 meetings this month, so this one does not count toward your target.', 'warning')
        }
      }
      if (!stepsRef.current) {
        if (!newRef.current) await stageAfter(l, kind)
        await closeMeetingBooking(booking)
        stepsRef.current = true
      }
      return l
    } catch {
      setErr(savedRef.current ? 'Meeting saved, but the next steps did not finish. Check the internet and tap again.' : 'Could not save. Check the internet and try again.')
      return null
    } finally { busyRef.current = false; setBusy(false) }
  }
  async function stageAfter(l, kind) {
    let up = null
    if (kind === 'int' && ['New', 'Lost', 'Nurture'].includes(l.stage)) up = { stage: 'Working', qualified_at: l.qualified_at || new Date().toISOString() }
    if (kind === 'again' && l.stage === 'New') up = { stage: 'Working', qualified_at: l.qualified_at || new Date().toISOString() }
    if (kind === 'ni' && !['Lost', 'Won', 'QuoteSent'].includes(l.stage)) up = { stage: 'Lost', lost_reason: 'NoNeed' }
    if (up) {
      const { error } = await supabase.from('leads').update(up).eq('id', l.id)
      if (error) toastError(error, 'Meeting saved, but the lead stage did not change. Change it on the lead page.')
      return
    }
    if (kind !== 'later') return
    // same steps as tcSaveOutcome 'nurture': close first, the stage change books the check-in
    const today = istTodayISO()
    const { data: ids } = await callClosable(supabase.from('follow_ups').select('id').eq('lead_id', l.id).eq('is_done', false), today)
    const { error: closeErr } = await callClosable(supabase.from('follow_ups').update({ is_done: true, done_at: new Date().toISOString() })
      .eq('lead_id', l.id).eq('is_done', false), today)
    if (closeErr) toastError(closeErr, 'Could not close the old follow-up - mark it done on Follow-ups.')
    if (ids?.length) Promise.allSettled(ids.map(r => cancelFollowUpAlarm(r.id)))
    let stageErr = null
    if (!['Nurture', 'Won'].includes(l.stage)) {
      ;({ error: stageErr } = await supabase.from('leads').update({ stage: 'Nurture' }).eq('id', l.id))
      if (stageErr) toastError(stageErr, 'Meeting saved, but the lead did not move to Nurture.')
    }
    const { data: openFu } = await supabase.from('follow_ups').select('id').eq('lead_id', l.id).eq('is_done', false).limit(1)
    if (!stageErr && !openFu?.length) {
      const { error } = await supabase.from('follow_ups').insert([{ lead_id: l.id, assigned_to: profile.id, follow_up_date: nurtureCheckInDate(nDays),
        follow_up_time: '10:00', note: `Auto: ${nDays}-day check-in`, is_done: false, cadence_type: l.stage === 'Won' ? null : 'nurture' }])
      if (error) toastError(error, 'Could not book the check-in. Add a follow-up by hand.')
    }
  }

  function done(l, msg) { doneRef.current = true; toastSuccess(msg); onSaved?.(l) }
  const askWa = l => l?.phone ? setWaLead(l) : onClose?.()
  async function quick(kind) {
    const l = await saveMeeting(kind)
    if (!l) return
    done(l, kind === 'ni' ? (['QuoteSent', 'Won'].includes(l.stage) && !newRef.current ? 'Meeting saved. The lead has a quote, so its stage stays.' : 'Meeting saved. Lead closed.') : newRef.current ? 'Meeting saved. Lead kept for later.' : `Meeting saved. Check-in on ${new Date(`${nurtureCheckInDate(nDays)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}.`)
    if (kind === 'ni') onClose?.(); else askWa(l)
  }
  async function intThen(go) {
    const l = await saveMeeting('int')
    if (!l) return
    done(l, 'Meeting saved.')
    if (!go || go === 'wa') return askWa(l)
    onClose?.()
    if (go === 'quote') {
      navigate(l.segment === 'GOVERNMENT' ? '/quotes/new' : '/tc/quote/new', { state: { prefill: {
        client_name: l.name, client_company: l.company || '', client_phone: l.phone || '', client_email: l.email || '',
        client_address: '', client_notes: l.notes || '', lead_id: l.id, segment: l.segment,
      } } })
    }
    if (go === 'present') navigate(`/present/${l.id}`, { state: { back: `/tc/lead/${l.id}` } })
  }
  function openBook(from) {
    const first = snoozeDate(istTodayISO())
    setErr(''); setBook({ from, date: first, time: '11:00', place: '' }); setView('book')
  }
  async function saveBook() {
    const { date, time, from } = book, place = book.place.trim()
    if (!date || !time) return setErr('Pick the day and time.')
    if (date < istTodayISO() || (date === istTodayISO() && time <= nowIst())) return setErr('That time has already gone. Pick a later time.')
    const l = await saveMeeting(from)
    if (!l || busyRef.current) return
    busyRef.current = true; setBusy(true)
    try {
      if (!bookedRef.current) {
        const fuNote = `Meeting \u2014 ${place || 'booked after meeting'}`
        const fuRes = await supabase.from('follow_ups').insert([{ lead_id: l.id, assigned_to: profile.id, follow_up_date: date, follow_up_time: time, note: fuNote, is_done: false }]).select('id, is_done')
        if (fuRes.error) { setErr('Meeting saved, but the next meeting did not book. Tap Save again. ' + fuRes.error.message); return }
        const fu = fuRes.data?.[0]
        bookedRef.current = fu || { id: null }
        if (fu?.id && !fu.is_done) scheduleFollowUpAlarm({ id: fu.id, lead_id: l.id, lead_name: l.name || 'Lead', follow_up_date: date, follow_up_time: time, note: fuNote }).catch(() => {})
        const { error: aErr } = await supabase.from('lead_activities').insert([{ lead_id: l.id, activity_type: 'meeting', outcome: null, notes: `Meeting scheduled \u00B7 ${date} ${time}${place ? ' \u2014 ' + place : ''}`, created_by: profile.id }])
        if (aErr) toastError(aErr, 'Next meeting booked, but the history line did not save.')
      }
      done(l, `Meeting saved. Next meeting: ${new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${t12(time)}.`)
      askWa(l)
    } catch { setErr('Meeting saved, but the next meeting may not have booked. Check Follow-ups before booking again.') }
    finally { busyRef.current = false; setBusy(false) }
  }

  const name = lead ? (lead.name || lead.company) : draft?.name || draft?.co
  const who = (
    <div className="who">
      {chance
        ? <span className="bc-ring sm" style={{ '--p': chance.score, '--c': BAND_COLOR[chance.band] }} aria-label={`Buying chance ${chance.score}`}><b className="num">{chance.score}</b></span>
        : <div className="ini t-cb" style={{ width: 48, height: 48, fontSize: 18 }}>{initials(name)}</div>}
      <div><b>{name || 'Client'}</b><span>{draft ? `New client · ${draft.city}` : booking ? 'Meeting now' : [lead?.company !== name && lead?.company, lead?.city].filter(Boolean).join(' · ') || 'Meeting now'}</span></div>
    </div>
  )
  const back = to => !saved && <button type="button" className="back" disabled={busy} onClick={() => { setErr(''); setView(to) }}><ChevronLeft size={16} strokeWidth={1.6} />Back</button>
  const opt = (Icon, title, sub, onClick, cls = '', chev = true, tint) => (
    <button type="button" className={`opt ${cls}`} disabled={busy} onClick={onClick}>
      <span className="oi" style={tint}><Icon size={22} strokeWidth={1.6} /></span>
      <span className="ot"><b>{title}</b><span>{sub}</span></span>
      {chev && <ChevronRight size={16} strokeWidth={1.6} className="chev" />}
    </button>
  )
  const errBox = err && <p className="tcl-err" role="alert">{err}</p>
  const gpsLine = (
    // one fixed-height line in every state, so the buttons above never move when the location arrives
    <p className="lead-in" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 4, fontSize: 13, height: 44, whiteSpace: 'nowrap' }}>
      <MapPin size={14} strokeWidth={1.6} />
      {gpsBusy ? 'Finding your location…' : gps ? `Location saved · ±${Math.round(gps.acc || 0)} m` : 'No location yet.'}
      <button type="button" className="linkbtn" disabled={gpsBusy} style={{ margin: 0, padding: '0 8px', minHeight: 44, visibility: gpsBusy ? 'hidden' : 'visible' }} onClick={() => getGps(true)}><RefreshCw size={14} strokeWidth={1.6} />Refresh</button>
    </p>
  )
  const days = [snoozeDate(istTodayISO())]
  while (days.length < 3) days.push(snoozeDate(days[days.length - 1]))
  const todo = booked.filter(b => b.leads && b.lead_id !== lead?.id)

  if (waLead) return <WhatsAppPromptModal open stage="post_meeting" lead={waLead} profile={profile} variant="tc" onClose={() => onClose?.()} />
  return (
    <TcSheet open onClose={() => !busy && onClose?.()}>
      {view === 'find' && <>
        <h4>Log meeting</h4>
        <p className="lead-in">Type the mobile number. We find the client, or add a new one.</p>
        <label className="search"><Search size={16} strokeWidth={1.6} />
          <input autoFocus inputMode="tel" placeholder="Mobile number or name" aria-label="Mobile number or name" value={q} onChange={e => setQ(e.target.value)} />
        </label>
        {found ? (found.length
          ? <><div className="sh"><b>Found</b></div><div className="list">{found.map(l => (
              <button type="button" key={l.id} className="row" style={{ width: '100%', textAlign: 'left' }} onClick={() => pickLead(l)}>
                <span className="tx"><b>{l.name || l.company}</b><span>{[l.company !== l.name && l.company, l.phone].filter(Boolean).join(' · ')}</span></span><ChevronRight size={16} strokeWidth={1.6} />
              </button>))}</div></>
          : <div className="done" style={{ marginTop: 12 }}><b>Not in your leads</b><span>Add them as a new client.</span></div>)
        : todo.length > 0 && <><div className="sh"><b>Booked today</b></div><div className="list">{todo.map(b => (
            <button type="button" key={b.id} className="row" style={{ width: '100%', textAlign: 'left' }} onClick={() => pickLead(b.leads, b)}>
              <span className="tx"><b>{b.leads.name || b.leads.company}</b><span>{[b.follow_up_time && t12(b.follow_up_time.slice(0, 5)), b.leads.company, b.leads.city].filter(Boolean).join(' · ')}</span></span><ChevronRight size={16} strokeWidth={1.6} />
            </button>))}</div></>}
        <div style={{ marginTop: 12 }}>
          {opt(Plus, 'New client', 'Company, person, city', () => { const d = q.replace(/\D/g, ''); setNc(x => ({ ...x, ph: d.length >= 10 ? d.slice(-10) : x.ph })); setErr(''); setView('new') }, '', true, { background: 'var(--accent-soft, rgba(255,230,0,.14))', color: 'var(--v2-ink-0)' })}
        </div>
      </>}

      {view === 'new' && <>
        {back('find')}
        <h4>New client</h4>
        <label className="fl" htmlFor="ms-ph">Mobile *</label>
        <input id="ms-ph" className="tin num" type="tel" inputMode="tel" placeholder="10-digit mobile" value={nc.ph} onChange={e => setNc(x => ({ ...x, ph: e.target.value }))} />
        <label className="fl" htmlFor="ms-co">Company or shop *</label>
        <input id="ms-co" className="tin" autoComplete="organization" placeholder="e.g. Sunrise Diagnostics" value={nc.co} onChange={e => setNc(x => ({ ...x, co: e.target.value }))} />
        <label className="fl" htmlFor="ms-nm">Person <span style={{ color: 'var(--tcn-muted)' }}>· optional</span></label>
        <input id="ms-nm" className="tin" autoComplete="name" placeholder="e.g. Dr. Mehta" value={nc.name} onChange={e => setNc(x => ({ ...x, name: e.target.value }))} />
        <label className="fl" htmlFor="ms-ct">City *</label>
        <input id="ms-ct" className="tin" value={nc.city} onChange={e => setNc(x => ({ ...x, city: e.target.value }))} />
        <p className="lead-in" style={{ marginTop: 12 }}>Your location is saved with the meeting.</p>
        {errBox}
        <button type="button" className="cta" disabled={busy} onClick={nextFromNew}>{busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Next'}</button>
      </>}

      {view === 'out' && <>
        {!startLead && back(draft ? 'new' : 'find')}
        {who}
        <h4>How did it go?</h4>
        {capped && <p className="note10">This lead already had 3 meetings this month. This one is saved but does not count toward your target.</p>}
        {locBlock && lead && <MeetingLocationBlock block={locBlock.chk} company={lead.company || lead.name} leadId={lead.id} userId={profile.id} pin={locBlock.pin} gps={gps} />}
        {opt(CircleCheck, 'Interested', 'Choose the next step', () => { setErr(''); setView('int') }, 'o-in')}
        {opt(CalendarDays, 'Meet again', 'Owner not there, or needs time', () => openBook('again'), '', true, { background: 'var(--v2-amber-soft, rgba(245,158,11,.14))', color: 'var(--v2-amber, #F59E0B)' })}
        {opt(CircleX, 'Not interested', 'Lead closes', () => quick('ni'), 'o-ni', false)}
        {opt(CalendarClock, 'Maybe later', 'We check in again later', () => quick('later'), '', false, { background: 'var(--tint-purple)', color: 'var(--purple)' })}
        {errBox}
        {busy && <p className="lead-in" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><Loader2 size={14} strokeWidth={1.6} className="spin" />Saving…</p>}
        <button type="button" className="linkbtn" disabled={busy} onClick={() => setView('note')}><MessageSquare size={16} strokeWidth={1.6} />Add a note{note.trim() ? ' · added' : ''}</button>
        {gpsLine}
      </>}

      {view === 'note' && <>
        {back('out')}
        <h4>Note</h4>
        <VoiceInput value={note} onChange={setNote} multiline rows={4} placeholder="What did they say? You can also speak." />
        <button type="button" className="cta" style={{ marginTop: 12 }} onClick={() => setView('out')}>Save note</button>
      </>}

      {view === 'int' && <>
        {back('out')}
        {who}
        <h4>Interested. What next?</h4>
        {opt(FileText, 'Send a quote', 'Form opens with the client filled in', () => intThen('quote'), '', true, { background: 'var(--accent-soft, rgba(255,230,0,.14))', color: 'var(--v2-ink-0)' })}
        {opt(Presentation, 'Show the presentation now', 'Opens full screen', () => intThen('present'), '', true, { background: 'var(--v2-blue-soft, rgba(59,130,246,.14))', color: 'var(--v2-blue, #3B82F6)' })}
        {opt(MessageCircle, 'Send details on WhatsApp', 'Rate card and photos', () => intThen('wa'), '', true, { background: 'var(--v2-green-soft, rgba(16,185,129,.14))', color: 'var(--v2-green, #10B981)' })}
        {opt(CalendarDays, 'Book the next meeting', 'Pick day, time and place', () => openBook('int'), '', true, { background: 'var(--v2-blue-soft, rgba(59,130,246,.14))', color: 'var(--v2-blue, #3B82F6)' })}
        {errBox}
        <button type="button" className="linkbtn" disabled={busy} onClick={() => intThen(null)}>Save without a next step</button>
      </>}

      {view === 'book' && book && <>
        {back(book.from === 'int' ? 'int' : 'out')}
        {who}
        <h4>Next meeting</h4>
        <label className="fl">Day</label>
        <div className="pick">
          {days.map((d, i) => <button type="button" key={d} className={book.date === d ? 'on' : ''} onClick={() => setBook(b => ({ ...b, date: d }))}>{dayLabel(d, i)}</button>)}
          <input type="date" className="tin" style={{ width: 160, height: 40 }} aria-label="Pick a date" min={istTodayISO()} value={days.includes(book.date) ? '' : book.date} onChange={e => e.target.value && setBook(b => ({ ...b, date: e.target.value }))} />
        </div>
        <label className="fl">Time</label>
        <div className="pick">
          {TIMES.map(t => <button type="button" key={t} className={book.time === t ? 'on' : ''} onClick={() => setBook(b => ({ ...b, time: t }))}>{t12(t)}</button>)}
          <input type="time" className="tin" style={{ width: 130, height: 40 }} aria-label="Pick a time" value={TIMES.includes(book.time) ? '' : book.time} onChange={e => e.target.value && setBook(b => ({ ...b, time: e.target.value }))} />
        </div>
        <label className="fl" htmlFor="ms-pl">Place</label>
        <input id="ms-pl" className="tin" placeholder="Their shop" value={book.place} onChange={e => setBook(b => ({ ...b, place: e.target.value }))} />
        {errBox}
        <button type="button" className="cta" style={{ marginTop: 12 }} disabled={busy} onClick={saveBook}>{busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Save meeting'}</button>
      </>}
    </TcSheet>
  )
}
