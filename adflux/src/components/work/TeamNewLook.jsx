// Team Work in the new design (office_simple.html team() / person()): top, hero, day report line, People cards,
// old late jobs and the person popup. Styles: office-new.css (.ofn). Every button calls a save the app already had
// (work_nudge_part, work_send_reminder, work_reassign_part, work_stop_person_timer, work_set_member). HR = view only.
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, Check, Clock, Plus, Send, Trash2 } from 'lucide-react'
import '../../styles/office-new.css'
import { supabase } from '../../lib/supabase'
import { toastError, toastSuccess } from '../v2/Toast'
import { confirmDialog } from '../v2/ConfirmDialog'
import { fmtDur, fmtClock, dayStartISO, addDaysISO, dueState, fmtDateShort } from '../../utils/workUtils'
import { sendsDayReport } from '../../utils/teamCounts'
import UserAvatar from '../common/UserAvatar'
import { Face, People, pretty } from './Face'
import OfficeSheet from '../office/OfficeSheet'
import { OnTimeCell, paidOnTime } from './OnTimeScoreCard'

const open = (p) => p.status !== 'finished' && p.status !== 'postponed'
const dueOf = (p) => p.due_date || p.task?.due_date
export const isLatePart = (p) => open(p) && dueState(dueOf(p), p.status).cls === 'bad'
// Department dot (design DEP): creative violet, accounts green, HR / office admin rose, everyone else blue.
const dept = (u) => {
  const d = `${u?.designation || ''} ${u?.role || ''}`.toLowerCase()
  if (/design|video|edit|creative/.test(d)) return ['var(--violet)', 'Creative']
  if (/account/.test(d)) return ['var(--green)', 'Accounts']
  if (/\bhr\b|office admin|office_admin/.test(d)) return ['var(--rose)', 'HR']
  return ['var(--blue)', 'Team']
}

// Who a head can remind about a late job: an active person who is not the owner side, not an agency and not themself.
const remindable = (p, users, uid) => {
  const u = users.find((x) => x.id === p.assignee_id)
  return p.assignee_id !== uid && u?.is_active && !['admin', 'co_owner', 'agency'].includes(u.role)
}

async function nudgeMany(list) {
  let ok = 0, skipped = 0, firstErr = null
  for (const p of list) {
    const { error } = await supabase.rpc('work_nudge_part', { p_part: p.id })
    if (!error) ok++
    else if (/already nudged/i.test(error.message || '')) skipped++
    else firstErr = firstErr || error
  }
  return { ok, skipped, firstErr }
}

// neat (owner's new Team page): 'actions' = only the buttons, 'report' = only the day report line
export function TeamTop({ neat, teamSecs, members, running, parts, users, uid, pending, shares, offToday, viewOnly, canSend, busy, setBusy, latch, onApprove, onNewTask }) {
  const late = parts.filter(isLatePart)
  const lateTo = late.filter((p) => remindable(p, users, uid))
  const latePeople = new Set(late.map((p) => p.assignee_id)).size
  const ids = members.map((m) => m.user_id)
  const shared = new Set(shares.map((s) => s.user_id))
  // only the office team sends the day report (sales, telecallers and Ops do not)
  const due = ids.filter((id) => sendsDayReport(users.find((x) => x.id === id)?.role))
  const notYet = due.filter((id) => !shared.has(id))
  const first = (id) => pretty(users.find((u) => u.id === id)?.name || 'Someone').split(' ')[0]
  const guard = async (fn) => { if (latch.current) return; latch.current = true; setBusy(true); try { await fn() } finally { latch.current = false; setBusy(false) } }

  const remindLate = () => guard(async () => {
    const people = new Set(lateTo.map((p) => p.assignee_id)).size
    if (!(await confirmDialog({ title: `Remind ${people} ${people === 1 ? 'person' : 'people'}?`, message: `A reminder goes for ${lateTo.length} late ${lateTo.length === 1 ? 'task' : 'tasks'} (app and WhatsApp). A task reminded in the last 2 hours is skipped.`, confirmLabel: 'Send reminders' }))) return
    const { ok, skipped, firstErr } = await nudgeMany(lateTo)
    if (ok) toastSuccess(`Reminder sent for ${ok} ${ok === 1 ? 'task' : 'tasks'}.${skipped ? ` ${skipped} skipped (reminded in the last 2 hours).` : ''}`)
    else if (!firstErr) toastError(null, 'No reminder sent. Each of these was reminded in the last 2 hours.')
    if (firstErr) toastError(firstErr, 'Some reminders could not be sent.')
  })
  const remindReport = () => guard(async () => {
    const { data, error } = await supabase.rpc('work_send_reminder', { p_users: notYet, p_kind: 'evening' })
    if (error) toastError(error, 'Could not send.'); else toastSuccess(`Reminder sent to ${data} ${data === 1 ? 'person' : 'people'}.`)
  })

  const lateBtn = !viewOnly && lateTo.length > 0 && <button type="button" className="btn o" disabled={busy} onClick={remindLate}><Bell size={18} strokeWidth={1.6} aria-hidden="true" />Remind all late ({lateTo.length})</button>
  const newBtn = !viewOnly && <button type="button" className="btn o" onClick={onNewTask}><Plus size={18} strokeWidth={1.6} aria-hidden="true" />New task</button>
  const report = offToday ? (
    <div className="ban" style={{ borderColor: 'var(--line)', background: 'var(--card)' }}><Send size={18} strokeWidth={1.6} aria-hidden="true" /><span><b>Office is off today.</b> No day report is due.</span></div>
  ) : (
    <div className="ban" style={{ borderColor: 'var(--line)', background: 'var(--card)' }}>
      <Send size={18} strokeWidth={1.6} aria-hidden="true" />
      <span style={neat ? { flex: 1 } : undefined}><b>Day report: {due.length - notYet.length} of {due.length} shared.</b> {!notYet.length ? 'Everyone has shared.' : neat ? <>Not yet: <People ids={notYet} nameOf={first} /></> : `Not yet: ${notYet.map(first).join(', ')}`}</span>
      {!neat && <span className="sp" style={{ flex: 1 }} />}
      {canSend && notYet.length > 0 && <button type="button" className="btn o" disabled={busy} onClick={remindReport}>Remind {notYet.length}</button>}
    </div>
  )
  if (neat) return <div className="hrn"><div className="adm">{neat === 'report' ? report : <div className="wk-acts">{lateBtn}<Link className="btn o" to="/a/team/mine"><Clock size={18} strokeWidth={1.6} aria-hidden="true" />My work</Link>{newBtn}</div>}</div></div>

  return (
    <>
      <header className="hd">
        <div><h1>Team</h1><div className="d">For heads · who is on what right now</div></div>
        <div className="sp" />
        {lateBtn}
        {newBtn}
        <button type="button" className="btn y" onClick={onApprove}><Check size={18} strokeWidth={1.6} aria-hidden="true" />Time to approve ({pending.length})</button>
      </header>
      <section className="hero mgmt solo">
        <span className="eb">Team now</span>
        <b className="hn num">{running.length} <small>of {ids.length} working · {fmtDur(teamSecs)} logged</small></b>
        <span className="hc">
          {late.length ? `${late.length} late ${late.length === 1 ? 'task' : 'tasks'} with ${latePeople} ${latePeople === 1 ? 'person' : 'people'}` : 'No late tasks'}
          {' · '}{pending.length ? `${pending.length} time ${pending.length === 1 ? 'entry' : 'entries'} waiting for you` : 'no time entries waiting'}
        </span>
      </section>
      {report}
    </>
  )
}

export function TeamPeople({ members, users, parts, runBy, byPerson, hoursNote, projName, nameOf, today, now, uid, isAdmin, viewOnly, busy, rpc, onSet, onOpenTask, recentPartIds, shares }) {
  const [f, setF] = useState('All')
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(null)
  const [adding, setAdding] = useState(false)
  const [add, setAdd] = useState('')
  const userOf = (id) => users.find((u) => u.id === id) || {}
  const t0 = Date.parse(dayStartISO(today))
  const stuckCut = Date.parse(dayStartISO(addDaysISO(today, -2)))
  const people = useMemo(() => members.map((m) => {
    const mine = parts.filter((p) => p.assignee_id === m.user_id)
    return {
      m, u: userOf(m.user_id), r: runBy[m.user_id],
      done: mine.filter((p) => p.status === 'finished' && p.finished_at && Date.parse(p.finished_at) >= t0).length,
      late: mine.filter(isLatePart).length,
      stuck: mine.some((p) => p.status === 'in_process' && p.created_at && Date.parse(p.created_at) < stuckCut && !recentPartIds.has(p.id) && runBy[m.user_id]?.part_id !== p.id),
      secs: Number(byPerson[m.user_id]?.seconds || 0),
    }
  }), [members, parts, runBy, byPerson, users, recentPartIds, today]) // eslint-disable-line react-hooks/exhaustive-deps
  const F = { All: () => true, 'Working now': (p) => !!p.r, 'No timer': (p) => !p.r, Late: (p) => p.late > 0 }
  const nowText = (p) => p.r ? `${projName(p.r.project_id) || 'No client'} · ${p.r.task_label || 'working'}` : 'No timer running'
  const shown = people.filter(F[f]).filter((p) => !q.trim() || `${nameOf(p.m.user_id)} ${p.u.designation || ''} ${nowText(p)}`.toLowerCase().includes(q.trim().toLowerCase()))

  // Old late jobs: still open, more than a week past the due date.
  const weekAgo = addDaysISO(today, -7)
  const old = parts.filter((p) => open(p) && dueOf(p) && dueOf(p) < weekAgo).sort((a, b) => (dueOf(a) < dueOf(b) ? -1 : 1))
  const giveList = users.filter((u) => u.is_active && u.role !== 'agency' && members.some((m) => m.user_id === u.id))
  const candidates = users.filter((u) => u.is_active && u.role !== 'agency' && !members.some((m) => m.user_id === u.id))

  return (
    <>
      {old.length > 0 && (
        <div className="box" style={{ marginBottom: 16 }}>
          <h3 className="wr">Old late jobs ({old.length})<span>late more than a week · {viewOnly ? 'view only' : 'open it or give it to someone'}</span></h3>
          {old.slice(0, 20).map((p) => (
            <div key={p.id} className="kv" style={{ flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <Face id={p.assignee_id} name={nameOf(p.assignee_id)} size={36} />
              <span style={{ flex: 1, minWidth: 200 }}><b style={{ display: 'block', color: 'var(--ink)' }}>{p.task?.title || 'Task'}</b><span style={{ fontSize: 13 }}>{pretty(nameOf(p.assignee_id))} · was due {fmtDateShort(dueOf(p))}</span></span>
              {!userOf(p.assignee_id).is_active && <span className="tag t-red">Person left</span>}
              <span style={{ display: 'flex', gap: 8 }}>
                {!viewOnly && (
                  <select className="fld" style={{ height: 44, width: 'auto' }} aria-label={`Give ${p.task?.title || 'this task'} to someone`} value="" disabled={busy}
                    onChange={async (e) => {
                      const to = e.target.value
                      if (to && await confirmDialog({ title: `Give this job to ${pretty(nameOf(to)).split(' ')[0]}?`, message: `${p.task?.title || 'This task'} moves from ${pretty(nameOf(p.assignee_id)).split(' ')[0]} to ${pretty(nameOf(to)).split(' ')[0]}. They get a message.`, confirmLabel: 'Give' }))
                        rpc('work_reassign_part', { p_part: p.id, p_to: to }, `Given to ${pretty(nameOf(to)).split(' ')[0]}. They get a message.`)
                    }}>
                    <option value="">Give to</option>
                    {giveList.filter((u) => u.id !== p.assignee_id).map((u) => <option key={u.id} value={u.id}>{pretty(u.name)}</option>)}
                  </select>
                )}
                <button type="button" className="btn o" onClick={() => onOpenTask(p.task_id)}>Open</button>
              </span>
            </div>
          ))}
          {old.length > 20 && <p className="note" style={{ marginTop: 8 }}>{old.length - 20} more on the Tasks tab (Overdue only).</p>}
        </div>
      )}

      <div className="tbar" style={{ gap: 8, flexWrap: 'wrap' }}>
        <input className="fld" style={{ flex: 1, minWidth: 180, maxWidth: 320 }} type="search" placeholder="Search a person or job" aria-label="Search a person or job" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="chips">
          {Object.keys(F).map((k) => <button key={k} type="button" className={`chip${f === k ? ' on' : ''}`} aria-pressed={f === k} onClick={() => setF(k)}>{k} {people.filter(F[k]).length}</button>)}
        </div>
        {isAdmin && <button type="button" className="btn o" onClick={() => setAdding((v) => !v)}><Plus size={18} strokeWidth={1.6} aria-hidden="true" />Add person</button>}
      </div>
      {isAdmin && adding && (
        <div className="tbar" style={{ gap: 8 }}>
          <select className="fld" style={{ flex: 1, minWidth: 220, maxWidth: 420 }} value={add} onChange={(e) => setAdd(e.target.value)} aria-label="Person to add">
            <option value="">Pick a person</option>
            {candidates.map((u) => <option key={u.id} value={u.id}>{pretty(u.name)}{u.designation ? ` - ${u.designation}` : ''}</option>)}
          </select>
          <button type="button" className="btn y" disabled={!add || busy} onClick={async () => { if (await onSet(add, true, false)) { setAdd(''); setAdding(false) } }}>Add</button>
        </div>
      )}
      {hoursNote && <p className="note" style={{ margin: '0 0 10px' }}>Hours on the cards: {hoursNote}.</p>}

      <div className="tp">
        {shown.map((p, j) => {
          const nm = pretty(nameOf(p.m.user_id)), [col, dn] = dept(p.u)
          return (
            <div key={p.m.user_id} className="pc" role="button" tabIndex={0} style={{ '--i': j, cursor: 'pointer' }}
              onClick={() => setSel(p.m.user_id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSel(p.m.user_id) } }}>
              <div className="t">
                <UserAvatar className="av2" name={nm} url={p.u.profile_image_url} userId={p.m.user_id} size={40} />
                <div style={{ minWidth: 0 }}>
                  <b style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nm}</b>
                  <span className="dd" style={{ background: col, marginLeft: 0, marginRight: 6 }} title={dn} />
                  <span>{p.u.designation || dn}{p.m.is_head ? ' · Head' : ''}</span>
                </div>
              </div>
              <div className="nw"><i className={p.r ? '' : 'off'} /><span style={{ minWidth: 0, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nowText(p)}</span>{p.r && <b className="num">{fmtClock((now - new Date(p.r.started_at)) / 1000)}</b>}</div>
              <div className="st">
                <span className="tag t-green">{p.done} done</span>
                {p.late > 0 && <span className="tag t-red">{p.late} late</span>}
                {p.stuck && <span className="tag t-amber">No time in 2 days</span>}
                <span className="tag t-grey">{fmtDur(p.secs)}</span>
              </div>
            </div>
          )
        })}
        {shown.length === 0 && <p className="emp" style={{ gridColumn: '1 / -1' }}>{members.length ? 'No one matches this filter.' : 'No one yet. People get on the timeclock when they are given a task.'}</p>}
      </div>

      {sel && (() => {
        const p = people.find((x) => x.m.user_id === sel)
        if (!p) return null
        const nm = pretty(nameOf(sel)), firstN = nm.split(' ')[0]
        const jobs = parts.filter((x) => x.assignee_id === sel && open(x)).sort((a, b) => (isLatePart(b) - isLatePart(a)) || String(dueOf(a) || '9').localeCompare(String(dueOf(b) || '9')))
        const canNudge = !viewOnly && sel !== uid && p.u.is_active && !['admin', 'co_owner', 'agency'].includes(p.u.role)
        const sharedToday = shares.some((s) => s.user_id === sel)
        return (
          <OfficeSheet title={nm} onClose={() => setSel(null)}
            foot={<><Link to={`/work-profile?user=${sel}`} className="btn o">Full profile</Link><button type="button" className="btn y" onClick={() => setSel(null)}>Close</button></>}>
            <p style={{ color: 'var(--muted)' }}>{p.u.designation || dept(p.u)[1]}{p.m.is_head ? ' · Head' : ''} · {fmtDur(p.secs)}{hoursNote ? ` (${hoursNote})` : ' today'}</p>
            <div className="lbl">Right now</div>
            <div className="kv" style={{ alignItems: 'center' }}>
              <span>{p.r ? nowText(p) : 'No timer running'}{p.r && <> · <b className="num" style={{ color: 'var(--ink)' }}>{fmtClock((now - new Date(p.r.started_at)) / 1000)}</b></>}</span>
              {p.r && !viewOnly && <button type="button" className="btn o" disabled={busy}
                onClick={async () => { if (await confirmDialog({ title: 'Stop this timer?', message: `${firstN}'s running timer stops now. They get a notice and can start it again.`, confirmLabel: 'Stop timer', danger: true })) rpc('work_stop_person_timer', { p_user: sel }, 'Timer stopped.') }}>Stop timer</button>}
            </div>
            <div className="lbl">Open jobs ({jobs.length})</div>
            {jobs.length === 0 && <p style={{ color: 'var(--muted)', fontSize: 13 }}>No open jobs.</p>}
            {jobs.slice(0, 15).map((x) => {
              const ds = dueState(dueOf(x), x.status)
              return (
                <div key={x.id} className="kv" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <button type="button" style={{ flex: 1, minWidth: 160, textAlign: 'left', color: 'var(--ink)' }} onClick={() => { setSel(null); onOpenTask(x.task_id) }}>
                    <b style={{ display: 'block' }}>{x.task?.title || 'Task'}</b>
                    <span style={{ fontSize: 12, color: 'var(--muted)' }}>{projName(x.task?.project_id) || 'No client'} · {x.status === 'in_process' ? 'Doing' : 'Not started'}</span>
                  </button>
                  <span className={`tag ${ds.cls === 'bad' ? 't-red' : ds.cls === 'warn' ? 't-amber' : 't-grey'}`}>{ds.label}</span>
                  {canNudge && ds.cls === 'bad' && <button type="button" className="btn o" disabled={busy} onClick={() => rpc('work_nudge_part', { p_part: x.id }, `Reminder sent to ${firstN}.`)}><Bell size={18} strokeWidth={1.6} aria-hidden="true" />Remind</button>}
                </div>
              )
            })}
            {jobs.length > 15 && <p className="note">{jobs.length - 15} more in Full profile.</p>}
            <div className="lbl">Day report</div>
            <p style={{ fontSize: 14 }}>{sharedToday ? 'Shared today.' : 'Not shared yet today.'}</p>
            {isAdmin && paidOnTime(p.u.role) && <><div className="lbl">On-time score</div><OnTimeCell userId={sel} /></>}
            {isAdmin && (
              <>
                <div className="lbl">Admin only</div>
                <div className="chips">
                  <button type="button" className="chip" disabled={busy} onClick={() => onSet(sel, true, !p.m.is_head)}>{p.m.is_head ? 'Remove as head' : 'Make head'}</button>
                  <button type="button" className="chip" style={{ color: 'var(--rose-t)' }} disabled={busy}
                    onClick={async () => { if (await confirmDialog({ title: `Remove ${nm} from Team Work?`, message: 'They stop showing on the timeclock and in Team Work. Their past hours stay. You can add them back with Add person.', confirmLabel: 'Remove', danger: true })) { if (await onSet(sel, false, false)) setSel(null) } }}>
                    <Trash2 size={16} strokeWidth={1.6} aria-hidden="true" />Remove from team</button>
                </div>
              </>
            )}
          </OfficeSheet>
        )
      })()}
    </>
  )
}
