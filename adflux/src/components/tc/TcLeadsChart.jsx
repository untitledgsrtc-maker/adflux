// Leads added per day, for the new telecaller My leads page (/tc/leads).
// Built to the brand guideline "Charts" chapter (line chart, how is it changing over time):
// answer first (total + change vs the previous period), 3 px yellow line with a soft fade,
// previous period as a thin grey line, faint gridlines, dots only on the latest and best day,
// tap a day for its exact number, "See the numbers" table, loading / empty / error states,
// draws in once (600 ms) and skips that for reduced motion.
// Data: leads_collected_by_day RPC (server count, RLS -> only her own leads).
import { useEffect, useState } from 'react'
import { TrendingUp, TrendingDown, ChevronDown } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { istTodayISO } from '../../utils/istDate'

const PERIODS = [7, 30, 90]
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10)
const dayLabel = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const niceMax = m => { for (const s of [4, 8, 12, 20, 40, 60, 80, 100, 120, 160, 200, 300, 400, 600, 800, 1000]) if (m <= s) return s; return Math.ceil(m / 400) * 400 }

// sales: design sales_minimal.html leadsChart() - tap shows that day's number (does not filter),
// pill under the chart, no y-axis numbers, no numbers table.
export default function TcLeadsChart({ day: dayProp, onDay: onDayProp, sales = false }) {
  const [pickDay, setPickDay] = useState('')
  const day = sales ? pickDay : dayProp
  const onDay = sales ? setPickDay : onDayProp
  const [period, setPeriod] = useState(30)
  const [data, setData] = useState(null)      // { cur: [{date,count}], prev: [count] }
  const [err, setErr] = useState('')
  const [open, setOpen] = useState(false)
  const [tries, setTries] = useState(0)

  useEffect(() => {
    let off = false
    setData(null); setErr('')
    const to = istTodayISO()
    const from = addDays(to, -(2 * period - 1))
    supabase.rpc('leads_collected_by_day', { p_from: from, p_to: to, p_segment: 'all', p_source: 'all' }).then(({ data: rows, error }) => {
      if (off) return
      if (error) { setErr(error.message); return }
      const by = new Map((rows || []).map(r => [String(r.ist_day).slice(0, 10), Number(r.cnt) || 0]))
      const all = Array.from({ length: 2 * period }, (_, i) => { const d = addDays(from, i); return { date: d, count: by.get(d) || 0 } })
      setData({ cur: all.slice(period), prev: all.slice(0, period).map(r => r.count) })
    })
    return () => { off = true }
  }, [period, tries])

  const head = (
    <h3>Leads added<span>last {period} days</span></h3>
  )
  const seg = (
    <div className="seg lc-seg" role="group" aria-label="Period">
      {PERIODS.map(p => <button key={p} type="button" className={period === p ? 'on' : ''} aria-pressed={period === p} onClick={() => { setPeriod(p); onDay?.('') }}>{p} days</button>)}
    </div>
  )

  if (err) return <div className="panel">{head}<div className="err" role="alert" style={{ marginTop: 0 }}>Could not load the chart: {err}<button type="button" onClick={() => setTries(t => t + 1)}>Try again</button></div></div>
  if (!data) return (
    <div className="panel" aria-busy="true">{head}{seg}
      <svg className="chart lc" viewBox="0 0 320 150" aria-label="Loading chart">
        <path d="M8,118 L60,96 L112,104 L164,70 L216,86 L268,58 L312,74 L312,130 L8,130 Z" className="lc-skel" />
      </svg>
    </div>
  )

  const { cur, prev } = data
  const total = cur.reduce((s, r) => s + r.count, 0)
  const prevTotal = prev.reduce((s, v) => s + v, 0)
  if (total === 0 && prevTotal === 0) return (
    <div className="panel">{head}{seg}<div className="done"><b>No leads added in the last {period} days</b><span>New leads you add or get assigned show here.</span></div></div>
  )

  const change = prevTotal >= (sales ? 5 : 1) ? Math.round((total - prevTotal) / prevTotal * 100) : null   // sales: small base shows a plain count, not a huge %
  const up = total >= prevTotal
  const best = cur.reduce((b, r, i) => (r.count > cur[b].count ? i : b), 0)
  const last = cur.length - 1
  const sel = day ? cur.findIndex(r => r.date === day) : -1
  const W = 320, H = 130, L = 30, R = 10, T = 22
  const max = niceMax(Math.max(1, ...cur.map(r => r.count), ...prev))
  const x = i => L + i * (W - L - R) / (cur.length - 1)
  const y = v => T + (1 - v / max) * (H - T)
  const line = arr => arr.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const curLine = line(cur.map(r => r.count))
  const area = `${curLine} L${x(last).toFixed(1)},${H} L${x(0).toFixed(1)},${H} Z`
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max]
  const labelIdx = [0, Math.floor(last / 2), last]
  const pill = (i, text) => {
    const w = text.length * 7 + 14, px = Math.min(Math.max(x(i) - w / 2, L), W - R - w)
    return <g className="lc-pill"><rect x={px} y={Math.max(0, y(cur[i].count) - 26)} width={w} height="18" rx="9" /><text x={px + w / 2} y={Math.max(0, y(cur[i].count) - 26) + 13} textAnchor="middle">{text}</text></g>
  }

  return (
    <div className="panel">
      {head}
      <div className="lc-ans">
        <b className="big num">{total.toLocaleString('en-IN')}</b>
        <span className={up ? 'lc-up' : 'lc-down'}>
          {up ? <TrendingUp size={16} strokeWidth={1.6} /> : <TrendingDown size={16} strokeWidth={1.6} />}
          {change == null ? (sales ? `${Math.abs(total - prevTotal)} ${up ? 'more' : 'less'} than the previous ${period} days` : 'none in the previous period') : `${Math.abs(change)}% ${up ? 'more' : 'less'} than the previous ${period} days`}
        </span>
      </div>
      {seg}
      <svg className="chart lc" viewBox={`0 0 ${W} ${H + 22}`} role="img"
        aria-label={`${total} leads added in the last ${period} days, ${prevTotal} in the previous ${period}. Best day ${dayLabel(cur[best].date)} with ${cur[best].count}.`}>
        <defs>
          <linearGradient id="lcFade" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--v2-yellow, #FFE600)" stopOpacity=".28" />
            <stop offset="1" stopColor="var(--v2-yellow, #FFE600)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map(v => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="gl" />{!sales && <text x={L - 6} y={y(v) + 4} textAnchor="end" className="cx">{Math.round(v)}</text>}</g>)}
        <path d={line(prev)} className="lc-prev" />
        <path d={area} fill="url(#lcFade)" className="lc-area" />
        <path d={curLine} className="lc-line" pathLength="1" />
        {sel >= 0 && <line x1={x(sel)} x2={x(sel)} y1={T - 4} y2={H} className="lc-guide" />}
        <circle cx={x(best)} cy={y(cur[best].count)} r="4" className="lc-dot" />
        <circle cx={x(last)} cy={y(cur[last].count)} r="9" className="lc-glow" />
        <circle cx={x(last)} cy={y(cur[last].count)} r="4.5" className="lc-dot" />
        {sel >= 0 && sel !== best && sel !== last && <circle cx={x(sel)} cy={y(cur[sel].count)} r="4.5" className="lc-dot" />}
        {!sales && (sel >= 0 ? pill(sel, `${dayLabel(cur[sel].date)} · ${cur[sel].count}`) : pill(best, `Best ${cur[best].count}`))}
        {labelIdx.map(i => <text key={i} x={x(i)} y={H + 18} textAnchor={i === 0 ? 'start' : i === last ? 'end' : 'middle'} className="cx">{i === last ? 'Today' : dayLabel(cur[i].date)}</text>)}
        {cur.map((r, i) => (
          <rect key={r.date} x={x(i) - (W - L - R) / (cur.length - 1) / 2} y="0" width={(W - L - R) / (cur.length - 1)} height={H} className="lc-hit"
            onClick={() => onDay?.(day === r.date ? '' : r.date)}><title>{`${dayLabel(r.date)}: ${r.count}`}</title></rect>
        ))}
      </svg>
      {sales && <div className="lcpill">{sel >= 0 ? `${dayLabel(cur[sel].date)} · ${cur[sel].count} leads` : `Best day ${cur[best].count}`}</div>}
      <div className="legend lc-legend">
        <div><i style={{ background: 'var(--v2-yellow, #FFE600)' }} /><span>Last {period} days</span><b className="num">{total.toLocaleString('en-IN')}</b></div>
        <div><i style={{ background: 'var(--v2-ink-2)' }} /><span>Previous {period} days</span><b className="num">{prevTotal.toLocaleString('en-IN')}</b></div>
      </div>
      <p className="lead-in lc-hint">{sales ? 'Tap a day to see its number.' : 'Tap a day to see only those leads.'}</p>
      {!sales && <button type="button" className="linkbtn lc-more" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        {open ? 'Hide the numbers' : 'See the numbers'}<ChevronDown size={16} strokeWidth={1.6} style={{ transform: open ? 'rotate(180deg)' : 'none' }} />
      </button>}
      {!sales && open && (
        <div className="lc-table">
          {[...cur].reverse().map(r => (
            <button key={r.date} type="button" className={`kv${day === r.date ? ' on' : ''}`} onClick={() => onDay?.(day === r.date ? '' : r.date)}>
              <span>{r.date === istTodayISO() ? 'Today' : dayLabel(r.date)}</span><b className="num">{r.count}</b>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
