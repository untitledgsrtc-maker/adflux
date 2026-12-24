// src/components/office/OfficeMonthCal.jsx - month calendar on the new office "My hours" page (owner 14 Dec 2026).
// Same reads as the old My Work Calendar tab (components/work/WorkCalendar.jsx, own jobs only): her job parts by due date,
// active holidays, Sundays. Read only; the picked day lists its jobs.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { fmtDue12 } from './officeDates'

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const pad = (n) => String(n).padStart(2, '0')
const ymd = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`

export default function OfficeMonthCal({ uid, today, projName }) {
  const [cur, setCur] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 }))
  const [sel, setSel] = useState(today)
  const [parts, setParts] = useState(null)
  const [holidays, setHolidays] = useState({})
  const [err, setErr] = useState('')

  const first = ymd(cur.y, cur.m, 1)
  const daysIn = new Date(Date.UTC(cur.y, cur.m + 1, 0)).getUTCDate()
  const last = ymd(cur.y, cur.m, daysIn)
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7   // Monday first

  const load = useCallback(async () => {
    if (!uid) return
    setErr('')
    const [p, h] = await Promise.all([
      supabase.from('work_task_parts').select('id,task_id,due_date,due_time,status,task:work_tasks(id,title,project_id)')
        .eq('assignee_id', uid).gte('due_date', first).lte('due_date', last).order('due_time', { nullsFirst: false }).limit(1500),
      supabase.from('holidays').select('holiday_date,name').eq('is_active', true).gte('holiday_date', first).lte('holiday_date', last),
    ])
    if (p.error || h.error) { setErr('Could not load the calendar.'); return }
    setParts(p.data || [])
    setHolidays(Object.fromEntries((h.data || []).map((r) => [r.holiday_date, r.name])))
  }, [uid, first, last])
  useEffect(() => { setParts(null); load() }, [load])

  const byDay = useMemo(() => { const m = {}; for (const p of parts || []) (m[p.due_date] ||= []).push(p); return m }, [parts])
  const late = (p) => p.status !== 'finished' && p.status !== 'postponed' && p.due_date < today   // postponed has its own new day, never late
  const sunday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 0
  const go = (n) => setCur((c) => { const t = c.m + n; return { y: c.y + Math.floor(t / 12), m: ((t % 12) + 12) % 12 } })
  const title = new Date(Date.UTC(cur.y, cur.m, 1)).toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'long', year: 'numeric' })
  const cells = [...Array(lead).fill(null), ...Array.from({ length: daysIn }, (_, i) => ymd(cur.y, cur.m, i + 1))]
  const list = byDay[sel] || []
  const tagOf = (p) => (late(p) ? ['t-red', 'Late'] : p.status === 'finished' ? ['t-green', 'Finished'] : p.status === 'postponed' ? ['t-grey', 'Postponed'] : p.status === 'in_process' ? ['t-blue', 'In process'] : ['t-grey', 'Assigned'])

  return (
    <div className="box mcal" style={{ marginBottom: 16 }}>
      <h3>Calendar
        <span className="mcal-nav">
          <button type="button" className="ib" aria-label="Previous month" onClick={() => go(-1)}><ChevronLeft size={18} strokeWidth={1.6} aria-hidden="true" /></button>
          <b>{title}</b>
          <button type="button" className="ib" aria-label="Next month" onClick={() => go(1)}><ChevronRight size={18} strokeWidth={1.6} aria-hidden="true" /></button>
        </span>
      </h3>
      <p className="note" style={{ marginTop: 0 }}><i className="mcal-k" style={{ background: 'var(--rose)' }} />Late <i className="mcal-k" style={{ background: 'var(--green)' }} />Done <i className="mcal-k" style={{ background: 'var(--amber)' }} />Holiday</p>
      {err && <div className="err" role="alert">{err} <button type="button" className="btn o sm" onClick={load}>Try again</button></div>}
      <div className="mcal-g" role="grid" aria-label={title} aria-busy={parts === null}>
        {DOW.map((d) => <span key={d} className="mcal-h" role="columnheader">{d}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={`b${i}`} />
          const ps = byDay[d] || []
          const hol = holidays[d]
          const dot = ps.some(late) ? 'var(--rose)' : ps.length && ps.every((p) => p.status === 'finished') ? 'var(--green)' : ps.length ? 'var(--muted)' : hol ? 'var(--amber)' : ''
          return (
            <button key={d} type="button" role="gridcell" className={`mcal-c${d === sel ? ' on' : ''}${d === today ? ' td' : ''}${hol || sunday(d) ? ' off' : ''}`}
              aria-label={`${d.slice(8)}${hol ? `, holiday ${hol}` : ''}, ${ps.length} jobs`} aria-pressed={d === sel} onClick={() => setSel(d)}>
              <span className="num">{Number(d.slice(8))}</span>
              {dot && <i style={{ background: dot }} aria-hidden="true" />}
            </button>
          )
        })}
      </div>
      <div className="lbl">{new Date(`${sel}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'short' })}</div>
      {holidays[sel] ? <p className="note">Holiday: {holidays[sel]}</p> : sunday(sel) ? <p className="note">Sunday, office off.</p> : null}
      {parts !== null && list.length === 0 && <p className="note">No jobs due this day.</p>}
      {list.map((p) => { const [c, l] = tagOf(p); return (
        <div key={p.id} className="row" style={{ paddingLeft: 0 }}>
          <div className="tx"><b>{p.task?.title || 'Job'}</b><span>{projName(p.task?.project_id) || 'No client'}{p.due_time ? ` · ${fmtDue12(Number(p.due_time.slice(0, 2)) * 60 + Number(p.due_time.slice(3, 5)))}` : ''}</span></div>
          <span className={`tag ${c}`}>{l}</span>
        </div>) })}
    </div>
  )
}
