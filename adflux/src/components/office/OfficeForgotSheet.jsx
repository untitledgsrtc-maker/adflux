// "Add forgotten time" (design office_simple.html forgot()), Safika trial. Same work_add_manual_time save as the old
// My Work hours tab: goes to the head / HR for approval. AM / PM are chips, so 2:10 PM can no longer go in as 2:10 AM.
import { useRef, useState } from 'react'
import { Send } from 'lucide-react'
import { workRpc } from '../../utils/workFinish'
import { toastError, toastSuccess } from '../v2/Toast'
import { confirmDialog } from '../v2/ConfirmDialog'
import { istTodayISO } from '../../utils/istDate'
import { addDaysISO } from '../../utils/workUtils'
import { fmtDay } from './officeDates'
import OfficeSheet from './OfficeSheet'

// "2:10" + PM -> 850 (minutes of the day); null when it is not a real time.
export const toMin = (txt, pm) => {
  const m = String(txt || '').trim().match(/^(\d{1,2})(?:[:.](\d{2}))?$/)
  if (!m) return null
  const h = Number(m[1]); const mi = Number(m[2] || 0)
  if (h < 1 || h > 12 || mi > 59) return null
  return ((h % 12) + (pm ? 12 : 0)) * 60 + mi
}
const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

export default function OfficeForgotSheet({ projects, onClose, onSent }) {
  const today = istTodayISO()
  const days = Array.from({ length: 7 }, (_, k) => addDaysISO(today, -k))
  const [day, setDay] = useState(today)
  const [from, setFrom] = useState(''); const [fromPm, setFromPm] = useState(null)   // AM / PM must be picked, never defaulted
  const [to, setTo] = useState(''); const [toPm, setToPm] = useState(null)
  const [project, setProject] = useState('')
  const [label, setLabel] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const latch = useRef(false)

  const send = async () => {
    if (latch.current) return
    if (!label.trim()) return setErr('Say what you did.')
    if (fromPm == null || toPm == null) return setErr('Pick AM or PM for both times.')
    const a = toMin(from, fromPm); const b = toMin(to, toPm)
    if (a == null || b == null) return setErr('Write times like 2:10.')
    if (b <= a) return setErr('The end must be after the start. Nothing was sent; your text is kept.')
    if (b - a > 12 * 60) return setErr('Up to 12 hours at a time.')
    const nowMin = (() => { const [h, m] = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).split(':').map(Number); return h * 60 + m })()
    if (day === today && b > nowMin) return setErr('That time has not come yet today.')
    if (!project) return setErr('Pick a client.')
    setErr('')
    latch.current = true; setBusy(true)
    try {
      // Server refuses a start before 7 AM unless she says yes to it (Phase 520), same as the old page's second question.
      let early = false
      if (a < 7 * 60 && b < 12 * 60) {
        if (!(await confirmDialog({ title: 'Send as AM?', message: `${from} AM is early morning. Only send it if you really worked then.`, confirmLabel: 'Yes, it is AM', cancelLabel: 'Go back' }))) return
        early = true
      } else if (a < 7 * 60) early = true   // runs past noon: can only be AM-start work (Phase 521)
      const { error } = await workRpc('work_add_manual_time', {
        p_project: project, p_label: label.trim(), p_start: `${day}T${hhmm(a)}:00+05:30`, p_end: `${day}T${hhmm(b)}:00+05:30`, p_note: null,
        ...(early ? { p_early_ok: true } : {}),
      })
      if (error) throw error
      toastSuccess('Sent to your head. See it in My requests.')
      onSent()
    } catch (e) { toastError(e, 'Could not send.') } finally { latch.current = false; setBusy(false) }
  }

  const ampm = (pm, set) => <div className="chips" style={{ flex: 'none', flexWrap: 'nowrap' }}>
    <button type="button" className={`chip${pm === false ? ' on' : ''}`} onClick={() => set(false)}>AM</button>
    <button type="button" className={`chip${pm === true ? ' on' : ''}`} onClick={() => set(true)}>PM</button>
  </div>
  return (
    <OfficeSheet title="Add forgotten time" onClose={onClose} foot={<>
      <button type="button" className="btn o" onClick={onClose}>Cancel</button>
      <button type="button" className="btn y" disabled={busy} onClick={send}><Send size={18} strokeWidth={1.6} aria-hidden="true" />Send</button>
    </>}>
      <div className="lbl">Day</div>
      <div className="chips">{days.map((d, k) => <button key={d} type="button" className={`chip${day === d ? ' on' : ''}`} onClick={() => setDay(d)}>{k === 0 ? 'Today' : k === 1 ? 'Yesterday' : fmtDay(d)}</button>)}</div>
      <div className="lbl">From and to</div>
      <div style={{ display: 'flex', gap: 8 }}><input className="fld" value={from} inputMode="decimal" placeholder="2:10" aria-label="From" onChange={(e) => setFrom(e.target.value)} />{ampm(fromPm, setFromPm)}</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><input className="fld" value={to} inputMode="decimal" placeholder="2:40" aria-label="To" onChange={(e) => setTo(e.target.value)} />{ampm(toPm, setToPm)}</div>
      <div className="lbl">Client</div>
      <select className="fld" value={project} aria-label="Client" onChange={(e) => setProject(e.target.value)}>
        <option value="">Pick a client</option>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <div className="lbl">What</div>
      <input className="fld" value={label} maxLength={80} placeholder="Client call, meeting..." aria-label="What" onChange={(e) => setLabel(e.target.value)} />
      <div className="err" role="alert">{err}</div>
      <p className="note">Up to 12 hours, last 7 days. Your head approves it. It stays in My requests on the My hours page.</p>
    </OfficeSheet>
  )
}
