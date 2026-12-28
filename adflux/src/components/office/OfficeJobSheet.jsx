// New office job card (design office_simple.html openTask), Safika trial. Every button calls the same work_* function the old
// TaskDetailModal uses, with the same arguments; the server decides who may do what and says why not.
import { Face } from '../work/Face'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Play, Pause, Check, Send, Undo2, FileText, Clock, ImagePlus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { workRpc } from '../../utils/workFinish'
import { toastError, toastSuccess } from '../v2/Toast'
import { istTodayISO } from '../../utils/istDate'
import { addDaysISO } from '../../utils/workUtils'
import { fmtDay, lowDay, fmtTime12, nextMonday } from './officeDates'
import { timeText as fmt12 } from '../../utils/workRepeat'
import OfficeSheet from './OfficeSheet'
import OfficePeoplePick, { niceName } from './OfficePeoplePick'
import { confirmDialog } from '../v2/ConfirmDialog'
import { ShotPick, ShotView, saveFinishShot } from './FinishShot'

const TIMES = [['11:00', '11 AM'], ['14:00', '2 PM'], ['17:00', '5 PM'], ['19:00', '7 PM']]
const DECLINE = ['Too busy right now', 'Not my skill', 'Missing details', 'Wrong person']

// Phase 969: a blog photo job carries its page in the note.
const photoPage = (task) => task?.note?.match(/\/website-photo\/\d+/)?.[0]

export default function OfficeJobSheet({ taskId, uid, users, nameOf, projName, runId, onStart, onPause, onClose, onChanged }) {
  const navigate = useNavigate()
  const today = istTodayISO()
  const dueOpts = [['Today', today], ['Tomorrow', addDaysISO(today, 1)], ['Monday', nextMonday(today)]]
  const laterOpts = [['Tomorrow', addDaysISO(today, 1)], ['Monday', nextMonday(today)], ['Next week', addDaysISO(today, 7)]]
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const latch = useRef(false)
  const [comment, setComment] = useState('')
  const [later, setLater] = useState(null)
  const [pickLater, setPickLater] = useState(false)
  const [pickDue, setPickDue] = useState(false)
  const [dueDraft, setDueDraft] = useState('')
  const [giveTo, setGiveTo] = useState('')
  const [why, setWhy] = useState('')
  const [back, setBack] = useState(false)
  const [backWhy, setBackWhy] = useState('')
  const [quote, setQuote] = useState(null)
  const [formErr, setFormErr] = useState('')
  const [shot, setShot] = useState(null)

  const load = useCallback(async () => {
    setErr('')
    const [t, p, s, c] = await Promise.all([
      supabase.from('work_tasks').select('id,title,project_id,note,created_by,due_date,template_id,is_urgent').eq('id', taskId).maybeSingle(),
      supabase.from('work_task_parts').select('id,assignee_id,label,due_date,due_time,status,finished_at,postponed_until,reject_kind,reject_reason,finish_image').eq('task_id', taskId).order('created_at'),
      supabase.from('work_task_steps').select('*').eq('task_id', taskId).order('position'),
      supabase.from('work_task_comments').select('id,user_id,body,created_at').eq('task_id', taskId).order('created_at'),
    ])
    const e = t.error || p.error || s.error || c.error
    if (e || !t.data) { setErr(e?.message || 'Job not found.'); return }
    setD({ task: t.data, parts: p.data || [], steps: s.data || [], comments: c.data || [] })
    // Same quote lookup as TaskDetailModal (Phase 786): auto jobs end with the quote number.
    const ref = (t.data.title || '').match(/\((UA[-/][A-Z0-9/-]+)\)\s*$/)?.[1]
    if (ref) supabase.from('quotes').select('id,quote_number,segment').eq('quote_number', ref).limit(1).then(({ data: q }) => setQuote(q?.[0] || null), () => setQuote(null))
  }, [taskId])
  useEffect(() => { load() }, [load])

  // Repeating duty she made herself: read its kind for the "Repeats" line, and let her stop it (same save as Repeating duties).
  const [tpl, setTpl] = useState(null)
  useEffect(() => {
    const id = d?.task?.template_id
    setTpl(null)
    if (!id) return undefined
    let on = true
    supabase.from('work_templates').select('repeat_kind,is_active').eq('id', id).maybeSingle().then(({ data }) => { if (on) setTpl(data || null) })
    return () => { on = false }
  }, [d?.task?.template_id])
  const stopRepeat = async () => {
    if (!(await confirmDialog({ title: 'Stop repeating?', message: 'No more copies will be made. This copy stays on your list.', confirmLabel: 'Stop repeating', cancelLabel: 'Keep it', danger: true }))) return
    if (await run('work_template_action', { p_id: d.task.template_id, p_action: 'stop' }, 'Stopped. No new copies from tomorrow.')) setTpl((t) => ({ ...(t || {}), is_active: false }))
  }
  // calls = one [name, args] pair, or a list run in order under one latch (due day then due time).
  const run = async (name, args, ok, after) => {
    if (latch.current) return false
    latch.current = true; setBusy(true)
    try {
      for (const [n, a] of Array.isArray(name) ? name : [[name, args]]) {
        const { error } = await workRpc(n, a)
        if (error) throw error
      }
      if (ok) toastSuccess(ok)
      after?.()
      if (after !== onClose) await load()   // a closed card needs no reload; the page reloads
      onChanged?.()
      return true
    } catch (e) { toastError(e, 'That did not work.'); return false } finally { latch.current = false; setBusy(false) }
  }

  const task = d?.task
  const photoFor = photoPage(task)
  const mine = d?.parts.find((p) => p.assignee_id === uid)
  const by = task && task.created_by !== uid ? nameOf(task.created_by) : ''
  const open = mine && mine.status !== 'finished' && mine.status !== 'postponed'
  const done = mine?.status === 'finished'
  const running = mine && runId === mine.id
  // Design: done / reopen are the tick on the row; the sheet only starts or pauses.
  const due = mine?.due_date || task?.due_date
  const dueLine = mine?.status === 'postponed' && mine.postponed_until ? `back ${lowDay(fmtDay(mine.postponed_until, today))}`
    : due ? `due ${due === today ? 'today' : due === addDaysISO(today, 1) ? 'tomorrow' : fmtDay(due, today)}${mine?.due_time ? ` ${fmt12(mine.due_time.slice(0, 5))}` : ''}` : ''

  const setDue = (iso) => run('work_set_due', { p_task: task.id, p_part: mine.id, p_due: iso }, `Due ${lowDay(fmtDay(iso, today))}`, onClose)
  const setTime = async (t) => {
    if (t <= new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })) return toastError('', 'That time has already passed today.')
    run([...(due !== today ? [['work_set_due', { p_task: task.id, p_part: mine.id, p_due: today }]] : []),
      ['work_set_due_time', { p_task: task.id, p_part: mine.id, p_time: t }]], null, `Due today ${fmt12(t)}`, onClose)
  }
  const addShot = async () => {
    if (latch.current || !shot) return
    latch.current = true; setBusy(true)
    try { await saveFinishShot(uid, mine.id, shot); setShot(null); toastSuccess(by ? `Screenshot saved. ${by.split(' ')[0]} can see it.` : 'Screenshot saved.'); await load() }
    catch (e) { toastError(e, 'The screenshot did not save.') } finally { latch.current = false; setBusy(false) }
  }
  const sendComment = () => { const b = comment.trim(); if (b) run('work_add_comment', { p_task: task.id, p_body: b }, null, () => setComment('')) }
  const saveLater = () => {
    if (!later) return setFormErr('Pick a day.')
    if (by && !why.trim()) return setFormErr(`Write why, so ${by.split(' ')[0]} knows.`)
    setFormErr('')
    // She is the one asking for the delay; the reason is shown on the job.
    run('work_postpone_part', { p_part: mine.id, p_until: later, p_by_users: [uid], p_by_client: null, p_reason: why.trim() || null },
      `Moved to ${fmtDay(later, today)}${by ? `. ${by.split(' ')[0]} can see why.` : ''}`, onClose)
  }
  const sendBack = () => {
    if (backWhy.trim().length < 3) return setFormErr('Write the reason, at least a few words.')
    setFormErr('')
    run('work_reject_part', { p_part: mine.id, p_reason: backWhy.trim() }, `Sent back to ${by.split(' ')[0]}.`, onClose)
  }

  // design: Close is always there, also while the job loads
  const foot = <>
    <button type="button" className={`btn ${done ? 'y' : 'o'}`} onClick={onClose}>Close</button>
    {mine?.status === 'postponed' && <button type="button" className="btn y" disabled={busy} onClick={() => run('work_move_part', { p_part: mine.id, p_to: 'assigned' }, 'Back on your list.')}><Undo2 size={18} strokeWidth={1.6} aria-hidden="true" />Bring back now</button>}
    {open && (running
      ? <button type="button" className="btn y" disabled={busy} onClick={() => { onPause(); onClose() }}><Pause size={18} strokeWidth={1.6} aria-hidden="true" />Pause</button>
      : <button type="button" className="btn y" disabled={busy} onClick={() => { onStart(mine.id); onClose() }}><Play size={18} strokeWidth={1.6} aria-hidden="true" />Start</button>)}
  </>

  return (
    <OfficeSheet title={task?.title || 'Job'} onClose={onClose} foot={foot}>
      {err && <div className="err" role="alert">{err} <button type="button" className="btn o sm" onClick={load}>Try again</button></div>}
      {!d && !err && <p style={{ color: 'var(--muted)' }} aria-busy="true">Loading...</p>}
      {d && <>
        <p style={{ color: 'var(--muted)' }}>{projName(task.project_id) || 'No client'}{by ? ` · from ${by}` : ''}{dueLine ? ` · ${dueLine}` : ''}{task.is_urgent ? ' · Urgent' : ''}</p>
        {quote && <div className="kv"><span>Made from won quote {quote.quote_number}</span>
          <button type="button" className="btn o" style={{ height: 44 }} onClick={() => { onClose(); navigate(quote.segment === 'GOVERNMENT' ? `/proposal/${quote.id}` : `/quotes/${quote.id}`) }}><FileText size={18} strokeWidth={1.6} aria-hidden="true" />Open quote</button></div>}
        {mine?.reject_kind === 'sent_back' && mine.reject_reason && <div className="rule"><span><Undo2 size={16} strokeWidth={1.6} /></span><div>Sent back to you: {mine.reject_reason}</div></div>}
        {task.note && <><div className="lbl">Note</div><p style={{ whiteSpace: 'pre-wrap', fontSize: 14 }}>{task.note}</p></>}
        {photoFor && <button type="button" className="btn y" style={{ width: '100%', marginTop: 8 }} onClick={() => { onClose(); navigate(photoFor) }}><ImagePlus size={18} strokeWidth={1.6} aria-hidden="true" />Add the photo</button>}
        {task.template_id && <><div className="lbl">Repeats</div>
          <p style={{ fontSize: 14 }}>{tpl?.repeat_kind === 'daily' ? 'Every working day, made at 7 AM.' : tpl?.repeat_kind === 'weekly' ? 'Every week on its day, made at 7 AM.' : tpl?.repeat_kind === 'monthly' ? 'Every month on its date, made at 7 AM.' : 'A new copy is made on its days, at 7 AM.'}{task.created_by !== uid ? ' The person who made it, or your head, can stop it.' : ''}</p>
          {!open && task.created_by === uid && tpl?.is_active !== false && <button type="button" className="btn o" style={{ width: '100%' }} disabled={busy} onClick={stopRepeat}>Stop repeating</button>}</>}
        {d.steps.length > 0 && <><div className="lbl">Steps</div>{d.steps.map((s) => (
          <label key={s.id} style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44, cursor: 'pointer' }}>
            <input type="checkbox" checked={s.done} disabled={busy} style={{ width: 20, height: 20 }} onChange={(e) => run('work_toggle_step', { p_step: s.id, p_done: e.target.checked })} />{s.label}</label>))}</>}
        {done && <div className="rule"><span><Clock size={16} strokeWidth={1.6} /></span><div>You can reopen a job for 2 days after you finish it. After that, ask your head.</div></div>}
        {done && <><div className="lbl">Screenshot</div>
          {mine.finish_image
            ? <ShotView path={mine.finish_image} />
            : <><ShotPick file={shot} setFile={setShot} disabled={busy} />
                {shot && <button type="button" className="btn y" style={{ width: '100%', marginTop: 8 }} disabled={busy} onClick={addShot}><Check size={18} strokeWidth={1.6} aria-hidden="true" />Save screenshot</button>}</>}</>}
        {d.parts.filter((p) => p.assignee_id !== uid && p.finish_image).map((p) => <div key={p.id}><div className="lbl"><Face id={p.assignee_id} name={nameOf(p.assignee_id)} size={20} />Screenshot from {niceName(nameOf(p.assignee_id)).split(' ')[0]}</div><ShotView path={p.finish_image} /></div>)}

        {open && !task.template_id && <>
          <div className="lbl">Due day</div>
          <div className="chips">{dueOpts.map(([l, iso]) =>
            <button key={l} type="button" className={`chip${due === iso ? ' on' : ''}`} disabled={busy} onClick={() => setDue(iso)}>{l}</button>)}
            <button type="button" className={`chip${pickDue || (due && !dueOpts.some(([, d]) => d === due)) ? ' on' : ''}`} disabled={busy} onClick={() => { setPickDue(true); setDueDraft(due && due >= today ? due : '') }}>{due && !dueOpts.some(([, d]) => d === due) ? fmtDay(due, today) : 'Pick a date'}</button></div>
          {pickDue && <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <input className="fld" type="date" min={today} max={addDaysISO(today, 365)} value={dueDraft} aria-label="Pick a due date" style={{ flex: 1, minWidth: 0 }} disabled={busy} onChange={(e) => setDueDraft(e.target.value)} />
            {/* typing fires a change per digit (year 0002...), so save only on the button */}
            <button type="button" className="btn o" style={{ flex: 'none' }} disabled={busy || dueDraft.length !== 10 || dueDraft < today || dueDraft > addDaysISO(today, 365) || dueDraft === due} onClick={() => setDue(dueDraft)}>Set due date</button>
          </div>}
          <div className="lbl">Due time today</div>
          <div className="chips">{TIMES.map(([t, l]) =>
            <button key={t} type="button" className={`chip${due === today && mine.due_time?.slice(0, 5) === t ? ' on' : ''}`} disabled={busy} onClick={() => setTime(t)}>{l}</button>)}</div>
        </>}

        <div className="lbl">Comments</div>
        {d.comments.length === 0 && <p style={{ color: 'var(--muted)', fontSize: 13 }}>No comments yet.</p>}
        {d.comments.map((c) => <div key={c.id} className="cm"><Face id={c.user_id} name={nameOf(c.user_id)} size={24} /><div className="bb"><small>{nameOf(c.user_id)} · {fmtTime12(c.created_at)}</small>{c.body}</div></div>)}
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input className="fld" value={comment} maxLength={1000} placeholder="Write a comment" aria-label="Write a comment" onChange={(e) => setComment(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') sendComment() }} />
          <button type="button" className="btn y" aria-label="Send comment" disabled={busy || !comment.trim()} onClick={sendComment} style={{ flex: 'none' }}><Send size={18} strokeWidth={1.6} /></button>
        </div>
        <p className="note" style={{ marginTop: 6 }}>{by ? `${by.split(' ')[0]} is told when you write.` : 'Your head can see comments.'}</p>

        {open && <details className="mr"><summary>{task.template_id ? `More: later${task.created_by === uid ? ', stop' : ''}` : `More: later, give to${task.created_by === uid ? ', urgent' : ''}${by ? ', send back' : ''}`}</summary>
          <div className="lbl">Do it later</div>
          <div className="chips">{laterOpts.map(([l, iso]) =>
            <button key={l} type="button" className={`chip${later === iso && !pickLater ? ' on' : ''}`} onClick={() => { setPickLater(false); setLater(iso) }}>{l}</button>)}
            <button type="button" className={`chip${pickLater ? ' on' : ''}`} onClick={() => { setPickLater(true); if (!later || laterOpts.some(([, d]) => d === later)) setLater(null) }}>Pick a date</button></div>
          {pickLater && <input className="fld" type="date" value={later || ''} min={addDaysISO(today, 1)} aria-label="Pick a date" style={{ marginTop: 8 }} onChange={(e) => setLater(e.target.value || null)} />}
          {by && <input className="fld" value={why} maxLength={300} placeholder={`Why? ${by.split(' ')[0]} will see this`} aria-label="Why" style={{ marginTop: 10 }} onChange={(e) => setWhy(e.target.value)} />}
          {!back && <div className="err" role="alert">{formErr}</div>}
          <button type="button" className="btn o" style={{ width: '100%', marginTop: 10 }} disabled={busy} onClick={saveLater}>Move to later</button>

          {task.template_id ? (task.created_by === uid && tpl?.is_active !== false && <><div className="lbl">Stop this duty</div><button type="button" className="btn o" style={{ width: '100%' }} disabled={busy} onClick={stopRepeat}>Stop repeating</button></>) : <>
          {task.created_by === uid && <><div className="lbl">Change</div>
          <div className="chips">
            <button type="button" className={`chip${task.is_urgent ? ' on' : ''}`} disabled={busy}
              onClick={() => run('work_set_urgent', { p_task: task.id, p_urgent: !task.is_urgent }, task.is_urgent ? 'Not urgent now' : 'Marked urgent')}>{task.is_urgent ? 'Urgent · tap to remove' : 'Mark urgent'}</button>
          </div></>}
          <div className="lbl">Give to someone else</div>
          <OfficePeoplePick users={users.filter((u) => u.id !== uid)} value={giveTo} onPick={setGiveTo} />
          {giveTo && <button type="button" className="btn o" style={{ width: '100%', marginTop: 10 }} disabled={busy}
            onClick={() => run('work_reassign_part', { p_part: mine.id, p_to: giveTo }, `Given to ${niceName(nameOf(giveTo)).split(' ')[0]}. They get a message.`, onClose)}>Give to {niceName(nameOf(giveTo)).split(' ')[0]}</button>}

          {by && <>
            <div className="lbl">Not mine?</div>
            {!back
              ? <button type="button" className="btn o" style={{ width: '100%' }} onClick={() => setBack(true)}><Undo2 size={18} strokeWidth={1.6} aria-hidden="true" />Send back to {by.split(' ')[0]}</button>
              : <>
                  <div className="chips">{DECLINE.map((r) => <button key={r} type="button" className={`chip${backWhy === r ? ' on' : ''}`} onClick={() => setBackWhy(r)}>{r}</button>)}</div>
                  <input className="fld" value={backWhy} maxLength={300} placeholder={`Reason. ${by.split(' ')[0]} will see this`} aria-label="Reason" style={{ marginTop: 10 }} onChange={(e) => setBackWhy(e.target.value)} />
                  <button type="button" className="btn o" style={{ width: '100%', marginTop: 10 }} disabled={busy} onClick={sendBack}><Check size={18} strokeWidth={1.6} aria-hidden="true" />Send back</button>
                </>}
          </>}
          </>}
          {back && <div className="err" role="alert">{formErr}</div>}
        </details>}
      </>}
    </OfficeSheet>
  )
}
