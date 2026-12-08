// src/pages/v2/EmployeeProfitV2.jsx
//
// Phase 364 - per-employee profitability (People -> Profitability tab).
// Owner ask 13 Oct 2026: "per employee profitability - income (without GST) vs
// salary, incentive, TA/DA and other paid - monthly filter and all-time filter."
//
// One definition lives in the database: employee_profitability(p_from, p_to)
// (db/functions/employee_profitability.sql). Income = approved payments received
// in the period on quotes the person created, GST stripped. Cost = what the salary
// engine owes for those months (base + variable + incentive + TA/DA - leave cut).
// Display only; admin + accounts only (the function returns nothing for anyone else).

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import UserAvatar from '../../components/common/UserAvatar'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { istCurrentMonthYM } from '../../utils/istDate'
import SegmentToggle from '../../components/v2/SegmentToggle'
import { formatCurrency } from '../../utils/formatters'

const ALL_TIME_FROM = '2026-04-01'   // start of FY 2026-27 (first month with data)
const EARNING = new Set(['sales', 'telecaller'])

// pure string month math (no Date -> no timezone drift)
function addMonths(ym, delta) {
  const [y, m] = ym.split('-').map(Number)
  const idx = y * 12 + (m - 1) + delta
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`
}
function monthLabel(ym) {
  const [y, m] = ym.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}
const roleLabel = (r) => ({ sales: 'Sales', telecaller: 'Telecaller', operation_executive: 'Operations',
  operation_head: 'Ops head', hr: 'HR', accounts: 'Accounts', admin: 'Admin', co_owner: 'Co-owner' }[r] || r)

export default function EmployeeProfitV2() {
  const role = useAuthStore(s => s.profile?.role)
  const allowed = role === 'admin' || role === 'accounts'
  const nowYM = istCurrentMonthYM()

  const navigate = useNavigate()
  const [mode, setMode]   = useState('month')          // 'month' | '3m' | 'fy' (Phase 794 design)
  const [month, setMonth] = useState(nowYM)
  const [seg, setSeg]     = useState('all')            // 'all' | 'private' | 'government'
  const [pics, setPics]   = useState({})               // user id -> profile photo
  const [data, setData]   = useState(null)             // { all, private, government }
  const [err, setErr]     = useState('')
  const [busy, setBusy]   = useState(false)
  const [sel, setSel] = useState(null)                 // person shown in the trend chart (null = everyone)
  const [series, setSeries] = useState(null)           // monthly rows for `sel`
  const [serr, setSerr]   = useState('')

  const range = useMemo(() => {
    if (mode === 'fy') return { from: ALL_TIME_FROM, to: `${addMonths(nowYM, 1)}-01` }
    if (mode === '3m') return { from: `${addMonths(nowYM, -2)}-01`, to: `${addMonths(nowYM, 1)}-01` }
    return { from: `${month}-01`, to: `${addMonths(month, 1)}-01` }
  }, [mode, month, nowYM])

  const load = useCallback(async () => {
    if (!allowed) return
    setBusy(true); setErr('')
    const norm = (data) => (data || []).map(r => ({
      id: r.user_id, name: r.name, role: r.role,
      income: Number(r.income_ex_gst) || 0,
      base: Number(r.base) || 0, variable: Number(r.variable) || 0, incentive: Number(r.incentive) || 0,
      tada: Number(r.ta_da) || 0, cut: Number(r.leave_cut) || 0,
      cost: Number(r.net_cost) || 0, profit: Number(r.profit) || 0, months: Number(r.months) || 0,
    }))
    // All three views in one go so switching the segment is instant and the
    // "not split by segment" overhead can be worked out (All - Private - Government).
    const call = (segment) => supabase.rpc('employee_profitability', { p_from: range.from, p_to: range.to, p_segment: segment })
    const [a, p, g] = await Promise.all([call(null), call('PRIVATE'), call('GOVERNMENT')])
    const bad = a.error || p.error || g.error
    if (bad) { setErr(bad.message || 'Could not load profitability.'); setData(null) }
    else setData({ all: norm(a.data), private: norm(p.data), government: norm(g.data) })
    setBusy(false)
  }, [allowed, range.from, range.to])

  useEffect(() => { load() }, [load])
  useEffect(() => {   // photos for the person column (display only)
    const ids = (data?.all || []).map(r => r.id)
    if (!ids.length) return
    supabase.from('users').select('id, profile_image_url').in('id', ids)
      .then(({ data: u }) => setPics(Object.fromEntries((u || []).map(x => [x.id, x.profile_image_url]))))
  }, [data])

  // people that can be charted (from the All view = everyone with income or pay)
  const people = useMemo(() => (data?.all || []).map(r => ({ id: r.id, name: r.name, role: r.role })), [data])
  // the chart always shows the person's whole history from the month they joined.
  // sel === ALL_PEOPLE adds every person's month together = the whole team in one chart.
  const peopleKey = people.map(p => p.id).join(',')
  useEffect(() => {
    if (!allowed) return
    let off = false
    setSerr(''); setSeries(null)
    const to = `${addMonths(nowYM, 1)}-01`
    const segArg = seg === 'private' ? 'PRIVATE' : seg === 'government' ? 'GOVERNMENT' : null
    const one = (uid) => supabase.rpc('employee_profit_monthly', { p_user_id: uid, p_from: ALL_TIME_FROM, p_to: to, p_segment: segArg })
    const ids = !sel ? peopleKey.split(',').filter(Boolean) : [sel]
    if (!ids.length) { setSeries([]); return }
    Promise.all(ids.map(one)).then(results => {
      if (off) return
      const bad = results.find(r => r.error)
      if (bad) { setSerr(bad.error.message || 'Could not load the chart.'); return }
      const byMonth = new Map()
      results.forEach(({ data: d }) => (d || []).forEach(r => {
        const ym = String(r.month).slice(0, 7)
        const m = byMonth.get(ym) || { ym, income: 0, base: 0, variable: 0, incentive: 0, ta: 0, da: 0, hotel: 0, other: 0, cut: 0, cost: 0, profit: 0 }
        m.income += Number(r.income_ex_gst) || 0
        m.base += Number(r.base) || 0; m.variable += Number(r.variable) || 0; m.incentive += Number(r.incentive) || 0
        m.ta += Number(r.ta) || 0; m.da += Number(r.da) || 0; m.hotel += Number(r.hotel) || 0; m.other += Number(r.other) || 0
        m.cut += Number(r.leave_cut) || 0; m.cost += Number(r.net_cost) || 0; m.profit += Number(r.profit) || 0
        byMonth.set(ym, m)
      }))
      setSeries([...byMonth.values()].sort((a, b) => a.ym.localeCompare(b.ym)))
    })
    return () => { off = true }
  }, [allowed, sel, nowYM, peopleKey, seg])

  const rows = data ? data[seg] : null
  const earning = useMemo(() => (rows || []).filter(r => EARNING.has(r.role) || r.income > 0), [rows])
  const support = useMemo(() => (seg === 'all' ? (rows || []).filter(r => !EARNING.has(r.role) && r.income === 0) : []), [rows, seg])
  const sum = (arr, k) => arr.reduce((s, r) => s + r[k], 0)
  // pay that cannot be tied to a segment (support staff, people with no quotes yet)
  const unsplit = useMemo(() => {
    if (!data || seg === 'all') return 0
    return Math.max(0, sum(data.all, 'cost') - sum(data.private, 'cost') - sum(data.government, 'cost'))
  }, [data, seg])

  if (!allowed) {
    return <div style={{ padding: 30, textAlign: 'center', color: 'var(--text-muted)' }}>This tab is for admin and accounts only.</div>
  }

  function pick(id) {
    setSel(id)
    requestAnimationFrame(() => document.getElementById('ep-trend')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  const ratioRows = (earning || []).map(r => ({ ...r, x: r.cost > 0 ? r.income / r.cost : null }))
    .sort((a, b) => (b.x ?? -1) - (a.x ?? -1))
  const supportCost = support.reduce((a, r) => a + r.cost, 0)
  const tIncome = ratioRows.reduce((a, r) => a + r.income, 0), tCost = ratioRows.reduce((a, r) => a + r.cost, 0)
  const periodLabel = mode === 'fy' ? `Apr 2026 to ${monthLabel(nowYM)}` : mode === '3m' ? `${monthLabel(addMonths(nowYM, -2))} to ${monthLabel(nowYM)}` : monthLabel(month)

  return (
    <div className="ep" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Phase 794 - design filter row: period + segment */}
      <div className="ep-bar">
        <div className="ep-seg" role="group" aria-label="Period">
          {[['month', 'This month'], ['3m', 'Last 3 months'], ['fy', 'This year']].map(([k, l]) => (
            <button key={k} type="button" className={mode === k ? 'on' : ''} aria-pressed={mode === k}
              onClick={() => { setMode(k); if (k === 'month') setMonth(nowYM) }}>{l}</button>
          ))}
        </div>
        {mode === 'month' && (
          <div className="ep-month">
            <button type="button" aria-label="Previous month" onClick={() => setMonth(m => addMonths(m, -1))}><ChevronLeft size={16} strokeWidth={1.6} /></button>
            <b>{monthLabel(month)}</b>
            <button type="button" aria-label="Next month" disabled={month >= nowYM} onClick={() => setMonth(m => addMonths(m, 1))}><ChevronRight size={16} strokeWidth={1.6} /></button>
          </div>
        )}
        <SegmentToggle value={seg} onChange={setSeg} style={{ marginBottom: 0 }} />
        <span className="ep-muted" style={{ marginLeft: 'auto' }}>Admin only</span>
        <button type="button" className="ep-btn" onClick={load} disabled={busy} aria-label="Refresh"><RefreshCw size={16} strokeWidth={1.6} /></button>
      </div>

      {err && (
        <div className="ep-err" role="alert"><span>Could not load: {err}</span><button type="button" className="ep-btn" onClick={load}>Retry</button></div>
      )}
      {!err && data === null && <div className="ep-card ep-empty">Loading…</div>}

      {rows && (
        <>
          <div className="ep-card">
            <div className="ep-ch">
              <h2>Does each person pay for themselves?</h2>
              <span className="ep-legend">
                <span><i style={{ background: 'var(--success, #10B981)' }} />3× or more</span>
                <span><i style={{ background: 'var(--v2-ink-2, #94a3b8)' }} />1.5–3×</span>
                <span><i style={{ background: 'var(--danger, #EF4444)' }} />below 1.5×</span>
              </span>
            </div>
            <div className="ep-scroll">
              <div className="ep-row ep-h"><span>Person</span><span className="r">Sales brought</span><span className="r">Cost (pay + travel)</span><span>Sales ÷ cost</span><span /></div>
              {ratioRows.length === 0 && <div className="ep-empty">No sales or pay in {periodLabel}.</div>}
              {ratioRows.map((r, i) => {
                const cls = r.x == null ? '' : r.x >= 3 ? 'g' : r.x < 1.5 ? 'low' : ''
                return (
                  <div key={r.id} className={`ep-row ep-go${sel === r.id ? ' on' : ''}`} style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }} role="button" tabIndex={0}
                    aria-pressed={sel === r.id} title="Show this person's month-by-month chart"
                    onClick={() => pick(r.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(r.id) } }}>
                    <span className="ep-who">
                      <UserAvatar name={r.name} url={pics[r.id]} style={{ width: 32, height: 32, borderRadius: '50%', flex: 'none' }} />
                      <span><b>{r.name}</b><em>{roleLabel(r.role)}{r.income > 0 && r.cost === 0 ? ' · no salary on file' : ''}</em></span>
                    </span>
                    <span className="r ep-num">{formatCurrency(r.income)}</span>
                    <span className="r ep-num">{formatCurrency(r.cost)}</span>
                    <span className="ep-sc">
                      {r.x == null ? <span className="ep-muted">—</span> : <>
                        <span className="ep-bar-t"><i className={cls} style={{ width: `${Math.min(100, (r.x / 6) * 100)}%` }} /></span>
                        <b className={cls === 'low' ? 'low' : ''}>{r.x.toFixed(1)}×</b>
                      </>}
                    </span>
                    <button type="button" className="ep-open" aria-label={`Open ${r.name}'s page`} title="Open their page"
                      onClick={e => { e.stopPropagation(); navigate(`/people/${r.id}`) }}><ChevronRight size={16} strokeWidth={1.6} /></button>
                  </div>
                )
              })}
              {ratioRows.length > 0 && (
                <div className="ep-row ep-t">
                  <span>{ratioRows.length} people</span>
                  <span className="r ep-num">{formatCurrency(tIncome)}</span>
                  <span className="r ep-num">{formatCurrency(tCost)}</span>
                  <span className="ep-num">{tCost > 0 ? `${(tIncome / tCost).toFixed(1)}× overall` : '—'}</span>
                  <span />
                </div>
              )}
            </div>
          </div>
          {seg === 'all' && supportCost > 0 && (
            <div className="ep-muted" style={{ fontSize: 13 }}>
              Support team (operations, HR, accounts) is not in this list: they bring no sales. Their cost in {periodLabel}: <b className="ep-num">{formatCurrency(supportCost)}</b>.
            </div>
          )}
          {seg !== 'all' && unsplit >= 1 && (
            <div className="ep-muted" style={{ fontSize: 13 }}>Not split by segment: {formatCurrency(unsplit)} of pay (support staff and people with no quotes yet). It is counted under All.</div>
          )}

          <div id="ep-trend"><PersonPanel people={people} sel={sel} onSel={setSel} seg={seg} series={series} err={serr} highlightYM={mode === 'month' ? month : null} /></div>

          <div className="ep-muted" style={{ fontSize: 13, lineHeight: 1.6 }}>
            Cost = salary + incentive + travel, after leave cuts. Sales = approved payments on quotes the person created, by the date the payment was approved, without GST.
            Tap a person to open their page. Agency partners are not listed (commission, not salary).
          </div>
        </>
      )}
      <style>{`
        .ep-bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
        .ep-seg{display:inline-flex;background:var(--v2-bg-0,#0b1222);border:1px solid var(--v2-line,#334155);border-radius:10px;padding:3px}
        .ep-seg button{min-height:38px;padding:0 14px;border-radius:8px;border:0;background:transparent;color:var(--v2-ink-2,#94a3b8);font:500 13px var(--font-sans,inherit);cursor:pointer;transition:background 120ms,color 120ms}
        .ep-seg button:hover{color:var(--v2-ink-0,#f1f5f9)}.ep-seg button.on{background:var(--v2-bg-2,#334155);color:var(--v2-ink-0,#f1f5f9)}
        .ep-month{display:inline-flex;align-items:center;gap:4px;background:var(--v2-bg-0,#0b1222);border:1px solid var(--v2-line,#334155);border-radius:10px;padding:3px}
        .ep-month b{font:600 14px var(--v2-display,var(--font-display));min-width:130px;text-align:center}
        .ep-month button,.ep-btn{min-width:38px;height:38px;border-radius:8px;border:0;background:transparent;color:var(--v2-ink-1,#cbd5e1);display:inline-grid;place-items:center;cursor:pointer;font:600 13px var(--font-sans,inherit)}
        .ep-btn{border:1px solid var(--v2-line,#475569);border-radius:10px;padding:0 10px}
        .ep-month button:hover:not(:disabled),.ep-btn:hover:not(:disabled){background:var(--v2-bg-2,#334155);color:var(--v2-ink-0,#f1f5f9)}
        .ep-month button:disabled{opacity:.35;cursor:not-allowed}
        .ep-seg button:focus-visible,.ep-month button:focus-visible,.ep-btn:focus-visible{outline:2px solid var(--v2-ink-0,#f1f5f9);outline-offset:2px}
        .ep-muted{color:var(--v2-ink-2,#94a3b8);font-size:13px}
        .ep-err{display:flex;gap:12px;align-items:center;padding:10px 14px;border-radius:10px;background:var(--danger-soft,rgba(239,68,68,.12));color:var(--danger,#EF4444);font-size:13px}
        .ep-card{background:var(--v2-bg-1,var(--surface));border:1px solid var(--v2-line,var(--border));border-radius:14px;overflow:hidden;container-type:inline-size}
        .ep-ch{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:16px 18px;border-bottom:1px solid var(--v2-line,#334155)}
        .ep-ch h2{margin:0;font:600 16px var(--v2-display,var(--font-display))}
        .ep-legend{display:flex;gap:14px;flex-wrap:wrap;font-size:13px;color:var(--v2-ink-2,#94a3b8)}
        .ep-legend span{display:inline-flex;gap:6px;align-items:center}.ep-legend i{width:10px;height:10px;border-radius:3px;display:inline-block}
        .ep-scroll{overflow-x:auto}
        .ep-row{display:grid;grid-template-columns:minmax(180px,1.6fr) minmax(110px,1.2fr) minmax(120px,1.2fr) minmax(200px,2fr) 40px;gap:14px;align-items:center;padding:0 18px;min-height:60px;min-width:700px;border-bottom:1px solid rgba(255,255,255,.06)}
        .ep-h{min-height:44px;font:600 12px var(--font-sans,inherit);letter-spacing:.08em;text-transform:uppercase;color:var(--v2-ink-2,#94a3b8)}
        .ep-go{cursor:pointer;transition:background 120ms;animation:epRise 200ms cubic-bezier(.2,.8,.2,1) both}
        .ep-go:hover{background:var(--v2-bg-2,rgba(51,65,85,.45))}
        .ep-go:focus-visible{outline:2px solid var(--v2-ink-0,#f1f5f9);outline-offset:-2px}
        .ep-t{background:var(--v2-bg-2,#273449);font-weight:700;border-bottom:0}
        .ep-who{display:flex;gap:12px;align-items:center;min-width:0}.ep-who b{display:block;font-weight:600}.ep-who em{font-style:normal;font-size:13px;color:var(--v2-ink-2,#94a3b8)}
        .ep-num{font-family:var(--v2-display,var(--font-display));font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
        .ep-row .r{text-align:right;justify-self:end}
        .ep-sc{display:flex;gap:10px;align-items:center}
        .ep-bar-t{width:160px;max-width:100%;height:6px;border-radius:999px;background:var(--v2-bg-2,#334155);overflow:hidden}
        .ep-bar-t i{display:block;height:100%;border-radius:999px;background:var(--v2-ink-2,#94a3b8)}
        .ep-bar-t i.g{background:var(--success,#10B981)}.ep-bar-t i.low{background:var(--danger,#EF4444)}
        .ep-sc b{font:700 14px var(--v2-display,var(--font-display));min-width:44px}.ep-sc b.low{color:var(--danger,#EF4444)}
        .ep-go.on{background:var(--v2-bg-2,#273449);box-shadow:inset 3px 0 0 var(--v2-yellow,#FFE600)}
        .ep-open{width:36px;height:36px;border-radius:10px;border:0;background:transparent;color:var(--v2-ink-2,#64748b);display:grid;place-items:center;cursor:pointer;justify-self:end;transition:background 120ms,color 120ms}
        .ep-open:hover{background:var(--v2-bg-2,#334155);color:var(--v2-yellow,#FFE600)}
        .ep-open:focus-visible{outline:2px solid var(--v2-ink-0,#f1f5f9);outline-offset:2px}
        .ep-empty{padding:28px;text-align:center;color:var(--v2-ink-2,#94a3b8)}
        @keyframes epRise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
        @media (prefers-reduced-motion:reduce){.ep-go{animation:none}}
        /* Phase 803.1 - phone: keep Cost and Sales ÷ cost (the point of the page) on screen; hide Sales brought + bar + open button */
        @media (max-width:720px){
          .ep-row{min-width:0;grid-template-columns:minmax(0,1fr) auto auto;gap:6px 12px;padding:10px 14px}
          .ep-row>span:nth-child(2),.ep-row>:nth-child(5),.ep-bar-t{display:none}
          .ep-sc b{min-width:0}
        }
      `}</style>
    </div>
  )
}

const thS = { padding: '10px 14px', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', textTransform: 'uppercase', letterSpacing: '0.5px', background: 'var(--surface-2)', color: 'var(--text-muted)', textAlign: 'right' }
const tdS = { padding: '13px 14px', fontSize: 13, color: 'var(--text)', verticalAlign: 'middle', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }

const SEGS = [
  ['base',      'Base salary (70%)', 'var(--blue, #3B82F6)'],
  ['variable',  'Variable (30%)',    'var(--accent, #FFE600)'],
  ['incentive', 'Incentive',         'var(--success, #10B981)'],
  ['ta',        'Travel (TA)',       'var(--warning, #F59E0B)'],
  ['da',        'Daily allowance',   'var(--danger, #EF4444)'],
  ['other',     'Hotel / other',     'var(--text-subtle, #64748b)'],
]
const shortMon = (ym) => {
  const [y, m] = ym.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' })
}
const compact = (v) => {
  const a = Math.abs(v), sgn = v < 0 ? '-' : ''
  if (a >= 1e7) return `${sgn}${(a / 1e7).toFixed(1)}Cr`
  if (a >= 1e5) return `${sgn}${(a / 1e5).toFixed(1)}L`
  if (a >= 1e3) return `${sgn}${(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}K`
  return `${sgn}${Math.round(a)}`
}

function PersonPanel({ people, sel, onSel, seg, series, err, highlightYM }) {
  const isAll = !sel
  const person = people.find(p => p.id === sel)
  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
      <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 200px' }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>Trend{isAll ? ' - everyone in this view' : person ? ` - ${person.name}` : ''}{seg === 'private' ? ' - Private' : seg === 'government' ? ' - Government' : ''}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
            Month by month, from the month they joined: what they cost vs what they brought in. Tap a person in the table above, or pick here.
          </div>
        </div>
        <select value={sel || ''} onChange={e => onSel(e.target.value || null)} aria-label="Person for the chart"
          style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 10, padding: '0 10px', height: 44, fontFamily: 'inherit', fontSize: 13, maxWidth: 240 }}>
          <option value="">Everyone</option>
          {people.map(pp => <option key={pp.id} value={pp.id}>{pp.name}</option>)}
        </select>
        {sel && (
          <button type="button" onClick={() => onSel(null)}
            style={{ height: 44, padding: '0 14px', borderRadius: 10, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text)', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
            Back to everyone
          </button>
        )}
      </div>

      {err ? (
        <div style={{ padding: 16, color: 'var(--danger)', fontSize: 13 }}>Could not load the chart: {err}</div>
      ) : series === null ? (
        <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>Loading...</div>
      ) : series.length === 0 ? (
        <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>No pay or income recorded for this person yet.</div>
      ) : (
        <PersonChart series={series} highlightYM={highlightYM} />
      )}
    </div>
  )
}

function PersonChart({ series, highlightYM }) {
  const W = 760, H = 250, PL = 46, PR = 12, PT = 18, PB = 30
  const gross = (r) => SEGS.reduce((a, [k]) => a + r[k], 0)
  const maxV = Math.max(1000, ...series.map(r => Math.max(gross(r), r.income)))
  const step = Math.pow(10, Math.floor(Math.log10(maxV)))
  const top = Math.ceil(maxV / step) * step
  const n = series.length
  const slot = (W - PL - PR) / n
  const bw = Math.min(54, slot * 0.58)
  const y = (v) => PT + (H - PT - PB) * (1 - v / top)
  const x = (i) => PL + slot * i + slot / 2
  const incomePts = series.map((r, i) => `${x(i)},${y(r.income)}`).join(' ')
  const totals = series.reduce((a, r) => ({ income: a.income + r.income, cost: a.cost + r.cost }), { income: 0, cost: 0 })
  const first = series[0].ym

  return (
    <div style={{ padding: '14px 16px 16px' }}>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
        From {shortMon(first)} {first.slice(0, 4)} · {n} month{n === 1 ? '' : 's'} · income {formatCurrency(totals.income)} vs pay {formatCurrency(totals.cost)}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: 'block', maxHeight: 280 }} role="img" aria-label="Monthly pay cost versus income">
        {[0, 0.25, 0.5, 0.75, 1].map(t => (
          <g key={t}>
            <line x1={PL} x2={W - PR} y1={y(top * t)} y2={y(top * t)} stroke="var(--border)" strokeWidth="1" />
            <text x={PL - 6} y={y(top * t) + 4} fontSize="10" textAnchor="end" fill="var(--text-muted)">{compact(top * t)}</text>
          </g>
        ))}
        {series.map((r, i) => {
          let acc = 0
          const hl = highlightYM && r.ym === highlightYM
          return (
            <g key={r.ym}>
              {hl && <rect x={x(i) - slot / 2 + 2} y={PT - 6} width={slot - 4} height={H - PT - PB + 6} rx="6" fill="var(--surface-2)" />}
              {SEGS.map(([k, , c]) => {
                const v = r[k]; if (v <= 0) return null
                const h = (H - PT - PB) * (v / top)
                const yy = y(acc + v); acc += v
                return <rect key={k} x={x(i) - bw / 2} y={yy} width={bw} height={Math.max(h, 0.5)} fill={c} />
              })}
              <text x={x(i)} y={y(gross(r)) - 5} fontSize="10" textAnchor="middle" fill="var(--text)">{compact(gross(r))}</text>
              <text x={x(i)} y={H - 10} fontSize="11" textAnchor="middle" fill="var(--text-muted)">{shortMon(r.ym)}</text>
            </g>
          )
        })}
        {n > 1 && <polyline points={incomePts} fill="none" stroke="var(--text)" strokeWidth="2" strokeDasharray="5 4" />}
        {series.map((r, i) => (
          <g key={`i${r.ym}`}>
            <circle cx={x(i)} cy={y(r.income)} r="4.5" fill="var(--bg, #0f172a)" stroke="var(--text)" strokeWidth="2" />
            {r.income > 0 && <text x={x(i) + bw / 2 + 4} y={y(r.income) + 3} fontSize="10" fill="var(--text)" fontWeight="700">{compact(r.income)}</text>}
          </g>
        ))}
      </svg>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', margin: '4px 0 12px', fontSize: 12, color: 'var(--text-muted)' }}>
        {SEGS.map(([k, label, c]) => (
          <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: c, display: 'inline-block' }} />{label}
          </span>
        ))}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 14, height: 0, borderTop: '2px dashed var(--text)', display: 'inline-block' }} />Income (without GST)
        </span>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}>
          <thead>
            <tr>
              <th style={{ ...thS, textAlign: 'left' }}>Month</th>
              <th style={thS}>Income</th><th style={thS}>Salary</th><th style={thS}>Incentive</th>
              <th style={thS}>TA</th><th style={thS}>DA</th><th style={thS}>Other</th>
              <th style={thS}>Leave cut</th><th style={thS}>Total cost</th><th style={thS}>Profit</th>
            </tr>
          </thead>
          <tbody>
            {series.map(r => (
              <tr key={r.ym} style={{ borderTop: '1px solid var(--border)', background: highlightYM === r.ym ? 'var(--surface-2)' : 'transparent' }}>
                <td style={{ ...tdS, textAlign: 'left', fontWeight: 600 }}>{shortMon(r.ym)} {r.ym.slice(0, 4)}</td>
                <td style={tdS}>{formatCurrency(r.income)}</td>
                <td style={tdS}>{formatCurrency(r.base + r.variable)}</td>
                <td style={tdS}>{formatCurrency(r.incentive)}</td>
                <td style={tdS}>{formatCurrency(r.ta)}</td>
                <td style={tdS}>{formatCurrency(r.da)}</td>
                <td style={tdS}>{formatCurrency(r.hotel + r.other)}</td>
                <td style={{ ...tdS, color: r.cut > 0 ? 'var(--danger)' : 'var(--text-muted)' }}>{r.cut > 0 ? `- ${formatCurrency(r.cut)}` : '-'}</td>
                <td style={{ ...tdS, fontWeight: 600 }}>{formatCurrency(r.cost)}</td>
                <td style={{ ...tdS, fontWeight: 700, color: r.profit >= 0 ? 'var(--success)' : 'var(--danger)' }}>{formatCurrency(r.profit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
