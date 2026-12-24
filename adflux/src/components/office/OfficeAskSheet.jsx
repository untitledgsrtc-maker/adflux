// New office "Ask someone" sheet (design office_simple.html askSome), Safika trial. Saves exactly like the old NewTaskModal:
// once = work_create_task, repeating = work_save_template (server has daily / weekly / monthly; no quarterly).
import { useRef, useState } from 'react'
import { Send } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { toastError, toastSuccess } from '../v2/Toast'
import { istTodayISO } from '../../utils/istDate'
import { addDaysISO } from '../../utils/workUtils'
import { fmtDay, nextMonday } from './officeDates'
import { isoDow, firstMatching } from '../../utils/workRepeat'
import OfficeSheet from './OfficeSheet'
import OfficePeoplePick, { niceName } from './OfficePeoplePick'

const REPEATS = [['once', 'Once'], ['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly']]

export default function OfficeAskSheet({ users, projects, meId, daily, to: start = meId, onClose, onCreated }) {
  const today = istTodayISO()
  const tomorrow = addDaysISO(today, 1)
  const monday = nextMonday(today)
  const [tos, setTos] = useState(start ? [start] : [])   // owner 16 Dec 2026: one job can go to several people (server max 12)
  const pick = (id) => setTos((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]))
  const [title, setTitle] = useState('')
  const [project, setProject] = useState('')
  const [day, setDay] = useState(today)
  // Design fills in 5:00 PM; after 5 PM that would be a passed time for today, so start empty then.
  const [tTyped, setTTyped] = useState(() => (new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }) < '17' ? '5:00' : ''))
  const [ampm, setAmpm] = useState('PM')
  // Typed "5" / "5:30" + AM/PM -> "17:30"; '' when empty, null when it can't be read.
  const time = (() => { const m = tTyped.trim().match(/^(\d{1,2})(?:[:.](\d{2}))?$/); if (!tTyped.trim()) return ''; if (!m || +m[1] < 1 || +m[1] > 12 || +(m[2] || 0) > 59) return null; return `${String((+m[1] % 12) + (ampm === 'PM' ? 12 : 0)).padStart(2, '0')}:${m[2] || '00'}` })()
  const [repeat, setRepeat] = useState(daily ? 'daily' : 'once')
  const [stop, setStop] = useState('never')
  const [times, setTimes] = useState(10)
  const [endDate, setEndDate] = useState(`${Number(today.slice(0, 4)) + (today.slice(5, 7) > '03' ? 1 : 0)}-03-31`)   // design default: end of the year, 31 Mar
  const [urgent, setUrgent] = useState(false)
  const [proof, setProof] = useState(false)   // Phase 952: they must attach a screenshot to finish
  const [steps, setSteps] = useState('')   // checklist, one step per line (same as the old Ask form)
  const stepList = steps.split('\n').map((x) => x.trim()).filter(Boolean)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const latch = useRef(false)
  const me = tos.length === 1 && tos[0] === meId
  const head = me ? (repeat === 'once' ? 'New job for me' : 'New daily duty') : 'Ask someone'
  const firstName = (id) => (id === meId ? 'you' : niceName(users.find((u) => u.id === id)?.name || 'Someone').split(' ')[0])
  const names = (ids) => (ids.length <= 3 ? ids.map(firstName).join(', ') : `${ids.length} people`)
  const [pickDay, setPickDay] = useState(false)
  // A repeating job takes its weekday / day of month from the "By when" day; first copy from tomorrow (today's 7 AM run has passed).
  const notSunday = (iso) => (isoDow(iso) === 7 ? addDaysISO(iso, 1) : iso)
  const md = Number(day.slice(8, 10))
  // First real copy, as the server makes it: weekly on that weekday, daily skips Sunday, monthly on the first day >= that date.
  const repStart = repeat === 'weekly' ? firstMatching(tomorrow, [isoDow(day)])
    : repeat === 'monthly' ? notSunday(Number(tomorrow.slice(8, 10)) >= md ? tomorrow : `${tomorrow.slice(0, 8)}${String(md).padStart(2, '0')}`)
    : notSunday(tomorrow)

  const send = async () => {
    if (latch.current) return
    if (!tos.length) return setErr('Pick who.')
    if (tos.length > 12) return setErr('Pick 12 people or fewer.')
    if (!title.trim()) return setErr('Say what you need.')
    if (time === null) return setErr('Type the time like 5 or 5:30.')
    if (repeat === 'once' && time && day === today && time <= new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })) return setErr('That time has already passed today.')
    if (repeat === 'weekly' && isoDow(day) === 7) return setErr('Sunday is off. Pick another day.')
    if (repeat === 'monthly' && md > 28) return setErr('Pick a date from 1 to 28, so it runs every month.')
    if (repeat !== 'once' && stop === 'date' && (!endDate || endDate < repStart)) return setErr('The stop date is before the first copy.')
    if (repeat !== 'once' && stop === 'times' && !(Number(times) >= 1)) return setErr('Enter how many times, 1 or more.')
    setErr('')
    latch.current = true; setBusy(true)
    try {
      if (repeat === 'once') {
        const { error } = await supabase.rpc('work_create_task', {
          p_title: title.trim(), p_project: project || null, p_note: null, p_due: day,
          p_parts: tos.map((id) => ({ assignee: id, label: '', due: null })), p_due_time: time || null, p_steps: stepList, p_urgent: urgent, p_needs_proof: proof && !me,
        })
        if (error) throw error
        toastSuccess(me ? 'Added to your list.' : `Sent to ${names(tos)} · due ${day === today ? 'today' : fmtDay(day, today)}.`)
      } else {
        const saved = []
        for (const id of tos) {   // a repeating job has one person, so each picked person gets their own
        const { error } = await supabase.rpc('work_save_template', {
          p_title: title.trim(), p_project: project || null, p_assignee: id, p_repeat: repeat,
          p_weekday: repeat === 'weekly' ? isoDow(day) : null, p_weekdays: repeat === 'weekly' ? [isoDow(day)] : null,
          p_month_day: repeat === 'monthly' ? md : null,
          p_start: repStart, p_end: stop === 'date' ? endDate : null, p_due_time: time || null, p_note: null, p_steps: stepList,
          p_max_runs: stop === 'times' ? Number(times) : null,
        })
        if (error) { if (saved.length) toastSuccess(`Saved for ${names(saved)} before the error.`); throw error }
        saved.push(id)
        }
        { const how = repeat === 'daily' ? 'every working day' : repeat === 'weekly' ? 'every week' : 'every month'; toastSuccess(`${me ? 'Repeats' : `Sent to ${names(tos)} · repeats`} ${how}. First one ${fmtDay(repStart, today)}.`) }
      }
      onCreated()
    } catch (e) { toastError(e, 'Could not send.') } finally { latch.current = false; setBusy(false) }
  }

  return (
    <OfficeSheet title={head} onClose={onClose} foot={<>
      <button type="button" className="btn o" onClick={onClose}>Cancel</button>
      <button type="button" className="btn y" disabled={busy} onClick={send}><Send size={18} strokeWidth={1.6} aria-hidden="true" />Send</button>
    </>}>
      <div className="lbl">Who{tos.length > 1 ? ` · ${tos.length} picked` : ''}</div>
      <OfficePeoplePick users={users.filter((u) => u.id !== meId)} me={users.find((u) => u.id === meId) || { id: meId, name: 'Me' }} value={tos} onPick={pick} />
      <div className="lbl">What</div>
      <input className="fld" value={title} maxLength={120} placeholder="Reel edit for a client, 30 sec" aria-label="What" onChange={(e) => setTitle(e.target.value)} />
      <div className="lbl">Client</div>
      <select className="fld" value={project} aria-label="Client" onChange={(e) => setProject(e.target.value)}>
        <option value="">No client</option>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <div className="lbl">Steps (optional)</div>
      <textarea className="fld" rows={3} value={steps} maxLength={1000} placeholder={'One step per line\nGet logo\nRough cut'} aria-label="Steps, one per line" style={{ height: 'auto', minHeight: 88, padding: '10px 12px', resize: 'vertical' }} onChange={(e) => setSteps(e.target.value)} />
      {stepList.length > 0 && <p className="note">{stepList.length} step{stepList.length > 1 ? 's' : ''}. Each one gets a tick box on the job.</p>}
      <div className="lbl">{repeat === 'weekly' ? 'Which day' : repeat === 'monthly' ? 'Which date' : repeat === 'daily' ? 'Time' : 'By when'}</div>
      {repeat !== 'daily' && <div className="chips">{[['Today', today], ['Tomorrow', tomorrow], ['Monday', monday]].map(([l, iso]) =>
        <button key={l} type="button" className={`chip${day === iso && !pickDay ? ' on' : ''}`} onClick={() => { setPickDay(false); setDay(iso) }}>{l}</button>)}
        <button type="button" className={`chip${pickDay || ![today, tomorrow, monday].includes(day) ? ' on' : ''}`} onClick={() => setPickDay(true)}>{pickDay || [today, tomorrow, monday].includes(day) ? 'Pick a date' : fmtDay(day, today)}</button></div>}
      {repeat !== 'daily' && pickDay && <input className="fld" type="date" value={day} min={today} aria-label="Pick a date" style={{ marginTop: 8 }} onChange={(e) => setDay(e.target.value || today)} />}
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <input className="fld num" inputMode="decimal" value={tTyped} maxLength={5} placeholder="5:00" aria-label="Due time (optional)" style={{ flex: 1, minWidth: 0 }} onChange={(e) => setTTyped(e.target.value)} />
        {['AM', 'PM'].map((v) => <button key={v} type="button" className={`chip${ampm === v ? ' on' : ''}`} aria-pressed={ampm === v} onClick={() => setAmpm(v)}>{v}</button>)}
      </div>
      <div className="lbl">Repeat</div>
      <div className="chips">{REPEATS.map(([k, l]) => <button key={k} type="button" className={`chip${repeat === k ? ' on' : ''}`} onClick={() => setRepeat(k)}>{l}</button>)}</div>
      {repeat !== 'once' && <>
        <div className="lbl">Stops</div>
        <div className="chips">
          <button type="button" className={`chip${stop === 'never' ? ' on' : ''}`} onClick={() => setStop('never')}>Never</button>
          <button type="button" className={`chip${stop === 'times' ? ' on' : ''}`} onClick={() => setStop('times')}>After {Number(times) || 10} times</button>
          <button type="button" className={`chip${stop === 'date' ? ' on' : ''}`} onClick={() => setStop('date')}>On {endDate ? new Date(`${endDate}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' }) : 'a date'}</button>
        </div>
        {stop === 'times' && <input className="fld" type="number" min={1} max={500} value={times} aria-label="How many times" style={{ marginTop: 8 }} onChange={(e) => setTimes(e.target.value)} />}
        {stop === 'date' && <input className="fld" type="date" value={endDate} min={repStart} aria-label="Stop date" style={{ marginTop: 8 }} onChange={(e) => setEndDate(e.target.value)} />}
        <p className="note">A repeating job is made at 7 AM on working days. Sundays and holidays are skipped. First one {fmtDay(repStart, today)}.</p>
      </>}
      {repeat === 'once' && <label style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 12, minHeight: 44, cursor: 'pointer' }}>
        <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} style={{ width: 20, height: 20 }} />Urgent</label>}
      {repeat === 'once' && !me && <label style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44, cursor: 'pointer' }}>
        <input type="checkbox" checked={proof} onChange={(e) => setProof(e.target.checked)} style={{ width: 20, height: 20 }} />Ask for proof (a screenshot to finish)</label>}
      <div className="err" role="alert">{err}</div>
      <p className="note">{me ? 'It goes on your list.' : 'They get a message. Finished on time by the due time counts for their score.'}</p>
    </OfficeSheet>
  )
}
