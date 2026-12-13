// src/components/office/OfficeHoursRange.jsx - "look back" part of the new office My hours page (owner 14 Dec 2026).
// Copy of the old My Work hours tab (pages/v2/MyWorkV2.jsx HoursTab): Today / Yesterday / Past 7 / Past 30 / Pick a date,
// total, the day by hour (single day), hours per client, and every timer block grouped by day. Approved time only, same
// read + same duration rule (away minutes skipped). Read only; forgotten time stays in its own popup.
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { fmtDur, dayStartISO, addDaysISO, clientColor } from '../../utils/workUtils'
import { fmtDay, fmtTime12 } from './officeDates'

const RANGES = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7', 'Past 7 days'], ['30', 'Past 30 days'], ['custom', 'Pick a date']]
const dayOf = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const minOf = (iso) => { const [h, m] = new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).split(':').map(Number); return h * 60 + m }
const S = 8 * 60, E = 21 * 60   // hour strip 8 AM to 9 PM, as on the old page

export default function OfficeHoursRange({ uid, today, projName, bump }) {
  const [range, setRange] = useState('today')
  const [custom, setCustom] = useState(today)
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [by, setBy] = useState('client')   // owner 14 Dec 2026: hours by client or by task
  const [rf, rt] = useMemo(() => {
    if (range === 'today') return [today, today]
    if (range === 'yesterday') return [addDaysISO(today, -1), addDaysISO(today, -1)]
    if (range === '7') return [addDaysISO(today, -6), today]
    if (range === '30') return [addDaysISO(today, -29), today]
    return [custom, custom]
  }, [range, custom, today])

  useEffect(() => {
    if (!uid || !rf) return undefined
    let live = true
    setRows(null); setErr('')
    supabase.from('work_time_entries').select('id,project_id,task_label,started_at,ended_at,break_seconds,status,auto_stopped')
      .eq('user_id', uid).gte('started_at', dayStartISO(rf)).lt('started_at', dayStartISO(addDaysISO(rt, 1))).order('started_at').limit(1500)
      .then(({ data, error }) => { if (!live) return; if (error) setErr('Could not load these dates.'); else setRows(data || []) })
    return () => { live = false }
  }, [uid, rf, rt, bump])

  const dur = (e) => Math.max(0, ((e.ended_at ? new Date(e.ended_at).getTime() : Date.now()) - new Date(e.started_at).getTime()) / 1000 - (e.break_seconds || 0))
  const approved = (rows || []).filter((e) => e.status === 'approved')
  const total = approved.reduce((n, e) => n + dur(e), 0)
  const byClient = Object.entries(approved.reduce((m, e) => { m[e.project_id || ''] = (m[e.project_id || ''] || 0) + dur(e); return m }, {})).sort((a, b) => b[1] - a[1])
  // By task: same job name for the same client adds up; the client shows under it.
  const byTask = Object.values(approved.reduce((m, e) => { const lbl = (e.task_label || 'Work').trim(); const k = `${lbl.toLowerCase()}|${e.project_id || ''}`; (m[k] ||= { k, lbl, pid: e.project_id || '', sec: 0 }).sec += dur(e); return m }, {})).sort((a, b) => b.sec - a.sec)
  const bars = by === 'task' ? byTask.map((t) => [t.k, t.sec, t.lbl, projName(t.pid) || 'No client', t.pid]) : byClient.map(([pid, sec]) => [pid || 'none', sec, projName(pid) || 'No client', '', pid])
  const byDay = Object.entries(approved.reduce((m, e) => { (m[dayOf(e.started_at)] ||= []).push(e); return m }, {})).sort((a, b) => b[0].localeCompare(a[0]))
  const span = rf === rt ? fmtDay(rf, today) : `${fmtDay(rf, today)} to ${fmtDay(rt, today)}`
  const nowMin = minOf(new Date().toISOString())

  return (
    <div className="box" style={{ marginBottom: 16 }}>
      <h3>Look back<span className="num">{rows === null ? '...' : fmtDur(total)}</span></h3>
      <div className="chips">
        {RANGES.map(([k, l]) => <button key={k} type="button" className={`chip${range === k ? ' on' : ''}`} aria-pressed={range === k} onClick={() => setRange(k)}>{l}</button>)}
      </div>
      {range === 'custom' && <input className="fld" type="date" value={custom} max={today} aria-label="Pick a date" style={{ marginTop: 8, maxWidth: 220 }} onChange={(e) => setCustom(e.target.value || today)} />}
      <p className="note">{span} · {fmtDur(total)} across {byClient.length} {byClient.length === 1 ? 'client' : 'clients'}</p>
      {err && <div className="err" role="alert">{err}</div>}
      {rows === null && !err && <div className="skel" style={{ height: 120 }} aria-busy="true" />}

      {rows !== null && <>
        {rf === rt && <>
          <div className="lbl">{rf === today ? 'Today' : 'The day'}, by hour</div>
          <div className="dsb">
            {approved.map((e, i) => {
              const a = Math.max(S, minOf(e.started_at)); const b = Math.min(E, e.ended_at ? (dayOf(e.ended_at) === rf ? minOf(e.ended_at) : 1440) : (rf === today ? nowMin : E))
              if (b <= a) return null
              const t = `${projName(e.project_id) || 'No client'} · ${e.task_label || 'Work'} · ${fmtTime12(e.started_at)}`
              return <i key={e.id} title={t} aria-label={t} style={{ '--i': i, left: `${(a - S) / (E - S) * 100}%`, width: `${(b - a) / (E - S) * 100}%`, background: clientColor(projName(e.project_id)) }} />
            })}
            {rf === today && nowMin >= S && nowMin <= E && <em style={{ left: `${(nowMin - S) / (E - S) * 100}%` }} />}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--muted)', marginTop: 6 }}><span>8 AM</span><span>12 PM</span><span>4 PM</span><span>9 PM</span></div>
        </>}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <div className="lbl">Hours per {by}</div>
          <div className="chips">{[['client', 'By client'], ['task', 'By task']].map(([k, l]) =>
            <button key={k} type="button" className={`chip${by === k ? ' on' : ''}`} aria-pressed={by === k} onClick={() => setBy(k)}>{l}</button>)}</div>
        </div>
        {bars.length === 0 && <p className="note">No time in these dates.</p>}
        {bars.map(([key, sec, name, sub, pid]) => (
          <div key={key} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.2fr) 2fr auto', gap: 10, alignItems: 'center', padding: '6px 0' }}>
            <span style={{ minWidth: 0 }}><span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={name}>{name}</span>
              {sub && <span className="note" style={{ display: 'block', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={sub}>{sub}</span>}</span>
            <span style={{ height: 8, borderRadius: 999, background: 'var(--card-2)', overflow: 'hidden' }}><i style={{ display: 'block', height: '100%', width: `${sec / bars[0][1] * 100}%`, background: clientColor(projName(pid)), borderRadius: 999 }} /></span>
            <b className="num">{fmtDur(sec)}</b>
          </div>
        ))}

        <div className="lbl">Days</div>
        {byDay.length === 0 && <p className="note">No time tracked in these dates. Start a timer on Today, or add time you forgot.</p>}
        {byDay.map(([d, list]) => (
          <div key={d}>
            <div className="row" style={{ paddingLeft: 0, background: 'none' }}><div className="tx"><b>{fmtDay(d, today)}</b></div><b className="num">{fmtDur(list.reduce((n, e) => n + dur(e), 0))}</b></div>
            {list.map((e) => (
              <div key={e.id} className="row" style={{ paddingLeft: 0 }}>
                <div className="tx"><b>{projName(e.project_id) || 'No client'}</b>
                  <span>{e.task_label || 'Work'} · {fmtTime12(e.started_at)} to {e.ended_at ? fmtTime12(e.ended_at) : 'now'}{e.auto_stopped ? ' · auto-stopped' : ''}</span></div>
                {!e.ended_at && <span className="tag t-blue">Running</span>}
                <span className="num">{fmtDur(dur(e))}</span>
              </div>
            ))}
          </div>
        ))}
      </>}
    </div>
  )
}
