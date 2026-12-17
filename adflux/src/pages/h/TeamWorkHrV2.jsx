// HR Team Work (Phase 917): everyone's hours and open tasks in the HR look, VIEW ONLY.
// Same reads as /team-work (TeamWorkV2): work_members, running timers, work_hours_report (HR allowed, Phase 672),
// open work_task_parts. Late = dueState(...).cls === 'bad', the same rule the old board uses. No writes here:
// heads change tasks in Team Work, forgotten time is approved on the HR Approvals page.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Users, Clock, AlertTriangle, CheckSquare, RotateCw, ListChecks } from 'lucide-react'
import UserAvatar from '../../components/common/UserAvatar'
import { supabase } from '../../lib/supabase'
import HrFrame from '../../components/hr/HrFrame'
import HrSheet from '../../components/hr/HrSheet'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { useAuthStore } from '../../store/authStore'
import { istTodayISO } from '../../utils/istDate'
import { fmtDur, dueState, STATUS_LABEL } from '../../utils/workUtils'

async function loadAll(today) {
  const q = await Promise.all([
    supabase.from('work_members').select('user_id'),
    supabase.from('users').select('id, name, designation, role, is_active, profile_image_url').order('name'),
    supabase.from('work_projects').select('id, name'),
    supabase.from('work_time_entries').select('user_id, project_id, task_label, started_at').is('ended_at', null),
    supabase.rpc('work_hours_report', { p_from: today, p_to: today }),
    supabase.from('work_task_parts').select('id, assignee_id, label, due_date, due_time, status, task:work_tasks(title, project_id, due_date)').neq('status', 'finished').limit(1000),
    supabase.from('work_time_entries').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
  ])
  const e = q.slice(0, 6).find(r => r.error)
  if (e) throw e.error
  const users = Object.fromEntries(q[1].data.map(u => [u.id, u]))
  const proj = Object.fromEntries(q[2].data.map(p => [p.id, p.name]))
  const secs = Object.fromEntries((q[4].data?.by_person || []).map(p => [p.user_id, Number(p.seconds) || 0]))
  const run = Object.fromEntries(q[3].data.map(r => [r.user_id, r]))
  const tasks = q[5].data.map(p => {
    const due = p.due_date || p.task?.due_date || null, st = dueState(due, p.status)
    return { id: p.id, uid: p.assignee_id, title: p.task?.title || 'Task', label: p.label, client: proj[p.task?.project_id] || '', due, status: p.status, late: st.cls === 'bad', dueText: st.label }
  })
  const people = [...new Set(q[0].data.map(m => m.user_id))].map(id => users[id]).filter(u => u && u.is_active)
    .map(u => {
      const mine = tasks.filter(t => t.uid === u.id)
      return { ...u, secs: secs[u.id] || 0, run: run[u.id] || null, open: mine.filter(t => t.status !== 'postponed'), late: mine.filter(t => t.late) }
    })
  return { people, proj, tasks: tasks.filter(t => users[t.uid]?.is_active), names: Object.fromEntries(q[1].data.map(u => [u.id, u.name])), pendingTime: q[6].count || 0 }
}

export default function TeamWorkHrV2() {
  const navigate = useNavigate()
  const uid = useAuthStore(s => s.profile?.id)
  const today = istTodayISO()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [tab, setTab] = useState('ppl')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(null)
  const [now, setNow] = useState(Date.now())
  const load = useCallback(() => { setError(null); loadAll(today).then(setData, setError) }, [today])
  useEffect(() => { load() }, [load])
  useAutoRefresh(load, { userId: uid, pollSeconds: 60 })
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(i) }, [])

  const match = (s) => !q.trim() || (s || '').toLowerCase().includes(q.trim().toLowerCase())
  const sorted = useMemo(() => data ? [...data.people].sort((a, b) => (!!b.run - !!a.run) || b.late.length - a.late.length || b.secs - a.secs) : [], [data])
  const sub = 'Everyone\'s hours and tasks · view only'
  if (error) return <HrFrame title="Team Work" sub={sub}><p className="err" role="alert">Could not load. {error.message}</p><button type="button" className="btn o" onClick={load}><RotateCw size={16} strokeWidth={1.6} />Retry</button></HrFrame>
  if (!data) return <HrFrame title="Team Work" sub={sub}><div className="skel" style={{ height: 140, marginBottom: 16 }} /><div className="skel" style={{ height: 320 }} /></HrFrame>

  const working = sorted.filter(p => p.run), notIn = sorted.filter(p => !p.run && !p.secs)
  const late = data.tasks.filter(t => t.late).sort((a, b) => (a.due || '').localeCompare(b.due || ''))
  const total = sorted.reduce((s, p) => s + p.secs, 0)
  const runText = (p) => `${[data.proj[p.run.project_id], p.run.task_label].filter(Boolean).join(' · ') || 'Working'} · for ${fmtDur((now - Date.parse(p.run.started_at)) / 1000)}`
  const person = open && sorted.find(p => p.id === open)
  const taskRow = (t, i, who) => (
    <div key={t.id} className="row td" style={{ '--i': i }}>
      {who && <UserAvatar className="av2" name={data.names[t.uid]} url={sorted.find(p => p.id === t.uid)?.profile_image_url} userId={t.uid} />}
      <div className="tx"><b style={{ whiteSpace: 'normal' }}>{t.title}{t.label ? <small>{t.label}</small> : null}</b>
        <span className="s2">{[who && data.names[t.uid], t.client || 'No client', STATUS_LABEL[t.status] || t.status].filter(Boolean).join(' · ')}</span>
        <span className="s2" style={t.late ? { color: 'var(--rose-t)', fontWeight: 600 } : undefined}>{t.late ? `${t.dueText} · due ${new Date(t.due + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}` : t.status === 'postponed' ? 'Waiting · postponed' : t.due ? `Due ${t.dueText}` : 'No due date'}</span>
      </div>
    </div>
  )

  return (
    <HrFrame title="Team Work" sub={sub}>
      <section className="hero solo">
        <span className="eb"><span className="ld" />Working now</span>
        <b className="hn num">{working.length} <small>of {sorted.length}</small></b>
        <span className="hc">{working.length ? working.map(p => p.name.split(' ')[0]).join(', ') : 'No timer running right now.'}</span>
      </section>

      <div className="st2">
        {[['Working now', working.length, 'green', Users], ['No time today', notIn.length, 'rose', Clock, notIn.map(p => p.name.split(' ')[0]).join(', ')],
          ['Hours today', fmtDur(total), 'blue', Clock, 'whole team'], ['Late tasks', late.length, 'amber', AlertTriangle],
          ['Forgotten time', data.pendingTime, 'violet', CheckSquare, data.pendingTime ? 'waiting · tap to open' : 'none waiting', () => navigate('/h/approvals')]].map(([l, v, c, I, s, go], i) => (
          <div key={l} className="sti" style={{ '--i': i, '--tc': `var(--${c})`, '--tt': `var(--${c}-t)`, cursor: go ? 'pointer' : undefined }}
            {...(go ? { role: 'button', tabIndex: 0, onClick: go, onKeyDown: e => e.key === 'Enter' && go() } : {})}>
            <span className="it"><I size={18} strokeWidth={1.6} /></span>
            <div><small>{l}</small><b className="num">{v}</b>{s && <small>{s}</small>}</div>
          </div>
        ))}
      </div>

      <div className="tbar">
        <div className="tabs">
          {[['ppl', 'People', sorted.length], ['late', 'Late tasks', late.length]].map(([k, l, n]) => (
            <button key={k} type="button" className={tab === k ? 'on' : ''} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}{n ? <span className="num">{n}</span> : null}</button>
          ))}
        </div>
        <input className="fld" style={{ maxWidth: 300, margin: 0 }} placeholder={tab === 'ppl' ? 'Search name or role' : 'Search task or name'} aria-label="Search" value={q} onChange={e => setQ(e.target.value)} />
      </div>

      {tab === 'ppl' && <div className="lst">
        {sorted.filter(p => match(p.name) || match(p.designation)).map((p, i) => (
          <div key={p.id} className="row td" style={{ '--i': i }}>
            <UserAvatar className="av2" name={p.name} url={p.profile_image_url} userId={p.id} />
            <div className="tx" role="button" tabIndex={0} onClick={() => setOpen(p.id)} onKeyDown={e => e.key === 'Enter' && setOpen(p.id)}>
              <b>{p.name}<small>{p.designation || p.role}</small></b>
              <span className="s2" style={p.run ? { color: 'var(--green-t)', fontWeight: 600 } : undefined}>{p.run ? runText(p) : p.secs ? 'Not working right now' : 'No time today'}</span>
              <span className="s2">{fmtDur(p.secs)} today · {p.open.length} open task{p.open.length === 1 ? '' : 's'}{p.late.length ? <> · <span style={{ color: 'var(--rose-t)', fontWeight: 600 }}>{p.late.length} late</span></> : null}</span>
            </div>
            <button type="button" className="btn o sm bw" onClick={() => setOpen(p.id)}><ListChecks size={16} strokeWidth={1.6} />See tasks</button>
          </div>
        ))}
        {!sorted.some(p => match(p.name) || match(p.designation)) && <p className="emp">{sorted.length ? 'No one matches.' : 'No one is on the work timer yet.'}</p>}
      </div>}

      {tab === 'late' && <div className="lst">
        {late.filter(t => match(t.title) || match(data.names[t.uid])).map((t, i) => taskRow(t, i, true))}
        {!late.some(t => match(t.title) || match(data.names[t.uid])) && <p className="emp">{late.length ? 'Nothing matches.' : 'No late tasks.'}</p>}
      </div>}

      <p className="note">View only. Team heads give and change tasks in Team Work. Forgotten time is approved on Approvals. Hours today count from 12 midnight, minus breaks.</p>

      {person && <HrSheet open onClose={() => setOpen(null)} title={`${person.name} · tasks`}>
        <p className="gd">{fmtDur(person.secs)} today{person.run ? ' · ' + runText(person) : ''}</p>
        {[...person.open, ...data.tasks.filter(t => t.uid === person.id && t.status === 'postponed')]
          .sort((a, b) => ((a.status === 'postponed') - (b.status === 'postponed')) || (b.late - a.late) || (a.due || '9').localeCompare(b.due || '9')) /* postponed last */.map((t, i) => taskRow(t, i, false))}
        {!person.open.length && <p className="emp">No open tasks.</p>}
        <p className="note">Open and postponed tasks. Finished tasks are not listed.</p>
      </HrSheet>}
    </HrFrame>
  )
}
