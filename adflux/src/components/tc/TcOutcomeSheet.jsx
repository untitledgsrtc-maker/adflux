// src/components/tc/TcOutcomeSheet.jsx
//
// Telecaller redesign step 4: the 3-button outcome box (design: telecaller_minimal.html
// main() / intr() / times()). Used only by the new /tc/* pages via useTcCallChain.
// PostCallOutcomeModal is NOT edited; the save steps are a copy (utils/tcSaveOutcome).
// Mapping (owner 9 Dec 2026): Not answered -> no_answer, Not interested -> negative (Lost),
// Interested -> positive, Busy -> callback.

import { useEffect, useRef, useState } from 'react'
import { PhoneOff, X, Check, ChevronRight, ChevronLeft, Clock, FileText, MessageCircle, Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import Modal from '../v2/primitives/Modal'
import { toastError } from '../v2/Toast'
import { saveTcOutcome } from '../../utils/tcSaveOutcome'
import { snoozeDate } from '../../utils/tcFollowUpActions'
import { currentTry, MAX_TRIES, REST_DAYS, REST_MARK, REST_NOTE_PREFIX } from '../../utils/tcTries'
import { istTodayISO, istNowPlusHoursDateTime, istDayOf, istTodayPlusDays } from '../../utils/istDate'
import '../../styles/tc-new.css'

function time12(t) {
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
function timeOptions() {
  const today = istTodayISO()
  const now = istNowPlusHoursDateTime(0)
  const in2 = istNowPlusHoursDateTime(2)
  const nextDay = snoozeDate(today)
  const mon = nextMonday(today)
  const out = in2.date === today ? [{ k: '2h', label: 'In 2 hours', date: in2.date, time: in2.time }] : []   // no 1 AM call-backs
  if (now.time < '16:30') out.push({ k: 'eve', label: 'This evening', date: today, time: '17:00' })
  out.push({ k: 'next', label: nextDay === istNowPlusHoursDateTime(24).date ? 'Tomorrow' : weekday(nextDay), date: nextDay, time: '11:00' })
  if (mon !== nextDay) out.push({ k: 'mon', label: 'Monday', date: mon, time: '11:00' })
  return out
}
const initials = n => String(n || '').replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'

export default function TcOutcomeSheet({ open, lead, pendingActivityId, onClose, onSaved }) {
  const profile = useAuthStore(s => s.profile)
  const [view, setView] = useState('main')   // main | int | times
  const [timesFor, setTimesFor] = useState('busy')
  const [tries, setTries] = useState(null)   // null until counted, so the 5th try can't save as try 1
  const [triesError, setTriesError] = useState(false)
  const [pick, setPick] = useState('')
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)

  useEffect(() => {
    if (!open || !lead?.id) return
    setView('main'); setSaving(false); savingRef.current = false; setTries(null); setTriesError(false)
    const s = istNowPlusHoursDateTime(3); setPick(`${s.date}T${s.time}`)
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

  if (!open || !lead) return null

  async function save(outcome, follow, extra = {}, opts = {}) {
    if (savingRef.current) return
    if (follow?.date && follow.time) {
      const due = new Date(`${follow.date}T${follow.time}:00+05:30`).getTime()
      if (Number.isFinite(due) && due <= Date.now()) { toastError(new Error('past time'), 'Pick a future time — that time has already passed.'); return }
    }
    savingRef.current = true
    setSaving(true)
    const ok = await saveTcOutcome({ lead, pendingActivityId, userId: profile?.id, outcome, follow, ...opts })
    setSaving(false)
    savingRef.current = false
    if (ok) onSaved?.({ outcome, ...extra })
  }

  const nextDay = snoozeDate(istTodayISO())
  // Step 5: tries 1-4 call again the next workday; the 5th rests the lead for a month
  // (next workday after today + 30 days, so it drops off her lists until then).
  function saveNoAnswer() {
    if (tries < MAX_TRIES) {
      return save('no_answer', { date: nextDay, time: '', note: `Not answered · try ${tries} of ${MAX_TRIES}` })
    }
    const name = lead.name || lead.company || 'Lead'
    return save('no_answer',
      { date: snoozeDate(istTodayPlusDays(REST_DAYS - 1)), time: '10:00', note: `${REST_NOTE_PREFIX} ${MAX_TRIES} tries not answered. Call again.` },
      {}, { note: REST_MARK, doneMsg: `${name}: ${MAX_TRIES} tries done. Resting for a month.` })
  }
  const tOutcome = timesFor === 'int' ? 'positive' : 'callback'
  const who = (
    <div className="who">
      <div className="ini t-cb" style={{ width: 48, height: 48, fontSize: 16 }}>{initials(lead.name || lead.company)}</div>
      <div><b>{lead.name || lead.company || 'Lead'}</b><span>{lead.phone || ''} · call ended</span></div>
    </div>
  )
  const back = to => <button type="button" className="back" onClick={() => setView(to)} disabled={saving}><ChevronLeft size={16} strokeWidth={1.6} />Back</button>

  return (
    <Modal open onClose={() => !saving && onClose?.()} title="How did it go?" size="sm" closeOnBackdrop={false}>
      <div className="tcn outsheet">
        {view === 'main' && <>
          {who}
          <button type="button" className="opt o-na" disabled={saving || tries == null} onClick={saveNoAnswer}>
            <span className="oi"><PhoneOff size={22} strokeWidth={1.6} /></span>
            <span className="ot"><b>Not answered</b><span>{triesError ? 'Could not check tries. Close and open again.' : tries == null ? 'Checking tries…' : tries >= MAX_TRIES ? `${MAX_TRIES}th try. Lead rests for a month.` : `Try ${tries} of ${MAX_TRIES}. We call again tomorrow.`}</span></span>
          </button>
          <button type="button" className="opt o-ni" disabled={saving} onClick={() => save('negative', null)}>
            <span className="oi"><X size={22} strokeWidth={1.6} /></span>
            <span className="ot"><b>Not interested</b><span>Lead closes</span></span>
          </button>
          <button type="button" className="opt o-in" disabled={saving} onClick={() => setView('int')}>
            <span className="oi"><Check size={22} strokeWidth={1.6} /></span>
            <span className="ot"><b>Interested</b><span>Choose the next step</span></span>
            <span className="chev"><ChevronRight size={18} strokeWidth={1.6} /></span>
          </button>
          <button type="button" className="linkbtn" disabled={saving} onClick={() => { setTimesFor('busy'); setView('times') }}>
            <Clock size={16} strokeWidth={1.6} />Busy, call me later
          </button>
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
          <button type="button" className="opt o-cb" disabled={saving} onClick={() => { setTimesFor('int'); setView('times') }}>
            <span className="oi"><Clock size={22} strokeWidth={1.6} /></span>
            <span className="ot"><b>Call back at a time</b><span>Pick when</span></span>
            <span className="chev"><ChevronRight size={18} strokeWidth={1.6} /></span>
          </button>
        </>}

        {view === 'times' && <>
          {back(timesFor === 'int' ? 'int' : 'main')}{who}
          <h4>{timesFor === 'int' ? 'When to call back?' : 'Busy. When to call?'}</h4>
          <div className="tgrid">
            {timeOptions().map(o => (
              <button key={o.k} type="button" className="tbtn" disabled={saving} onClick={() => save(tOutcome, { date: o.date, time: o.time })}>
                {o.label}<small>{time12(o.time)}</small>
              </button>
            ))}
          </div>
          <label className="fl" htmlFor="tc-tpick">Or pick a time</label>
          <input className="tin" id="tc-tpick" type="datetime-local" value={pick} onChange={e => setPick(e.target.value)} />
          <button type="button" className="cta" style={{ height: 52, fontSize: 16 }} disabled={saving || !pick}
            onClick={() => { const [d, t] = pick.split('T'); save(tOutcome, { date: d, time: (t || '').slice(0, 5) }) }}>
            {saving ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Save call-back'}
          </button>
        </>}
      </div>
    </Modal>
  )
}
