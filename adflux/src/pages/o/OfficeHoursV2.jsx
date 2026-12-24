// src/pages/o/OfficeHoursV2.jsx - new office "My hours" page (design office_simple.html hours()), Safika trial (utils/officeTrial.js).
// Read-only sums of work_time_entries (same approved-only, away-minutes-skipped rule as the old hours tab) + Add forgotten time.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, AlertTriangle } from 'lucide-react'
import '../../styles/office-new.css'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../hooks/useAuth'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { istTodayISO, istDayOf as dayOf } from '../../utils/istDate'
import { isoDow } from '../../utils/workRepeat'
import { fmtDur, dayStartISO, addDaysISO, fmtTimeIST } from '../../utils/workUtils'
import { fmtDay, fmtTime12, istMin as minOf } from '../../components/office/officeDates'
import { pushToast } from '../../components/v2/Toast'
import UserAvatar from '../../components/common/UserAvatar'
import NotificationPanel from '../../components/v2/NotificationPanel'
import OfficeForgotSheet from '../../components/office/OfficeForgotSheet'
import OfficeMonthCal from '../../components/office/OfficeMonthCal'
import OfficeHoursRange from '../../components/office/OfficeHoursRange'
import OfficeUrgentAlert from '../../components/office/OfficeUrgentAlert'

const WEEK_TARGET = 48 * 3600   // 8 h x 6 working days (owner 13 Dec 2026: full points at 8 h a day)
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// embedded = the My hours chip of the new admin Team page (own title, bell and photo are left out)
export default function OfficeHoursV2({ embedded = false }) {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const uid = profile?.id
  const today = istTodayISO()
  const monday = addDaysISO(today, 1 - isoDow(today))
  const since = monday < addDaysISO(today, -6) ? monday : addDaysISO(today, -6)   // week bars + last 7 days of requests
  const [rows, setRows] = useState(null)
  const [projects, setProjects] = useState([])
  const [err, setErr] = useState('')
  const [forgot, setForgot] = useState(false)
  const [now, setNow] = useState(Date.now())

  const load = useCallback(async () => {
    if (!uid) return
    setErr('')
    const [en, pr] = await Promise.all([
      supabase.from('work_time_entries').select('id,project_id,task_label,started_at,ended_at,break_seconds,status,source,note')
        .eq('user_id', uid).gte('started_at', dayStartISO(since)).order('started_at').limit(1500),
      supabase.from('work_projects').select('id,name').eq('is_active', true).order('name'),
    ])
    if (en.error || pr.error) { setErr((en.error || pr.error).message || 'Could not load.'); return }
    setRows(en.data || []); setProjects(pr.data || []); setNow(Date.now())
  }, [uid, since])
  useEffect(() => { load() }, [load])
  useAutoRefresh(load, { userId: uid, pollSeconds: 60 })
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(i) }, [])

  const projName = useMemo(() => { const m = new Map(projects.map((p) => [p.id, p.name])); return (id) => m.get(id) || '' }, [projects])
  const all = rows || []
  const dur = (e) => Math.max(0, ((e.ended_at ? new Date(e.ended_at).getTime() : now) - new Date(e.started_at).getTime()) / 1000 - (e.break_seconds || 0))
  const approved = all.filter((e) => e.status === 'approved')
  const byDay = approved.reduce((m, e) => { const d = dayOf(e.started_at); m[d] = (m[d] || 0) + dur(e); return m }, {})
  const lastDay = Math.max(6, isoDow(today))   // Sunday only shows on a Sunday
  const week = DAYS.slice(0, lastDay).map((l, k) => { const d = addDaysISO(monday, k); return { l, d, s: d <= today ? (byDay[d] || 0) : null } })
  const weekSecs = week.reduce((n, w) => n + (w.s || 0), 0)
  const todaySecs = byDay[today] || 0
  const todayRows = approved.filter((e) => dayOf(e.started_at) === today)
  const lunchRan = todayRows.some((e) => minOf(e.started_at) < 14 * 60 && (e.ended_at ? (dayOf(e.ended_at) === today ? minOf(e.ended_at) : 1440) : minOf(new Date(now).toISOString())) > 13 * 60)
  const asks = all.filter((e) => e.source === 'added_later').reverse()
  const waiting = asks.filter((e) => e.status === 'pending').length

  if (!uid) return null
  return (
    <div className="ofn">
      {!embedded && <OfficeUrgentAlert />}
      <div className="mn enter">
      {!embedded && <div className="bar">
        <button type="button" className="av2" onClick={() => navigate('/o/me')} aria-label="Open my profile">
          <UserAvatar name={profile?.name} url={profile?.profile_image_url} userId={uid} size={44} />
        </button>
        <div className="who"><span className="eye">{profile?.designation || 'Office team'}</span><b>My hours</b></div>
        <NotificationPanel />
      </div>}
      <header className="hd">
        <div>{!embedded && <h1>My hours</h1>}<div className="d">This week</div></div>
        <div className="sp" />
        <button type="button" className="btn y" onClick={() => setForgot(true)}><Plus size={18} strokeWidth={1.6} aria-hidden="true" />Add forgotten time</button>
      </header>

      {err && <div className="ban" role="alert"><AlertTriangle size={18} strokeWidth={1.6} aria-hidden="true" /><span>{err}</span><span style={{ flex: 1 }} /><button type="button" className="btn o" onClick={load}>Try again</button></div>}
      {rows === null && !err && <div className="skel" style={{ height: 220 }} aria-busy="true" />}

      {rows !== null && <>
        <section className="hero solo">
          <span className="eb">Hours this week</span>
          <b className="hn num">{fmtDur(weekSecs)} <small>of 48h</small></b>
          <span className="hc">Today {fmtDur(todaySecs)} so far · {lunchRan ? 'lunch hour counted today (you were working)' : 'lunch 1-2 PM not counted'} · {waiting} waiting for {embedded ? '' : <>your head&apos;s </>}OK</span>
        </section>

        <div className="ds">
          <div className="dsh"><b>Your day</b><span>time on the timer · tap a block to see the job</span><span className="sp" /><span>10 AM to 7 PM</span></div>
          <div className="dsb">
            {todayRows.map((e, i) => {
              const a = Math.max(600, minOf(e.started_at)); const b = Math.min(1140, e.ended_at ? (dayOf(e.ended_at) === today ? minOf(e.ended_at) : 1440) : minOf(new Date(now).toISOString()))
              if (b <= a) return null
              const t = `${projName(e.project_id) || 'No client'} · ${e.task_label || 'Work'} · ${fmtTimeIST(e.started_at)}`
              return <i key={e.id} role="button" tabIndex={0} aria-label={t} title={t} onClick={() => pushToast(t)} onKeyDown={(k) => { if (k.key === 'Enter') pushToast(t) }} style={{ '--i': i, left: `${(a - 600) / 540 * 100}%`, width: `${(b - a) / 540 * 100}%`, background: 'var(--blue)', cursor: 'pointer' }} />
            })}
            {(() => { const n = minOf(new Date(now).toISOString()); return n >= 600 && n <= 1140 ? <em style={{ left: `${(n - 600) / 540 * 100}%` }} /> : null })()}
          </div>
          {todayRows.length === 0 && <p className="note">No timer time today yet.</p>}
        </div>

        <div className="box" style={{ marginBottom: 16 }}>
          <h3>Day by day<span className="num">{fmtDur(weekSecs)}</span></h3>
          <div style={{ display: 'flex', gap: 'clamp(6px,2vw,14px)', alignItems: 'flex-end', height: 170 }}>
            {week.map((w, i) => <div key={w.d} style={{ flex: 1, textAlign: 'center', minWidth: 0 }}>
              {/* design: 1px per 5.5 minutes; capped so a very long day stays inside the box */}
              <div style={{ height: Math.min(130, (w.s || 0) / 60 / 5.5), background: w.d === today ? 'var(--blue)' : 'var(--line-2)', borderRadius: '10px 10px 6px 6px', animation: 'ofn-rise .5s var(--ease) both', animationDelay: `${i * 60}ms` }} />
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>{w.l}</div><b className="num" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{w.s == null ? '-' : fmtDur(w.s)}</b>
            </div>)}
          </div>
        </div>

        <OfficeHoursRange uid={uid} today={today} projName={projName} bump={rows.map((r) => `${r.id}${r.ended_at || ''}${r.status}`).join()} />

        <OfficeMonthCal uid={uid} today={today} projName={projName} />

        <div className="box">
          <h3>My requests<span>last 7 days</span></h3>
          {asks.length === 0 && <p className="note">No forgotten time sent in the last 7 days.</p>}
          {asks.map((e) => <div key={e.id} className="row" style={{ paddingLeft: 0 }}>
            <div className="tx"><b>{e.task_label || 'Work'} · {projName(e.project_id) || 'No client'}</b>
              <span>{fmtDay(dayOf(e.started_at), today)} · {fmtTime12(e.started_at)} to {e.ended_at ? fmtTime12(e.ended_at) : '-'}{e.note ? ` · ${e.note}` : ''}</span></div>
            <span className={`tag ${e.status === 'approved' ? 't-green' : e.status === 'declined' ? 't-red' : 't-amber'}`}>{e.status === 'approved' ? 'Approved' : e.status === 'declined' ? 'Declined' : 'Waiting'}</span>
          </div>)}
          <p className="note">Time for any of the last 7 days shows here until {embedded ? 'it is decided' : 'your head decides'}, and after.</p>
        </div>
      </>}

      </div>

      {forgot && <OfficeForgotSheet own={embedded} projects={projects} onClose={() => setForgot(false)} onSent={() => { setForgot(false); load() }} />}
    </div>
  )
}
