// The owner's look for Team > Office work (design admin_minimal.html). TeamWorkV2 keeps the data and every save; these only draw.
import { People } from '../../components/work/Face'
import { AlertTriangle, Archive, ArchiveRestore, Check, FileText, FolderOpen, GitMerge, Pencil, Play } from 'lucide-react'
import UserAvatar from '../../components/common/UserAvatar'
import { clientColor, fmtDateShort, fmtDur, initialsOf } from '../../utils/workUtils'
import { Bar, Box, Kv, Ring, Table } from './adminUi'
import WorkOverview from './WorkOverview'

const New = ({ children }) => <div className="hrn"><div className="adm">{children}</div></div>
const rs = (n) => `\u20B9${Math.round(Number(n || 0)).toLocaleString('en-IN')}`
const TILE = { 'In process': ['blue', Play], Assigned: ['violet', FileText], Overdue: ['rose', AlertTriangle], Finished: ['green', Check] }

// segs: [label, value, sub, onClick, active]. The Tasks numbers are tiles; one or two numbers are just a heading line.
function Segs({ eyebrow, segs }) {
  if (!segs.every(([l]) => TILE[l])) return <New><div className="gh wk-line"><h2>{eyebrow}</h2>{segs.map(([l, v, sub]) => <span key={l} className="c num">{[segs.length > 1 && l, v].filter(Boolean).join(' ')}{sub ? ` · ${sub}` : ''}</span>)}</div></New>
  return <New><div className="st2 st4">
    {segs.map(([l, v, sub, go, on], i) => {
      const [col, Icon] = TILE[l]
      return <button key={l} type="button" className="sti" aria-pressed={!!on} onClick={go} style={{ '--i': i, '--tc': `var(--${col})`, '--tt': `var(--${col}-t)` }}>
        <span className="it"><Icon /></span><div><small>{l}</small><b className="num">{v}</b><small className="s">{sub}</small></div>
      </button>
    })}
  </div></New>
}

function Hours({ report, cost, canCost, projName, nameOf, taskTitles, taskClient, taskPeople, users, rangeLabel, onOpen }) {
  const proj = [...(report?.by_project || [])].sort((a, b) => b.seconds - a.seconds)
  const total = proj.reduce((t, p) => t + Number(p.seconds || 0), 0) || 1
  const costBy = Object.fromEntries((cost?.by_project || []).map(p => [p.project_id, p]))
  const secs = Number(cost?.total_seconds || 0)
  const faces = (t) => (taskPeople[t.task_id] || []).length
    ? <span className="wk-faces">{taskPeople[t.task_id].slice(0, 3).map(id => <UserAvatar key={id} className="av2" name={nameOf(id)} url={users.find(u => u.id === id)?.profile_image_url} userId={id} size={28} />)}</span> : t.people
  return <New>
    <div className="dg c2">
      {canCost && cost?.total_cost != null && <Box title="Hours and cost" side={rangeLabel}><Kv rows={[
        ['Team cost', rs(cost.total_cost)], ['Hours tracked', fmtDur(secs)], ['Cost per hour', rs(secs ? cost.total_cost / (secs / 3600) : 0)],
        ['Not on any task', `${secs ? Math.round(cost.unassigned_seconds / secs * 100) : 0}% · ${fmtDur(cost.unassigned_seconds || 0)}`]]} /></Box>}
      <Box title="Share of time by client" side={rangeLabel}>
        {proj.length ? proj.slice(0, 40).map(p => <Bar key={p.project_id || 'none'} label={projName(p.project_id) || 'No client'} pct={p.seconds / total * 100} colour={clientColor(projName(p.project_id))}
          value={[`${Math.round(p.seconds / total * 100)}%`, fmtDur(p.seconds), canCost && costBy[p.project_id] && rs(costBy[p.project_id].cost)].filter(Boolean).join(' · ')} />) : <p className="emp">No time in this range.</p>}
        <p className="note">{canCost ? "Cost is hours multiplied by each person's pay per hour." : 'Cost figures are shown to admin and accounts only.'}</p>
      </Box>
    </div>
    {canCost && cost && <section className="wk-sec"><div className="gh"><h2>Task cost</h2><span className="c">Tap a task for who spent how long</span></div>
      <Table head={['Task', 'Client', 'People', '>Hours', '>Cost']} empty="No task time in this range." rows={[...(cost.by_task || [])].sort((a, b) => b.cost - a.cost).slice(0, 80).map(t => ({
        key: t.task_id, onClick: () => onOpen(t.task_id), cells: [<b>{taskTitles[t.task_id] || 'Task'}</b>, taskClient[t.task_id] || 'No client', faces(t), fmtDur(t.seconds), rs(t.cost)] }))} /></section>}
  </New>
}

const NONE = { tasks: new Set(), done: new Set(), open: 0, late: 0, due: null, people: [] }
function Clients({ rows, stats, hours, costBy, canCost, nameOf, onOpen, onEdit, onArchive }) {
  if (!rows.length) return <New><div className="box"><p className="emp">No clients with time or open tasks in these dates.</p></div></New>
  return <New><div className="dg c2">{rows.map(p => {
    const s = stats[p.id] || NONE, total = s.tasks.size, done = s.done.size
    const [tag, tone] = !p.is_active ? ['Archived', ''] : s.late ? [`${s.late} late`, 'bad'] : s.open ? ['In progress', 'in'] : ['Quiet', '']
    return <div key={p.id} className="box wk-cl">
      <div className="wk-clh"><span className="wk-cli" style={{ background: clientColor(p.name) }} aria-hidden="true">{initialsOf(p.name)}</span>
        <div className="tx"><b title={p.name}>{p.name}</b><span>{s.due ? `Next due ${fmtDateShort(s.due)}` : 'Nothing open'} · {done} of {total} tasks done</span></div>
        <span className={`wk-pill ${tone}`}>{tag}</span><Ring pct={total ? Math.round(done / total * 100) : 0} label="Tasks done" /></div>
      <Kv rows={[['People', s.people.length ? <People ids={s.people} nameOf={nameOf} /> : 'No one now'], ['Hours', fmtDur(hours[p.id]?.seconds || 0)], ...(canCost ? [['Cost', costBy[p.id] ? rs(costBy[p.id].cost) : '-']] : [])]} />
      <div className="wk-acts">
        <button type="button" className="btn o sm" onClick={() => onOpen(p.id)}><FolderOpen />Open</button>
        <button type="button" className="btn o sm" onClick={() => onEdit(p, 'name')}><Pencil />Edit name</button>
        <button type="button" className="btn o sm" onClick={() => onArchive(p)}>{p.is_active ? <Archive /> : <ArchiveRestore />}{p.is_active ? 'Archive' : 'Bring back'}</button>
        <button type="button" className="btn o sm" onClick={() => onEdit(p, 'merge')}><GitMerge />Merge</button>
      </div>
    </div>
  })}</div></New>
}

export const workUi = { Overview: WorkOverview, Segs, Hours, Clients }
