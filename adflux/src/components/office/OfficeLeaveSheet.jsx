// Phase 977: "Ask for leave" on the office Me page, in the office sheet design.
// Same saves as RequestLeaveModal (RepDayTools.jsx): one pending leaves row per working day, Sundays skipped,
// half day only for a single day, is_paid_request false (section 78). Keep the two identical.
import { useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { buildLeaveDates } from '../../utils/leaveDates'
import { istTodayISO } from '../../utils/istDate'
import OfficeSheet from './OfficeSheet'

const TYPES = [['sick', 'Sick'], ['personal', 'Personal'], ['vacation', 'Vacation'], ['bereavement', 'Bereavement'], ['other', 'Other']]

export default function OfficeLeaveSheet({ userId, onClose, onSaved }) {
  const [from, setFrom] = useState(istTodayISO())
  const [to, setTo] = useState('')
  const [type, setType] = useState('personal')
  const [reason, setReason] = useState('')
  const [half, setHalf] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const latch = useRef(false)

  const send = async () => {
    if (latch.current) return
    if (!from) return setErr('Pick a start day.')
    const dates = buildLeaveDates(from, to)
    if (!dates.length) return setErr('No working days in that range (Sundays are skipped).')
    latch.current = true; setBusy(true); setErr('')
    const many = dates.length > 1
    let saved = 0, hard = null
    for (const d of dates) {
      const { error } = await supabase.from('leaves').insert({
        user_id: userId, leave_date: d, leave_type: type, reason: reason.trim() || null, status: 'pending',
        is_half_day: many ? false : half, is_paid_request: false, created_by: userId,
      })
      if (!error) { saved++; continue }
      if (error.code === '23505') continue   // already asked for that day
      hard = error; break
    }
    latch.current = false; setBusy(false)
    if (hard) return setErr(hard.message || 'That did not save. Try again.')
    if (!saved) return setErr('You already asked for leave on those days.')
    onSaved()
  }

  return (
    <OfficeSheet title="Ask for leave" onClose={onClose} foot={<>
      <button type="button" className="btn o" onClick={onClose}>Cancel</button>
      <button type="button" className="btn y" disabled={busy} onClick={send}><Check size={18} strokeWidth={1.6} aria-hidden="true" />Send to HR</button></>}>
      <div className="lbl">From</div>
      <input className="fld" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
      <div className="lbl" style={{ marginTop: 12 }}>To (leave empty for one day)</div>
      <input className="fld" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} aria-label="To" />
      <div className="lbl" style={{ marginTop: 12 }}>Type</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {TYPES.map(([k, l]) => <button key={k} type="button" className={`chip${type === k ? ' on' : ''}`} aria-pressed={type === k} onClick={() => setType(k)}>{l}</button>)}
      </div>
      {!to && <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="button" className={`chip${!half ? ' on' : ''}`} aria-pressed={!half} onClick={() => setHalf(false)}>Full day</button>
        <button type="button" className={`chip${half ? ' on' : ''}`} aria-pressed={half} onClick={() => setHalf(true)}>Half day</button>
      </div>}
      <div className="lbl" style={{ marginTop: 12 }}>Reason (optional)</div>
      <input className="fld" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Family wedding, doctor..." aria-label="Reason" />
      {err && <div className="err" role="alert">{err}</div>}
      <p className="note">HR approves your leave. You get a message when it is done.</p>
    </OfficeSheet>
  )
}
