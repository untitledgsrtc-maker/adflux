// HR Hiring popups (design hr_simple.html openC / act / addC / addMany / rejC, checklist HS1-HS6, HS14).
// Every sheet keeps what was typed when a save fails and shows the red line; Save again retries once.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Phone, Check, List, FileText, User, X, Upload, CalendarClock } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import HrSheet from '../../components/hr/HrSheet'
import { toastSuccess, toastError } from '../../components/v2/Toast'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { useAuthStore } from '../../store/authStore'
import { openExternalUrl } from '../../utils/openExternal'
import { useOffers, buildOfferUrl } from '../../hooks/useOffers'
import { parseCandidates, findDuplicate, sameName, dupKey, cleanMobile, whenText, eventText } from '../../utils/hrRules'
import { istTodayISO } from '../../utils/istDate'
import DateField from '../../components/work/DateField'

export const WHY = ['Salary expectation too high', 'Not reachable', 'Did not come for interview', 'Not suitable for the role', 'Took another job', 'Added twice']
const SOURCES = ['Work India', 'Naukri', 'Referral', 'Walk-in', 'Instagram', 'Other']
// Phase 927: a source typed under Other is saved as typed.
const srcOf = (pick, other) => pick === 'Other' ? other.trim() : pick
const splitSrc = (v) => !v || SOURCES.includes(v) ? [v || 'Work India', ''] : ['Other', v]
const TIMES = [['11 AM', 11], ['1 PM', 13], ['3 PM', 15], ['5 PM', 17]]
const OUTCOME_TEXT = { connected: 'picked up', no_answer: 'not picked up', callback: 'call again', not_interested: 'not interested', shortlisted: 'coming for interview', rejected: 'not selected' }

const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
const at = (date, hour) => new Date(`${date}T${String(hour).padStart(2, '0')}:00:00+05:30`).toISOString()
// Today, then the next 3 working days (Sunday is off).
function dayChoices(today) {
  const out = [{ label: 'Today', date: today }]
  for (let n = 1; out.length < 4; n++) {
    const d = addDays(today, n)
    if (new Date(d + 'T00:00:00Z').getUTCDay() === 0) continue
    out.push({ label: n === 1 ? 'Tomorrow' : new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' }), date: d })
  }
  return out
}
const nextWorkday = (today) => dayChoices(today)[1].date
const notPast = (iso) => { if (Date.parse(iso) < Date.now()) throw 'That time has already gone. Pick a later time.' }

export function Chips({ options, value, onPick, label }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map(o => <button key={o} type="button" className={'chip' + (value === o ? ' on' : '')} aria-pressed={value === o} onClick={() => onPick(o)}>{o}</button>)}
    </div>
  )
}

// Day + time picker (design whenQ). Returns an ISO time or null.
// Phase 926: quick day / time chips, plus "Pick a date" and "Other time" for anything else.
function WhenPick({ value, onChange }) {
  const today = istTodayISO()
  const days = dayChoices(today)
  const [d, setD] = useState(value?.d || days[1].label)
  const [t, setT] = useState(value?.t || '11 AM')
  const [date, setDate] = useState('') // custom day, yyyy-mm-dd
  const [time, setTime] = useState('') // custom time, HH:MM (24 h)
  useEffect(() => {
    const day = d === 'Pick a date' ? (date || null) : days.find(x => x.label === d)?.date
    const hm = t === 'Other time' ? (time || null) : `${String(TIMES.find(x => x[0] === t)?.[1]).padStart(2, '0')}:00`
    onChange(day && hm && !hm.startsWith('undefined') ? { d, t, iso: new Date(`${day}T${hm}:00+05:30`).toISOString() } : null)
  }, [d, t, date, time]) // eslint-disable-line react-hooks/exhaustive-deps
  return <>
    <div className="lbl">Day</div><Chips label="Day" options={[...days.map(x => x.label), 'Pick a date']} value={d} onPick={setD} />
    {d === 'Pick a date' && <DateField value={date} min={today} onChange={e => setDate(e.target.value)} aria-label="Interview date" className="fld" style={{ marginTop: 8 }} />}
    <div className="lbl">Time</div><Chips label="Time" options={[...TIMES.map(x => x[0]), 'Other time']} value={t} onPick={setT} />
    {t === 'Other time' && <input type="time" className="fld" style={{ marginTop: 8 }} value={time} onChange={e => setTime(e.target.value)} aria-label="Interview time" />}
  </>
}

// One save at a time, even on a double tap (section 47 latch).
export function useSave() {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const lock = useRef(false)
  async function run(fn) {
    if (lock.current) return
    lock.current = true; setBusy(true); setErr('')
    try { await fn() } catch (e) { setErr(typeof e === 'string' ? e : `Not saved. ${e?.message || 'Check the internet'}. Tap again to retry.`) }
    // shortcut: a plain string is a question for the user (nothing was sent); anything else is a failed save
    lock.current = false; setBusy(false)
  }
  return { busy, err, setErr, run }
}
export const must = ({ error }) => { if (error) throw error }

export function Footer({ busy, onCancel, onSave, label = 'Save', danger }) {
  return <>
    <button type="button" className="btn o" disabled={busy} onClick={onCancel}>Cancel</button>
    <button type="button" className={'btn ' + (danger ? 'r' : 'y')} style={{ flex: 1 }} disabled={busy} onClick={onSave}><Check size={16} strokeWidth={1.6} />{busy ? 'Saving…' : label}</button>
  </>
}

async function saveCandidate(id, patch) { must(await supabase.from('hr_candidates').update(patch).eq('id', id)) }
async function logCall(candidateId, outcome, notes) {
  must(await supabase.from('hr_candidate_calls').insert({ candidate_id: candidateId, called_by: useAuthStore.getState().profile?.id ?? null, call_at: new Date().toISOString(), outcome, notes: notes || null }))
}
// Story line for an interview step. Written after the candidate save; a failure here never undoes that save.
async function logEvent(candidateId, kind, atTime = null, note = null) {
  const { error } = await supabase.from('hr_candidate_events').insert({ candidate_id: candidateId, kind, at_time: atTime, note, created_by: useAuthStore.getState().profile?.id ?? null })
  if (error) toastError(null, 'Saved, but the story line was not added.') // plain words: raw DB text would read as a failed save
}
// Phase 925: steps HR can move a candidate to by hand. [label, hr_candidates.stage]
const STEPS = [['To call', 'applied'], ['Shortlisted', 'shortlisted'], ['Interview', 'interview'], ['Selected', 'hired']]
export const rejectPatch = (why, more) => ({ stage: 'rejected', reject_reason: more?.trim() ? `${why}: ${more.trim()}` : why, next_at: null })

// HS2 Call result. Candidate row is saved first, then the call: a retry after a failed call insert never doubles the call.
export function CallSheet({ r, onClose, onSaved }) {
  const [o, setO] = useState('')
  const [when, setWhen] = useState(null)
  const [again, setAgain] = useState('Tomorrow 11 AM')
  const [againWhen, setAgainWhen] = useState(null) // Phase 927: Pick day and time
  const [why, setWhy] = useState('')
  const [note, setNote] = useState(r.c.notes || '')
  const s = useSave()
  const today = istTodayISO()
  const save = () => s.run(async () => {
    if (!o) throw 'Pick what happened.'
    if (o === 'Not selected' && !why) throw 'Pick a reason.'
    const phoneInt = o === 'Telephonic interview' // interview over the phone: same Interview result step, marked in notes
    const notes = phoneInt && !/telephonic interview/i.test(note) ? ['Telephonic interview', note.trim()].filter(Boolean).join('\n') : note.trim()
    let patch, outcome
    if (o === 'Coming for interview' || phoneInt) { notPast(when.iso); patch = { stage: 'interview', next_at: when.iso }; outcome = 'shortlisted' }
    else if (o === 'Call again later') {
      if (again === 'Pick day and time' && !againWhen) throw 'Pick the day and time to call again.'
      patch = { next_at: again === 'Pick day and time' ? againWhen.iso : again === 'Today 4 PM' ? at(today, 16) : again === 'In 3 days' ? at(dayChoices(today)[3].date, 11) : at(nextWorkday(today), 11) }; outcome = 'callback'
      notPast(patch.next_at)
    } else if (o === 'Did not pick up') { patch = { next_at: at(nextWorkday(today), 11) }; outcome = 'no_answer' }
    else if (o === 'Not interested') { patch = rejectPatch('Not interested'); outcome = 'not_interested' }
    else if (o === 'Future prospect') {
      let d = addDays(today, 91); if (new Date(d + 'T00:00:00Z').getUTCDay() === 0) d = addDays(d, 1) // 3 months, never a Sunday
      patch = { next_at: at(d, 11) }; outcome = 'callback'
    } else { patch = rejectPatch(why); outcome = 'rejected' }
    await saveCandidate(r.c.id, { ...patch, notes: notes || null })
    await logCall(r.c.id, outcome, notes !== (r.c.notes || '').trim() ? notes : null) // only what was added on this call
    if (patch.stage === 'interview') await logEvent(r.c.id, 'booked', when.iso)
    toastSuccess(o === 'Coming for interview' || phoneInt ? `${phoneInt ? 'Phone interview' : 'Interview'} booked · ${whenText(when.iso, today)}` : o === 'Not selected' || o === 'Not interested' ? 'Moved to Not selected' : o === 'Future prospect' ? `Call back · ${whenText(patch.next_at, today)}` : 'Call saved')
    onSaved()
  })
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title={`Call ${r.c.name}`} footer={<Footer busy={s.busy} onCancel={onClose} onSave={save} />}>
      <p className="gd">{r.c.role_applied || 'No role'} · {r.sub}</p>
      {r.c.phone && <a className="bign num" href={`tel:${dupKey(r.c.phone)}`} style={{ display: 'block' }}>{r.c.phone}</a>}
      <div className="rule"><Phone size={18} strokeWidth={1.6} /><div><b>Call from your phone.</b> Then pick what happened.</div></div>
      <div className="lbl">What happened?</div>
      <Chips label="What happened" options={['Telephonic interview', 'Coming for interview', 'Call again later', 'Did not pick up', 'Not interested', 'Future prospect', 'Not selected']} value={o} onPick={v => { setO(v); s.setErr('') }} />
      {(o === 'Coming for interview' || o === 'Telephonic interview') && <WhenPick onChange={setWhen} />}
      {o === 'Call again later' && <><div className="lbl">When?</div><Chips label="When" options={['Today 4 PM', 'Tomorrow 11 AM', 'In 3 days', 'Pick day and time']} value={again} onPick={setAgain} />{again === 'Pick day and time' && <WhenPick onChange={setAgainWhen} />}</>}
      {o === 'Did not pick up' && <p className="note">Stays in Your turn. Next try: {whenText(at(nextWorkday(today), 11), today).toLowerCase()}.</p>}
      {o === 'Not interested' && <p className="note">Moves to Not selected. Bring back any time from that tab.</p>}
      {o === 'Future prospect' && <p className="note">Waits in Later. Comes back to call in 3 months.</p>}
      {o === 'Not selected' && <><div className="lbl">Why?</div><Chips label="Why" options={WHY} value={why} onPick={setWhy} /></>}
      <label className="lbl" htmlFor="cs-note" style={{ display: 'block' }}>What did they say?</label>
      <textarea id="cs-note" className="fld ta" value={note} onChange={e => setNote(e.target.value)} placeholder="Experience, salary now, salary asked, when they can join" />
      <p className="err" role="alert">{s.err}</p>
    </HrSheet>
  )
}

// HS3 Interview result, or "Fix interview" for a shortlisted person (time only).
export function InterviewSheet({ r, onClose, onSaved, move }) {
  const fixing = r.c.stage === 'shortlisted' || move // move = HR changes a booked time
  const [o, setO] = useState(fixing ? 'Book' : '')
  const [when, setWhen] = useState(null)
  const [why, setWhy] = useState('')
  const [note, setNote] = useState(r.c.notes || '')
  const s = useSave()
  const today = istTodayISO()
  const save = () => s.run(async () => {
    if (!o) throw 'Pick how it went.'
    if (o === 'Not selected' && !why) throw 'Pick a reason.'
    const second = o === 'Second round'
    const notes = (second && !/second round/i.test(note) ? ['Second round', note.trim()].filter(Boolean).join('\n') : note.trim()) || null
    if (o === 'Selected') { await saveCandidate(r.c.id, { stage: 'hired', next_at: null, notes }); await logEvent(r.c.id, 'selected') }
    else if (o === 'Not selected') await saveCandidate(r.c.id, { ...rejectPatch(why), notes }) // story shows it from rejected_at
    else {
      notPast(when.iso); await saveCandidate(r.c.id, { stage: 'interview', next_at: when.iso, notes })
      await logEvent(r.c.id, second ? 'second_round' : o === 'Did not come' ? 'no_show' : move ? 'moved' : 'booked', when.iso)
    }
    toastSuccess(o === 'Selected' ? 'Selected · fill the offer next' : o === 'Not selected' ? 'Moved to Not selected' : `${second ? 'Second round' : 'Interview'} · ${whenText(when.iso, today)}`)
    onSaved()
  })
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title={(move ? 'Change interview time · ' : fixing ? 'Fix interview · ' : 'Interview · ') + r.c.name} footer={<Footer busy={s.busy} onCancel={onClose} onSave={save} />}>
      <p className="gd">{r.c.role_applied || 'No role'} · {r.step.status}</p>
      {!fixing && <><div className="lbl">How did it go?</div><Chips label="How did it go" options={['Selected', 'Second round', 'Not selected', 'Did not come']} value={o} onPick={v => { setO(v); s.setErr('') }} /></>}
      {(o === 'Book' || o === 'Did not come' || o === 'Second round') && <>{o === 'Did not come' && <p className="note">Book a new time, or pick Not selected.</p>}<WhenPick onChange={setWhen} /></>}
      {o === 'Selected' && <div className="rule"><FileText size={18} strokeWidth={1.6} /><div>Next you fill the offer: role, salary, joining date.</div></div>}
      {o === 'Not selected' && <><div className="lbl">Why?</div><Chips label="Why" options={WHY} value={why} onPick={setWhy} /></>}
      <label className="lbl" htmlFor="is-note" style={{ display: 'block' }}>Your notes</label>
      <textarea id="is-note" className="fld ta" value={note} onChange={e => setNote(e.target.value)} />
      <p className="err" role="alert">{s.err}</p>
    </HrSheet>
  )
}

// HS6 Not selected.
export function RejectSheet({ r, onClose, onSaved }) {
  const [why, setWhy] = useState('')
  const [more, setMore] = useState('')
  const s = useSave()
  const save = () => s.run(async () => {
    if (!why) throw 'Pick a reason.'
    await saveCandidate(r.c.id, rejectPatch(why, more))
    toastSuccess('Moved to Not selected'); onSaved()
  })
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title={`Not selected · ${r.c.name}`} footer={<Footer busy={s.busy} onCancel={onClose} onSave={save} label="Not selected" danger />}>
      <div className="lbl">Why?</div><Chips label="Why" options={WHY} value={why} onPick={v => { setWhy(v); s.setErr('') }} />
      <label className="lbl" htmlFor="rj-more" style={{ display: 'block' }}>What happened (optional)</label>
      <textarea id="rj-more" className="fld ta" value={more} onChange={e => setMore(e.target.value)} placeholder="Example: agreed to a video interview, then stopped answering" />
      <p className="err" role="alert">{s.err}</p>
      <p className="note">The reason is kept. You can bring the person back later.</p>
    </HrSheet>
  )
}

// HS1 Candidate file.
export function CandidateFile({ r, roles, twins = [], onClose, onSaved, onOpen, onOpenId }) {
  const [note, setNote] = useState(r.c.notes || '')
  const [edit, setEdit] = useState(null)
  const [step, setStep] = useState(null) // Phase 925: Change step { to, when }
  const s = useSave()
  const { fetchOfferById } = useOffers()
  const fileRef = useRef(null)
  const today = istTodayISO()
  const day = (ts) => new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
  const story = [
    [r.c.created_at, `Added from ${r.c.source || 'the list'}${r.c.referred_by ? ' · sent by ' + r.c.referred_by : ''}`],
    ...r.calls.map(k => [k.call_at, `Call · ${OUTCOME_TEXT[k.outcome] || 'saved'}${k.duration_seconds ? ' · ' + Math.max(1, Math.round(k.duration_seconds / 60)) + ' min' : ''}`]),
    ...(r.phoneToday ? [[r.phoneToday.last, `Called from your phone · ${r.phoneToday.secs >= 10 ? Math.max(1, Math.round(r.phoneToday.secs / 60)) + ' min' : 'not picked up'} · result not saved`]] : []),
    ...(r.events || []).map(e => [e.created_at, eventText(e)]),
    ...(r.offer ? [[r.offer.created_at, 'Offer made']] : []),
    ...(r.c.rejected_at ? [[r.c.rejected_at, `Not selected · ${r.c.reject_reason || ''}`]] : []),
  ].sort((a, b) => Date.parse(a[0]) - Date.parse(b[0]))

  const saveNotes = () => s.run(async () => { await saveCandidate(r.c.id, { notes: note.trim() || null }); toastSuccess('Notes saved'); onSaved() })
  const saveEdit = () => s.run(async () => {
    const phone = cleanMobile(edit.phone)
    if (!edit.name.trim()) throw 'Write the name.'
    if (!phone) throw 'Phone needs a 10 digit mobile number.'
    if (edit.source === 'Other' && !edit.other.trim()) throw 'Write where this person came from.'
    await saveCandidate(r.c.id, { name: edit.name.trim(), phone, role_applied: edit.role || null, source: srcOf(edit.source, edit.other) })
    toastSuccess('Details saved'); onSaved()
  })
  // Phase 925: move a candidate to any step by hand (before an offer exists). Not selected uses its own sheet (reason).
  const saveStep = () => s.run(async () => {
    const to = STEPS.find(x => x[0] === step?.to)
    if (!to) throw 'Pick a step.'
    if (to[1] === r.c.stage && to[1] !== 'interview') throw 'Already on this step.'
    const patch = { stage: to[1], next_at: null, reject_reason: null, rejected_at: null, rejected_by: null }
    if (to[1] === 'interview') { if (!step.when) throw 'Pick the interview day and time.'; notPast(step.when.iso); patch.next_at = step.when.iso }
    await saveCandidate(r.c.id, patch)
    await logEvent(r.c.id, 'step', patch.next_at, to[0])
    toastSuccess(`Moved to ${to[0]}`); onSaved()
  })
  const openResume = () => s.run(async () => {
    const { data, error } = await supabase.storage.from('candidate-resumes').createSignedUrl(r.c.resume_path, 600)
    if (error || !data?.signedUrl) throw error || 'Could not open the resume.'
    openExternalUrl(data.signedUrl)
  })
  const upload = (file) => file && s.run(async () => {
    if (file.size > 10 * 1024 * 1024) throw 'File too large, 10 MB max.'
    await uploadResume(r.c.id, file, r.c.resume_path)
    toastSuccess('Resume uploaded'); onSaved()
  })
  const offerOut = async (status) => {
    const ok = await confirmDialog({ title: status === 'declined' ? 'Does not want the job?' : 'Did not join?', message: `${r.c.name} moves to Not selected. The offer stays on record.`, confirmLabel: 'Yes', danger: true })
    if (ok) s.run(async () => { must(await supabase.from('hr_offers').update({ status }).eq('id', r.offer.id)); toastSuccess('Moved to Not selected'); onSaved() })
  }
  const os = r.offer?.status
  // Offer letter = the candidate's offer page, same link as the Offer link popup (works once the owner said yes).
  // Token loaded when the file opens, so the tap opens the page at once (no popup block after an await).
  const [letterUrl, setLetterUrl] = useState(null)
  const hasLetter = ['approved', 'sent', 'filled', 'accepted', 'converted_to_user'].includes(os) && r.offer?.fixed_salary_monthly != null
  useEffect(() => {
    if (!hasLetter) return
    let live = true
    fetchOfferById(r.offer.id).then(({ data }) => { if (live && data?.invite_token) setLetterUrl(buildOfferUrl(data.invite_token)) })
    return () => { live = false }
  }, [hasLetter, r.offer?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title={r.c.name}
      footer={step
        ? <><button type="button" className="btn o" disabled={s.busy} onClick={() => setStep(null)}>Back</button><button type="button" className="btn y" style={{ flex: 1 }} disabled={s.busy} onClick={saveStep}><Check size={16} strokeWidth={1.6} />{s.busy ? 'Saving…' : 'Save step'}</button></>
        : edit
        ? <><button type="button" className="btn o" disabled={s.busy} onClick={() => setEdit(null)}>Back</button><button type="button" className="btn y" style={{ flex: 1 }} disabled={s.busy} onClick={saveEdit}><Check size={16} strokeWidth={1.6} />Save details</button></>
        : <><button type="button" className="btn o" disabled={s.busy} onClick={saveNotes}>Save notes</button>{r.phoneToday ? <button type="button" className="btn y" style={{ flex: 1 }} disabled={s.busy} onClick={() => onOpen(r, 'call')}>What happened?</button> : r.step.button && <button type="button" className="btn y" style={{ flex: 1 }} disabled={s.busy} onClick={() => onOpen(r)}>{r.step.button.label}</button>}</>}>
      {step ? <>
        <p className="gd">Now: {r.step.status}</p>
        <div className="lbl">Move to</div>
        <Chips label="Move to" options={[...STEPS.map(x => x[0]), 'Not selected']} value={step.to} onPick={v => { if (v === 'Not selected') { setStep(null); onOpen(r, 'reject') } else setStep({ ...step, to: v }); s.setErr('') }} />
        {step.to === 'Interview' && <WhenPick onChange={w => setStep(x => ({ ...x, when: w }))} />}
        {step.to === 'Selected' && <div className="rule"><FileText size={18} strokeWidth={1.6} /><div>Next you fill the offer: role, salary, joining date.</div></div>}
      </> : edit ? <>
        <label className="lbl" htmlFor="cf-name" style={{ display: 'block' }}>Name</label><input id="cf-name" className="fld" value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} />
        <label className="lbl" htmlFor="cf-phone" style={{ display: 'block' }}>Phone</label><input id="cf-phone" className="fld" inputMode="tel" value={edit.phone} onChange={e => setEdit({ ...edit, phone: e.target.value })} />
        <div className="lbl">Role</div><Chips label="Role" options={roles} value={edit.role} onPick={v => setEdit({ ...edit, role: v })} />
        <div className="lbl">Came from</div><Chips label="Came from" options={SOURCES.filter(x => x !== 'Referral' || edit.source === 'Referral')} value={edit.source} onPick={v => setEdit({ ...edit, source: v })} />
        {edit.source === 'Other' && <input className="fld" aria-label="Came from, other" value={edit.other} onChange={e => setEdit({ ...edit, other: e.target.value })} placeholder="Example: Justdial, Facebook, newspaper" />}
      </> : <>
        <p className="gd">{r.c.role_applied || 'No role'} · {r.c.phone || 'no number'} · came from {r.c.source || 'not known'}</p>
        <p style={{ fontWeight: 600, marginTop: 6, color: `var(--${r.step.tone === 'muted' ? 'muted' : r.step.tone + '-t'})` }}>{r.step.status}</p>
        {r.c.next_at && r.step.mine && <p className="gd">Next: {whenText(r.c.next_at, today)}</p>}
        {r.offer?.approval_note && <div className="rule"><User size={18} strokeWidth={1.6} /><div><b>Owner's note.</b> {r.offer.approval_note}</div></div>}
        {twins.map(t => <div key={t.id} className="rule" style={{ borderColor: 'var(--amber)' }}><User size={18} strokeWidth={1.6} /><div><b>Same name in your list</b> with another number ({t.phone || 'none'}). If it is the same person, keep one and move the other to Not selected · Added twice. <button type="button" className="chip" onClick={() => onOpenId(t.id)}>Open</button></div></div>)}
        <label className="lbl" htmlFor="cf-note" style={{ display: 'block' }}>Your notes</label>
        <textarea id="cf-note" className="fld ta" value={note} onChange={e => setNote(e.target.value)} placeholder="Experience, salary now, salary asked, when they can join" />
        <div className="lbl">Story so far</div>
        {story.map(([ts, t], i) => <div key={i} style={{ display: 'flex', gap: 12, fontSize: 13, padding: '4px 0' }}><span className="gd" style={{ minWidth: 56 }}>{day(ts)}</span><span>{t}</span></div>)}
        <div className="lbl">More</div>
        <div className="chips">
          {r.c.resume_path
            ? <button type="button" className="chip" onClick={openResume}><FileText size={18} strokeWidth={1.6} />Resume</button>
            : <button type="button" className="chip" onClick={() => fileRef.current?.click()}><Upload size={18} strokeWidth={1.6} />Upload resume</button>}
          {r.c.stage === 'interview' && !r.offer && <button type="button" className="chip" onClick={() => onOpen(r, 'move')}><CalendarClock size={18} strokeWidth={1.6} />Change interview time</button>}
          {!r.offer && !r.c.converted_user_id && <button type="button" className="chip" onClick={() => setStep({ to: null })}><List size={18} strokeWidth={1.6} />Change step</button>}
          <button type="button" className="chip" onClick={() => { const [source, other] = splitSrc(r.c.source); setEdit({ name: r.c.name, phone: r.c.phone || '', role: r.c.role_applied || '', source, other }) }}><User size={18} strokeWidth={1.6} />Edit details</button>
          {hasLetter && <button type="button" className="chip" disabled={!letterUrl} onClick={() => openExternalUrl(letterUrl)}><FileText size={18} strokeWidth={1.6} />Offer letter</button>}
          {['draft', 'pending_approval', 'approved', 'sent', 'filled'].includes(os) && <button type="button" className="chip" onClick={() => onOpen(r, 'cancel')}><X size={18} strokeWidth={1.6} />Cancel offer</button>}
          {['approved', 'sent', 'filled'].includes(os) && <button type="button" className="chip" onClick={() => offerOut('declined')}><X size={18} strokeWidth={1.6} />Does not want the job</button>}
          {os === 'accepted' && <button type="button" className="chip" onClick={() => offerOut('no_show')}><X size={18} strokeWidth={1.6} />Did not join</button>}
          {!r.offer && r.step.stage !== 'joining' && r.step.stage !== 'dropped' && <button type="button" className="chip" onClick={() => onOpen(r, 'reject')}><X size={18} strokeWidth={1.6} />Not selected</button>}
        </div>
        <input ref={fileRef} type="file" accept=".pdf,.doc,.docx,image/*" hidden onChange={e => { upload(e.target.files?.[0]); e.target.value = '' }} />
      </>}
      <p className="err" role="alert">{s.err}</p>
    </HrSheet>
  )
}

async function uploadResume(id, file, oldPath) {
  const ext = (file.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '')
  const path = `${id}/${Date.now()}.${ext}`
  must(await supabase.storage.from('candidate-resumes').upload(path, file, { upsert: false }))
  await saveCandidate(id, { resume_path: path })
  if (oldPath) await supabase.storage.from('candidate-resumes').remove([oldPath]) // best effort, old file only
}

// Team + offers for the duplicate check (candidates come from the page).
// load() lets Add wait for the check instead of refusing on a slow phone (Phase 903.11).
function useDupData(cands) {
  const [d, setD] = useState({ users: [], offers: [], ready: false })
  const load = useCallback(async () => {
    const [u, o] = await Promise.all([supabase.from('users').select('id, name, phone:whatsapp_number').eq('is_active', true).limit(1000), supabase.from('hr_offers').select('id, candidate_name, mobile').neq('status', 'cancelled').limit(2000)])
    if (u.error || o.error) throw 'Could not check the team list. Check the internet and tap Add again.'
    const next = { users: u.data || [], offers: o.data || [], ready: true }
    setD(next)
    return { candidates: cands, ...next }
  }, [cands])
  useEffect(() => { load().catch(() => {}) }, [load])
  return { candidates: cands, ...d, load }
}

const DUP_WORD = { user: 'already in the team', candidate: 'already in your list', offer: 'already has an offer' }

// HS4 Add candidate.
export function AddSheet({ cands, roles, team, onClose, onSaved, onMany, onOpenId, selected = false, phone: phone0 = '' }) {
  const [f, setF] = useState({ name: '', phone: phone0, role: '', source: 'Work India', ref: '', now: selected ? 'Already selected' : 'Not called yet' })
  const [when, setWhen] = useState(null)
  const [file, setFile] = useState(null)
  const s = useSave()
  const dupData = useDupData(cands)
  const dup = findDuplicate(f.phone, dupData)
  const twin = !dup && sameName(f.name, f.phone, cands)[0]
  const set = k => v => setF(x => ({ ...x, [k]: v?.target ? v.target.value : v }))
  const savedId = useRef(null) // a retry after a failed resume upload does not add the person twice
  const close = () => savedId.current ? onSaved(savedId.current, f.now === 'Already selected') : onClose() // person already saved: reload the list
  const save = () => s.run(async () => {
    const phone = cleanMobile(f.phone)
    if (!f.name.trim()) throw 'Write the name.'
    if (!phone) throw 'Phone needs a 10 digit mobile number.'
    if (!f.role) throw 'Pick the role.'
    if (!savedId.current) {
      const d2 = findDuplicate(f.phone, dupData.ready ? dupData : await dupData.load())
      if (d2) throw `${d2.name} has this number, ${DUP_WORD[d2.kind]}.`
    }
    if (f.source === 'Referral' && !f.ref) throw 'Pick who sent this person.'
    if (f.source === 'Other' && !f.other?.trim()) throw 'Write where this person came from.'
    if (!savedId.current) {
      const phoneInt = f.now === 'Telephonic interview' // interview over the phone: same Interview result step, marked in notes
      const spoke = f.now === 'Coming for interview' || phoneInt
      const { data, error } = await supabase.from('hr_candidates').insert({
        name: f.name.trim(), phone, role_applied: f.role || null, source: srcOf(f.source, f.other || ''), referred_by: f.source === 'Referral' ? f.ref : null,
        stage: f.now === 'Already selected' ? 'hired' : spoke ? 'interview' : 'applied', next_at: spoke ? when?.iso ?? null : null, notes: phoneInt ? 'Telephonic interview' : undefined, created_by: useAuthStore.getState().profile?.id ?? null,
        // shortcut: a lost reply after a saved insert would add twice on retry; rare, HR sees the duplicate box next time
      }).select('id').single()
      if (error) throw error
      savedId.current = data.id
    }
    if (file) await uploadResume(savedId.current, file, null)
    toastSuccess(f.now === 'Already selected' ? `${f.name.trim()} added · now fill the offer` : `${f.name.trim()} added`); onSaved(savedId.current, f.now === 'Already selected')
  })
  return (
    <HrSheet open onClose={() => !s.busy && close()} title={selected ? 'Add someone already selected' : 'Add applicant'} footer={<Footer busy={s.busy} onCancel={close} onSave={save} label={selected ? 'Add and fill the offer' : 'Add'} />}>
      {selected && <p className="note">For someone already chosen. No calls or interview. Next you fill the offer, the owner approves the pay, then you make the login.</p>}
      {!selected && <button type="button" className="btn o" style={{ width: '100%', marginBottom: 10 }} onClick={onMany}><List size={16} strokeWidth={1.6} />Add many at once</button>}
      <label className="btn o" style={{ width: '100%', cursor: 'pointer' }}>
        <Upload size={16} strokeWidth={1.6} />{file ? `Resume: ${file.name}` : 'Attach resume'}
        <input type="file" accept=".pdf,.doc,.docx,image/*" hidden onChange={e => setFile(e.target.files?.[0] || null)} />
      </label>
      <label className="lbl" htmlFor="ad-name" style={{ display: 'block' }}>Name</label><input id="ad-name" className="fld" value={f.name} onChange={set('name')} placeholder="Full name" />
      <label className="lbl" htmlFor="ad-phone" style={{ display: 'block' }}>Phone</label><input id="ad-phone" className="fld" inputMode="tel" value={f.phone} onChange={set('phone')} placeholder="10 digit number" />
      {dup && <div className="rule" style={{ borderColor: 'var(--amber)' }}><User size={18} strokeWidth={1.6} /><div><b>{dup.name}</b> has this number, {DUP_WORD[dup.kind]}.{dup.kind === 'candidate' && <> <button type="button" className="chip" onClick={() => onOpenId(dup.id)}>Open</button></>}</div></div>}
      {twin && <div className="rule" style={{ borderColor: 'var(--amber)' }}><User size={18} strokeWidth={1.6} /><div><b>{twin.name}</b> is already in your list with another number ({twin.phone || 'none'}). Same person? <button type="button" className="chip" onClick={() => onOpenId(twin.id)}>Open</button></div></div>}
      <div className="lbl">Role</div><Chips label="Role" options={roles} value={f.role} onPick={set('role')} />
      <div className="lbl">Came from</div><Chips label="Came from" options={SOURCES} value={f.source} onPick={set('source')} />
      {f.source === 'Other' && <input className="fld" aria-label="Came from, other" value={f.other || ''} onChange={set('other')} placeholder="Example: Justdial, Facebook, newspaper" />}
      {f.source === 'Referral' && <>
        <label className="lbl" htmlFor="ad-ref" style={{ display: 'block' }}>Referred by</label>
        <select id="ad-ref" className="fld" value={f.ref} onChange={set('ref')}>
          <option value="">Pick who sent this person</option>
          {[...new Set(team)].map(n => <option key={n}>{n}</option>)}<option>Owner</option><option>Someone outside</option>
        </select>
      </>}
      {!selected && <><div className="lbl">Where is this person now?</div>
      <Chips label="Where now" options={['Not called yet', 'Telephonic interview', 'Coming for interview', 'Already selected']} value={f.now} onPick={set('now')} /></>}
      {(f.now === 'Coming for interview' || f.now === 'Telephonic interview') && <WhenPick onChange={setWhen} />}
      {!selected && f.now === 'Already selected' && <p className="note">Skips calls and interview. Fill the offer, the owner approves it, then make the login straight away.</p>}
      <p className="err" role="alert">{s.err}</p>
    </HrSheet>
  )
}

// HS5 Add many: Excel (name / phone / role columns) or a pasted list. Only clean, new numbers are saved, in one insert.
export function AddManySheet({ cands, roles, onClose, onSaved }) {
  const [text, setText] = useState('')
  const [role, setRole] = useState('')
  const [source, setSource] = useState('Work India')
  const [other, setOther] = useState('')
  const [now, setNow] = useState('Not called yet')
  const s = useSave()
  const dupData = useDupData(cands)
  const rows = parseCandidates(text).map(x => {
    const d = !x.error && findDuplicate(x.phone, dupData)
    return d ? { ...x, error: `${DUP_WORD[d.kind]} (${d.name})` } : x
  })
  const ok = rows.filter(x => !x.error), bad = rows.filter(x => x.error)
  const readExcel = (file) => file && s.run(async () => {
    let wb, XLSX
    try { XLSX = await import('xlsx'); wb = XLSX.read(await file.arrayBuffer()) } catch { throw 'Could not read this file. Save it as .xlsx or paste the list.' }
    const grid = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' })
    const head = (grid[0] || []).map(h => String(h).toLowerCase())
    const hasHead = head.some(h => /name|phone|mobile|number/.test(h))
    const find = (re, not = -1) => head.findIndex((h, i) => i !== not && re.test(h))
    const p = hasHead ? find(/phone|mobile|number|contact no|whatsapp/) : 1
    const n = hasHead ? find(/name/, p) : 0
    const r = hasHead ? find(/role|post|position|job|designation/) : 2
    const cell = (row, i) => (i >= 0 ? String(row[i] ?? '').trim() : '')
    setText(grid.slice(hasHead ? 1 : 0).map(row => [cell(row, n), cell(row, p), cell(row, r)].filter(Boolean).join(', ')).filter(Boolean).join('\n'))
  })
  const save = () => s.run(async () => {
    if (!ok.length) throw 'Paste the list or upload a file first. Each line needs a name and a 10 digit number.'
    if (source === 'Other' && !other.trim()) throw 'Write where these people came from.'
    if (!dupData.ready) { await dupData.load(); throw 'Checked the team list. Look at the list again, then tap Add.' }
    const me = useAuthStore.getState().profile?.id ?? null, sl = now !== 'Not called yet'
    must(await supabase.from('hr_candidates').insert(ok.map(x => ({
      name: x.name, phone: x.phone, role_applied: roles.find(k => k.toLowerCase() === (x.role || '').toLowerCase()) || x.role || role || null,
      source: srcOf(source, other), stage: sl ? 'shortlisted' : 'applied', created_by: me,
    }))))
    toastSuccess(`${ok.length} people added${bad.length ? ` · ${bad.length} left out` : ''}`); onSaved()
  })
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title="Add many candidates" footer={<Footer busy={s.busy} onCancel={onClose} onSave={save} label={ok.length ? `Add ${ok.length}` : 'Add all'} />}>
      <label className="btn o" style={{ width: '100%', cursor: 'pointer' }}>
        <Upload size={16} strokeWidth={1.6} />Upload Excel
        <input type="file" accept=".xlsx,.xls,.csv" hidden onChange={e => { readExcel(e.target.files?.[0]); e.target.value = '' }} />
      </label>
      <label className="lbl" htmlFor="am-list" style={{ display: 'block' }}>Or paste the list</label>
      <textarea id="am-list" className="fld ta" style={{ minHeight: 120 }} value={text} onChange={e => setText(e.target.value)} placeholder="One person on each line: name, number, role" />
      {rows.length > 0 && <p className="note">
        <b style={{ color: 'var(--green-t)' }}>{ok.length} ready to add</b>{ok.length ? ': ' + ok.map(x => x.name).join(', ') : ''}
        {bad.map((x, i) => <span key={i} style={{ display: 'block', color: 'var(--rose-t)' }}>Left out: {x.name || x.phone || 'line'} · {x.error}</span>)}
      </p>}
      <div className="lbl">Role, when the line has none</div><Chips label="Role" options={roles} value={role} onPick={setRole} />
      <div className="lbl">Came from</div><Chips label="Came from" options={SOURCES} value={source} onPick={setSource} />
      {source === 'Other' && <input className="fld" aria-label="Came from, other" value={other} onChange={e => setOther(e.target.value)} placeholder="Example: Justdial, Facebook, newspaper" />}
      <div className="lbl">Where are they now?</div><Chips label="Where now" options={['Not called yet', 'Already shortlisted']} value={now} onPick={setNow} />
      <p className="note">Already shortlisted: they skip the first call. Each one shows "Fix the interview time".</p>
      <p className="err" role="alert">{s.err}</p>
    </HrSheet>
  )
}

