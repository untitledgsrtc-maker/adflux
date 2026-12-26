// src/pages/v2/TeamWorkV2.jsx - Phase 365. The head / admin view of the Work module:
// Overview, Tasks board, People (live timers + who is on the timeclock), Clients, Timeline,
// Hours & cost (cost = admin + accounts only), Approvals (added-later time).
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { Plus, Loader2, Check, X, AlertTriangle, Repeat, Pencil, GitMerge, Archive, ArchiveRestore, Building2, Calendar } from 'lucide-react'
import '../../styles/work.css'
import '../../styles/work-glass.css'
import { supabase } from '../../lib/supabase'
import { workRpc } from '../../utils/workFinish'
import { useAuth } from '../../hooks/useAuth'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { istTodayISO } from '../../utils/istDate'
import { toastError, toastSuccess } from '../../components/v2/Toast'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { fmtDur, dayStartISO, addDaysISO, fmtTimeIST, fmtDateShort, dueState, initialsOf, clientColor, istHourOf } from '../../utils/workUtils'
import WorkCalendar from '../../components/work/WorkCalendar'
import ActivityTab from '../../components/work/ActivityTab'
import InsightsTab from '../../components/work/InsightsTab'
import WorkBoard from '../../components/work/WorkBoard'
import { NewUi } from '../../components/work/Face'
import UserAvatar from '../../components/common/UserAvatar'
import NewTaskModal from '../../components/work/NewTaskModal'
import PostponeModal from '../../components/work/PostponeModal'
import TaskDetailModal from '../../components/work/TaskDetailModal'
import DateField from '../../components/work/DateField'
import RepeatingTasksCard from '../../components/work/RepeatingTasksCard'
import { TeamTop, TeamPeople } from '../../components/work/TeamNewLook'
import { fetchAllPages } from '../../utils/fetchAllPages'
import { isOffDay } from '../../utils/teamCounts'

// Phase 919 - new office design: People first; Clients + repeating duties live under Setup; Overview folded into the new top
const TABS = [['people', 'People'], ['timeline', 'Timeline'], ['hours', 'Hours and cost'], ['tasks', 'Tasks'], ['calendar', 'Calendar'],
  ['approvals', 'Approvals'], ['activity', 'Activity'], ['insights', 'Insights'], ['setup', 'Setup']]
const RANGES = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7', 'Past 7 days'], ['30', 'Past 30 days'], ['custom', 'Pick a date']]

// Owner's new Team page only (pages/a/WorkNew.jsx passes `ui`): its tab order and its own Overview, tiles, hours and client cards.
// Everyone else gets no `ui`, so NewUi is null and the page below is unchanged.
const NEW_TABS = [['overview', 'Overview'], ['tasks', 'Tasks'], ['people', 'People'], ['timeline', 'Timeline'], ['hours', 'Hours and cost'], ['clients', 'Clients'],
  ['calendar', 'Calendar'], ['activity', 'Activity'], ['insights', 'Insights'], ['approvals', 'Approvals'], ['setup', 'Repeating tasks']]

export default function TeamWorkV2({ ui }) {
  const { profile, loading: authLoading } = useAuth()
  const uid = profile?.id
  const role = profile?.role
  const isAdmin = role === 'admin'
  const canCost = role === 'admin' || role === 'accounts'
  // Phase 672 - HR opens Team Work VIEW-ONLY (sees everyone; no change buttons). The database refuses her changes
  // anyway (every change function is head-only). A head who is also HR keeps full head controls.
  const viewOnly = role === 'hr'
  const today = istTodayISO()

  const [tab, setTab] = useState(ui ? 'overview' : 'people')
  const [range, setRange] = useState('today')
  const [custom, setCustom] = useState(today)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [isHead, setIsHead] = useState(null)      // null while checking
  const [members, setMembers] = useState([])
  const [users, setUsers] = useState([])
  const [projects, setProjects] = useState([])
  const [running, setRunning] = useState([])
  const [pending, setPending] = useState([])
  const [claims, setClaims] = useState([])
  const [parts, setParts] = useState([])
  const [templates, setTemplates] = useState([])
  const [report, setReport] = useState(null)
  const [cost, setCost] = useState(null)
  const [costMap, setCostMap] = useState({})
  const [shares, setShares] = useState([])
  const [offToday, setOffToday] = useState(false)
  const [taskTitles, setTaskTitles] = useState({})
  const [now, setNow] = useState(Date.now())
  const [newTask, setNewTask] = useState(false)
  const [openTask, setOpenTask] = useState(null)
  const [fPerson, setFPerson] = useState('')
  const [fClient, setFClient] = useState('')
  const [postponing, setPostponing] = useState(null)   // item being postponed (Postpone box)
  const [onlyLate, setOnlyLate] = useState(false)   // Phase 515: board shows only overdue open tasks
  const [onlyStatus, setOnlyStatus] = useState('')   // owner's new page: a tile shows one column
  const [showLater, setShowLater] = useState(false)   // Tasks board: also show open tasks due after the chosen range
  const [busy, setBusy] = useState(false)
  const latch = useRef(false)
  const [recentPartIds, setRecentPartIds] = useState(() => new Set())   // Phase 684: parts with time logged in the last 2 days
  const [taskQ, setTaskQ] = useState('')                                // Phase 684: Tasks board search
  const [picked, setPicked] = useState(() => new Set())                 // Phase 684: forgotten-time rows ticked for bulk approve
  const pageRef = useRef(null)

  const [from, to] = useMemo(() => {
    if (range === 'today') return [today, today]
    if (range === 'yesterday') return [addDaysISO(today, -1), addDaysISO(today, -1)]
    if (range === '7') return [addDaysISO(today, -6), today]
    if (range === '30') return [addDaysISO(today, -29), today]
    return [custom, custom]
  }, [range, custom, today])

  const load = useCallback(async () => {
    if (!uid) return
    setErr('')
    const t0 = dayStartISO(today)
    const q = await Promise.all([
      supabase.from('work_members').select('user_id,is_head'),
      supabase.from('users').select('id,name,designation,role,is_active,profile_image_url').order('name'),
      supabase.from('work_projects').select('id,name,kind,is_active').order('name'),
      supabase.from('work_time_entries').select('*').is('ended_at', null),
      supabase.from('work_time_entries').select('*').eq('status', 'pending').order('started_at', { ascending: false }).limit(100),
      fetchAllPages((a, b) => supabase.from('work_task_parts')
        .select('id,task_id,assignee_id,label,due_date,due_time,created_at,status,finished_at,seconds,postponed_until,postponed_by_users,postponed_by_client,postpone_count,task:work_tasks(id,title,project_id,created_by,due_date,template_id,created_at,is_auto,is_urgent)')
        .or(`status.neq.finished,finished_at.gte.${dayStartISO(addDaysISO(today, -7))}`).order('id').range(a, b)),
      supabase.from('work_templates').select('id,title,project_id,assignee_id,repeat_kind,weekday,weekdays,month_day,due_time,start_date,end_date,max_runs,paused_at,created_by,govt_kind,govt_quote_id,source_quote_id,is_active,last_run_date').eq('is_active', true).order('created_at', { ascending: false }),
      supabase.rpc('work_hours_report', { p_from: from, p_to: to }),
      canCost ? supabase.rpc('work_cost_report', { p_from: from, p_to: to }) : Promise.resolve({ data: null }),
      canCost ? supabase.rpc('work_cost_report', { p_from: addDaysISO(today, -92), p_to: today }) : Promise.resolve({ data: null }),
      supabase.from('work_report_shares').select('user_id,shared_at').eq('work_date', today),
      // Phase 444: idle "I was working" claims in the last 7 days (per person), to spot repeat claimers
      supabase.from('work_time_entries').select('user_id,status').like('note', 'Said working while idle%').gte('created_at', dayStartISO(addDaysISO(today, -7))),
      // Phase 684: which task parts had any time logged in the last 2 days (for the "no time in 2 days" marker)
      supabase.from('work_time_entries').select('part_id').not('part_id', 'is', null).gte('started_at', dayStartISO(addDaysISO(today, -2))).limit(3000),
      supabase.from('holidays').select('holiday_date').eq('is_active', true).eq('holiday_date', today),
    ])
    const e = q.slice(0, 8).find((r) => r.error)
    if (e) { setErr(e.error.message || 'Could not load.'); setLoading(false); return }
    const rep = q[7].data
    if (!rep || !rep.by_person) { setIsHead(false); setLoading(false); return }   // not a head
    setIsHead(true)
    const offIds = new Set((q[1].data || []).filter((u) => u.is_active === false).map((u) => u.id)) // people who left: login switched off
    setMembers((q[0].data || []).filter((m) => !offIds.has(m.user_id))); setUsers(q[1].data || []); setProjects(q[2].data || [])
    setRunning(q[3].data || []); setPending(q[4].data || []); setClaims(q[11]?.data || []); setParts(q[5].data || [])
    setTemplates(q[6].data || []); setReport(rep); setCost(q[8].data)
    const m = {}; (q[9].data?.by_task || []).forEach((t) => { m[t.task_id] = t }); setCostMap(m)
    setShares(q[10].data || [])
    setOffToday(isOffDay(today, new Set((q[13].data || []).map((h) => h.holiday_date))))
    setRecentPartIds(new Set((q[12]?.data || []).map((r) => r.part_id)))
    setLoading(false)
  }, [uid, from, to, today, canCost])

  useEffect(() => { load() }, [load])
  // Phase 684: on a phone the pill rows scroll sideways; keep the chosen range and tab in view
  useEffect(() => {
    pageRef.current?.querySelectorAll('.wk-tabs .wk-tab.on').forEach((b) => {
      const row = b.parentElement
      if (row && row.scrollWidth > row.clientWidth) row.scrollLeft = Math.max(0, b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2)
    })
  }, [tab, range, loading])
  useAutoRefresh(load, { userId: uid, pollSeconds: 60 })
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i) }, [])

  // task titles for the cost table
  useEffect(() => {
    const ids = (cost?.by_task || []).map((t) => t.task_id).filter((id) => !taskTitles[id])
    if (!ids.length) return
    supabase.from('work_tasks').select('id,title').in('id', ids.slice(0, 200)).then(({ data }) => {
      if (data) setTaskTitles((p) => ({ ...p, ...Object.fromEntries(data.map((t) => [t.id, t.title])) }))
    })
  }, [cost]) // eslint-disable-line

  const nameOf = useMemo(() => { const m = new Map(users.map((u) => [u.id, u.name])); return (id) => m.get(id) || 'Someone' }, [users])
  const photoOf = (id) => users.find((u) => u.id === id)?.profile_image_url || null
  const projName = useMemo(() => { const m = new Map(projects.map((p) => [p.id, p.name])); return (id) => m.get(id) || '' }, [projects])
  const activeProjects = useMemo(() => projects.filter((p) => p.is_active), [projects])

  const rpc = async (name, args, okMsg) => {
    if (latch.current) return false
    latch.current = true; setBusy(true)
    try {
      const { error } = await workRpc(name, args)
      if (error) throw error
      if (okMsg) toastSuccess(okMsg)
      await load(); return true
    } catch (e) { toastError(e, 'That did not work.'); return false } finally { latch.current = false; setBusy(false) }
  }
  const addProject = async (name) => {
    const { data, error } = await supabase.rpc('work_add_project', { p_name: name, p_kind: 'client' })
    if (error) throw error
    await load(); return data
  }

  const byPerson = useMemo(() => { const m = {}; (report?.by_person || []).forEach((p) => { m[p.user_id] = p }); return m }, [report])
  const runBy = useMemo(() => { const m = {}; running.forEach((r) => { m[r.user_id] = r }); return m }, [running])
  const taskCostByTask = costMap

  const isStuck = (p) => p.status === 'in_process' && !!p.created_at && Date.parse(p.created_at) < Date.parse(dayStartISO(addDaysISO(today, -2))) && !recentPartIds.has(p.id) && !running.some((r) => r.part_id === p.id)
  const items = useMemo(() => {
    const total = {}, done = {}
    parts.forEach((p) => { total[p.task_id] = (total[p.task_id] || 0) + 1; if (p.status === 'finished') done[p.task_id] = (done[p.task_id] || 0) + 1 })
    // Board follows the date filter: open work due on/before the range end (overdue included) or already
    // in process; finished work only if it finished inside the range. Later-dated open work is opt-in.
    const f0 = Date.parse(dayStartISO(from)), f1 = Date.parse(dayStartISO(addDaysISO(to, 1)))
    const isNewPart = (p) => !p.task?.is_auto && (p.created_at ? new Date(p.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) === today : false) // Phase 479: hand-made = shown if given today   // Phase 448: made by hand = always shown; system-made = only near its due date
    const inRange = (p) => {
      if (p.status === 'finished') {
        const ft = p.finished_at ? Date.parse(p.finished_at) : NaN
        return ft >= f0 && ft < f1
      }
      if (p.status === 'postponed') return true   // the Postponed column always shows what is waiting
      const d = p.due_date || p.task?.due_date
      // Phase 442: also show work due within 2 days of the range and anything given in the last 2 days (so a task assigned today for the 29th shows at once)
      return showLater || p.status === 'in_process' || !d || d <= addDaysISO(to, 2) || isNewPart(p)
    }
    return parts
      .filter((p) => inRange(p) && (!taskQ.trim() || (p.task?.title || '').toLowerCase().includes(taskQ.trim().toLowerCase()) || (p.label || '').toLowerCase().includes(taskQ.trim().toLowerCase())) && (!fPerson || p.assignee_id === fPerson) && (!fClient || p.task?.project_id === fClient) && (ui || !onlyLate || (p.status !== 'finished' && p.status !== 'postponed' && dueState(p.due_date || p.task?.due_date, p.status).cls === 'bad')))
      .map((p) => ({
        postponedUntil: p.postponed_until, postponeCount: p.postpone_count || 0,
        postponedBy: [...(p.postponed_by_users || []).map((id) => nameOf(id)), p.postponed_by_client ? `${p.postponed_by_client} (client)` : ''].filter(Boolean).join(', '),
        id: p.id, taskId: p.task_id, finishedAt: p.finished_at, status: p.status, title: p.task?.title || 'Task', label: p.label,
        urgent: !!p.task?.is_urgent, client: projName(p.task?.project_id), due: p.due_date || p.task?.due_date, dueTime: p.due_time, assigneeId: p.assignee_id,
        assigneeName: nameOf(p.assignee_id), assigneePhoto: users.find((u) => u.id === p.assignee_id)?.profile_image_url || null, partsTotal: total[p.task_id] || 1, partsDone: done[p.task_id] || 0,
        seconds: taskCostByTask[p.task_id]?.seconds ?? p.seconds, cost: taskCostByTask[p.task_id]?.cost ?? null,
        stuck: isStuck(p),
      }))
  }, [parts, fPerson, fClient, projName, nameOf, taskCostByTask, users, from, to, showLater, today, onlyLate, ui, taskQ, recentPartIds, running])
  const laterCount = useMemo(() => showLater ? 0 : parts.filter((p) => p.status !== 'finished' && p.status !== 'postponed' && p.status !== 'in_process' && (p.due_date || p.task?.due_date) > addDaysISO(to, 2) && !(!p.task?.is_auto && p.created_at && new Date(p.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) === today) && (!fPerson || p.assignee_id === fPerson) && (!fClient || p.task?.project_id === fClient)).length, [parts, to, today, showLater, fPerson, fClient])

  if (authLoading || !uid) return null
  if (isHead === false) return <Navigate to="/my-work" replace />

  const rangeLabel = from === to ? fmtDateShort(from) : `${fmtDateShort(from)} to ${fmtDateShort(to)}`
  const taskClient = {}
  const taskPeople = {}
  parts.forEach((p) => {
    if (p.task_id && p.task?.project_id) taskClient[p.task_id] = projName(p.task.project_id)
    if (p.task_id && p.assignee_id) { const a = (taskPeople[p.task_id] = taskPeople[p.task_id] || []); if (!a.includes(p.assignee_id)) a.push(p.assignee_id) }
  })
  const isLateItem = (i) => i.status !== 'finished' && i.status !== 'postponed' && dueState(i.due, i.status).cls === 'bad'
  const boardItems = ui ? items.filter((i) => (!onlyLate || isLateItem(i)) && (!onlyStatus || i.status === onlyStatus)) : items
  const pickStatus = (k) => { setOnlyLate(false); setOnlyStatus((v) => (v === k ? '' : k)) }
  const pickLate = () => { setOnlyStatus(''); setOnlyLate((v) => !v) }
  const lateOnBoard = items.filter(isLateItem).length   // Phase 521: same filtered list the board shows
  const isTodayRange = from === today && to === today
  const memberIds = members.map((m) => m.user_id)
  const firedToday = parts.filter((p) => p.task?.template_id && p.task?.created_at >= dayStartISO(today))

  const openTasks = (client = '') => { setFClient(client); setFPerson(''); setTaskQ(''); setOnlyLate(false); setOnlyStatus(''); setShowLater(true); setTab('tasks') }
  const laterBtn = (laterCount > 0 || showLater) && (
    <button className="wk-btn o sm" onClick={() => setShowLater((v) => !v)}>
      {showLater ? 'Hide later tasks' : `Show ${laterCount} later task${laterCount === 1 ? '' : 's'}`}
    </button>
  )
  const datesRow = tab !== 'insights' && (
        <div className="wk-row" style={{ justifyContent: 'flex-start', flexWrap: 'wrap', marginBottom: 14 }}>
          {!ui && <span className="wk-eyb">Filters</span>}
          <div className="wk-tabs" style={{ margin: 0 }}>
            {RANGES.filter(([k]) => ui || k !== 'custom').map(([k, l]) => <button key={k} className={`wk-tab${range === k ? ' on' : ''}`} onClick={() => setRange(k)}>{l}</button>)}
          </div>
          {!ui && <button className={`wk-btn ${range === 'custom' ? 'y' : 'o'}`} onClick={() => setRange('custom')}><Calendar size={16} aria-hidden="true" /> Pick a date</button>}
          {range === 'custom' && <DateField className="wk-input" style={{ width: 170 }} value={custom} max={today} onChange={(e) => setCustom(e.target.value)} aria-label="Pick a date" />}
        </div>
      )
  const tabsRow = (
    <div className="wk-tabs" role="tablist" style={{ width: '100%', display: 'flex', overflowX: 'auto' }}>
      {(ui ? NEW_TABS : TABS).filter(([k]) => (k !== 'insights' || isAdmin) && !(viewOnly && k === 'activity')   /* Phase 673: HR approves forgotten time again */).map(([k, l]) => (
        <button key={k} role="tab" aria-selected={tab === k} className={`wk-tab${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>
          {l}{k === 'approvals' && pending.length > 0 && <span className="wk-cnt">{pending.length}</span>}
        </button>
      ))}
    </div>
  )
  const top = (neat) => (
    <TeamTop neat={neat} teamSecs={(report?.by_person || []).reduce((t, x) => t + Number(x.seconds || 0), 0)} members={members} running={running} parts={parts} users={users} uid={uid} pending={pending} shares={shares} offToday={offToday}
          viewOnly={viewOnly} canSend={['admin', 'co_owner', 'hr'].includes(role)} busy={busy} setBusy={setBusy} latch={latch}
          onApprove={() => setTab('approvals')} onNewTask={() => setNewTask(true)} />
  )

  return (
    <NewUi.Provider value={ui || null}>
    <div className="wk wk-glass" ref={pageRef}>
      {!ui && isHead && !loading && <div className="ofn" style={{ background: 'transparent' }}>{top()}</div>}
      {!ui && datesRow}
      {tabsRow}
      {ui && <div className="wk-bar2">{datesRow}{isHead && !loading && top('actions')}</div>}
      {ui && tab === 'overview' && isHead && !loading && top('report')}

      {err && <div className="wk-err" role="alert"><span>{err}</span><button className="wk-btn g sm" onClick={load}>Retry</button></div>}
      {loading && !err && <div className="wk-empty"><Loader2 className="spin" size={26} aria-hidden="true" /></div>}

      {!loading && !err && ui && tab === 'overview' && (
        <ui.Overview {...{ stuckParts: parts.filter(isStuck), openTasks, report, from, to, today, rangeLabel: isTodayRange ? 'today' : rangeLabel, pending, parts, items, running, memberIds, templates, firedToday, nameOf, photoOf, projName, now, busy, rpc, setTab, setOpenTask }} />
      )}

      {!loading && !err && (tab === 'setup' || tab === 'clients') && (
        <div style={{ display: 'grid', gap: 24 }}>
          {!viewOnly && (!ui || tab === 'clients') && (
            <ClientsTab projects={projects} report={report} cost={cost} canCost={canCost} parts={parts} nameOf={nameOf} onOpenTasks={openTasks}
              onAdd={async (n) => { try { await addProject(n); toastSuccess('Client added.') } catch (e) { toastError(e, 'Could not add.') } }}
              onUpdate={(id, name, active, merge) => rpc('work_update_project', { p_id: id, p_name: name, p_active: active, p_merge_into: merge || null })} />
          )}
          {tab === 'setup' && <>
          <RepeatingTasksCard templates={templates} users={users} today={today} nameOf={nameOf} photoOf={photoOf} projName={projName} viewOnly={viewOnly} onChanged={load} />
          <div className="wk-card flush">
            <div className="wk-ch"><div><h3><span className="wk-tile"><Repeat size={16} aria-hidden="true" /></span>Fired this morning</h3><div className="wk-csub">Repeating tasks</div></div></div>
            {firedToday.length === 0 ? (
              <div className="wk-empty"><b>No repeating tasks today</b>None set, or a Sunday / holiday.</div>
            ) : (
              <div className="wk-list">
                {firedToday.map((p) => (
                  <div key={p.id} className="wk-row" style={{ padding: '14px 20px' }}>
                    <div><div style={{ fontWeight: 500 }}>{p.task?.title}</div><div className="wk-sm">{projName(p.task?.project_id) || 'No client'}</div></div>
                    <UserAvatar className="wk-av" name={nameOf(p.assignee_id)} url={photoOf(p.assignee_id)} />
                  </div>
                ))}
              </div>
            )}
          </div>
          </>}
        </div>
      )}
      {!loading && !err && tab === 'calendar' && <WorkCalendar uid={uid} isHead defaultScope="all" nameOf={nameOf} onOpen={setOpenTask} />}

      {!loading && !err && tab === 'tasks' && (
        <>
          <HeroSegs eyebrow="Board · filtered" segs={[
            ['In process', String(items.filter((i) => i.status === 'in_process').length), items.some((i) => i.stuck) ? `${items.filter((i) => i.stuck).length} with no time in 2 days` : 'Being worked on', ui && (() => pickStatus('in_process')), onlyStatus === 'in_process'],
            ['Assigned', String(items.filter((i) => i.status === 'assigned').length), 'Not started', ui && (() => pickStatus('assigned')), onlyStatus === 'assigned'],
            ['Overdue', String(lateOnBoard), ui ? 'Past the due date' : onlyLate ? 'Showing overdue only' : 'Tap to filter', pickLate, onlyLate],
            ...(ui ? [['Finished', to < addDaysISO(today, -7) ? '-' : String(items.filter((i) => i.status === 'finished').length), to < addDaysISO(today, -7) ? 'Not kept for this old date' : from < addDaysISO(today, -7) ? 'Last 7 days only' : 'In these dates', () => pickStatus('finished'), onlyStatus === 'finished']] : []),
          ]} />
          {ui && (onlyLate || onlyStatus) && (
            <div className="wk-only">Showing {onlyLate ? 'overdue' : { in_process: 'in process', assigned: 'assigned', finished: 'finished' }[onlyStatus]} only
              <button className="wk-btn o sm" onClick={() => { setOnlyLate(false); setOnlyStatus('') }}>Show all</button></div>
          )}
          <div className="wk-row" style={{ justifyContent: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
            <input className="wk-input" style={{ width: 220 }} type="search" placeholder="Search tasks" value={taskQ} onChange={(e) => setTaskQ(e.target.value)} aria-label="Search tasks by name" />
            <select className="wk-input" style={{ width: 220 }} value={fPerson} onChange={(e) => setFPerson(e.target.value)} aria-label="Filter by person">
              <option value="">All people</option>{memberIds.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}
            </select>
            <select className="wk-input" style={{ width: 240 }} value={fClient} onChange={(e) => setFClient(e.target.value)} aria-label="Filter by client">
              <option value="">All clients</option>{(ui ? projects.filter((p) => p.is_active || p.id === fClient) : activeProjects).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {!ui && <span className="wk-sm">{canCost ? '₹ Cost shows for admin and accounts only · ' : ''}{items.filter((i) => i.status !== 'finished' && i.status !== 'postponed').length} open · {lateOnBoard} overdue</span>}
            <button className={ui ? `wk-chip${onlyLate ? ' on' : ''}` : `wk-btn sm ${onlyLate ? 'y' : 'o'}`} aria-pressed={onlyLate} onClick={pickLate}>
              <AlertTriangle size={14} aria-hidden="true" /> {onlyLate ? 'Showing overdue only' : `Overdue only (${lateOnBoard})`}
            </button>
            {!ui && laterBtn}
          </div>
          {!ui && !viewOnly && <div className="wk-sm" style={{ marginTop: 8 }}>Drag a card to change its status. A task with several people finishes when every part is finished.</div>}
          <WorkBoard neat={!!ui} only={onlyStatus} items={boardItems} uid={uid} showCost={canCost} readOnly={viewOnly} actForAll onMove={(id, to2) => rpc('work_move_part', { p_part: id, p_to: to2 })}
            onStart={(it) => rpc('work_move_part', { p_part: it.id, p_to: 'in_process' })} onFinish={(it) => rpc('work_move_part', { p_part: it.id, p_to: 'finished' })} onOpen={setOpenTask} onPostpone={(it) => setPostponing(it)} />
          {ui && <div className="wk-under">{laterBtn}<span className="wk-sm">Drag a card to change its status. A task with several people finishes when every part is finished. Cost shows for admin and accounts only.</span></div>}
        </>
      )}

      {!loading && !err && tab === 'people' && (
        <div className="ofn" style={{ background: 'transparent' }}>
          <TeamPeople members={members} users={users} parts={parts} runBy={runBy} byPerson={byPerson} hoursNote={isTodayRange ? '' : rangeLabel}
            projName={projName} nameOf={nameOf} today={today} now={now} uid={uid} isAdmin={isAdmin} viewOnly={viewOnly} busy={busy} rpc={rpc}
            onSet={(u, m, h) => rpc('work_set_member', { p_user: u, p_member: m, p_head: h })} onOpenTask={setOpenTask} recentPartIds={recentPartIds} shares={shares} />
        </div>
      )}

      {!loading && !err && tab === 'timeline' && (
        <TimelineTab photoOf={photoOf} memberIds={memberIds} nameOf={nameOf} byPerson={byPerson} from={from} to={to} projName={projName} />
      )}

      {!loading && !err && tab === 'hours' && (
        <HoursTab report={report} cost={cost} canCost={canCost} projName={projName} nameOf={nameOf} taskTitles={taskTitles} taskClient={taskClient} taskPeople={taskPeople} users={users} rangeLabel={rangeLabel} onOpen={setOpenTask} />
      )}

      {!loading && !err && tab === 'activity' && (
        <ActivityTab users={users} memberIds={memberIds} nameOf={nameOf} projName={projName} canSettings={['admin', 'co_owner'].includes(role)} />
      )}

      {!loading && !err && tab === 'insights' && isAdmin && (
        <InsightsTab nameOf={nameOf} projName={projName} />
      )}

      {!loading && !err && tab === 'approvals' && (() => {
        const secs = (e) => Math.max(0, (new Date(e.ended_at) - new Date(e.started_at)) / 1000 - (e.break_seconds || 0))
        const total = pending.reduce((t, e) => t + secs(e), 0)
        const users_ = (id) => users.find((u) => u.id === id)
        // Phase 684: rows with a warning (repeat idle claims, or an early-morning start) are never ticked by "Select all"
        const flagged = (e) => istHourOf(e.started_at) < 7 || (String(e.note || '').startsWith('Said working while idle') && claims.filter((c) => c.user_id === e.user_id).length >= 3)
        const sel = pending.filter((e) => picked.has(e.id))
        const togglePick = (id) => setPicked((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n })
        const approveSelected = async () => {
          if (!sel.length || latch.current) return
          const hrs = fmtDur(sel.reduce((t, e) => t + secs(e), 0))
          if (!(await confirmDialog({ title: `Approve ${sel.length} ${sel.length === 1 ? 'request' : 'requests'}?`, message: `${hrs} of forgotten time gets added to these people's hours.`, confirmLabel: 'Approve' }))) return
          latch.current = true; setBusy(true)
          let ok = 0, failed = 0
          for (const e of sel) { const { error } = await supabase.rpc('work_decide_time', { p_entry: e.id, p_approve: true }); if (error) failed++; else ok++ }
          latch.current = false; setBusy(false); setPicked(new Set())
          if (failed) toastError(null, `${ok} approved, ${failed} could not be approved.`); else toastSuccess(`${ok} approved.`)
          load()
        }
        return (
          <>
            <HeroSegs eyebrow="Waiting for you" segs={[['Requests', `${pending.length} ${pending.length === 1 ? 'request' : 'requests'}`, pending.length ? `Forgotten time, ${fmtDur(total)} in total` : 'Forgotten time']]} />
            {ui && pending.some(flagged) && <div className="wk-dup"><AlertTriangle size={18} strokeWidth={1.6} aria-hidden="true" /><span><b>{pending.filter(flagged).length} need a closer look.</b> Early-morning starts or repeat idle claims are never ticked by &quot;Select all&quot;.</span></div>}
            <div className="wk-card flush">
              <div className="wk-ch"><h3><span className="wk-tile" style={{ background: 'rgba(16,185,129,.14)', color: 'var(--success)' }}><Check size={16} aria-hidden="true" /></span>Forgotten-time requests</h3>
                {pending.length > 1 && (
                  <div className="wk-grp" style={{ gap: 8 }}>
                    <button className="wk-btn o sm" disabled={busy} onClick={() => setPicked(sel.length ? new Set() : new Set(pending.filter((e) => !flagged(e)).map((e) => e.id)))}>
                      {sel.length ? 'Clear ticks' : `Select all without warnings (${pending.filter((e) => !flagged(e)).length})`}
                    </button>
                    <button className="wk-btn y sm" disabled={busy || !sel.length} onClick={approveSelected}><Check size={14} aria-hidden="true" /> Approve selected ({sel.length})</button>
                  </div>
                )}
              </div>
              {pending.length === 0 ? <div className="wk-empty"><b>Nothing waiting</b>Added-later time shows here for your OK.</div> : (
                <div className="wk-list">
                  {pending.map((e) => (
                    <div key={e.id} className="wk-row" style={{ padding: '14px 20px', gap: 16, flexWrap: 'wrap' }}>
                      <span className="wk-grp" style={{ flexWrap: 'nowrap', minWidth: 190, gap: 12 }}>
                        <input type="checkbox" checked={picked.has(e.id)} onChange={() => togglePick(e.id)} aria-label={`Tick ${nameOf(e.user_id)}'s request`} style={{ width: 20, height: 20, accentColor: 'var(--accent)', flex: 'none', cursor: 'pointer' }} />
                        <UserAvatar className="wk-av" name={nameOf(e.user_id)} url={users_(e.user_id)?.profile_image_url} size={36} />
                        <span><div style={{ fontWeight: 500 }}>{nameOf(e.user_id)}</div><div className="wk-sm wk-num">{fmtDateShort(e.started_at.slice(0, 10))} · {fmtTimeIST(e.started_at)}-{fmtTimeIST(e.ended_at)}</div></span>
                      </span>
                      <span className="wk-sm" style={{ minWidth: 130 }}><span className="wk-dot" style={{ background: clientColor(projName(e.project_id)), width: 8, height: 8, marginRight: 6 }} />{projName(e.project_id) || 'No client'}</span>
                      <span className="wk-num" style={{ minWidth: 70 }}>{fmtDur(secs(e))}</span>
                      <span className="wk-sm" style={{ flex: 1, minWidth: 160 }}>
                        {e.note || e.task_label}
                        {(() => { const n = claims.filter((c) => c.user_id === e.user_id).length; const d = claims.filter((c) => c.user_id === e.user_id && c.status === 'declined').length
                          return String(e.note || '').startsWith('Said working while idle') && n >= 3 ? <div style={{ color: 'var(--w-wat, #FBBF24)', marginTop: 4 }}>{n} idle claims in 7 days{d ? ` (${d} declined)` : ''}</div> : null })()}
                        {istHourOf(e.started_at) < 7 && (
                          <div style={{ color: 'var(--danger)', marginTop: 4 }}>Starts at {fmtTimeIST(e.started_at)} (early morning). Check it was not meant as PM before you approve.</div>
                        )}
                      </span>
                      <span style={{ whiteSpace: 'nowrap', display: 'flex', gap: 8 }}>
                        <button className="wk-btn o sm" disabled={busy} onClick={() => rpc('work_decide_time', { p_entry: e.id, p_approve: false }, 'Declined.')}><X size={14} aria-hidden="true" /> Decline</button>
                        <button className="wk-btn y sm" disabled={busy} onClick={() => rpc('work_decide_time', { p_entry: e.id, p_approve: true }, 'Approved.')}><Check size={14} aria-hidden="true" /> Approve</button>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )
      })()}

      {postponing && (
        <PostponeModal item={postponing} projects={activeProjects} users={users.filter((u) => u.is_active && u.role !== 'agency')} meId={uid} onClose={() => setPostponing(null)} onDone={() => { setPostponing(null); load() }} />
      )}

      {newTask && (
        <NewTaskModal projects={activeProjects} users={users.filter((u) => u.is_active && u.role !== 'agency')} meId={uid} onAddProject={addProject}
          onClose={() => setNewTask(false)} onCreated={() => { setNewTask(false); load() }} />
      )}
      {openTask && (
        <TaskDetailModal taskId={openTask} uid={uid} isHead={!viewOnly} nameOf={nameOf} projectName={projName}
          onClose={() => setOpenTask(null)} onChanged={load} />
      )}
    </div>
    </NewUi.Provider>
  )
}

function HeroSegs({ eyebrow, segs, live, action, ring }) {
  const ui = useContext(NewUi)
  if (ui) return <ui.Segs eyebrow={eyebrow} segs={segs} />
  const body = (
    <>
      <span className="wk-row" style={{ alignItems: 'center' }}><span className="wk-grp">{live && <span className="wk-ldot" aria-hidden="true" />}<span className="wk-eyb">{eyebrow}</span></span>{action}</span>
      <div className="wk-hsegs" style={{ gridTemplateColumns: `repeat(${segs.length}, minmax(0, 1fr))` }}>
        {segs.map(([l, v, sub, onClick, active], i) => (
          <div key={l} className="wk-hseg"
            {...(onClick ? { role: 'button', tabIndex: 0, 'aria-pressed': !!active, onClick, onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick() } } } : {})}
            style={onClick ? { cursor: 'pointer', outline: active ? '2px solid var(--accent)' : undefined, outlineOffset: -2, borderRadius: 12 } : undefined}>
            <div className="wk-hs">{l}</div>
            <div className="wk-num" style={{ fontSize: i === 0 ? 34 : 26, fontWeight: 600, color: i === 0 ? 'var(--accent)' : '#fff' }}>{v}</div>
            {sub && <div className="wk-hs">{sub}</div>}
          </div>
        ))}
      </div>
    </>
  )
  return (
    <div className="wk-hero" style={{ marginBottom: 16 }}>
      {ring ? (
        <div className="wkg-herow">
          <div className="wkg-main">{body}</div>
          <div className="wkg-ring" role="img" aria-label={`${ring.pct}% of tasks finished`} style={{ '--wkg-off': 238.8 * (1 - Math.max(0, Math.min(100, ring.pct)) / 100) }}>
            <svg viewBox="0 0 92 92" aria-hidden="true"><circle className="tr" cx="46" cy="46" r="38" /><circle className="fg" cx="46" cy="46" r="38" /></svg>
            <div className="mid"><b>{ring.pct}%</b><span>{ring.label}</span></div>
          </div>
        </div>
      ) : body}
    </div>
  )
}

function ClientsTab({ projects, report, cost, canCost, parts, nameOf, onAdd, onUpdate, onOpenTasks }) {
  const ui = useContext(NewUi)
  const [q, setQ] = useState('')
  const [name, setName] = useState('')
  const [adding, setAdding] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [edit, setEdit] = useState(null)
  const [en, setEn] = useState('')
  const [merge, setMerge] = useState('')
  const hours = useMemo(() => { const m = {}; (report?.by_project || []).forEach((p) => { m[p.project_id] = p }); return m }, [report])
  const costBy = useMemo(() => { const m = {}; (cost?.by_project || []).forEach((p) => { m[p.project_id] = p }); return m }, [cost])
  const openBy = useMemo(() => {
    const sets = {}
    ;(parts || []).forEach((p) => {
      if (p.status === 'finished') return
      const pid = p.task?.project_id; if (!pid) return
      ;(sets[pid] = sets[pid] || new Set()).add(p.task_id)
    })
    const m = {}; Object.keys(sets).forEach((k) => { m[k] = sets[k].size }); return m
  }, [parts])
  const stats = useMemo(() => {
    const t = istTodayISO(), m = {}
    ;(parts || []).forEach((p) => {
      const pid = p.task?.project_id; if (!pid || p.status === 'postponed') return
      const r = (m[pid] = m[pid] || { tasks: new Set(), done: new Set(), open: 0, late: 0, due: null, people: [] })
      r.tasks.add(p.task_id)
      if (p.status === 'finished') { r.done.add(p.task_id); return }
      r.open += 1
      const d = p.due_date || p.task?.due_date
      if (d) { if (d < t) r.late += 1; if (!r.due || d < r.due) r.due = d }
      if (p.assignee_id && !r.people.includes(p.assignee_id)) r.people.push(p.assignee_id)
    })
    return m
  }, [parts])
  const [notSame, setNotSame] = useState([])
  const dup = useMemo(() => {
    const norm = (n) => n.toLowerCase().replace(/\b(pvt|private|ltd|limited|llp|co|company)\b/g, '').replace(/[^a-z0-9]/g, '')
    const seen = new Map()
    for (const p of projects.filter((x) => x.is_active)) {
      const k = norm(p.name); if (!k) continue
      if (seen.has(k)) {
        const a = seen.get(k)
        const key = [a.id, p.id].sort().join('|')
        if (!notSame.includes(key)) return [a, p]
      } else seen.set(k, p)
    }
    return null
  }, [projects, notSame])
  const worked = (p) => (hours[p.id]?.seconds || 0) > 0 || (openBy[p.id] || 0) > 0
  const searching = q.trim().length > 0
  const rows = projects.filter((p) => (searching ? p.name.toLowerCase().includes(q.toLowerCase()) : (showAll || worked(p))))
    .sort((a, b) => (hours[b.id]?.seconds || 0) - (hours[a.id]?.seconds || 0) || a.name.localeCompare(b.name))
  const workedCount = projects.filter(worked).length
  const hiddenCount = projects.length - workedCount
  const doAdd = async () => { if (!name.trim()) return; await onAdd(name.trim()); setName(''); setAdding(false) }
  return (
    <div>
      <HeroSegs eyebrow="Clients worked on" segs={[['Clients', String(workedCount), `In the selected dates${dup ? ' · 1 possible duplicate' : ''}`]]} />
      {dup && (
        <div className={ui ? 'wk-dup' : 'wk-grp'} style={ui ? undefined : { padding: 16, borderRadius: 14, background: 'rgba(59,130,246,.12)', marginBottom: 14, gap: 12 }}>
          <span className="wk-tile" style={{ background: 'rgba(59,130,246,.18)', color: 'var(--blue, #60a5fa)' }}><GitMerge size={16} aria-hidden="true" /></span>
          <div style={{ flex: 1, minWidth: 200 }}><b style={{ fontWeight: 500 }}>Possible duplicate:</b> {dup[0].name} and {dup[1].name}</div>
          <button className="wk-btn sm" onClick={async () => { if (ui && !(await confirmDialog({ title: `Merge ${dup[1].name}?`, message: `All tasks and hours of ${dup[1].name} move into ${dup[0].name}. ${dup[1].name} is then removed.`, confirmLabel: 'Yes, merge' }))) return; onUpdate(dup[1].id, dup[1].name, true, dup[0].id) }}><GitMerge size={14} aria-hidden="true" /> Merge</button>
          <button className="wk-btn o sm" onClick={() => setNotSame((x) => [...x, dup.map((d) => d.id).sort().join('|')])}>Not the same</button>
        </div>
      )}
      <div className="wk-card flush">
        <div className="wk-ch">
          <h3><span className="wk-tile"><Building2 size={16} aria-hidden="true" /></span>Clients</h3>
          <div className="wk-grp" style={{ gap: 8 }}>
            <input className="wk-input" style={{ width: 200 }} placeholder="Search clients" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search clients" />
            <button className="wk-btn o sm" onClick={() => setAdding((v) => !v)}><Plus size={14} aria-hidden="true" /> Add client</button>
          </div>
        </div>
        {adding && (
          <div className="wk-row" style={{ padding: '12px 20px', justifyContent: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
            <input className="wk-input" style={{ width: 260 }} placeholder="New client name" value={name} maxLength={80} autoFocus
              onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') doAdd() }} aria-label="New client name" />
            <button className="wk-btn y sm" disabled={!name.trim()} onClick={doAdd}>Add</button>
          </div>
        )}
        {ui ? (
          <ui.Clients {...{ rows: rows.slice(0, 300), stats, hours, costBy, canCost, nameOf, onOpen: onOpenTasks, onArchive: (p) => onUpdate(p.id, p.name, !p.is_active, null),
            onEdit: (p, mode) => { setEdit({ ...p, mode }); setEn(p.name); setMerge('') } }} />
        ) : <div className="wk-pg">
          {rows.slice(0, 300).map((p) => {
            const st = stats[p.id] || { tasks: new Set(), done: new Set(), open: 0, late: 0, due: null, people: [] }
            const total = st.tasks.size, done = st.done.size
            const pct = total ? Math.round(done / total * 100) : 0
            const col = clientColor(p.name)
            const chip = !p.is_active ? ['Archived', ''] : st.late ? [`${st.late} overdue`, 'bad'] : st.open ? ['In progress', 'ok'] : ['Quiet', 'mute']
            const R = 22, C = 2 * Math.PI * R
            return (
              <div key={p.id} className="wk-pc" style={{ opacity: p.is_active ? 1 : .6 }}>
                <div className="wk-pc-top">
                  <span className="wk-pc-ic" style={{ background: col }} aria-hidden="true">{initialsOf(p.name)}</span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <b className="wk-pc-name" title={p.name}>{p.name}</b>
                    <span className={`wk-pc-chip ${chip[1]}`}>{chip[0]}</span>
                  </div>
                  <div className="wk-pc-act">
                    <button className="wk-btn g sm" aria-label={`Edit ${p.name}`} title="Edit or merge" onClick={() => { setEdit(p); setEn(p.name); setMerge('') }}><Pencil size={14} aria-hidden="true" /></button>
                    <button className="wk-btn g sm" aria-label={p.is_active ? `Archive ${p.name}` : `Bring back ${p.name}`} title={p.is_active ? 'Archive' : 'Bring back'} onClick={() => onUpdate(p.id, p.name, !p.is_active, null)}>{p.is_active ? <Archive size={14} aria-hidden="true" /> : <ArchiveRestore size={14} aria-hidden="true" />}</button>
                  </div>
                </div>
                <div className="wk-pc-mid">
                  <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
                    <circle cx="28" cy="28" r={R} fill="none" stroke="var(--border)" strokeWidth="6" />
                    <circle cx="28" cy="28" r={R} fill="none" stroke={col} strokeWidth="6" strokeLinecap="round" strokeDasharray={`${C * pct / 100} ${C}`} transform="rotate(-90 28 28)" />
                    <text x="28" y="32" textAnchor="middle" fontSize="12" fontWeight="700" fill="currentColor">{pct}%</text>
                  </svg>
                  <div style={{ minWidth: 0 }}>
                    <div className="wk-pc-k">Next due</div>
                    <div className="wk-pc-v">{st.due ? fmtDateShort(st.due) : 'Nothing open'}</div>
                    <div className="wk-pc-k">{done} of {total} tasks done</div>
                  </div>
                </div>
                <div className="wk-pc-foot">
                  <span className="wk-pc-av">{st.people.slice(0, 4).map((id) => <UserAvatar key={id} className="wk-av" userId={id} name={nameOf ? nameOf(id) : ''} />)}{st.people.length > 4 && <i>+{st.people.length - 4}</i>}</span>
                  <span className="wk-num">{fmtDur(hours[p.id]?.seconds || 0)}</span>
                  {canCost && <span className="wk-num">{costBy[p.id] ? `\u20B9${Math.round(Number(costBy[p.id].cost)).toLocaleString('en-IN')}` : '-'}</span>}
                  <span className="wk-num">{st.open} open</span>
                </div>
              </div>
            )
          })}
          {rows.length === 0 && <div className="wk-empty" style={{ gridColumn: '1 / -1' }}>No clients with time or open tasks in these dates.</div>}
        </div>}
        {!searching && hiddenCount > 0 && (
          <div className="wk-sm" style={{ padding: '12px 20px', borderTop: '1px solid var(--border)' }}>
            <button className="wk-btn g sm" onClick={() => setShowAll((v) => !v)}>{showAll ? 'Show only clients with work' : `Show all clients (${projects.length})`}</button>
          </div>
        )}
      </div>
      {edit && (
        <div className="wk-modal-back" onClick={() => setEdit(null)}>
          <div className="wk-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Edit client">
            <b style={{ fontSize: 20 }}>{edit.mode === 'merge' ? `Merge ${edit.name}` : 'Edit client'}</b>
            {edit.mode !== 'merge' && <><div className="wk-field"><label>Name</label><input className="wk-input" value={en} maxLength={80} onChange={(e) => setEn(e.target.value)} /></div>
            <button className="wk-btn y" style={{ marginTop: 12 }} onClick={async () => { await onUpdate(edit.id, en, edit.is_active, null); setEdit(null) }}>Save name</button>
            <button className="wk-btn o" style={{ marginTop: 10, marginLeft: 8 }} onClick={async () => { await onUpdate(edit.id, edit.name, !edit.is_active, null); setEdit(null) }}>{edit.is_active ? 'Archive' : 'Bring back'}</button></>}
            {edit.mode !== 'name' && <><div className="wk-field"><label>Merge into another client (moves all hours and tasks, then removes this one)</label>
              <select className="wk-input" value={merge} onChange={(e) => setMerge(e.target.value)}>
                <option value="">Pick the client to keep</option>
                {projects.filter((p) => p.id !== edit.id && p.is_active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select></div>
            <button className="wk-btn o" disabled={!merge} onClick={async () => { await onUpdate(edit.id, edit.name, true, merge); setEdit(null) }}>Merge</button></>}
          </div>
        </div>
      )}
    </div>
  )
}

function TimelineTab({ photoOf, memberIds, nameOf, byPerson, from, to, projName }) {
  const days = Math.max(1, Math.round((new Date(to) - new Date(from)) / 86400000) + 1)
  const cap = 8.5 * 3600 * days
  const rows = [...memberIds].sort((a, b) => (byPerson[b]?.seconds || 0) - (byPerson[a]?.seconds || 0))
  const [open, setOpen] = useState(null)
  const [all, setAll] = useState([])
  const [nowMs, setNowMs] = useState(Date.now())
  useEffect(() => {
    let live = true
    supabase.from('work_time_entries').select('*').eq('status', 'approved')
      .gte('started_at', dayStartISO(from)).lt('started_at', dayStartISO(addDaysISO(to, 1))).order('started_at').limit(2000)
      .then(({ data }) => { if (live) setAll(data || []) })
    const i = setInterval(() => setNowMs(Date.now()), 60000)
    return () => { live = false; clearInterval(i) }
  }, [from, to])
  const detail = open ? all.filter((e) => e.user_id === open) : []
  const single = from === to
  const isToday = single && from === istTodayISO()
  const dayList = Array.from({ length: days }, (_, k) => addDaysISO(from, k))
  const istDay = (iso) => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10)
  const secsOf = (e) => Math.max(0, ((e.ended_at ? new Date(e.ended_at) : new Date(nowMs)) - new Date(e.started_at)) / 1000 - (e.break_seconds || 0))
  const totalSecs = all.reduce((n, e) => n + secsOf(e), 0)
  const peopleWorked = new Set(all.map((e) => e.user_id)).size
  const H0 = 8, H1 = 21
  const hourOf = (iso) => { const d = new Date(new Date(iso).getTime() + 5.5 * 3600e3); return d.getUTCHours() + d.getUTCMinutes() / 60 }
  const pct = (h) => Math.max(0, Math.min(100, (h - H0) / (H1 - H0) * 100))
  const nowH = hourOf(new Date(nowMs).toISOString())
  const runningNow = new Set(all.filter((e) => !e.ended_at).map((e) => e.user_id)).size
  const legend = [...new Set(all.map((e) => projName(e.project_id) || 'Internal'))]
  const shortName = (n) => { const w = String(n || '').trim().split(/\s+/); const t = (x) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase(); return w.slice(0, 2).map(t).join(' ') }
  const byUser = {}; all.forEach((e) => { (byUser[e.user_id] = byUser[e.user_id] || []).push(e) })
  return (
    <div>
    {isToday
      ? <HeroSegs live eyebrow={`Now · ${fmtTimeIST(new Date(nowMs).toISOString())}`} segs={[['Running now', `${runningNow} running`, 'Click a person for their day']]} />
      : <HeroSegs eyebrow={`Timeline · ${single ? fmtDateShort(from) : `${fmtDateShort(from)} to ${fmtDateShort(to)}`}`} segs={[
          ['Tracked', fmtDur(totalSecs), `${peopleWorked} ${peopleWorked === 1 ? 'person' : 'people'} worked`],
          ['Days', String(days), single ? 'One day' : 'In this range'],
        ]} />}
    <div style={{ display: 'grid', gridTemplateColumns: open ? 'minmax(0,1.3fr) minmax(0,1fr)' : 'minmax(0,1fr)', gap: 16, alignItems: 'start' }}>
      <div className="wk-card flush">
        <div className="wk-ch"><h3>{single ? (isToday ? 'Today, by person' : `${fmtDateShort(from)}, by person`) : 'Days, by person'}</h3>
          {single && legend.length > 0 && <div className="wk-grp wk-tl-legend" style={{ gap: 12 }}>{legend.map((n) => <span key={n} className="wk-sm"><span className="wk-dot" style={{ background: clientColor(n === 'Internal' ? '' : n), width: 8, height: 8, marginRight: 6 }} />{n}</span>)}</div>}
        </div>
        {rows.length === 0 && <div className="wk-empty">No one is on the timeclock yet.</div>}
        {single ? (
          <div style={{ padding: 16, overflowX: 'auto' }}>
            <div style={{ minWidth: 640 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '170px 1fr', gap: 12, marginBottom: 6 }}>
                <span />
                <div style={{ position: 'relative', height: 18 }}>
                  {Array.from({ length: H1 - H0 + 1 }, (_, i) => i).filter((i) => i % 1 === 0).map((i) => (
                    <span key={i} className="wk-num wk-mu" style={{ position: 'absolute', left: `${pct(H0 + i)}%`, fontSize: 12, transform: 'translateX(-50%)' }}>{String(H0 + i).padStart(2, '0')}</span>
                  ))}
                </div>
              </div>
              {rows.map((id) => (
                <div key={id} className="wk-hov" onClick={() => setOpen(id)} style={{ display: 'grid', gridTemplateColumns: '170px 1fr', gap: 12, alignItems: 'center', minHeight: 48, borderRadius: 10 }}>
                  <span className="wk-grp" style={{ paddingLeft: 8, flexWrap: 'nowrap' }}><UserAvatar className="wk-av" name={nameOf(id)} url={photoOf(id)} size={28} /><b style={{ fontSize: 13, fontWeight: 500 }}>{shortName(nameOf(id))}</b></span>
                  <div style={{ position: 'relative', height: 26, background: 'var(--w-hov)', borderRadius: 6 }}>
                    {(byUser[id] || []).map((e) => {
                      const s0 = hourOf(e.started_at), e0 = e.ended_at ? hourOf(e.ended_at) : nowH
                      return <span key={e.id} title={`${projName(e.project_id) || '-'} · ${e.task_label}`}
                        style={{ position: 'absolute', left: `${pct(s0)}%`, width: `${Math.max(0.6, pct(e0) - pct(s0))}%`, top: 3, bottom: 3, borderRadius: 6, background: clientColor(projName(e.project_id)), boxShadow: e.ended_at ? 'none' : '0 0 0 2px var(--accent)' }} />
                    })}
                    {isToday && <span style={{ position: 'absolute', left: `${pct(nowH)}%`, top: -4, bottom: -4, width: 2, background: 'var(--accent)' }} />}
                  </div>
                </div>
              ))}
              <div className="wk-sm" style={{ marginTop: 10, paddingLeft: 182 }}>{isToday ? 'Yellow line is now. Outlined blocks are running. Colour = client.' : 'Colour = client.'}</div>
            </div>
          </div>
        ) : (
          // Phase 487: a long range keeps each day as wide as the 7-day view's bars (min 44px) and scrolls sideways, newest day in view
          <div style={{ padding: 16, overflowX: 'auto' }} ref={(el) => { if (el && days > 7 && !el.dataset.scrolled) { el.scrollLeft = el.scrollWidth; el.dataset.scrolled = '1' } }}>
            <div style={{ minWidth: Math.max(640, 170 + days * 44 + 90) }}>
              <div style={{ display: 'grid', gridTemplateColumns: '170px 1fr 70px', gap: 12, marginBottom: 6 }}>
                <span />
                <div style={{ display: 'grid', gridTemplateColumns: `repeat(${days}, 1fr)`, gap: 2 }}>
                  {dayList.map((d) => <span key={d} className="wk-num wk-mu" style={{ fontSize: 12, textAlign: 'center' }}>{String(Number(d.slice(8))).padStart(2, '0')}</span>)}
                </div>
                <span className="wk-sm" style={{ textAlign: 'right' }}>Total</span>
              </div>
              {rows.map((id) => {
                const per = {}; (byUser[id] || []).forEach((e) => { const k = istDay(e.started_at); per[k] = (per[k] || 0) + secsOf(e) })
                const tot = Object.values(per).reduce((n, v) => n + v, 0)
                return (
                  <div key={id} className="wk-hov" onClick={() => setOpen(id)} style={{ display: 'grid', gridTemplateColumns: '170px 1fr 70px', gap: 12, alignItems: 'center', minHeight: 48, borderRadius: 10 }}>
                    <span className="wk-grp" style={{ paddingLeft: 8, flexWrap: 'nowrap' }}><UserAvatar className="wk-av" name={nameOf(id)} url={photoOf(id)} size={28} /><b style={{ fontSize: 13, fontWeight: 500 }}>{shortName(nameOf(id))}</b></span>
                    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${days}, 1fr)`, gap: 2, height: 26, background: 'var(--w-hov)', borderRadius: 6, padding: '0 2px', alignItems: 'end' }}>
                      {dayList.map((d) => {
                        const v = per[d] || 0
                        return <span key={d} title={`${fmtDateShort(d)} - ${v ? fmtDur(v) : 'no time'}`}
                          style={{ height: v ? `${Math.max(12, Math.min(100, v / (9 * 3600) * 100))}%` : 2, background: v ? 'var(--w-day, var(--accent))' : 'var(--border)', borderRadius: 3, opacity: v ? 1 : .6 }} />
                      })}
                    </div>
                    <span className="wk-num" style={{ textAlign: 'right' }}>{tot ? fmtDur(tot) : '-'}</span>
                  </div>
                )
              })}
              <div className="wk-sm" style={{ marginTop: 10, paddingLeft: 182 }}>Each bar is one day (full height = 9 hours).</div>
            </div>
          </div>
        )}
        <div className="wk-sm" style={{ padding: 12 }}>Tap a person for their day. No screenshots, no activity score.</div>
      </div>
      {open && (
        <div className="wk-card">
          <div className="wk-row"><b style={{ fontSize: 18 }}>{nameOf(open)}</b><button className="wk-btn o sm" onClick={() => setOpen(null)}>Close</button></div>
          <div className="wk-sm">{from === to ? fmtDateShort(from) : `${fmtDateShort(from)} to ${fmtDateShort(to)}`}</div>
          {detail.length === 0 && <div className="wk-sm" style={{ marginTop: 10 }}>No time recorded.</div>}
          {detail.map((e) => (
            <div key={e.id} className="wk-log">
              <span className="wk-dot" style={{ background: clientColor(projName(e.project_id)), marginTop: 5 }} />
              <div style={{ flex: 1 }}><b>{projName(e.project_id) || '-'}</b><div className="wk-sm">{e.task_label}</div></div>
              <div className="wk-sm" style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>{fmtTimeIST(e.started_at)} - {e.ended_at ? fmtTimeIST(e.ended_at) : 'running'}<br />{fmtDur(Math.max(0, ((e.ended_at ? new Date(e.ended_at) : new Date()) - new Date(e.started_at)) / 1000 - (e.break_seconds || 0)))}</div>
            </div>
          ))}
        </div>
      )}
    </div>
    </div>
  )
}

function HoursTab({ report, cost, canCost, projName, nameOf, taskTitles, taskClient, taskPeople, users, rangeLabel, onOpen }) {
  const ui = useContext(NewUi)
  if (ui) return <ui.Hours {...{ report, cost, canCost, projName, nameOf, taskTitles, taskClient, taskPeople, users, rangeLabel, onOpen }} />
  const proj = [...(report?.by_project || [])].sort((a, b) => b.seconds - a.seconds)
  const totalSecs = proj.reduce((t, p) => t + Number(p.seconds || 0), 0) || 1
  const costBy = {}; (cost?.by_project || []).forEach((p) => { costBy[p.project_id] = p })
  return (
    <div>
      {canCost && cost && cost.total_cost != null && (
        <HeroSegs eyebrow={`Cost · ${rangeLabel}`} segs={[
          ['Team cost', `\u20B9${Math.round(Number(cost.total_cost)).toLocaleString('en-IN')}`, 'Salary-based'],
          ['Hours tracked', fmtDur(cost.total_seconds)],
          ['Cost per hour', `\u20B9${cost.total_seconds ? Math.round(cost.total_cost / (cost.total_seconds / 3600)).toLocaleString('en-IN') : 0}`, 'Average'],
          ['Not on any task', `${cost.total_seconds ? Math.round(cost.unassigned_seconds / cost.total_seconds * 100) : 0}%`, fmtDur(cost.unassigned_seconds || 0)],
        ]} />
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 24, alignItems: 'start' }}>
        <div className="wk-card flush">
          <div className="wk-ch"><div><h3>Share of time by client</h3><div className="wk-csub">Hours are on clients</div></div></div>
          {proj.length === 0 && <div className="wk-empty">No time in this range.</div>}
          <div style={{ padding: '4px 20px 16px' }}>
            {proj.slice(0, 40).map((p) => {
              const pc = Math.round(p.seconds / totalSecs * 100)
              const col = clientColor(projName(p.project_id))
              return (
                <div key={p.project_id || 'none'} style={{ padding: '10px 0' }}>
                  <div className="wk-row" style={{ marginBottom: 6 }}>
                    <span className="wk-grp" style={{ flexWrap: 'nowrap', gap: 10 }}><span className="wk-dot" style={{ background: col }} />{projName(p.project_id) || 'No client'}</span>
                    <span className="wk-num">{pc}%</span>
                  </div>
                  <div className="wk-bar-h"><i style={{ width: `${pc}%`, background: col }} /></div>
                  <div className="wk-sm" style={{ marginTop: 4 }}>{fmtDur(p.seconds)}{canCost && costBy[p.project_id] ? ` · \u20B9${Math.round(Number(costBy[p.project_id].cost)).toLocaleString('en-IN')}` : ''}</div>
                </div>
              )
            })}
          </div>
        </div>
        {canCost && cost && (cost.by_task || []).length > 0 && (
          <div className="wk-card flush" style={{ overflowX: 'auto' }}>
            <div className="wk-ch"><div><h3>Task cost</h3><div className="wk-csub">Admin and accounts only. Click a task for who spent how long.</div></div></div>
            <table className="wk-table" style={{ minWidth: 460 }}>
              <thead><tr><th>Task</th><th style={{ textAlign: 'right' }}>People</th><th style={{ textAlign: 'right' }}>Hours</th><th style={{ textAlign: 'right' }}>Cost</th></tr></thead>
              <tbody>
                {[...cost.by_task].sort((a, b) => b.cost - a.cost).slice(0, 80).map((t) => (
                  <tr key={t.task_id} className="click" onClick={() => onOpen(t.task_id)}>
                    <td>
                      <b style={{ fontWeight: 500 }}>{taskTitles[t.task_id] || 'Task'}</b>
                      {taskClient[t.task_id] && <div className="wk-sm"><span className="wk-dot" style={{ background: clientColor(taskClient[t.task_id]), width: 8, height: 8, marginRight: 6 }} />{taskClient[t.task_id]}</div>}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {(taskPeople[t.task_id] || []).length > 0 ? (
                        <span className="wk-grp" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap', gap: 0 }}>
                          {(taskPeople[t.task_id] || []).slice(0, 3).map((id, i) => { const u = (users || []).find((x) => x.id === id) || {}; return (
                            <UserAvatar key={id} className="wk-av" name={nameOf(id)} url={u.profile_image_url} userId={id} size={28} style={{ marginLeft: i ? -8 : 0, border: '2px solid var(--surface)' }} />) })}
                        </span>
                      ) : <span className="wk-num">{t.people}</span>}
                    </td>
                    <td className="wk-num" style={{ textAlign: 'right' }}>{fmtDur(t.seconds)}</td>
                    <td className="wk-num" style={{ textAlign: 'right' }}>₹{Math.round(Number(t.cost)).toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {!canCost && <div className="wk-sm" style={{ marginTop: 12 }}>Cost figures are shown to admin and accounts only.</div>}
    </div>
  )
}
