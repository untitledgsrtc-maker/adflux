// src/components/tc/TcOutcomeSheet.jsx
//
// Telecaller redesign step 4: the 3-button outcome box (design: telecaller_minimal.html
// main() / intr() / times()). Used only by the new /tc/* pages via useTcCallChain.
// PostCallOutcomeModal is NOT edited; the save steps are a copy (utils/tcSaveOutcome).
// Mapping (owner 9 Dec 2026): Not answered -> no_answer, Not interested -> negative (Lost),
// Interested -> positive, Busy -> callback.

import { useEffect, useRef, useState } from 'react'
import { PhoneOff, X, CircleX, CircleCheck, ChevronRight, ChevronLeft, Clock, FileText, MessageCircle, Loader2, CalendarClock, MapPin } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { toastError } from '../v2/Toast'
import { saveTcOutcome, nurtureCheckInDate } from '../../utils/tcSaveOutcome'
import { snoozeDate } from '../../utils/tcFollowUpActions'
import { currentTry, MAX_TRIES, REST_DAYS, REST_MARK, REST_NOTE_PREFIX } from '../../utils/tcTries'
import { istTodayISO, istNowPlusHoursDateTime, istDayOf, istTodayPlusDays } from '../../utils/istDate'
import { fetchLeadChances, BAND_COLOR } from '../../utils/leadChances'
import { findOutgoingCallSeconds } from '../../utils/callLogReader'
import '../../styles/tc-new.css'

export function time12(t) {
  const [h, m] = String(t || '').split(':').map(Number)
  if (Number.isNaN(h)) return ''
  return `${h % 12 || 12}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
const weekday = d => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' })
function nextMonday(today) {
  const d = new Date(`${today}T00:00:00`)
  do d.setDate(d.getDate() + 1); while (d.getDay() !== 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export function timeOptions() {
  const today = istTodayISO()
  const now = istNowPlusHoursDateTime(0)
  const in2 = istNowPlusHoursDateTime(2)
  const nextDay = snoozeDate(today)
  const mon = nextMonday(today)
  const out = in2.date === today && new Date(`${today}T00:00:00`).getDay() !== 0 && in2.time >= '10:00' && in2.time <= '19:30' ? [{ k: '2h', label: 'In 2 hours', date: in2.date, time: in2.time }] : []   // office hours only
  if (now.time < '16:30') out.push({ k: 'eve', label: 'This evening', date: today, time: '17:00' })
  out.push({ k: 'next', label: nextDay === istNowPlusHoursDateTime(24).date ? 'Tomorrow' : weekday(nextDay), date: nextDay, time: '11:00' })
  if (mon !== nextDay) out.push({ k: 'mon', label: 'Monday', date: mon, time: '11:00' })
  return out.sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`))   // clock order
}
// Call length for the header: '45 sec', '2 min 15 sec'.
export function talkText(sec) {
  if (sec == null) return 'call ended'
  if (sec <= 0) return 'not connected'
  const m = Math.floor(sec / 60), r = sec % 60
  return 'talked ' + (m ? `${m} min${r ? ` ${r} sec` : ''}` : `${r} sec`)
}
const initials = n => String(n || '').replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'

// meeting: sales reps get 'Book a meeting' (same two writes as TcLeadV2.saveMeeting / PostCallOutcomeModal).
const MEET_TIMES = ['10:00', '11:00', '14:00', '16:00']   // design book()

export default function TcOutcomeSheet({ open, lead, pendingActivityId, onClose, onSaved, onSettled, meeting = false }) {
  const profile = useAuthStore(s => s.profile)
  const [view, setView] = useState('main')   // main | int | times
  const [timesFor, setTimesFor] = useState('busy')
  const [tries, setTries] = useState(null)   // null until counted, so the 5th try can't save as try 1
  const [triesError, setTriesError] = useState(false)
  const [pick, setPick] = useState('')
  const [mNote, setMNote] = useState('')
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [chance, setChance] = useState(null)   // buying-chance ring; initials until it loads

  useEffect(() => {
    if (!open || !lead?.id) return
    setView('main'); setSaving(false); savingRef.current = false; setTries(null); setTriesError(false)
    setPick(`${snoozeDate(istTodayISO())}T11:00`)   // next workday 11 AM: inside office hours
    setMNote('')
    let off = false
    supabase.from('lead_activities').select('outcome, notes, created_at')
      .eq('lead_id', lead.id).eq('activity_type', 'call').not('outcome', 'is', null)
      .order('created_at', { ascending: false }).limit(100)
      .then(({ data, error }) => {
        if (off) return
        if (error) { setTriesError(true); return }   // leave tries null: Not answered stays disabled
        setTries(currentTry((data || []).map(r => ({ ...r, day: istDayOf(r.created_at) })), istTodayISO()))
      })
    return () => { off = true }
  }, [open, lead?.id])
  // display only, read in parallel: the outcome buttons never wait for it
  useEffect(() => {
    if (!open || !lead?.id) return
    setChance(null)
    let off = false
    fetchLeadChances([{ id: lead.id, stage: lead.stage }]).then(m => { if (!off) setChance(m[lead.id] || null) }).catch(() => {})
    return () => { off = true }
  }, [open, lead?.id, lead?.stage])

  // Call length from the phone's call list (APK only). The box opens while the call is still on, so
  // check every 3 s until this call's row appears (written when the call ends). Display only.
  const [talkSec, setTalkSec] = useState(null)
  useEffect(() => {
    if (!open || !lead?.phone) return
    setTalkSec(null)
    const openedAt = Date.now()
    let off = false, timer = null
    const tick = async () => {
      // read only once she is back in the app (call over); 15 s window so an earlier redial can't match
      const sec = document.visibilityState === 'visible'
        ? await findOutgoingCallSeconds(lead.phone, openedAt, 15_000).catch(() => null) : null
      if (off) return
      if (sec != null) { setTalkSec(sec); return }
      if (Date.now() - openedAt < 10 * 60_000) timer = setTimeout(tick, 3000)
    }
    tick()
    return () => { off = true; clearTimeout(timer) }
  }, [open, lead?.phone])

  // Bottom panel (design): Esc closes, page behind does not scroll. Tapping outside does nothing,
  // so a stray tap can't lose the outcome (the old box had closeOnBackdrop off too).
  // X and Esc slide the panel down before closing (saves close straight away, the toast takes over).
  const [closing, setClosing] = useState(false)
  const closeRef = useRef(null)
  const closingRef = useRef(false)
  closeRef.current = () => { if (closingRef.current) return; closingRef.current = true; setClosing(true); setTimeout(() => { closingRef.current = false; setClosing(false); onClose?.() }, 160) }
  const sheetRef = useRef(null)
  useEffect(() => {
    if (!open) return
    const prevFocus = document.activeElement
    sheetRef.current?.focus()
    const onKey = e => { if (e.key === 'Escape' && !savingRef.current) closeRef.current?.() }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; prevFocus?.focus?.() }
  }, [open])

  if (!open || !lead) return null

  async function save(outcome, follow, extra = {}, opts = {}) {
    if (savingRef.current) return
    if (follow?.date && follow.time) {
      const due = new Date(`${follow.date}T${follow.time}:00+05:30`).getTime()
      if (Number.isFinite(due) && due <= Date.now()) { toastError(new Error('past time'), 'Pick a future time — that time has already passed.'); return }
    }
    savingRef.current = true
    setSaving(true)
    const ok = await saveTcOutcome({ lead, pendingActivityId, userId: profile?.id, outcome, follow, onSettled, ...opts })
    setSaving(false)
    savingRef.current = false
    if (ok) onSaved?.({ outcome, ...extra })
    return ok
  }
  // Booked meeting = open follow-up 'Meeting — ...' + a 'Meeting scheduled' timeline row (left out of counts, section 33).
  async function saveMeeting() {
    const [d, t] = pick.split('T'); const time = (t || '').slice(0, 5); const n = mNote.trim()
    if (!d || !time) return
    const when = `${new Date(d + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${time12(time)}`
    const ok = await save('positive', { date: d, time, note: `Meeting \u2014 ${n || 'booked after call'}` }, {}, { doneMsg: `Meeting booked: ${when}` })
    if (!ok) return
    const { error } = await supabase.from('lead_activities').insert([{ lead_id: lead.id, activity_type: 'meeting', outcome: null, notes: `Meeting scheduled \u00B7 ${d} ${time}${n ? ' \u2014 ' + n : ''}`, created_by: profile?.id }])
    if (error) toastError(error, 'Meeting booked, but the history line did not save.')
  }

  const nextDay = snoozeDate(istTodayISO())
  // Step 5: tries 1-4 call again the next workday; the 5th rests the lead for a month
  // (next workday after today + 30 days, so it drops off her lists until then).
  function saveNoAnswer() {
    if (tries < MAX_TRIES) {
      return save('no_answer', { date: nextDay, time: '', note: `Not answered · try ${tries} of ${MAX_TRIES}` }, {}, { doneMsg: `Try ${tries} of ${MAX_TRIES} saved. Back tomorrow.` })
    }
    const name = lead.name || lead.company || 'Lead'
    return save('no_answer',
      { date: snoozeDate(istTodayPlusDays(REST_DAYS - 1)), time: '10:00', note: `${REST_NOTE_PREFIX} ${MAX_TRIES} tries not answered. Call again.` },
      {}, { note: REST_MARK, doneMsg: `${name}: ${MAX_TRIES} tries done. Resting for a month.` })
  }
  function saveNurture() {
    const name = lead.name || lead.company || 'Lead'
    const nurtureDays = profile?.team_role === 'telecaller' ? 15 : 30
    const when = new Date(`${nurtureCheckInDate(nurtureDays)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
    return save('nurture', null, {}, { nurtureDays, doneMsg: `${name} moved to Nurture. Check-in call on ${when}.` })
  }
  const tOutcome = timesFor === 'int' ? 'positive' : 'callback'
  const who = (
    <div className="who">
      {chance
        ? <span className="bc-ring sm" style={{ '--p': chance.score, '--c': BAND_COLOR[chance.band] }} aria-label={`Buying chance ${chance.score}`}><b className="num">{chance.score}</b></span>
        : <div className="ini t-cb" style={{ width: 48, height: 48, fontSize: 16 }}>{initials(lead.name || lead.company)}</div>}
      <div><b>{lead.name || lead.company || 'Lead'}</b><span>{lead.phone || ''} · <span style={talkSec > 0 ? { color: 'var(--v2-green)', fontWeight: 600 } : undefined}>{talkText(talkSec)}</span></span></div>
    </div>
  )
  const back = to => <button type="button" className="back" onClick={() => setView(to)} disabled={saving}><ChevronLeft size={16} strokeWidth={1.6} />Back</button>

  return (
    <div className={`tc-veil${closing ? ' tc-closing' : ''}`}>
      <div ref={sheetRef} tabIndex={-1} className="tcn outsheet tc-sheet" role="dialog" aria-modal="true" aria-label="How did it go?">
        <div className="sheet-top">
          <span className="grab" aria-hidden="true" />
          <button type="button" className="sheet-x" aria-label="Close" disabled={saving || closing} onClick={() => closeRef.current()}><X size={18} strokeWidth={1.6} /></button>
        </div>
        {view === 'main' && <>
          {who}
          <h4>How did it go?</h4>
          <button type="button" className="opt o-na" disabled={saving || tries == null} onClick={saveNoAnswer}>
            <span className="oi"><PhoneOff size={22} strokeWidth={1.6} /></span>
            <span className="ot"><b>Not answered</b><span>{triesError ? 'Could not check tries. Close and open again.' : tries == null ? 'Checking tries…' : tries >= MAX_TRIES ? `${MAX_TRIES}th try. Lead rests for a month.` : `Try ${tries} of ${MAX_TRIES}. We call again tomorrow.`}</span></span>
          </button>
          <button type="button" className="opt o-ni" disabled={saving} onClick={() => save('negative', null, {}, { doneMsg: `${lead.name || lead.company || 'Lead'} closed as not interested.` })}>
            <span className="oi"><CircleX size={22} strokeWidth={1.6} /></span>
            <span className="ot"><b>Not interested</b><span>Lead closes</span></span>
          </button>
          <button type="button" className="opt o-in" disabled={saving} onClick={() => setView('int')}>
            <span className="oi"><CircleCheck size={22} strokeWidth={1.6} /></span>
            <span className="ot"><b>Interested</b><span>Choose the next step</span></span>
            <span className="chev"><ChevronRight size={18} strokeWidth={1.6} /></span>
          </button>
          <div className="lkrow">
            {/* Maybe later is hidden on a quote lead: it would drop the quote chase. */}
            <button type="button" className="lk" disabled={saving} onClick={() => { setTimesFor('busy'); setView('times') }}>
              <Clock size={16} strokeWidth={1.6} />Busy, call me later
            </button>
            {lead.stage !== 'QuoteSent' && <button type="button" className="lk lk-nu" disabled={saving} onClick={saveNurture}>
              <CalendarClock size={16} strokeWidth={1.6} />Maybe later
            </button>}
          </div>
          {lead.stage !== 'QuoteSent' && <p className="lknote">Maybe later = not now, we call again in {profile?.team_role === 'telecaller' ? 15 : 30} days.</p>}
        </>}

        {view === 'int' && <>
          {back('main')}{who}
          <h4>Interested. What next?</h4>
          <button type="button" className="opt o-q" disabled={saving} onClick={() => save('positive', { date: nextDay, time: '', note: 'Interested · check the quote' }, { quote: true })}>
            <span className="oi"><FileText size={22} strokeWidth={1.6} /></span>
            <span className="ot"><b>Send a quote</b><span>Form opens with the lead filled in</span></span>
            <span className="chev"><ChevronRight size={18} strokeWidth={1.6} /></span>
          </button>
          <button type="button" className="opt o-wa" disabled={saving} onClick={() => save('positive', { date: nextDay, time: '', note: 'Interested · sent details on WhatsApp' }, { whatsapp: true })}>
            <span className="oi"><MessageCircle size={22} strokeWidth={1.6} /></span>
            <span className="ot"><b>Send details on WhatsApp</b><span>Rate card and photos</span></span>
          </button>
          {meeting && <button type="button" className="opt o-cb" disabled={saving} onClick={() => setView('meet')}>
            <span className="oi"><MapPin size={22} strokeWidth={1.6} /></span>
            <span className="ot"><b>Book a meeting</b><span>Pick the day and time</span></span>
            <span className="chev"><ChevronRight size={18} strokeWidth={1.6} /></span>
          </button>}
          <button type="button" className="opt o-cb" disabled={saving} onClick={() => { setTimesFor('int'); setView('times') }}>
            <span className="oi"><Clock size={22} strokeWidth={1.6} /></span>
            <span className="ot"><b>Call back at a time</b><span>Pick when</span></span>
            <span className="chev"><ChevronRight size={18} strokeWidth={1.6} /></span>
          </button>
        </>}

        {view === 'meet' && (() => {
          // Design book(): Day chips, Time chips, Place. Same save as before (place goes in the note, read back by placeOf).
          const [pd, pt0] = pick.split('T'); const pt = (pt0 || '').slice(0, 5)
          const days = [snoozeDate(istTodayISO())]
          while (days.length < 3) days.push(snoozeDate(days[days.length - 1]))
          const tom = istTodayPlusDays(1)
          const dayName = d => d === tom ? 'Tomorrow' : new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' })
          const set = (d, t) => setPick(`${d || pd}T${t || pt}`)
          return <>
            {back('int')}{who}
            <h4>Next meeting</h4>
            <label className="fl">Day</label>
            <div className="pick">
              {days.map(d => <button type="button" key={d} className={pd === d ? 'on' : ''} aria-pressed={pd === d} onClick={() => set(d)}>{dayName(d)}</button>)}
              <input type="date" className="tin" style={{ width: 160, height: 44 }} aria-label="Pick a date" min={istTodayISO()} value={days.includes(pd) ? '' : pd} onChange={e => e.target.value && set(e.target.value)} />
            </div>
            <label className="fl">Time</label>
            <div className="pick">
              {MEET_TIMES.map(t => <button type="button" key={t} className={pt === t ? 'on' : ''} aria-pressed={pt === t} onClick={() => set(null, t)}>{time12(t)}</button>)}
              <input type="time" className="tin" style={{ width: 130, height: 44 }} aria-label="Pick a time" value={MEET_TIMES.includes(pt) ? '' : pt} onChange={e => e.target.value && set(null, e.target.value)} />
            </div>
            <label className="fl" htmlFor="tc-mnote">Place</label>
            <input className="tin" id="tc-mnote" placeholder="Their shop" value={mNote} onChange={e => setMNote(e.target.value)} />
            <button type="button" className="cta" style={{ height: 52, fontSize: 16, marginTop: 12 }} disabled={saving || !pd || !pt} onClick={saveMeeting}>
              {saving ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Save meeting'}
            </button>
          </>
        })()}

        {view === 'times' && <>
          {back(timesFor === 'int' ? 'int' : 'main')}{who}
          <h4>{timesFor === 'int' ? 'When to call back?' : 'Busy. When to call?'}</h4>
          <div className="tgrid">
            {timeOptions().map(o => (
              <button key={o.k} type="button" className="tbtn" disabled={saving} onClick={() => save(tOutcome, { date: o.date, time: o.time }, {}, { doneMsg: `Call-back booked: ${o.label}, ${time12(o.time)}` })}>
                {o.label}<small>{time12(o.time)}</small>
              </button>
            ))}
          </div>
          <label className="fl" htmlFor="tc-tpick">Or pick a time</label>
          <input className="tin" id="tc-tpick" type="datetime-local" value={pick} onChange={e => setPick(e.target.value)} />
          <button type="button" className="cta" style={{ height: 52, fontSize: 16 }} disabled={saving || !pick}
            onClick={() => { const [d, t] = pick.split('T'); save(tOutcome, { date: d, time: (t || '').slice(0, 5) }, {}, { doneMsg: `Call-back booked: ${new Date(d + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${time12((t || '').slice(0, 5))}` }) }}>
            {saving ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Save call-back'}
          </button>
        </>}
      </div>
    </div>
  )
}
