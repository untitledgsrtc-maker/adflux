// Overview tab of Team > Office work (design admin_minimal.html tm_work), owner's new page only. Data and saves come from TeamWorkV2.
// The evening report (shared, not yet, Remind) is the line right above this.
import { Check, Clock, FileText, Pause, Users } from 'lucide-react'
import UserAvatar from '../../components/common/UserAvatar'
import { People } from '../../components/work/Face'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { addDaysISO, dayStartISO, dueState, fmtClock, fmtDur, fmtDateShort, fmtTimeIST } from '../../utils/workUtils'
import { Box, Ring, Tiles } from './adminUi'

const first = (n) => (n || '').split(' ')[0]
const MAX = 6
const Row = ({ title, sub, pic, children }) => <div className="upr">{pic}<div className="tx"><b>{title}</b><span>{sub}</span></div>{children}</div>
const More = ({ n, onClick }) => n > MAX ? <button type="button" className="btn o sm" style={{ marginTop: 8 }} onClick={onClick}>See all {n}</button> : null

export default function WorkOverview({ stuckParts, openTasks, report, from, to, today, rangeLabel, pending, parts, items, running, memberIds, templates, firedToday, nameOf, photoOf, projName, now, busy, rpc, setTab, setOpenTask }) {
  const late = parts.filter(p => p.status !== 'finished' && p.status !== 'postponed' && dueState(p.due_date || p.task?.due_date, p.status).cls === 'bad')
  const lateIds = new Set(late.map(p => p.id)), stuck = stuckParts.filter(p => !lateIds.has(p.id))
  const need = [
    ...pending.map(e => ({ k: 't' + e.id, u: e.user_id, t: `${first(nameOf(e.user_id))} · forgotten time`, s: `${fmtDateShort(e.started_at.slice(0, 10))} · ${fmtTimeIST(e.started_at)} to ${fmtTimeIST(e.ended_at)}`, l: 'Review', go: () => setTab('approvals') })),
    ...late.map(p => ({ k: p.id, u: p.assignee_id, t: p.task?.title || 'Task', s: `${first(nameOf(p.assignee_id))} · late, was due ${fmtDateShort(p.due_date || p.task?.due_date)}`, l: 'Open', go: () => setOpenTask(p.task_id) })),
    ...stuck.map(i => ({ k: i.id, u: i.assignee_id, t: i.task?.title || 'Task', s: `${first(nameOf(i.assignee_id))} · no time in 2 days`, l: 'Open', go: () => setOpenTask(i.task_id) })),
  ]
  const on = new Set(running.map(r => r.user_id)), idle = memberIds.filter(id => !on.has(id))
  const pic = (id) => <UserAvatar className="av2" name={nameOf(id)} url={photoOf(id)} userId={id} size={36} />
  // same rule as a person's own page in TeamPeople
  const stop = async (id) => { if (await confirmDialog({ title: 'Stop this timer?', message: `${first(nameOf(id))}'s running timer stops now. They get a notice and can start it again.`, confirmLabel: 'Stop timer', danger: true })) rpc('work_stop_person_timer', { p_user: id }, 'Timer stopped.') }
  const taskOf = (r) => parts.find(p => p.id === r.part_id)?.task?.title || r.task_label || r.note || 'Work'
  // finished parts are only loaded for the last 7 days, so an older range says so
  const old = from < addDaysISO(today, -7), f0 = Date.parse(dayStartISO(old ? addDaysISO(today, -7) : from)), f1 = Date.parse(dayStartISO(addDaysISO(to, 1)))
  const fin = parts.filter(p => p.status === 'finished' && Date.parse(p.finished_at) >= f0 && (old || Date.parse(p.finished_at) < f1)).length
  const open = parts.filter(p => p.status !== 'finished' && p.status !== 'postponed').length, pct = fin + open ? Math.round(fin / (fin + open) * 100) : 0
  const gone = to < addDaysISO(today, -7)
  const per = gone ? 'not kept for this old date' : old ? 'last 7 days' : rangeLabel, by = report?.by_person || []
  return <div className="hrn"><div className="adm">
    <Tiles items={[
      [`Team hours · ${rangeLabel}`, fmtDur(by.reduce((t, x) => t + Number(x.seconds || 0), 0)), 'blue', Clock, `${by.filter(x => Number(x.seconds) > 0).length} people tracked`],
      ['Working now', `${on.size} of ${memberIds.length}`, 'green', Users, 'live'],
      ['Open tasks', open, 'violet', FileText, `${late.length} late`, null, () => openTasks()],
      [`Finished · ${per}`, gone ? '-' : fin, 'amber', Check],
    ]} />
    {!gone && <div className="box wk-ov"><Ring pct={pct} label="Tasks done" /><p><b>{fin} of {fin + open}</b> tasks done · {per}<br /><span className="note">Open tasks count what is still open now.</span></p>
      <button type="button" className="btn o" onClick={() => setTab('timeline')}><Clock size={18} strokeWidth={1.6} />Open timeline</button></div>}
    <div className="dg c2">
      <Box title="Needs you" side={need.length || ''}>
        {need.length ? need.slice(0, MAX).map(x => <Row key={x.k} pic={pic(x.u)} title={x.t} sub={x.s}><button type="button" className="btn o sm" onClick={x.go}>{x.l}</button></Row>) : <p className="emp">Nothing needs you right now.</p>}
        <More n={need.length} onClick={() => setTab(pending.length > MAX ? 'approvals' : 'tasks')} />
      </Box>
      <Box title="Who is working" side="live">
        {running.length ? running.map(r => <Row key={r.id} pic={pic(r.user_id)} title={`${first(nameOf(r.user_id))} · ${fmtClock((now - Date.parse(r.started_at)) / 1000 - (r.break_seconds || 0))}`} sub={[projName(r.project_id), taskOf(r)].filter(Boolean).join(' · ')}>
          <button type="button" className="btn o sm" disabled={busy} onClick={() => stop(r.user_id)}><Pause size={16} strokeWidth={1.6} />Stop</button></Row>) : <p className="emp">No timer is running.</p>}
        {idle.length > 0 && <div className="note">Not running: <People ids={idle} nameOf={nameOf} /></div>}
      </Box>
      <Box title="Repeating tasks" side={templates.length || ''}>
        {templates.length ? templates.slice(0, MAX).map(t => <Row key={t.id} pic={pic(t.assignee_id)} title={t.title} sub={[first(nameOf(t.assignee_id)), projName(t.project_id), t.paused_at && 'paused'].filter(Boolean).join(' · ')} />) : <p className="emp">No repeating tasks yet.</p>}
        <button type="button" className="btn o sm" style={{ marginTop: 8 }} onClick={() => setTab('setup')}>{templates.length > MAX ? `See all ${templates.length} and edit` : 'Add or edit'}</button>
      </Box>
      <Box title="Fired this morning" side="repeating tasks made today">
        {firedToday.length ? firedToday.slice(0, MAX).map(p => <Row key={p.id} pic={pic(p.assignee_id)} title={p.task?.title} sub={[first(nameOf(p.assignee_id)), projName(p.task?.project_id)].filter(Boolean).join(' · ')} />) : <p className="emp">None today: none set, or a Sunday or holiday.</p>}
        <More n={firedToday.length} onClick={() => setTab('setup')} />
      </Box>
    </div>
  </div></div>
}
