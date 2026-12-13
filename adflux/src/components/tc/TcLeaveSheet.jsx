// Leave request as a bottom sheet (design telecaller_minimal.html tcLeaveForm / sales leave form).
// Same rows as RequestLeaveModal (RepDayTools): one 'leaves' row per working day, status pending,
// is_paid_request false. Paid / Unpaid is left to HR on approval (rep-side pay pick needs owner OK).
import { useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import Sheet from './TcSheet'
import { supabase } from '../../lib/supabase'
import { buildLeaveDates } from '../../utils/leaveDates'
import { istTodayISO } from '../../utils/istDate'

const TYPES = [['personal', 'Personal'], ['sick', 'Sick'], ['vacation', 'Vacation'], ['bereavement', 'Bereavement'], ['other', 'Other']]

export default function TcLeaveSheet({ userId, onClose, onSaved }) {
  const [date, setDate] = useState(istTodayISO())
  const [end, setEnd] = useState('')
  const [type, setType] = useState('personal')
  const [half, setHalf] = useState(false)
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)   // §47 latch

  async function send() {
    if (busyRef.current) return
    if (!date) return setErr('Pick a date.')
    if (!reason.trim()) return setErr('Write a short reason.')
    const dates = buildLeaveDates(date, end)
    if (!dates.length) return setErr('No working days in that range (Sundays are skipped).')
    const range = dates.length > 1
    busyRef.current = true; setBusy(true); setErr('')
    let saved = 0, hardErr = null
    try {
      for (const d of dates) {
        const { error } = await supabase.from('leaves').insert({
          user_id: userId, leave_date: d, leave_type: type, reason: reason.trim(), status: 'pending',
          is_half_day: range ? false : half, is_paid_request: false, created_by: userId,
        })
        if (!error) { saved++; continue }
        if (error.code === '23505') continue
        hardErr = error; break
      }
    } catch { hardErr = { message: 'Check the internet and try again.' } }
    busyRef.current = false; setBusy(false)
    if (hardErr) return setErr('Could not send. ' + (hardErr.message || ''))
    if (!saved) return setErr('You already have leave on those dates.')
    onSaved?.()
  }

  return (
    <Sheet open onClose={() => !busy && onClose?.()} title="Request leave">
      <div className="tcn tcl-sheet">
        <div><label className="fl" htmlFor="lv-d">Date</label>
          <input id="lv-d" className="tin" type="date" min={istTodayISO()} value={date} onChange={e => setDate(e.target.value)} /></div>
        <div><label className="fl" htmlFor="lv-e">Last day, if more than one day</label>
          <input id="lv-e" className="tin" type="date" min={date} value={end} onChange={e => setEnd(e.target.value)} /></div>
        <div><span className="fl">Type</span>
          <div className="pick">{TYPES.map(([k, l]) => <button key={k} type="button" className={type === k ? 'on' : ''} aria-pressed={type === k} onClick={() => setType(k)}>{l}</button>)}</div></div>
        {!end && <div><span className="fl">Length</span>
          <div className="pick">{[[false, 'Full day'], [true, 'Half day']].map(([v, l]) => <button key={l} type="button" className={half === v ? 'on' : ''} aria-pressed={half === v} onClick={() => setHalf(v)}>{l}</button>)}</div></div>}
        <div><label className="fl" htmlFor="lv-r">Reason</label>
          <input id="lv-r" className="tin" placeholder="e.g. Family function" value={reason} onChange={e => setReason(e.target.value)} /></div>
        {err && <p className="tcl-err" role="alert">{err}</p>}
        <button type="button" className="cta" disabled={busy} onClick={send}>{busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Send to HR'}</button>
      </div>
    </Sheet>
  )
}
