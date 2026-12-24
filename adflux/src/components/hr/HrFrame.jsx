// Top bar + page wrapper of every new HR page (design hr_simple.html hd()): photo (opens Me), title and
// one line under it (Hiring: "HR console" + greeting), an action slot, the bell. The shell hides its own bar on /h/.
// Bell = design msgs(): HR messages of the last 14 days (hr_offers + hr_change_requests), plus the notices the
// app-wide NotificationPanel gives this person (unread office messages, work tasks). Read-only.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import UserAvatar from '../common/UserAvatar'
import HrSheet from './HrSheet'
import { istGreeting } from '../../utils/hrRules'
import { istTodayISO } from '../../utils/istDate'
import { loadAdminNotices } from '../../utils/adminNotices'
import '../../styles/hr-new.css'

const ago = (ts) => {
  const h = Math.floor((Date.now() - Date.parse(ts)) / 3600000)
  return h < 1 ? 'just now' : h < 24 ? `${h} hour${h === 1 ? '' : 's'} ago` : `${Math.floor(h / 24)} day${h < 48 ? '' : 's'} ago`
}
const short = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })

// Same store and key as NotificationPanel, so a notice tapped here is gone there too (and the other way).
const DISMISS_KEY = 'untitled_notif_dismissed_v1'
const readSet = (k) => { try { return new Set(JSON.parse(localStorage.getItem(k) || '[]')) } catch { return new Set() } }
const writeSet = (k, s) => { try { localStorage.setItem(k, JSON.stringify([...s].slice(-300))) } catch { /* storage blocked */ } }

// HR messages. Each key is stable for one event (a re-save of a sent-back draft keeps its key), so read state never resets.
async function loadHrMessages() {
  const since = new Date(Date.now() - 14 * 86400000).toISOString()
  const [or, cr] = await Promise.all([
    // every message-worthy offer change also moves updated_at (trigger hr_offers_updated_at)
    supabase.from('hr_offers').select('id, candidate_name, status, approved_at, accepted_terms_at, approval_note, updated_at').gte('updated_at', since).limit(200),
    supabase.from('hr_change_requests').select('id, user_id, status, decided_at').in('status', ['approved', 'rejected']).gte('decided_at', since).limit(200),
  ])
  if (or.error || cr.error) return []
  const ids = [...new Set(cr.data.map(r => r.user_id))]
  const ur = ids.length ? await supabase.from('users').select('id, name').in('id', ids) : { data: [] }
  const name = Object.fromEntries((ur.data || []).map(u => [u.id, u.name]))
  const m = []
  for (const o of or.data) {
    if (o.accepted_terms_at >= since) m.push({ k: 'a:' + o.id, t: `${o.candidate_name} accepted and signed the offer`, at: o.accepted_terms_at, to: '/h/hiring' })
    if (o.approved_at >= since) m.push({ k: `p:${o.id}:${o.approved_at}`, t: `Owner approved ${o.candidate_name}'s offer`, at: o.approved_at, to: '/h/hiring' })
    if (o.status === 'draft' && o.approval_note) m.push({ k: `r:${o.id}:${o.approval_note}`, t: `Owner sent back ${o.candidate_name}'s offer`, at: o.updated_at, to: '/h/hiring' })
  }
  for (const r of cr.data) m.push({ k: 'c:' + r.id, t: `Owner ${r.status} the change for ${name[r.user_id] || 'a team member'}`, at: r.decided_at, to: '/h/people' })
  return m.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

// Copy of NotificationPanel.fetchAll's admin_messages + work-task reads (keep identical). Items carry
// NotificationPanel's kind:id so dismissal is shared.
async function loadNotices(uid) {
  const list = []
  const { data: msgs } = await supabase.from('admin_messages').select('id, title, body, created_at')
    .eq('recipient_id', uid).is('read_at', null).order('created_at', { ascending: false }).limit(15)
  ;(msgs || []).forEach(r => list.push({ kind: 'message', id: r.id, title: r.title, sub: r.body || 'Message from the office', to: '/messages', ts: r.created_at }))
  try {
    const { data: wp } = await supabase.from('work_task_parts')
      .select('id, label, due_date, status, created_at, returned_at, task:work_tasks(title, due_date)')
      .eq('assignee_id', uid).neq('status', 'finished').neq('status', 'postponed')
      .order('created_at', { ascending: false }).limit(40)
    const t3 = Date.now() - 3 * 86400000
    const istToday = istTodayISO()
    const lateFloorIso = new Date(new Date(`${istToday}T00:00:00Z`).getTime() - 14 * 86400000).toISOString().slice(0, 10)
    ;(wp || []).forEach(r => {
      const due = r.due_date || r.task?.due_date || null
      const nm = r.task?.title || 'Task'
      const back = r.returned_at && new Date(r.returned_at).getTime() >= t3
      if (due && due < istToday && due >= lateFloorIso) {
        list.push({ kind: 'workLate', id: r.id, title: `Overdue: ${nm}`, sub: `${r.label ? r.label + ' · ' : ''}was due ${short(due)}`, to: '/my-work', ts: due })
      } else if (r.status === 'assigned' && Math.max(new Date(r.created_at).getTime(), r.returned_at ? new Date(r.returned_at).getTime() : 0) >= t3) {
        list.push({ kind: 'workNew', id: back ? `${r.id}:back` : r.id, title: back ? `Back on your list: ${nm}` : `New task: ${nm}`,
          sub: `${r.label ? r.label + ' · ' : ''}${due ? 'due ' + short(due) : 'no due date'}`, to: '/my-work', ts: r.created_at })
      }
    })
    const { data: dec } = await supabase.from('work_task_parts')
      .select('id, reject_reason, rejected_at, assignee_id, task:work_tasks!inner(title, created_by)')
      .eq('reject_kind', 'declined').eq('status', 'assigned').eq('task.created_by', uid)
      .gte('rejected_at', new Date(Date.now() - 7 * 86400000).toISOString())
      .order('rejected_at', { ascending: false }).limit(10)
    if ((dec || []).length) {
      const ids = [...new Set(dec.map(d => d.assignee_id))]
      const { data: us } = await supabase.from('users').select('id,name').in('id', ids)
      const nm = Object.fromEntries((us || []).map(u => [u.id, (u.name || 'Someone').split(' ')[0]]))
      dec.forEach(d => list.push({ kind: 'workDeclined', id: `dec:${d.id}:${d.rejected_at}`, title: `${nm[d.assignee_id] || 'Someone'} declined: ${d.task?.title || 'task'}`,
        sub: d.reject_reason || 'No reason written', to: '/my-work?tab=asked', ts: d.rejected_at }))
    }
  } catch (e) {
    console.warn('[HrFrame] work tasks failed:', e?.message)
  }
  return list
}

// eye / meTo: the admin Today page reuses this frame (Phase 957); HR pages keep the defaults.
export default function HrFrame({ title, sub, home, action, children, eye = 'HR console', meTo = '/h/me' }) {
  const navigate = useNavigate()
  const profile = useAuthStore(s => s.profile)
  const uid = profile?.id
  const admin = eye === 'Admin' // the owner's new pages: more notices, own addresses, Clear all
  const first = (profile?.name || '').split(' ')[0]
  const [msgs, setMsgs] = useState([])
  const [notices, setNotices] = useState([])
  const [seen, setSeen] = useState(new Set())
  const [dismissed, setDismissed] = useState(() => readSet(DISMISS_KEY))
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!uid) return
    let alive = true
    setSeen(readSet(`hrMsgSeen:${uid}`))
    const read = () => {
      loadHrMessages().then(m => { if (alive) setMsgs(admin ? m.map(x => ({ ...x, to: x.to === '/h/people' ? '/a/people/team' : '/a/people/hiring' })) : m) })
      Promise.all([loadNotices(uid), admin ? loadAdminNotices(uid).catch(e => { console.warn('[admin bell]', e?.message); return [] }) : []]).then(([a, b]) => { if (alive) setNotices([...a, ...b]) })
    }
    read()
    const t = admin ? setInterval(() => { if (!document.hidden) read() }, 60000) : null // same minute as the old bell
    return () => { alive = false; clearInterval(t) }
  }, [uid, admin])
  const live = notices.filter(n => !dismissed.has(`${n.kind}:${n.id}`))
  const unread = msgs.filter(m => !seen.has(m.k)).length + live.length
  const openMsgs = () => {
    if (uid) { const s = new Set([...seen, ...msgs.map(m => m.k)]); writeSet(`hrMsgSeen:${uid}`, s); setSeen(s) }
    setOpen(true)
  }
  const pickNotice = (n) => {
    const s = readSet(DISMISS_KEY); s.add(`${n.kind}:${n.id}`); writeSet(DISMISS_KEY, s); setDismissed(s)
    setOpen(false); navigate(n.to)
  }
  const clearAll = () => {
    const s = readSet(DISMISS_KEY); live.forEach(n => s.add(`${n.kind}:${n.id}`)); writeSet(DISMISS_KEY, s); setDismissed(s)
  }
  const row = (key, text, line, onClick, i) => (
    <button key={key} type="button" className="row" style={{ width: '100%', textAlign: 'left', '--i': i }} onClick={onClick}>
      <span className="av2"><Bell size={16} strokeWidth={1.6} /></span>
      <div className="tx"><b>{text}</b><span className="s2">{line}</span></div>
    </button>
  )
  return (
    <div className="hrn">
      <header className="hd hbar">
        <button type="button" className="hav" onClick={() => navigate(meTo)} aria-label="Open Me">
          <UserAvatar name={profile?.name} url={profile?.profile_image_url} userId={profile?.id} size={44} />
        </button>
        <div className="who2">
          {home
            ? <><span className="eye">{eye}</span><b>{istGreeting()}, {first}</b></>
            : <><b>{title}</b>{sub && <span>{sub}</span>}</>}
        </div>
        {action && <div className="hbtns">{action}</div>}
        <button type="button" className="icbtn" aria-label={unread ? `Messages, ${unread} new` : 'Messages'} onClick={openMsgs}>
          <Bell size={18} strokeWidth={1.6} />{unread > 0 && <span className="bdg num">{unread}</span>}
        </button>
      </header>
      {children}
      <HrSheet open={open} onClose={() => setOpen(false)} title="Messages"
        footer={<>{admin && live.length > 0 && <button type="button" className="btn o" onClick={clearAll}>Clear all</button>}<button type="button" className="btn o" onClick={() => setOpen(false)}>Close</button></>}>
        {msgs.length || live.length ? <div className="lst">
          {live.map((n, i) => row(`${n.kind}:${n.id}`, n.title, n.sub, () => pickNotice(n), i))}
          {msgs.map((m, i) => row(m.k, m.t, ago(m.at), () => { setOpen(false); navigate(m.to) }, live.length + i))}
        </div> : <p className="emp">No messages.</p>}
      </HrSheet>
    </div>
  )
}
