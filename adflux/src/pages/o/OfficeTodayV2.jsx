// src/pages/o/OfficeTodayV2.jsx - new office Today page (design _design_reference/office_simple.html today()), Safika trial
// (utils/officeTrial.js). Saves ONLY through the same work_* functions the old /my-work page uses, so hours, on-time score
// and approvals come out the same. Old /my-work stays for everyone else. Hours: /o/hours; Day report: OfficeReportSheet.
import { Face } from '../../components/work/Face'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Play, Pause, Check, Plus, Clock, Send, Coffee, AlertTriangle, LayoutGrid, List, Undo2, Bell, MessageSquare, Heart } from 'lucide-react'
import '../../styles/office-new.css'
import { supabase } from '../../lib/supabase'
import { workRpc } from '../../utils/workFinish'
import { useAuth } from '../../hooks/useAuth'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { istTodayISO } from '../../utils/istDate'
import { istGreeting } from '../../utils/hrRules'
import { toastError, toastSuccess } from '../../components/v2/Toast'
import { fmtDur, fmtClock, dayStartISO, addDaysISO, fmtTimeIST } from '../../utils/workUtils'
import { fmtDay, fmtDue12, lowDay, istMin, hhmm } from '../../components/office/officeDates'
import OfficeSheet from '../../components/office/OfficeSheet'
import OfficeJobSheet from '../../components/office/OfficeJobSheet'
import OfficeAskSheet from '../../components/office/OfficeAskSheet'
import OfficeReportSheet from '../../components/office/OfficeReportSheet'
import { ShotPick, saveFinishShot, uploadFinishShot } from '../../components/office/FinishShot'
import OfficeUrgentAlert from '../../components/office/OfficeUrgentAlert'
import ThanksPicker from '../../components/work/ThanksPicker'
import TaskDetailModal from '../../components/work/TaskDetailModal'
import NewTaskModal from '../../components/work/NewTaskModal'
import { paidOnTime, loadOfficeScores, monthRange } from '../../components/work/OnTimeScoreCard'
import UserAvatar from '../../components/common/UserAvatar'
import NotificationPanel from '../../components/v2/NotificationPanel'

const QREF = /\s*\((UA[-/][A-Z0-9/-]+)\)\s*$/   // quote jobs end with the quote number (same rule as OfficeJobSheet)
const ON_TIME = 10 * 60 + 15               // office_scores: in by 10:15 IST
const DAY_TARGET = 8 * 3600                 // owner 13 Dec 2026: full hours points at 8 timer hours (same as live pay)
const LUNCH_FROM = 13 * 60, LUNCH_TO = 14 * 60   // owner 13 Dec 2026: 1-2 PM is lunch, not work
// Start minute taken from a stop time rounds UP, so an "ask for minutes" never overlaps the stopped entry (the server refuses overlaps).
const istMinUp = (ms) => istMin(ms + 59999)
const store = { get: (k) => { try { return localStorage.getItem(k) } catch { return null } }, set: (k) => { try { localStorage.setItem(k, '1') } catch { /* storage blocked */ } } }

// Same "is this one of my open jobs?" test as the old Start box (MyWorkV2 matchCard): 2 shared words, or all words of a short title.
const MATCH_SKIP = new Set(['work', 'and', 'the', 'for', 'edit', 'new', 'with', 'from', 'task'])
const words = (t) => new Set((t || '').toLowerCase().replace(/[^a-z0-9ऀ-෿ ]+/g, ' ').split(/\s+/).filter((w) => w.length >= 3 && !MATCH_SKIP.has(w)))
function matchCard(label, cards) {
  const a = words(label); if (a.size === 0) return null
  let best = null; let bestScore = 0
  for (const c of cards) {
    const b = words(c.title); if (b.size === 0) continue
    let n = 0; a.forEach((w) => { if (b.has(w)) n += 1 })
    if ((n >= 2 || (n >= 1 && b.size <= 2 && n === b.size)) && n > bestScore) { best = c; bestScore = n }
  }
  return best
}

// embedded = the My work tab of the new admin Team page: the page around it has the title and the bell, and the person is the head.
export default function OfficeTodayV2({ embedded = false }) {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const uid = profile?.id
  const today = istTodayISO()
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [projects, setProjects] = useState([])
  const [users, setUsers] = useState([])
  const [running, setRunning] = useState(null)
  const [entries, setEntries] = useState([])
  const [parts, setParts] = useState([])
  const [nudged, setNudged] = useState([])
  const [thanked, setThanked] = useState({})   // Phase 941.1: part_id -> thanks she already sent
  const [thankFor, setThankFor] = useState(null)
  const [askOpen, setAskOpen] = useState(null)   // Phase 941.3: task id of an 'Asked by me' row opened in the task window
  const [history, setHistory] = useState([])
  const [score, setScore] = useState(null)
  const [now, setNow] = useState(Date.now())
  const [skew, setSkew] = useState(0)
  const [busy, setBusy] = useState(false)
  const latch = useRef(false)
  const [newTask, setNewTask] = useState(false)
  const [openTask, setOpenTask] = useState(null)
  const [report, setReport] = useState(false)
  const [newJob, setNewJob] = useState(null)
  const [askTime, setAskTime] = useState(null)   // { from, to, label, project } for "ask for these minutes"
  const [open, setOpen] = useState({})           // folds: later / done / all of To do
  const [, setHidden] = useState(0)              // re-render after a banner is dismissed (dismissals live in localStorage)
  const [doneAsk, setDoneAsk] = useState(null)   // "What did you do?" before a job is finished
  const [asked, setAsked] = useState([])         // jobs she gave other people (same query as the old Asked by me tab)
  const [view, setView] = useState(() => store.get('ofn_view_list') ? 'list' : (window.innerWidth > 720 ? 'board' : 'list'))
  const [flt, setFlt] = useState('')             // board client filter
  const [extra, setExtra] = useState({ cm: {} })   // comment counts per task (quote number: work_tasks.source_quote_id is not readable by staff)
  const [idleMin, setIdleMin] = useState(0)        // "No mouse or keyboard for N minutes"
  const [shared, setShared] = useState(null)       // today's Day report share time
  const [reopen, setReopen] = useState(null)
  const [tagged, setTagged] = useState([])         // embedded: jobs postponed at my request
  const [range, setRange] = useState(null)         // embedded: [from, to]; null = today's list

  const lastLoad = useRef(0)
  const load = useCallback(async () => {
    if (!uid) return
    lastLoad.current = Date.now()
    setErr('')
    const [pr, us, run, en, pa, ak] = await Promise.all([
      supabase.from('work_projects').select('id,name,kind').eq('is_active', true).order('name'),
      supabase.from('users').select('id,name,profile_image_url,role').eq('is_active', true).neq('role', 'agency').order('name'),
      supabase.from('work_time_entries').select('*').eq('user_id', uid).is('ended_at', null).maybeSingle(),
      supabase.from('work_time_entries').select('*').eq('user_id', uid).gte('started_at', dayStartISO(today)).order('started_at'),
      supabase.from('work_task_parts')
        .select('id,task_id,assignee_id,due_date,due_time,created_at,status,finished_at,finish_note,seconds,postponed_until,task:work_tasks(id,title,project_id,created_by,due_date,is_auto,is_urgent,template_id,needs_proof)')
        .eq('assignee_id', uid).or(`status.neq.finished,finished_at.gte.${dayStartISO(addDaysISO(today, embedded ? -14 : -2))}`).limit(300),
      // Asked by me: parts she gave other people (open, or finished today), not her newest tasks (her repeat copies filled those)
      supabase.from('work_task_parts')
        .select('id,assignee_id,status,due_date,due_time,finished_at,reject_kind,reject_reason,task:work_tasks!inner(id,title,due_date,created_by)')
        .eq('task.created_by', uid).neq('assignee_id', uid).or(`status.neq.finished,finished_at.gte.${dayStartISO(today)}`)
        .order('created_at', { ascending: false }).limit(200),
    ])
    const e = [pr, us, run, en, pa, ak].find((r) => r.error)
    if (e) { setErr(e.error.message || 'Could not load.'); setLoading(false); return }
    setProjects(pr.data || []); setUsers(us.data || []); setRunning(run.data || null); setEntries(en.data || []); setParts(pa.data || []); setAsked(ak.data || [])
    setLoading(false)
    // Row extras (best effort, after the page shows): comment count per job, quote number, today's report share.
    const tids = [...new Set((pa.data || []).map((x) => x.task_id))].slice(0, 300)
    Promise.all([
      tids.length ? supabase.from('work_tasks').select('id,work_task_comments(count)').in('id', tids) : { data: [] },
    ]).then(([c]) => {
      const cm = {}; (c.data || []).forEach((r) => { const n = r.work_task_comments?.[0]?.count || 0; if (n) cm[r.id] = n })
      setExtra({ cm })
    })
    supabase.from('work_report_shares').select('shared_at').eq('user_id', uid).eq('work_date', today).maybeSingle().then(({ data }) => setShared(data?.shared_at || null))
    const fin = (ak.data || []).filter((x) => x.status === 'finished').map((x) => x.id)
    if (fin.length) supabase.from('work_task_thanks').select('part_id,emoji,line').in('part_id', fin)
      .then(({ data }) => setThanked(Object.fromEntries((data || []).map((t) => [t.part_id, t]))))
    supabase.from('work_task_nudges').select('part_id').eq('user_id', uid).gte('created_at', dayStartISO(addDaysISO(today, -2)))
      .then(({ data }) => setNudged((data || []).map((r) => r.part_id)))
    supabase.from('work_time_entries').select('task_label,project_id').eq('user_id', uid).order('started_at', { ascending: false }).limit(60)
      .then(({ data }) => setHistory(data || []))
    if (embedded) supabase.from('work_task_parts').select('id,assignee_id,postponed_until,task:work_tasks(title)').eq('status', 'postponed').contains('postponed_by_users', [uid]).limit(30)
      .then(({ data }) => setTagged(data || []))
  }, [uid, today, embedded])

  useEffect(() => { load() }, [load])
  // Fixed per visit: idle setting and the phone's clock gap to the server.
  useEffect(() => {
    if (!uid) return
    supabase.rpc('work_agent_config').then(({ data }) => setIdleMin(Number(data?.idle_minutes) || 0))
    const t0 = Date.now()
    supabase.rpc('work_server_time').then(({ data: srv }) => { if (srv) setSkew(Date.parse(srv) - (t0 + (Date.now() - t0) / 2)) }, () => {})
  }, [uid])
  useAutoRefresh(load, { userId: uid, pollSeconds: 60 })
  useEffect(() => {
    const r = monthRange()
    if (!uid || !paidOnTime(profile?.role) || !r) return
    loadOfficeScores(r[0], r[1]).then((rows) => setScore((rows || []).find((x) => x.user_id === uid)?.score ?? null))
  }, [uid, profile?.role])
  // A job given to her appears at once, with a "New job from ..." line (same live channel as the old page).
  const loadRef = useRef(load)
  useEffect(() => { loadRef.current = load }, [load])
  useEffect(() => {
    if (!uid) return undefined
    const ch = supabase.channel(`office-today-${uid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'work_task_parts', filter: `assignee_id=eq.${uid}` }, async (ev) => {
        if (Date.now() - lastLoad.current > 2500) loadRef.current?.()
        if (ev.eventType !== 'INSERT') return
        const { data } = await supabase.from('work_tasks').select('title,created_by,is_urgent,project_id,due_date').eq('id', ev.new?.task_id).maybeSingle()
        if (data?.created_by === uid) return
        const job = { taskId: ev.new?.task_id, partId: ev.new?.id, title: data?.title || 'A new job', by: data?.created_by, project: data?.project_id, due: ev.new?.due_date || data?.due_date, dueTime: ev.new?.due_time }
        if (!data?.is_urgent) setNewJob(job)   // urgent jobs: OfficeUrgentAlert (same popup on every office page)
        try { if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification('New job for you', { body: data?.title || '', tag: `wk-part-${ev.new?.id}` }) } catch { /* not supported */ }
      })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [uid])
  const hasRun = !!running
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const i = setInterval(tick, hasRun ? 1000 : 30000)
    document.addEventListener('visibilitychange', tick); window.addEventListener('focus', tick)
    return () => { clearInterval(i); document.removeEventListener('visibilitychange', tick); window.removeEventListener('focus', tick) }
  }, [hasRun])
  const [idleFreeze, setIdleFreeze] = useState(null)
  useEffect(() => {
    const h = (e) => setIdleFreeze(e.detail?.began || null)
    window.addEventListener('wk-idle-freeze', h)
    return () => window.removeEventListener('wk-idle-freeze', h)
  }, [])

  const projName = useMemo(() => { const m = new Map(projects.map((p) => [p.id, p.name])); return (id) => m.get(id) || '' }, [projects])
  const nameOf = useMemo(() => { const m = new Map(users.map((u) => [u.id, u.name])); return (id) => m.get(id) || 'Someone' }, [users])

  const rpc = async (name, args, okMsg) => {
    if (latch.current) return false
    latch.current = true; setBusy(true)
    try {
      const { error } = await workRpc(name, args)
      if (error) throw error
      if (okMsg) toastSuccess(okMsg)
      await load()
      return true
    } catch (e) { toastError(e, 'That did not work.'); return false } finally { latch.current = false; setBusy(false) }
  }
  const addProject = async (name) => {
    const { data, error } = await supabase.rpc('work_add_project', { p_name: name, p_kind: 'client' })
    if (error) throw error
    await load()
    return data
  }
  // A typed job becomes a real job card for herself (due today) and the timer moves onto it (same as the old page).
  const createCardAndStart = async (project, label) => {
    if (latch.current) return false
    latch.current = true; setBusy(true)   // a double tap must not make two jobs
    let partId = null
    try {
      const { data: taskId, error } = await supabase.rpc('work_create_task', {
        p_title: label, p_project: project, p_note: null, p_due: today, p_parts: [{ assignee: uid, label: '', due: null }], p_steps: [],
      })
      if (error) throw error
      const { data: pr, error: e2 } = await supabase.from('work_task_parts').select('id').eq('task_id', taskId).eq('assignee_id', uid).maybeSingle()
      if (e2 || !pr) throw e2 || new Error('job card not found')
      partId = pr.id
    } catch (e) { toastError(e, 'Could not start the job.') } finally { latch.current = false; setBusy(false) }
    return partId ? rpc('work_clock_start', { p_project: null, p_label: null, p_part: partId }, `Started ${label}`) : false
  }

  // Jobs
  const nudgedSet = useMemo(() => new Set(nudged), [nudged])
  // Time on each open job today: parts.seconds is only written when a job is finished.
  const partSecs = useMemo(() => { const m = {}; entries.forEach((e) => { if (e.part_id && e.ended_at && e.status === 'approved') m[e.part_id] = (m[e.part_id] || 0) + Math.max(0, (new Date(e.ended_at) - new Date(e.started_at)) / 1000 - (e.break_seconds || 0)) }); return m }, [entries])
  const items = useMemo(() => parts.map((p) => ({
    id: p.id, taskId: p.task_id, status: p.status, title: (p.task?.title || 'Job').replace(QREF, '') || 'Job', quote: (p.task?.title || '').match(QREF)?.[1] || '', client: projName(p.task?.project_id),
    by: p.task?.created_by && p.task.created_by !== uid ? nameOf(p.task.created_by) : '', urgent: !!p.task?.is_urgent, proof: !!p.task?.needs_proof && profile?.role !== 'hr', auto: !!p.task?.is_auto, repeat: !!p.task?.template_id,
    due: p.due_date || p.task?.due_date, dueTime: p.due_time, postponedUntil: p.postponed_until, finishedAt: p.finished_at, finishNote: p.finish_note,
    seconds: p.status === 'finished' ? (p.seconds || 0) : (partSecs[p.id] || 0), cm: extra.cm[p.task_id] || 0,
    createdDay: p.created_at ? new Date(p.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : null,
    finishedDay: p.finished_at ? new Date(p.finished_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : null,
  })), [parts, projName, nameOf, uid, extra, partSecs, profile?.role])
  const isOpen = (i) => i.status !== 'finished' && i.status !== 'postponed'
  // Same "on today's list" rule as the old board (MyWorkV2 showNow): no date / due within 2 days / given by hand today / nudged.
  const showNow = (i) => !i.due || i.due <= addDaysISO(today, 2) || (!i.auto && i.createdDay === today) || nudgedSet.has(i.id)
  const rank = (i) => (i.due && i.due < today ? 0 : i.urgent ? 1 : 2)
  // owner 14 Dec 2026: repeating jobs are separate cards with a timer, as on the old board (no Daily routine box)
  const nextCopy = (i) => i.repeat && i.due && i.due > today   // tomorrow's copy waits under later days
  const inRange = (d) => !!d && d >= range[0] && d <= range[1]
  const todo = items.filter((i) => isOpen(i) && (range ? inRange(i.due) : showNow(i) && !nextCopy(i)))
    .sort((a, b) => rank(a) - rank(b) || String(a.due || '9999').localeCompare(String(b.due || '9999')) || String(a.dueTime || '').localeCompare(String(b.dueTime || '')))
  const later = items.filter((i) => (!range && isOpen(i) && (!showNow(i) || nextCopy(i))) || i.status === 'postponed')
  const doneToday = items.filter((i) => i.status === 'finished' && (range ? inRange(i.finishedDay) : i.finishedDay === today))
  const lateN = todo.filter((i) => i.due && i.due < today).length

  // Hours (same sums as the old page: away minutes skipped, timer stands still while "Still working?" is open)
  const runEnd = idleFreeze ? new Date(idleFreeze).getTime() : now + skew
  const runSecs = running ? Math.max(0, (runEnd - new Date(running.started_at).getTime()) / 1000 - (running.break_seconds || 0)) : 0
  // A timer still running from yesterday: only the part since midnight is today's (My hours and pay put the rest on its start day).
  const runToday = running ? Math.min(runSecs, Math.max(0, (runEnd - new Date(dayStartISO(today)).getTime()) / 1000)) : 0
  const approved = useMemo(() => entries.filter((e) => e.status === 'approved'), [entries])
  const doneSecs = approved.filter((e) => e.ended_at).reduce((s, e) => s + Math.max(0, (new Date(e.ended_at) - new Date(e.started_at)) / 1000 - (e.break_seconds || 0)), 0)
  const todaySecs = doneSecs + runToday
  const firstIn = approved.find((e) => e.source !== 'added_later')?.started_at   // pay counts only timer starts as clock-in

  // Banners
  const nowMin = istMin(now + skew)
  const lastEntry = approved.filter((e) => e.ended_at).sort((a, b) => new Date(a.ended_at) - new Date(b.ended_at)).slice(-1)[0]
  const stoppedKey = lastEntry ? `ofn_stopped_${lastEntry.id}` : ''
  const showStopped = !running && lastEntry?.auto_stopped && !store.get(stoppedKey)
  const stillAsk = running && !window.__TAURI_INTERNALS__ && (now + skew) - Math.max(new Date(running.started_at).getTime(), running.last_confirmed_at ? new Date(running.last_confirmed_at).getTime() : 0) > 2.5 * 3600 * 1000
  const lunchKey = `ofn_lunch_${today}`
  const showLunch = !!running && nowMin >= LUNCH_FROM - 5 && nowMin < LUNCH_TO && !store.get(lunchKey)
  // Long pause across lunch: a closed gap between two timer runs that covers lunch and is longer than it.
  const longPause = useMemo(() => {
    const rows = approved.filter((e) => e.ended_at || e.id === running?.id).sort((a, b) => new Date(a.started_at) - new Date(b.started_at))
    for (let k = 1; k < rows.length; k += 1) {
      const prev = rows[k - 1]; const next = rows[k]
      if (!prev.ended_at) continue
      const a = istMinUp(new Date(prev.ended_at).getTime()); const b = istMin(new Date(next.started_at).getTime())
      const lunch = Math.max(0, Math.min(b, LUNCH_TO) - Math.max(a, LUNCH_FROM))
      const extra = (b - a) - (LUNCH_TO - LUNCH_FROM)   // longer than the lunch hour itself
      if (lunch > 0 && extra >= 15 && !store.get(`ofn_gap_${prev.id}`)) {
        const after = Math.max(0, b - Math.max(a, LUNCH_TO)); const before = Math.max(0, Math.min(b, LUNCH_FROM) - a)
        const part = after >= before ? [Math.max(a, LUNCH_TO), b] : [a, Math.min(b, LUNCH_FROM)]
        return { key: `ofn_gap_${prev.id}`, a, b, extra, part, label: prev.task_label, project: prev.project_id }
      }
    }
    return null
  }, [approved, running])
  // Design: one banner at a time. "Still working?" goes first: unanswered, the timer stops by itself.
  const ban = stillAsk ? 'still' : newJob ? 'new' : showStopped ? 'stop' : showLunch ? 'lunch' : longPause && !askTime ? 'pause' : ''
  const hide = (k) => { store.set(k); setHidden((n) => n + 1) }

  const resume = (en) => {
    if (en.part_id && items.some((i) => i.id === en.part_id && isOpen(i))) return rpc('work_clock_start', { p_project: null, p_label: null, p_part: en.part_id })
    const same = items.find((i) => isOpen(i) && i.title.trim().toLowerCase() === String(en.task_label || '').trim().toLowerCase())
    return same ? rpc('work_clock_start', { p_project: null, p_label: null, p_part: same.id }) : createCardAndStart(en.project_id, en.task_label)
  }
  const tick = async (i) => {
    if (i.status === 'finished') {
      if (i.repeat) return rpc('work_move_part', { p_part: i.id, p_to: 'in_process' }, reopenMsg(i, today))   // today's routine copy: no sheet
      setReopen(i); return undefined
    }
    // one line (+ optional screenshot) before finishing; owner 16 Dec 2026: own jobs too. Daily repeats and app-made jobs (owner 22 Dec 2026) stay one tap
    // Phase 977: a job that asks for a screenshot opens the same sheet, auto or not (the old popup was the fallback)
    if ((!i.repeat && !i.auto) || i.proof) { setDoneAsk(i); return undefined }
    return rpc('work_finish_part', { p_part: i.id, p_note: null }, 'Done.')
  }
  // Jobs she gave others: one row per other person's part; open, or finished today.
  const askedRows = asked.map((p) => ({ ...p, title: p.task?.title || 'Job', due: p.due_date || p.task?.due_date, dueTime: p.due_time, declined: p.reject_kind === 'declined' && p.status === 'assigned' }))
  const play = (i) => rpc('work_clock_start', { p_project: null, p_label: null, p_part: i.id }, running ? `Switched to ${i.title}` : `Started ${i.title}`)
  const pause = () => rpc('work_clock_stop', {}, 'Paused')
  const setViewSaved = (v) => { try { v === 'list' ? localStorage.setItem('ofn_view_list', '1') : localStorage.removeItem('ofn_view_list') } catch { /* storage blocked */ } setView(v) }

  if (!uid) return null
  const first = (profile?.name || '').split(' ')[0]
  const dateLine = new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' }).replace(' ', ', ')
  const runItem = running?.part_id ? items.find((i) => i.id === running.part_id) : null

  const myDay = (
    <div className="box">
            <h3>My day<span>{firstIn ? `in at ${fmtTimeIST(firstIn)}${embedded ? '' : ` · ${istMin(new Date(firstIn).getTime()) <= ON_TIME ? 'on time' : 'late'}`}` : 'not started'}</span></h3>
            <div className="pt"><div>Hours today<b className="num">{fmtDur(todaySecs)} of 8h</b></div><i><em style={{ width: `${Math.min(100, todaySecs / DAY_TARGET * 100)}%` }} /></i></div>
            {paidOnTime(profile?.role) && <div className="pt" style={{ marginTop: 14 }}><div>Work score · {new Date(`${today.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'long' })}<b className="num">{score == null ? '-' : `${Math.round(score)} of 100`}</b></div><i><em style={{ width: `${score == null ? 0 : Math.min(100, score)}%` }} /></i></div>}
            {paidOnTime(profile?.role) && <p className="note">85 or more = full variable pay. <button type="button" className="link" style={{ minHeight: 44 }} onClick={() => navigate('/o/me')}>See what makes it</button></p>}
            <button type="button" className="btn o" style={{ width: '100%', marginTop: 14 }} onClick={() => setReport(true)}><Send size={18} strokeWidth={1.6} aria-hidden="true" />Day report</button>
            {shared && <p className="note">Shared at {fmtTimeIST(shared)}</p>}
            {embedded && <div className="chips" style={{ marginTop: 12 }}>{[['My profile', '/work-profile'], ['Leave request', '/my-offer'], ['Salary slips', '/my-performance']].map(([l, to]) => <button key={to} type="button" className="chip" onClick={() => navigate(to)}>{l}</button>)}</div>}
</div>
  )
  const postponedBox = tagged.length > 0 && <div className="box"><h3>Postponed at your request<span>{tagged.length}</span></h3>
    {tagged.map((t) => <div key={t.id} className="kv"><span><Face id={t.assignee_id} name={nameOf(t.assignee_id)} size={24} />{t.task?.title || 'Task'} · {nameOf(t.assignee_id).split(' ')[0]}</span><b>{t.postponed_until ? `Back ${lowDay(fmtDay(t.postponed_until, today))}` : 'No date'}</b></div>)}</div>
  return (
    <div className="ofn">
      <div className="mn enter">
      {!embedded && <div className="bar">
        <button type="button" className="av2" onClick={() => navigate('/o/me')} aria-label="Open my profile">
          <UserAvatar name={profile?.name} url={profile?.profile_image_url} userId={uid} size={44} />
        </button>
        <div className="who"><span className="eye">{profile?.designation || 'Office team'}</span><b>{istGreeting()}, {first}</b></div>
        <NotificationPanel />
      </div>}

      <header className="hd">
        <div>{!embedded && <h1>Today</h1>}<div className="d">{dateLine}{lateN > 0 && <> · <span style={{ color: 'var(--rose-t)' }}>{lateN} late</span></>}</div></div>
        <div className="sp" />
        <button type="button" className="btn o" onClick={() => setNewTask(true)}><Plus size={18} strokeWidth={1.6} aria-hidden="true" />{embedded ? 'New task' : 'Ask someone'}</button>
      </header>

      {err && <div className="ban" role="alert"><AlertTriangle size={18} strokeWidth={1.6} aria-hidden="true" /><span>{err}</span><span className="sp" style={{ flex: 1 }} /><button type="button" className="btn o" onClick={load}>Try again</button></div>}
      {loading && !err && <div className="skel" style={{ height: 220 }} aria-busy="true" />}

      {!loading && !err && <>
        {running
          ? <section className="hero">
              <span className="eb"><span className="ld" /><span className="ec">Working on · {projName(running.project_id) || 'No client'}</span></span>
              <div className="hr1">
                <div className="tx"><b className="ht">{running.task_label || runItem?.title || 'Work'}</b><span className="hc">On the timer{runItem && dueText(runItem, today) ? ` · due ${dueText(runItem, today).replace(/^Today/, 'today').replace(/^Tomorrow/, 'tomorrow')}` : ''}</span></div>
                <span className="hn num" aria-live="off">{fmtClock(runSecs).replace(/^0(\d)/, '$1')}</span>
              </div>
              <div className="acts">
                <button type="button" className="btn o" disabled={busy} onClick={() => rpc('work_clock_stop', {}, 'Paused')}><Pause size={18} strokeWidth={1.6} aria-hidden="true" />Pause</button>
                {embedded && !running.part_id && <button type="button" className="btn o" disabled={busy} onClick={() => createCardAndStart(running.project_id, running.task_label)}><Plus size={18} strokeWidth={1.6} aria-hidden="true" />Make it a task card</button>}
                <button type="button" className="btn y" disabled={busy} onClick={() => (!running.part_id ? rpc('work_clock_stop', {}, 'Done.') : runItem ? tick(runItem) : rpc('work_finish_part', { p_part: running.part_id, p_note: null }, 'Done.'))}><Check size={18} strokeWidth={1.6} aria-hidden="true" />Done</button>
              </div>
            </section>
          : <StartBox projects={projects} history={history} todaySecs={todaySecs} lastEntry={embedded ? lastEntry : null} onFinishCard={(id) => { const i = items.find((x) => x.id === id); if (i) tick(i) }} busy={busy}
              openCards={items.filter(isOpen)} onResume={resume} onAddProject={addProject}
              onStartCard={(id) => rpc('work_clock_start', { p_project: null, p_label: null, p_part: id })}
              onCreateAndStart={createCardAndStart} />}

        {ban === 'new' && (
          <div className="ban" role="status"><Plus size={18} strokeWidth={1.6} aria-hidden="true" />
            <span><Face id={newJob.by} name={nameOf(newJob.by)} size={24} /><b>New job from {nameOf(newJob.by)}.</b> {newJob.title}{dueText({ due: newJob.due, dueTime: newJob.dueTime, status: 'assigned' }, today) ? ` · due ${dueText({ due: newJob.due, dueTime: newJob.dueTime, status: 'assigned' }, today).toLowerCase()}` : ''}</span><span style={{ flex: 1 }} />
            <button type="button" className="btn o" onClick={() => { setOpenTask(newJob.taskId); setNewJob(null) }}>Open</button>
            <button type="button" className="btn o" onClick={() => setNewJob(null)}>OK</button>
          </div>
        )}
        {ban === 'stop' && (
          <div className="ban" role="status"><Clock size={18} strokeWidth={1.6} aria-hidden="true" />
            <span><b>Timer stopped at {fmtTimeIST(lastEntry.ended_at)}.</b> No mouse or keyboard for {idleMin ? `${idleMin} minutes` : 'a while'} on {lastEntry.task_label || 'your job'}.</span><span style={{ flex: 1 }} />
            <button type="button" className="btn o" disabled={busy} onClick={() => { hide(stoppedKey); resume(lastEntry) }}>Start again</button>
            {nowMin > istMinUp(new Date(lastEntry.ended_at).getTime()) && <button type="button" className="btn o" onClick={() => setAskTime({ from: istMinUp(new Date(lastEntry.ended_at).getTime()), to: nowMin, label: lastEntry.task_label, project: lastEntry.project_id, key: stoppedKey })}>I was still working</button>}
          </div>
        )}
        {ban === 'still' && (
          <div className="ban" role="status"><Clock size={18} strokeWidth={1.6} aria-hidden="true" />
            <span><b>Still working on {running?.task_label || runItem?.title || 'this'}?</b> The timer has run {fmtDur(runSecs)} without a pause.</span><span style={{ flex: 1 }} />
            <button type="button" className="btn o" disabled={busy} onClick={() => rpc('work_confirm_working', {})}>Yes, still working</button>
            <button type="button" className="btn o" disabled={busy} onClick={() => rpc('work_clock_stop', {}, 'Paused')}>Stop timer</button>
          </div>
        )}
        {ban === 'lunch' && (
          <div className="ban" role="status"><Coffee size={18} strokeWidth={1.6} aria-hidden="true" />
            <span><b>Lunch is 1 to 2 PM.</b> It is not work time. Pause your timer before you go.</span><span style={{ flex: 1 }} />
            <button type="button" className="btn y" disabled={busy} onClick={() => rpc('work_clock_stop', {}, 'Paused for lunch')}>Pause now</button>
            <button type="button" className="btn o" onClick={() => hide(lunchKey)}>I am working</button>
          </div>
        )}
        {ban === 'pause' && (
          <div className="ban" role="status"><Clock size={18} strokeWidth={1.6} aria-hidden="true" />
            <span><b>You were away {fmtDue12(longPause.a)} to {fmtDue12(longPause.b)}.</b> Lunch is 1 hour. What about the other {fmtDur(longPause.extra * 60)}?</span><span style={{ flex: 1 }} />
            <button type="button" className="btn o" onClick={() => setAskTime({ from: longPause.part[0], to: longPause.part[1], label: longPause.label, project: longPause.project, key: longPause.key })}>I was working</button>
            <button type="button" className="btn o" onClick={() => hide(longPause.key)}>I was away</button>
          </div>
        )}

        {embedded && <div className="fc" role="group" aria-label="Dates" style={{ alignItems: 'center' }}>
          <button type="button" className={`chip${range ? '' : ' on'}`} aria-pressed={!range} onClick={() => setRange(null)}>Today</button>
          {['From', 'To'].map((l, k) => <label key={l} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--muted)' }}>{l}
            <input type="date" className="fld" style={{ width: 150, margin: 0 }} value={range?.[k] || today} min={k ? range?.[0] : undefined}
              onChange={(e) => { const v = e.target.value; if (!v) return; const r = range || [today, today]; setRange(k ? [r[0], v < r[0] ? r[0] : v] : [v, r[1] < v ? v : r[1]]) }} /></label>)}
        </div>}
        <div className="tbar"><div className="tabs" role="group" aria-label="View">
          {[['board', 'Board', LayoutGrid], ['list', 'List', List]].map(([k, l, Ic]) => (
            <button key={k} type="button" className={view === k ? 'on' : ''} aria-pressed={view === k} onClick={() => setViewSaved(k)}><Ic size={16} strokeWidth={1.6} aria-hidden="true" />{l}</button>))}
        </div></div>

        {view === 'board'
          ? <>
              <Board nowMin={nowMin} items={todo} postponed={later.filter((i) => i.status === 'postponed')} doneToday={doneToday} runId={running?.part_id} busy={busy} today={today}
                flt={flt} setFlt={setFlt}
                onTick={tick} onOpen={(i) => setOpenTask(i.taskId)} onPlay={play} onPause={pause} />
              <LaterFold later={later} open={open.later} onToggle={() => setOpen((o) => ({ ...o, later: !o.later }))} runId={running?.part_id} busy={busy} today={today} onTick={tick} onOpen={(i) => setOpenTask(i.taskId)} onPlay={play} onPause={pause} />
              {!embedded && <AskedBy rows={askedRows} nameOf={nameOf} today={today} onAskAgain={() => setNewTask(true)} canRemind={(id) => !['admin', 'co_owner'].includes(users.find((u) => u.id === id)?.role)} onRemind={(r) => rpc('work_nudge_part', { p_part: r.id }, `Reminder sent to ${nameOf(r.assignee_id).split(' ')[0]}`)} busy={busy} thanked={thanked} onThank={setThankFor} onOpen={(r) => setAskOpen(r.task?.id)} />}
              <div style={{ maxWidth: 420, marginTop: 22 }}>{myDay}{postponedBox}</div>
            </>
          : <div className="lay">
              <div>
                <JobList title="Assigned" xs={todo} all={open.todo} onAll={() => setOpen((o) => ({ ...o, todo: true }))}
                  runId={running?.part_id} busy={busy} today={today} onTick={tick} onOpen={(i) => setOpenTask(i.taskId)}
                  onPlay={play} onPause={pause} hint="tick = done · play = start the timer"
                  empty="List done for today" />
                <LaterFold later={later} open={open.later} onToggle={() => setOpen((o) => ({ ...o, later: !o.later }))} runId={running?.part_id} busy={busy} today={today} onTick={tick} onOpen={(i) => setOpenTask(i.taskId)} onPlay={play} onPause={pause} />
                {!embedded && <AskedBy rows={askedRows} nameOf={nameOf} today={today} onAskAgain={() => setNewTask(true)} canRemind={(id) => !['admin', 'co_owner'].includes(users.find((u) => u.id === id)?.role)} onRemind={(r) => rpc('work_nudge_part', { p_part: r.id }, `Reminder sent to ${nameOf(r.assignee_id).split(' ')[0]}`)} busy={busy} thanked={thanked} onThank={setThankFor} onOpen={(r) => setAskOpen(r.task?.id)} />}
                {doneToday.length > 0 && <section className="grp">
                  <button type="button" className="more donet" onClick={() => setOpen((o) => ({ ...o, done: !o.done }))}>{doneToday.length} done today · {open.done ? 'Hide' : 'Show'}</button>
                  {open.done && <JobList xs={doneToday} all busy={busy} today={today} onTick={tick} onOpen={(i) => setOpenTask(i.taskId)} bare />}
                </section>}
              </div>
              <aside className="md">{myDay}{postponedBox}</aside>
            </div>}
      </>}

      </div>

      {askTime && <AskTimeSheet a={askTime} own={embedded} projects={projects} busy={busy} onClose={() => setAskTime(null)}
        onSend={async (args) => { const ok = await rpc('work_add_manual_time', args, embedded ? 'Sent for approval. See it in My hours.' : 'Sent to your head. See it in My requests.'); if (ok) { hide(askTime.key); setAskTime(null) } }} today={today} />}
      {report && <OfficeReportSheet uid={uid} name={profile?.name} today={today} entries={entries} items={items} secs={todaySecs} projName={projName} onClose={() => { setReport(false); load() }} />}
      {newTask && embedded && <div className="wk" style={{ padding: 0, margin: 0 }}><NewTaskModal projects={projects} users={users} meId={uid} onAddProject={addProject} onClose={() => setNewTask(false)} onCreated={() => { setNewTask(false); load() }} /></div>}
      {newTask && !embedded && <OfficeAskSheet projects={projects} users={users} meId={uid} to="" onClose={() => setNewTask(false)} onCreated={() => { setNewTask(false); load() }} />}
      <OfficeUrgentAlert onStarted={load} />
      {/* the task window takes its colours from a .wk parent (work.css); without it the window is see-through */}
      {askOpen && <div className="wk" style={{ padding: 0, margin: 0 }}><TaskDetailModal taskId={askOpen} uid={uid} isHead={false} nameOf={nameOf} projectName={projName} onClose={() => setAskOpen(null)} onChanged={load} /></div>}
      {thankFor && <ThanksPicker partId={thankFor.id} name={nameOf(thankFor.assignee_id).split(' ')[0]} title={thankFor.title} onClose={() => setThankFor(null)} onSent={(t) => setThanked((m) => ({ ...m, [thankFor.id]: t }))} />}
      {reopen && <ReopenSheet own={embedded} item={reopen} busy={busy} today={today} onClose={() => setReopen(null)}
        onReopen={async () => { const ok = await rpc('work_move_part', { p_part: reopen.id, p_to: 'in_process' }, reopenMsg(reopen, today)); if (ok) setReopen(null) }} />}
      {doneAsk && <DoneSheet own={embedded} item={doneAsk} busy={busy} onClose={() => setDoneAsk(null)}
        onSave={async (note, shot) => {
          let img = null   // a proof task (Phase 952) uploads first, so the finish carries the picture
          if (doneAsk.proof) { try { img = await uploadFinishShot(uid, doneAsk.id, shot) } catch (e) { toastError(e, 'The screenshot did not save. Try again.'); return } }
          const ok = await rpc('work_finish_part', { p_part: doneAsk.id, p_note: note, p_image: img }, doneAsk.by ? `Done. ${doneAsk.by.split(' ')[0]} can see it.` : 'Done.')
          if (!ok) return
          const part = doneAsk.id; setDoneAsk(null)
          // the job is finished either way; a failed picture only says so
          if (shot && !img) saveFinishShot(uid, part, shot).then(() => load(), (e) => toastError(e, 'Finished, but the screenshot did not save. Add it from the job.'))
        }} />}
      {openTask && embedded && <div className="wk" style={{ padding: 0, margin: 0 }}><TaskDetailModal taskId={openTask} uid={uid} isHead nameOf={nameOf} projectName={projName} onClose={() => setOpenTask(null)} onChanged={load} /></div>}
      {openTask && !embedded && <OfficeJobSheet taskId={openTask} uid={uid} users={users} nameOf={nameOf} projName={projName} runId={running?.part_id}
        onStart={(id) => rpc('work_clock_start', { p_project: null, p_label: null, p_part: id })} onPause={() => rpc('work_clock_stop', {}, 'Paused')}
        onClose={() => setOpenTask(null)} onChanged={load} />}
    </div>
  )
}

// Design short time: "45m", "1h 5m".
const km = (secs) => { const m = Math.floor(secs / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m` }
const reopenMsg = (i, today) => (i.due && i.due < today ? 'Reopened · still late' : 'Reopened')


// Design: list rows say "Was due ...", board cards say "Due ..." (red); "Today 5 PM", "Mon 11 AM", "Tue 22 Dec".
function dueText(i, today, card) {
  if (!i.due || i.status === 'finished') return ''
  if (i.status === 'postponed' && i.postponedUntil) return `Back ${fmtDay(i.postponedUntil, today)}`
  const t = i.dueTime ? ` ${fmtDue12(Number(i.dueTime.slice(0, 2)) * 60 + Number(i.dueTime.slice(3, 5)))}` : ''
  if (i.due < today) return `${card ? 'Due' : 'Was due'} ${lowDay(fmtDay(i.due, today))}${t}`
  return fmtDay(i.due, today) + t
}

function JobList({ title, xs, all, onAll, runId, busy, today, onTick, onOpen, onPlay, onPause, empty, bare, hint }) {
  const cut = !all && xs.length > 8
  const ys = cut ? xs.filter((x, k) => k < 6 || x.id === runId) : xs
  if (!xs.length) return empty ? <section className="grp"><div className="lst"><p className="emp"><span style={{ color: 'var(--green-t)' }}><Check size={16} strokeWidth={1.6} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-3px' }} /></span> {empty}</p></div></section> : null
  const list = (
    <div className="lst">
      {ys.map((x, k) => {
        const run = runId === x.id; const done = x.status === 'finished'
        const red = (x.due && x.due < today && !done) || x.urgent; const td = x.due === today
        const dt = dueText(x, today)
        const dl = x.urgent && !done && dt ? `Urgent · ${dt}` : dt
        const dc = red ? 'rose-t' : td ? 'amber-t' : 'muted'
        return (
          <div key={x.id} className={`row${done ? ' dn' : ''}${run ? ' run' : ''}${x.urgent && !done ? ' urg' : ''}`} style={{ '--i': k }}>
            <button type="button" className="tick" disabled={busy} aria-label={done ? 'Reopen' : 'Mark done'} onClick={() => onTick(x)}><span>{done && <Check size={16} strokeWidth={2.4} />}</span></button>
            <div className="tx" role="button" tabIndex={0} onClick={() => onOpen(x)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(x) }}>
              <b>{x.title}</b>
              <span><i className="cl" style={{ fontStyle: 'normal' }}>{x.client || 'No client'}</i>{x.by ? ` · from ${x.by}` : ''}{x.quote ? ` · quote ${x.quote}` : ''}{x.cm ? ` · ${x.cm} comment${x.cm > 1 ? 's' : ''}` : ''}{x.seconds >= 60 && !run ? ` · ${km(x.seconds)}${done ? '' : ' so far'}` : ''}{dl && !run && <em className="dq" style={{ color: `var(--${dc})` }}> · {dl}</em>}</span>
            </div>
            {run ? <span className="tag t-green"><span className="ld" />Running</span>
              : dl ? <span className={`tag dtg ${red ? 't-red' : td ? 't-amber' : 't-grey'}`}>{dl}</span> : null}
            {!done && onPlay && <button type="button" className="ib pl" disabled={busy} aria-label={run ? 'Pause' : 'Start'} onClick={() => (run ? onPause() : onPlay(x))}>
              {run ? <Pause size={18} strokeWidth={1.6} /> : <Play size={18} strokeWidth={1.6} />}</button>}
          </div>
        )
      })}
      {cut && <button type="button" className="more" onClick={onAll}>Show {xs.length - ys.length} more</button>}
    </div>
  )
  if (bare) return list
  return <section className="grp"><div className="gh"><h2>{title}</h2><span className="c num">{xs.length}</span>{hint && <><span className="sp" /><span style={{ fontSize: 12, color: 'var(--muted)' }}>{hint}</span></>}</div>{list}</section>
}

function StartBox({ projects, history, todaySecs, lastEntry, busy, openCards, onResume, onFinishCard, onAddProject, onStartCard, onCreateAndStart }) {
  const [project, setProject] = useState(() => { try { return localStorage.getItem('wk_last_project') || '' } catch { return '' } })
  const [label, setLabel] = useState('')
  const [newClient, setNewClient] = useState(null)   // null = pick from list
  const [match, setMatch] = useState(null)
  const recent = useMemo(() => {
    const seen = new Set(); const out = []
    for (const h of history) {
      const l = (h.task_label || '').trim(); const k = l.toLowerCase()
      if (!l || seen.has(k)) continue
      seen.add(k); out.push(l); if (out.length >= 3) break
    }
    return out
  }, [history])
  const go = async (skipMatch) => {
    let pid = project
    try { if (newClient != null && newClient.trim()) pid = await onAddProject(newClient.trim()) } catch (e) { return toastError(e, 'Could not add the client.') }
    if (!pid) return toastError('', 'Pick a client.')
    if (!label.trim()) return toastError('', 'Type what you are working on.')
    try { localStorage.setItem('wk_last_project', pid) } catch { /* ignore */ }
    const same = openCards.find((c) => c.title.trim().toLowerCase() === label.trim().toLowerCase())
    if (same) { if (await onStartCard(same.id)) setLabel(''); return }
    const card = !skipMatch && matchCard(label, openCards)
    if (card) { setMatch(card); return }
    if (await onCreateAndStart(pid, label.trim())) { setLabel(''); setNewClient(null) }
  }
  // Paused just now: one tap goes back to it (old My Work box). A finished or postponed job is not offered.
  const paused = lastEntry && (!lastEntry.part_id || openCards.some((c) => c.id === lastEntry.part_id)) ? lastEntry : null
  return (<>
    {paused && <div className="ban"><Clock size={18} strokeWidth={1.6} aria-hidden="true" />
      <span><b>{paused.task_label || 'Work'}</b> · paused at {fmtTimeIST(paused.ended_at)}</span><span style={{ flex: 1 }} />
      <button type="button" className="btn o" disabled={busy} onClick={() => onResume(paused)}><Play size={18} strokeWidth={1.6} aria-hidden="true" />Resume</button>
      {paused.part_id && <button type="button" className="btn o" disabled={busy} onClick={() => onFinishCard(paused.part_id)}><Check size={18} strokeWidth={1.6} aria-hidden="true" />Finish</button>}
    </div>}
    <section className="hero solo">
      <span className="eb">Not working on anything</span>
      <b className="hn num">{fmtDur(todaySecs)} <small>worked today</small></b>
      <span className="hc">Tap play on a job below, or type what you are doing.</span>
      <div className="in">
        {newClient == null
          ? <select id="ncl" aria-label="Client" value={project} onChange={(e) => (e.target.value === '__new' ? setNewClient('') : setProject(e.target.value))}>
              <option value="">Pick a client</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              <option value="__new">+ New client</option>
            </select>
          : <input id="ncl" aria-label="New client name" placeholder="New client name" maxLength={80} value={newClient} autoFocus onChange={(e) => setNewClient(e.target.value)} />}
        <input id="nwt" aria-label="What are you working on" placeholder="What are you working on?" maxLength={80} value={label}
          onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') go() }} />
        <button type="button" className="btn y" disabled={busy} onClick={() => go()}><Play size={18} strokeWidth={1.6} aria-hidden="true" />Start</button>
      </div>
      {recent.length > 0 && <div className="rec"><span>Recent</span>{recent.map((t) => <button key={t} type="button" className="chip" onClick={() => setLabel(t)}>{t}</button>)}</div>}
    </section>
      {match && <OfficeSheet title="Is this your job?" onClose={() => setMatch(null)} foot={<>
        <button type="button" className="btn o" disabled={busy} onClick={() => { setMatch(null); go(true) }}>No, new job</button>
        <button type="button" className="btn y" disabled={busy} onClick={async () => { const id = match.id; setMatch(null); if (await onStartCard(id)) setLabel('') }}><Play size={18} strokeWidth={1.6} aria-hidden="true" />Yes, start it</button>
      </>}>
        <p style={{ color: 'var(--muted)' }}>You already have this job open:</p>
        <div className="kv"><span><b style={{ display: 'block', color: 'var(--ink)' }}>{match.title}</b>{match.client}{match.by ? ` · from ${match.by}` : ''}</span></div>
        <p className="note">Starting the open job keeps all time on one card.</p>
      </OfficeSheet>}
  </>
  )
}


// "Ask for these minutes": the same work_add_manual_time save as "Add forgotten time" (goes for approval, as today).
// Design "Ask for these minutes": the gap is fixed, one box for what she was doing. Client / job come from the stopped timer;
// she picks a client only when the timer had none. Same save as forgotten time (work_add_manual_time), her head approves.
function AskTimeSheet({ a, own, projects, busy, onClose, onSend, today }) {
  const from = hhmm(a.from); const to = hhmm(Math.min(1439, Math.max(a.from + 1, a.to)))
  const [project, setProject] = useState(a.project || '')
  const [why, setWhy] = useState('')
  const [err, setErr] = useState('')
  const send = () => {
    if (!project) return setErr('Pick a client.')
    if (why.trim().length < 10) return setErr('Write at least 10 letters.')
    setErr('')
    onSend({ p_project: project, p_label: (a.label || why).trim().slice(0, 80), p_start: `${today}T${from}:00+05:30`, p_end: `${today}T${to}:00+05:30`, p_note: why.trim() })
  }
  return (
    <OfficeSheet title="Ask for these minutes" onClose={onClose} foot={<>
      <button type="button" className="btn o" onClick={onClose}>Cancel</button>
      <button type="button" className="btn y" disabled={busy} onClick={send}><Send size={18} strokeWidth={1.6} aria-hidden="true" />Send</button>
    </>}>
      <div className="kv"><span>{fmtDue12(a.from)} to {fmtDue12(Math.min(1439, Math.max(a.from + 1, a.to)))} · {a.label || 'Work'}</span><b className="num">{fmtDur(Math.max(60, (Math.min(1439, Math.max(a.from + 1, a.to)) - a.from) * 60))}</b></div>
      {!a.project && <select className="fld" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Client" style={{ marginTop: 12 }}>
        <option value="">Pick a client</option>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>}
      <div className="lbl">What were you doing?</div>
      <textarea className="fld" rows={3} autoFocus maxLength={200} value={why} onChange={(e) => setWhy(e.target.value)} aria-label="What were you doing" placeholder="Client call about the hoarding size" />
      {err && <div className="err" role="alert">{err}</div>}
      <p className="note">{own ? 'It goes to Approvals.' : 'Your head approves it.'} Until then these minutes are not counted.</p>
    </OfficeSheet>
  )
}

function LaterFold({ later, open, onToggle, runId, busy, today, onTick, onOpen, onPlay, onPause }) {
  if (!later.length) return null
  return (
    <section className="grp">
      <button type="button" className="more donet" onClick={onToggle}>{later.length} for later days · {open ? 'Hide' : 'Show'}</button>
      {open && <JobList xs={later} all runId={runId} busy={busy} today={today} onTick={onTick} onOpen={onOpen} onPlay={onPlay} onPause={onPause} bare />}
    </section>
  )
}

// Jobs she gave other people (read only, same data as the old "Asked by me" tab; no remind button: there is no save for it yet).
function AskedBy({ rows, nameOf, today, busy, onAskAgain, onRemind, canRemind, thanked = {}, onThank, onOpen }) {
  if (!rows.length) return null
  return (
    <section className="grp">
      <div className="gh"><h2>Asked by me</h2><span className="c num">{rows.length}</span></div>
      <div className="lst">
        {rows.map((r, k) => {
          const [cls, lbl] = r.declined ? ['t-red', 'Declined'] : r.status === 'finished' ? ['t-green', 'Finished'] : r.status === 'in_process' ? ['t-green', 'In process'] : r.status === 'postponed' ? ['t-amber', 'Postponed'] : ['t-grey', 'Not started']
          const dt = r.status !== 'finished' ? dueText({ ...r, status: r.status }, today) : ''
          return (
            <div key={r.id} className="row" style={{ '--i': k, paddingLeft: 14, cursor: 'pointer' }} role="button" tabIndex={0}
              onClick={(e) => { if (!e.target.closest('button')) onOpen(r) }} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(r) }}>
              <div className="tx"><b>{r.title}</b>
                <span><Face id={r.assignee_id} name={nameOf(r.assignee_id)} size={20} />{nameOf(r.assignee_id).split(' ')[0]}{dt ? ` · due ${dt}` : ''}{r.declined && r.reject_reason && <em style={{ fontStyle: 'normal', color: 'var(--rose-t)' }}> · {r.reject_reason}</em>}</span></div>
              <span className={`tag ${cls}`}>{lbl}</span>
              {r.declined ? <button type="button" className="ib pl" aria-label="Ask someone else" onClick={onAskAgain}><Undo2 size={18} strokeWidth={1.6} /></button>
                : r.status === 'finished' ? (thanked[r.id]
                  ? <span className="tag t-grey" title={`You sent ${thanked[r.id].line}`}>{thanked[r.id].emoji} Thanked</span>
                  : <button type="button" className="ib pl" aria-label={`Say thanks to ${nameOf(r.assignee_id).split(' ')[0]}`} title="Say thanks" onClick={() => onThank(r)}><Heart size={18} strokeWidth={1.6} /></button>)
                : (r.status === 'assigned' || r.status === 'in_process') && canRemind(r.assignee_id) && <button type="button" className="ib pl" disabled={busy} aria-label={`Remind ${nameOf(r.assignee_id).split(' ')[0]}`} onClick={() => onRemind(r)}><Bell size={18} strokeWidth={1.6} /></button>}
            </div>
          )
        })}
      </div>
    </section>
  )
}

// Board: Assigned / In process / Finished / Late / Postponed (old board names, owner 14 Dec 2026). Drag a card to Doing = start, to Done = mark done; buttons do the same without dragging.
function Board({ nowMin, items, postponed = [], doneToday, runId, busy, today, flt, setFlt, onTick, onOpen, onPlay, onPause }) {
  const [over, setOver] = useState('')
  const [more, setMore] = useState(false)
  const drag = useRef(null)
  const cname = (i) => i.client || 'No client'
  const clients = [...new Set([...items, ...postponed, ...doneToday].map(cname))].sort()
  const keep = (i) => !flt || cname(i) === flt
  // owner 16 Dec 2026: no Late column; an open job past its due day or due time stays in its column and pulses red
  const overdue = (i) => !!i.due && (i.due < today || (i.due === today && !!i.dueTime && nowMin > Number(i.dueTime.slice(0, 2)) * 60 + Number(i.dueTime.slice(3, 5))))
  const colOf = (i) => (i.status === 'postponed' ? 'later' : i.status === 'finished' ? 'done' : (runId === i.id || i.status === 'in_process') ? 'doing' : 'todo')
  const all = [...items, ...postponed, ...doneToday].filter(keep)
  const COLS = [['todo', 'Assigned', 'var(--blue)'], ['doing', 'In process', 'var(--green)'], ['done', 'Finished', 'var(--subtle)'], ['later', 'Postponed', 'var(--amber)']]   // owner 14 Dec 2026: same names + Postponed column as the old board
  const drop = (col) => {
    const i = all.find((x) => x.id === drag.current); drag.current = null; setOver('')
    if (!i || busy) return
    // moving to / from Postponed needs a day (and a reason for a given job): the job popup asks for it
    if (col === 'later' || i.status === 'postponed') { if (colOf(i) !== col) onOpen(i); return }
    if (col === 'doing' && i.status !== 'finished') { if (runId !== i.id) onPlay(i) }
    else if (col === 'todo' && runId === i.id) onPause()   // back to To do = pause
    else if (colOf(i) === col) return
    else if (col === 'done' || i.status === 'finished') onTick(i)
  }
  const card = (i, n) => {
    const run = runId === i.id; const dt = dueText(i, today, true)
    return (
      <div key={i.id} className={`kc2${run ? ' run' : ''}${i.urgent && i.status !== 'finished' ? ' urg' : ''}${!i.urgent && i.status !== 'finished' && i.status !== 'postponed' && overdue(i) ? ' late' : ''}`} style={{ '--i': n }} draggable={!busy} onDragStart={(e) => { drag.current = i.id; e.dataTransfer.setData('text/plain', i.id) }}
        role="button" tabIndex={0} onClick={(e) => { if (!e.target.closest('button')) onOpen(i) }} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(i) }}>
        <div className="k1"><span className="cl2" style={{ color: 'var(--muted)' }}>{cname(i)}</span>
          {run && <span className="tag t-green"><span className="ld" />Running</span>}
          {i.urgent && <span className="tag t-red">Urgent</span>}
          {dt && <span className={`tag ${i.status === 'postponed' ? 't-amber' : overdue(i) ? 't-red' : i.due === today ? 't-amber' : 't-grey'}`}><Clock size={12} strokeWidth={1.6} aria-hidden="true" />{dt}</span>}</div>
        <b>{i.title}</b>
        <div className="k2"><span className="who">{i.by ? <><span className="av3">{i.by[0]}</span>from {i.by}</> : 'My own'}</span>
          {i.cm > 0 && <span className="cmn" aria-label={`${i.cm} comment${i.cm > 1 ? 's' : ''}`}><MessageSquare size={14} strokeWidth={1.6} aria-hidden="true" /><span>{i.cm}</span></span>}<span className="sp" />
          {i.status !== 'postponed' && <>
          <button type="button" className="ib" disabled={busy} aria-label={run ? 'Pause' : 'Start'} onClick={() => (run ? onPause() : onPlay(i))}>{run ? <Pause size={18} strokeWidth={1.6} /> : <Play size={18} strokeWidth={1.6} />}</button>
          <button type="button" className="ib" disabled={busy} aria-label="Done" onClick={() => onTick(i)}><Check size={18} strokeWidth={1.6} /></button></>}</div>
      </div>
    )
  }
  return (
    <>
      <div className="fc" role="group" aria-label="Client">
        <button type="button" className={`chip${flt ? '' : ' on'}`} aria-pressed={!flt} onClick={() => setFlt('')}>All clients</button>
        {clients.map((c) => <button key={c} type="button" className={`chip${flt === c ? ' on' : ''}`} aria-pressed={flt === c} title={c} onClick={() => setFlt(flt === c ? '' : c)}><span className="ct">{c}</span></button>)}
      </div>
      <div className="bd4">
        {COLS.map(([k, label, col]) => {
          const xs = all.filter((i) => colOf(i) === k)
          const cut = k === 'todo' && xs.length > 8 && !more
          const ys = cut ? xs.filter((x, n) => n < 6 || x.id === runId) : xs
          return (
            <section key={k} className={`bc2${over === k ? ' over' : ''}`} style={{ '--col': col }}
              onDragOver={(e) => { e.preventDefault(); setOver(k) }} onDragLeave={() => setOver('')} onDrop={(e) => { e.preventDefault(); drop(k) }}>
              <h3><i />{label}<span>{xs.length}</span></h3>
              {k === 'done'
                ? xs.map((i, n) => (
                    <div key={i.id} className="dr" style={{ '--i': n }}>
                      <span className="ok"><Check size={14} strokeWidth={2.4} aria-hidden="true" /></span>
                      <div role="button" tabIndex={0} onClick={() => onOpen(i)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(i) }}><b>{i.title}</b><span>{cname(i)}{i.seconds >= 60 ? ` · ${fmtDur(i.seconds)}` : ''}</span></div>
                      <button type="button" className="ib" disabled={busy} aria-label="Reopen" title="Reopen" onClick={() => onTick(i)}><Undo2 size={18} strokeWidth={1.6} /></button>
                    </div>))
                : ys.map(card)}
              {cut && <button type="button" className="more" onClick={() => setMore(true)}>Show {xs.length - ys.length} more</button>}
              {xs.length === 0 && <p className="emp">{k === 'later' ? 'Nothing postponed.' : 'Nothing here yet.'}</p>}
            </section>
          )
        })}
      </div>
    </>
  )
}

// Design reopenAsk: due date rule (the server keeps the old due date), the 2-day limit, and that the giver sees it.
function ReopenSheet({ own, item, busy, today, onClose, onReopen }) {
  const tooOld = !own && item.finishedAt && Date.now() - new Date(item.finishedAt).getTime() > 48 * 3600 * 1000
  const when = item.finishedDay === today ? 'finished today' : `finished ${lowDay(fmtDay(item.finishedDay, today))}`
  const finT = item.finishedAt ? new Date(item.finishedAt).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : ''
  const late = item.due && (item.finishedDay > item.due || (item.finishedDay === item.due && item.dueTime && finT > item.dueTime.slice(0, 5)))
  return (
    <OfficeSheet title="Reopen this job?" onClose={onClose} foot={<>
      <button type="button" className="btn o" onClick={onClose}>Cancel</button>
      {!tooOld && <button type="button" className="btn y" disabled={busy} onClick={onReopen}><Undo2 size={18} strokeWidth={1.6} aria-hidden="true" />Reopen</button>}</>}>
      <p><b>{item.title}</b><br /><span style={{ color: 'var(--muted)' }}>{item.client || 'No client'} · {when}</span></p>
      {!item.repeat && item.due && (late
        ? <div className="rule"><span><AlertTriangle size={16} strokeWidth={1.6} /></span><div><b>It stays late.</b> It was finished after its due time, so it keeps its old due date.</div></div>
        : <div className="rule"><span><Check size={16} strokeWidth={1.6} /></span><div><b>It stays on time for now.</b> It keeps its due date. If that date has passed, it shows as late until you finish it again.</div></div>)}
      {!own && <div className="rule"><span><Clock size={16} strokeWidth={1.6} /></span><div>{tooOld ? 'It is more than 2 days since you finished it. Ask your head to reopen it.' : 'You can reopen a job for 2 days after you finish it. After that, ask your head.'}</div></div>}
      {item.by && <p className="note">{item.by.split(' ')[0]} sees that it is open again.</p>}
    </OfficeSheet>
  )
}

// Design doneAsk: one line for the person who gave the job; it is saved as the finish note, which the Day report lists.
function DoneSheet({ own, item, busy, onClose, onSave }) {
  const [v, setV] = useState('')
  const [err, setErr] = useState('')
  const [shot, setShot] = useState(null)
  const save = () => {
    const lineOk = item.auto || item.repeat ? !v.trim() || v.trim().length >= 5 : v.trim().length >= 5   // app-made jobs: the line is optional
    if (!lineOk) return setErr('Write one line, 5 letters or more.')
    if (item.proof && !shot) return setErr(`${item.by ? item.by.split(' ')[0] : 'The person who gave this'} asked for a screenshot. Add one to finish.`)
    setErr(''); onSave(v.trim() || null, shot)
  }
  return (
    <OfficeSheet title="What did you do?" onClose={onClose} foot={<>
      <button type="button" className="btn o" onClick={onClose}>Cancel</button>
      <button type="button" className="btn y" disabled={busy} onClick={save}><Check size={18} strokeWidth={1.6} aria-hidden="true" />Finish</button></>}>
      <p style={{ color: 'var(--muted)' }}>{item.title} · {item.client || 'No client'}</p>
      <input className="fld" autoFocus maxLength={120} value={v} onChange={(e) => setV(e.target.value)} aria-label="What you did"
        placeholder="One line. Like: 3 sizes sent on WhatsApp" style={{ marginTop: 12 }} onKeyDown={(e) => { if (e.key === 'Enter') save() }} />
      {err && <div className="err" role="alert">{err}</div>}
      <ShotPick file={shot} setFile={setShot} disabled={busy} needed={item.proof} />
      <p className="note">{item.by ? `${item.by.split(' ')[0]} sees this line${shot ? ' and the screenshot' : ''}. The line also goes in your day report.` : own ? 'It goes in your day report.' : `Your head can see this line${shot ? ' and the screenshot' : ''}. It also goes in your day report.`}</p>
    </OfficeSheet>
  )
}
