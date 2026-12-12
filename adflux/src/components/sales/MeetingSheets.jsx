// src/components/sales/MeetingSheets.jsx
//
// Booked-meeting sheets for the sales trial pages (design sales_minimal.html directions() / resched() /
// cancelAsk()): Directions, Move this meeting, Cancel this meeting. Moved out of SalesTodayV2 (Phase 853)
// so Today and Follow-ups share one copy. A booking = an open follow_ups row whose note starts "Meeting";
// pass it as fu with fu.leads = its lead (id, name, company, city).

import { useState } from 'react'
import { Navigation, Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import Modal from '../tc/TcSheet'
import { pushToast } from '../v2/Toast'
import { scheduleFollowUpAlarm, cancelFollowUpAlarm } from '../../utils/scheduleFollowUpAlarm'
import { openExternalUrl } from '../../utils/openExternal'
import { istTodayISO } from '../../utils/istDate'
import { BAND_COLOR } from '../../utils/leadChances'
import { snoozeDate } from '../../utils/tcFollowUpActions'

const MOVE_TIMES = ['12:00', '15:00', '16:00', '18:00']   // design resched()
export const placeOf = (f) => (f?.note || '').replace(/^Meeting\s*[—-]\s*/, '').replace(/^booked after meeting$/, '')
const leadName = (l) => l?.name || l?.company || 'Lead'
const mapsUrl = (l, place) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([place || l.company || l.name, l.city].filter(Boolean).join(', '))}`
const shortDay = (ymd) => new Date(ymd + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
function time12(t) {
  if (!t) return ''
  const [h, m] = String(t).split(':').map(Number)
  if (Number.isNaN(h)) return ''
  return `${h % 12 || 12}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

// open = { kind: 'dir' | 'move' | 'cancel', fu } or null. chance = { [leadId]: { score, band } }.
export default function MeetingSheets({ open, setOpen, chance = {}, onChanged }) {
  const profile = useAuthStore(s => s.profile)
  const [move, setMove] = useState(null)   // { date, time } while the Move sheet is open
  const [busy, setBusy] = useState(false)
  const fu = open?.fu
  const kind = open?.kind
  const when = move || (fu ? { date: fu.follow_up_date, time: (fu.follow_up_time || '').slice(0, 5) } : null)
  const close = () => { if (!busy) { setOpen(null); setMove(null) } }

  const moveDays = [istTodayISO(), snoozeDate(istTodayISO())]
  while (moveDays.length < 3) moveDays.push(snoozeDate(moveDays[moveDays.length - 1]))
  const tomorrowIso = (() => { const t = new Date(`${istTodayISO()}T00:00:00`); t.setDate(t.getDate() + 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}` })()
  const dayName = (d, i) => i === 0 ? 'Today' : d === tomorrowIso ? 'Tomorrow' : new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' })
  const pick = (p) => setMove({ ...when, ...p })

  async function saveMove() {
    const d = when?.date, time = (when?.time || '').slice(0, 5)
    if (!d || !time) { pushToast('Pick a day and time first.', 'danger'); return }
    if (new Date(`${d}T${time}:00+05:30`).getTime() <= Date.now()) { pushToast('That time has already gone. Pick a later time.', 'danger'); return }
    setBusy(true)
    const { data: upd, error } = await supabase.from('follow_ups').update({ follow_up_date: d, follow_up_time: time }).eq('id', fu.id).select('id')
    setBusy(false)
    if (error || !upd?.length) { pushToast(error?.message || 'Could not move the meeting.', 'danger'); return }
    cancelFollowUpAlarm(fu.id).catch(() => {})
    scheduleFollowUpAlarm({ id: fu.id, lead_id: fu.lead_id, lead_name: leadName(fu.leads), follow_up_date: d, follow_up_time: time, note: fu.note }).catch(() => {})
    pushToast(d === istTodayISO() ? `Moved to ${time12(time)} today.` : `Meeting moved to ${shortDay(d)}, ${time12(time)}.`, 'success')
    setOpen(null); setMove(null); onChanged?.()
  }

  // Design cancelAsk: the booking closes; the "Meeting scheduled" history row stays on the lead.
  async function cancelMeeting() {
    setBusy(true)
    const { error } = await supabase.from('follow_ups').update({ is_done: true, done_at: new Date().toISOString() }).eq('id', fu.id)
    if (!error) {
      cancelFollowUpAlarm(fu.id).catch(() => {})
      const { error: nErr } = await supabase.from('lead_activities').insert([{ lead_id: fu.lead_id, activity_type: 'note', notes: `Meeting cancelled · was ${fu.follow_up_date} ${(fu.follow_up_time || '').slice(0, 5)}`.trim(), created_by: profile.id }])
      if (nErr) pushToast('Meeting cancelled, but the history note could not be saved.', 'danger')
    }
    setBusy(false)
    if (error) { pushToast(error.message || 'Could not cancel the meeting.', 'danger'); return }
    pushToast('Meeting cancelled. It stays in the lead\'s history.', 'success')
    setOpen(null); onChanged?.()
  }

  const c = fu ? chance[fu.leads?.id] : null
  return (
    <>
      <Modal open={kind === 'dir'} onClose={close} size="sm">
        {kind === 'dir' && <div className="tcn tcl-sheet">
          <h4>{leadName(fu.leads)}</h4>
          <p className="lead-in">{[placeOf(fu) || fu.leads.company, fu.leads.city].filter(Boolean).join(' · ')}</p>
          <button type="button" className="cta" onClick={() => { openExternalUrl(mapsUrl(fu.leads, placeOf(fu))); setOpen(null) }}><Navigation size={18} strokeWidth={1.6} />Open in Google Maps</button>
        </div>}
      </Modal>

      <Modal open={kind === 'move'} onClose={close} size="sm">
        {kind === 'move' && <div className="tcn tcl-sheet">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <span className="bc-ring" style={{ '--p': c?.score || 0, '--c': c ? BAND_COLOR[c.band] : 'var(--v2-line)' }}
              aria-label={c ? `Buying chance ${c.score}, ${c.band}` : 'Buying chance loading'}><b className="num">{c ? c.score : ''}</b></span>
            <div style={{ minWidth: 0 }}><h2 style={{ fontSize: 18 }}>{leadName(fu.leads)}</h2><div className="meta">{[fu.leads.company !== fu.leads.name && fu.leads.company, fu.leads.city].filter(Boolean).join(' · ')}</div></div>
          </div>
          <h4>Move this meeting</h4>
          <label className="fl">Day</label>
          <div className="pick">
            {moveDays.map((d, i) => <button type="button" key={d} className={when.date === d ? 'on' : ''} onClick={() => pick({ date: d })}>{dayName(d, i)}</button>)}
            <input type="date" className="tin" style={{ width: 160, height: 40 }} aria-label="Pick a date" min={istTodayISO()} value={moveDays.includes(when.date) ? '' : when.date} onChange={e => e.target.value && pick({ date: e.target.value })} />
          </div>
          <label className="fl">Time</label>
          <div className="pick">
            {MOVE_TIMES.map(t => <button type="button" key={t} className={when.time === t ? 'on' : ''} onClick={() => pick({ time: t })}>{time12(t)}</button>)}
            <input type="time" className="tin" style={{ width: 130, height: 40 }} aria-label="Pick a time" value={MOVE_TIMES.includes(when.time) ? '' : when.time} onChange={e => e.target.value && pick({ time: e.target.value })} />
          </div>
          <button type="button" className="cta" disabled={busy} onClick={saveMove}>{busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Save'}</button>
          <button type="button" className="linkbtn" disabled={busy} onClick={() => { setMove(null); setOpen({ kind: 'cancel', fu }) }}>Cancel meeting</button>
        </div>}
      </Modal>

      <Modal open={kind === 'cancel'} onClose={close} size="sm">
        {kind === 'cancel' && <div className="tcn tcl-sheet">
          <h4>Cancel this meeting?</h4>
          <p className="lead-in">It stays in the lead's history. You can book again any time.</p>
          <button type="button" className="cta danger" disabled={busy} onClick={cancelMeeting}>{busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Cancel meeting'}</button>
          <button type="button" className="linkbtn" disabled={busy} onClick={close}>Keep it</button>
        </div>}
      </Modal>
    </>
  )
}
