// src/components/people/PersonTabs.jsx
//
// Phase 796 - person page (/people/:id) tabs rebuilt to the design board:
// Performance (4 tiles + daily log), Pay (salary + this month + month by month),
// Leave (this year's leave with pay cut), Claims (this month's claims), and the
// Overview "Phone and tracking" card. Display only: pay figures come from
// compute_monthly_salary (the same function as Monthly pay), score from
// daily_performance, km from daily_ta, phone health from device_health.

import { useEffect, useMemo, useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { ChevronRight, Loader2, Pencil, Wallet, Plus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { istCurrentMonthYM, istTodayISO } from '../../utils/istDate'

const inr = n => '₹' + new Intl.NumberFormat('en-IN').format(Math.round(Number(n) || 0))
const ym2 = (ym, d) => { const [y, m] = ym.split('-').map(Number); const i = y * 12 + m - 1 + d; return `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}` }
const monthName = (ym, long) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: long ? 'long' : 'short', year: 'numeric', timeZone: 'UTC' }) }
const lastDay = ym => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}` }
const dayLabel = iso => new Date(iso + 'T00:00:00+05:30').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
const istDay = ts => new Date(ts).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const fyStart = () => { const t = istTodayISO(); const y = Number(t.slice(0, 4)); return Number(t.slice(5, 7)) >= 4 ? `${y}-04-01` : `${y - 1}-04-01` }

function Card({ title, sub, action, children, pad = true }) {
  return (
    <div className="pp-card">
      <div className="pp-ch"><div><h2>{title}</h2>{sub && <div className="pp-sub">{sub}</div>}</div>{action}</div>
      <div className={pad ? 'pp-cb' : ''}>{children}</div>
    </div>
  )
}
const Spin = () => <div className="pp-empty"><Loader2 size={18} strokeWidth={1.6} className="pp-spin" /> Loading…</div>

// ── Performance ─────────────────────────────────────────────────────────
export function PersonPerformance({ user }) {
  const navigate = useNavigate()
  const tc = user.role === 'telecaller'
  const [d, setD] = useState(null)
  useEffect(() => {
    let off = false
    const ym = istCurrentMonthYM(), from = `${ym}-01`, to = lastDay(ym)
    Promise.all([
      supabase.from('daily_performance').select('work_date, meetings_done, meetings_target, score_pct, is_excluded, excluded_reason').eq('user_id', user.id).gte('work_date', from).lte('work_date', to).order('work_date', { ascending: false }),
      supabase.from('call_logs').select('call_at, duration_seconds, direction').eq('user_id', user.id).gte('call_at', `${from}T00:00:00+05:30`).lte('call_at', `${to}T23:59:59+05:30`).gte('duration_seconds', 10).neq('direction', 'missed').limit(5000),
      supabase.from('daily_ta').select('ta_date, km_traveled').eq('user_id', user.id).gte('ta_date', from).lte('ta_date', to),
      supabase.from('leads').select('id', { count: 'exact', head: true }).eq('created_by', user.id).gte('created_at', `${from}T00:00:00+05:30`),
      supabase.from('quotes').select('id', { count: 'exact', head: true }).eq('created_by', user.id).neq('status', 'draft').gte('created_at', `${from}T00:00:00+05:30`),
    ]).then(([dp, cl, ta, ld, qt]) => {
      if (off) return
      const calls = {}; for (const c of cl.data || []) { const k = istDay(c.call_at); calls[k] = (calls[k] || 0) + 1 }
      const km = {}; for (const t of ta.data || []) km[t.ta_date] = Number(t.km_traveled) || 0
      const days = (dp.data || []).filter(r => r.work_date <= istTodayISO())
      const counted = days.filter(r => !r.is_excluded)
      setD({
        days, calls, km,
        done: counted.reduce((a, r) => a + (Number(r.meetings_done) || 0), 0),
        target: counted.reduce((a, r) => a + (Number(r.meetings_target) || 0), 0),
        callsMonth: (cl.data || []).length, leads: ld.count || 0, quotes: qt.count || 0,
      })
    })
    return () => { off = true }
  }, [user.id])
  if (!d) return <Spin />
  const pct = (a, b) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0)
  const tiles = [
    [tc ? 'Scored calls' : 'Meetings', d.done, `/ ${d.target}`, pct(d.done, d.target), true],
    ['Calls (10 sec +)', d.callsMonth, 'this month', null],
    ['New leads', d.leads, 'this month', null],
    ['Quotes sent', d.quotes, 'this month', null],
  ]
  return (
    <div className="pp">
      <div className="pp-tiles4">
        {tiles.map(([l, v, s, p, y]) => (
          <div key={l} className="pp-card pp-cb">
            <div className="pp-eyb">{l}</div>
            <div className="pp-big">{v}<span> {s}</span></div>
            {p != null && <div className="pp-bar"><i className={y ? 'y' : ''} style={{ width: `${p}%` }} /></div>}
          </div>
        ))}
      </div>
      <Card title={`Daily log · ${monthName(istCurrentMonthYM(), true)}`} sub="Tap a day to see the route and calls" pad={false}>
        {d.days.length === 0 ? <div className="pp-empty">No days counted yet this month.</div> : d.days.map(r => {
          const t = Number(r.meetings_target) || 0, m = Number(r.meetings_done) || 0
          const chip = r.is_excluded ? ['m', r.excluded_reason || 'Day off'] : m >= t && t > 0 ? ['s', 'Target met'] : [m > 0 ? 'w' : 'd', `${Math.round(Number(r.score_pct) || 0)}%`]
          return (
            <div key={r.work_date} className="pp-row pp-go pp-log" role="link" tabIndex={0}
              onClick={() => navigate(`/admin/gps/${user.id}/${r.work_date}`)} onKeyDown={e => { if (e.key === 'Enter') navigate(`/admin/gps/${user.id}/${r.work_date}`) }}>
              <b>{dayLabel(r.work_date)}</b>
              <span className="pp-num">{m} {tc ? (m === 1 ? 'scored call' : 'scored calls') : (m === 1 ? 'meeting' : 'meetings')}</span>
              <span className="pp-num">{d.calls[r.work_date] || 0} calls</span>
              <span className="pp-num">{Math.round(d.km[r.work_date] || 0)} km</span>
              <span><span className={`pp-chip ${chip[0]}`}>{chip[1]}</span></span>
              <ChevronRight size={16} strokeWidth={1.6} className="pp-arr" />
            </div>
          )
        })}
      </Card>
      <style>{CSS}</style>
    </div>
  )
}

// ── Pay ─────────────────────────────────────────────────────────────────
export function PersonPay({ user, onPay, onChangeSalary }) {
  const [d, setD] = useState(null)
  const nowYm = istCurrentMonthYM()
  useEffect(() => {
    let off = false
    const months = [0, -1, -2, -3].map(k => ym2(nowYm, k))
    Promise.all([
      ...months.map(ym => { const [y, m] = ym.split('-').map(Number); return supabase.rpc('compute_monthly_salary', { p_user_id: user.id, p_year: y, p_month: m }) }),
      supabase.from('salary_payouts').select('month_year, amount_paid, is_full_payment').eq('user_id', user.id).in('month_year', months),
      supabase.from('salary_history').select('monthly_salary, effective_from, note').eq('user_id', user.id).order('effective_from', { ascending: false }),
      supabase.from('daily_ta').select('km_traveled').eq('user_id', user.id).neq('status', 'rejected').gte('ta_date', `${nowYm}-01`).lte('ta_date', lastDay(nowYm)),
    ]).then(res => {
      if (off) return
      const sal = res.slice(0, 4).map((r, i) => ({ ym: months[i], ...(r.data || {}), err: r.error?.message }))
      const pay = {}; for (const p of res[4].data || []) { const o = pay[p.month_year] || (pay[p.month_year] = { paid: 0, full: false }); o.paid += Number(p.amount_paid) || 0; if (p.is_full_payment) o.full = true }
      setD({ sal, pay, hist: res[5].data || [], km: (res[6].data || []).reduce((a, r) => a + (Number(r.km_traveled) || 0), 0) })
    })
    return () => { off = true }
  }, [user.id, nowYm])
  if (!d) return <Spin />
  const cur = d.sal[0]
  const salaryNow = Number(cur.monthly_salary) || 0
  const target = salaryNow * 2   // incentive starts after 2 x salary (utils/incentiveCalc.js)
  const status = (row) => {
    const p = d.pay[row.ym] || { paid: 0, full: false }
    if (row.ym === nowYm) return ['m', 'Draft']
    if (p.full) return ['s', 'Paid']
    if (p.paid > 0) return ['w', `Part paid`]
    return Number(row.net_payable) > 0 ? ['w', 'To pay'] : ['m', 'Nothing due']
  }
  return (
    <div className="pp">
      <div className="pp-grid3">
        <Card title="Salary" action={onChangeSalary && <button type="button" className="pp-btn" onClick={onChangeSalary}><Pencil size={14} strokeWidth={1.6} /> Change salary</button>}>
          <div className="pp-big">{inr(salaryNow)} <span>/ month</span></div>
          <div className="pp-hist">
            {d.hist.filter(h => h.effective_from > '2000-01-01').map((h, i) => (
              <div key={h.effective_from} className={`pp-hrow${i === 0 ? ' now' : ''}`}><i /><span>From {monthName(h.effective_from.slice(0, 7))}</span><b className="pp-num">{inr(h.monthly_salary)}</b></div>
            ))}
            {d.hist.some(h => h.effective_from === '2000-01-01') && (
              <div className="pp-hrow"><i /><span>Earlier</span><b className="pp-num">{inr(d.hist.find(h => h.effective_from === '2000-01-01').monthly_salary)}</b></div>
            )}
          </div>
          <p className="pp-sub" style={{ marginTop: 10 }}>A change starts from a month you pick. Earlier months keep their old salary.</p>
        </Card>
        <div className="pp-span2">
          <Card title={`${monthName(nowYm, true).split(' ')[0]} so far`} action={<span className="pp-chip m">Draft</span>}>
            {cur.err ? <div className="pp-sub">Could not work out pay: {cur.err}</div> : (
              <div className="pp-tiles4 in">
                <div className="pp-tile"><span>Base + variable</span><b>{inr((Number(cur.base) || 0) + (Number(cur.variable) || 0))}</b><em>score {Math.round(Number(cur.score_pct) || 0)}%</em></div>
                <div className="pp-tile"><span>Incentive</span><b>{inr(cur.incentive)}</b><em>{target > 0 ? `starts after ${inr(target)} sales` : 'earned this month'}</em></div>
                <div className="pp-tile"><span>Travel</span><b>{inr(cur.ta_da)}</b><em>{Math.round(d.km)} km</em></div>
                <div className="pp-tile"><span>Net pay</span><b className="y">{inr(cur.net_payable)}</b><em>if the month ended today</em></div>
              </div>
            )}
          </Card>
        </div>
      </div>
      <Card title="Month by month" sub="Same numbers as Monthly pay" pad={false}
        action={onPay && <button type="button" className="pp-btn y" onClick={onPay}><Wallet size={14} strokeWidth={1.6} /> Pay salary</button>}>
        <div className="pp-scroll">
          <div className="pp-row pp-h pp-mp"><span>Month</span><span className="r">Salary</span><span className="r">Incentive</span><span className="r">Travel</span><span className="r">Leave cut</span><span className="r">Net pay</span><span className="r">Paid</span><span className="r">Status</span></div>
          {d.sal.map(r => {
            const st = status(r), p = d.pay[r.ym]
            return (
              <div key={r.ym} className="pp-row pp-mp">
                <b>{monthName(r.ym)}{r.ym === nowYm ? ' · so far' : ''}</b>
                <span className="r pp-num">{r.err ? '—' : inr(r.monthly_salary)}</span>
                <span className="r pp-num">{r.err ? '—' : inr(r.incentive)}</span>
                <span className="r pp-num">{r.err ? '—' : inr(r.ta_da)}</span>
                <span className={`r pp-num${Number(r.unpaid_deduction) > 0 ? ' neg' : ''}`}>{Number(r.unpaid_deduction) > 0 ? `−${inr(r.unpaid_deduction)}` : '—'}</span>
                <span className="r pp-num strong">{r.err ? '—' : inr(r.net_payable)}</span>
                <span className="r pp-num">{p?.paid ? inr(p.paid) : '—'}</span>
                <span className="r"><span className={`pp-chip ${st[0]}`}>{st[1]}</span></span>
              </div>
            )
          })}
        </div>
      </Card>
      <style>{CSS}</style>
    </div>
  )
}

// ── Leave ───────────────────────────────────────────────────────────────
export function PersonLeave({ user, salary, divisor = 30 }) {
  const [rows, setRows] = useState(null)
  const [hist, setHist] = useState([])   // salary_history: the cut uses the salary in force on the leave date
  useEffect(() => {
    let off = false
    supabase.from('salary_history').select('monthly_salary, effective_from').eq('user_id', user.id).order('effective_from', { ascending: false })
      .then(({ data }) => { if (!off) setHist(data || []) })
    supabase.from('leaves').select('id, leave_date, leave_type, reason, status, is_half_day, created_at').eq('user_id', user.id).gte('leave_date', fyStart()).order('leave_date', { ascending: false })
      .then(({ data }) => {
        if (off) return
        const g = new Map()
        for (const l of data || []) {
          const k = [l.status, l.leave_type, l.reason || '', l.is_half_day, String(l.created_at).slice(0, 16)].join('|')
          if (!g.has(k)) g.set(k, { ...l, dates: [] }); g.get(k).dates.push(l.leave_date)
        }
        setRows([...g.values()])
      })
    return () => { off = true }
  }, [user.id])
  if (!rows) return <Spin />
  const range = ds => { const s = [...ds].sort(); return s.length === 1 ? dayLabel(s[0]).replace(/^\w+,?\s*/, '') : `${dayLabel(s[0]).replace(/^\w+,?\s*/, '')} – ${dayLabel(s[s.length - 1]).replace(/^\w+,?\s*/, '')}` }
  const fy = fyStart().slice(0, 4)
  return (
    <div className="pp">
      <Card title={`Leave · April ${fy} to March ${Number(fy) + 1}`} pad={false}
        action={<Link to="/people?tab=approvals&sub=leave" className="pp-btn"><Plus size={14} strokeWidth={1.6} /> Add leave</Link>}>
        {rows.length === 0 ? <div className="pp-empty">No leave this year.</div> : (
          <div className="pp-scroll">
            <div className="pp-row pp-h pp-lv"><span>Dates</span><span>Days</span><span>Reason</span><span className="r">Pay cut</span><span className="r">Status</span></div>
            {rows.map(r => {
              const days = r.dates.length * (r.is_half_day ? 0.5 : 1)
              const salAt = Number(hist.find(h => h.effective_from <= r.dates[0])?.monthly_salary) || salary
              // day rate: sales + telecaller ÷ 26 always; everyone else ÷ 30 from Oct 2026, ÷ 26 before (pay engine, Phases 390 / 477)
              const dv = ['sales', 'telecaller'].includes(user.role) || r.dates[0] < '2026-10-01' ? 26 : divisor
              const cut = r.status === 'approved' && salary > 0 && salAt > 0 ? Math.round(salAt / dv * days) : null
              const st = r.status === 'approved' ? 's' : r.status === 'rejected' ? 'd' : 'w'
              return (
                <div key={r.dates[0] + r.created_at} className="pp-row pp-lv">
                  <b>{range(r.dates)}</b>
                  <span className="pp-num">{days}</span>
                  <span className="pp-muted">{r.leave_type === 'unpaid_absent' ? 'Absent, no check-in' : (r.reason || r.leave_type)}</span>
                  <span className={`r pp-num${cut ? ' neg' : ''}`}>{cut ? `−${inr(cut)}` : '—'}</span>
                  <span className="r"><span className={`pp-chip ${st}`}>{r.status === 'pending' ? 'Waiting' : r.status[0].toUpperCase() + r.status.slice(1)}</span></span>
                </div>
              )
            })}
          </div>
        )}
      </Card>
      <p className="pp-sub">Pay cut = salary ÷ {divisor} per day, on approved leave. Check-ins after 11:30 cut half a day and show on Monthly pay, not here.</p>
      <style>{CSS}</style>
    </div>
  )
}

// ── Claims ──────────────────────────────────────────────────────────────
export function PersonClaims({ user }) {
  const [d, setD] = useState(null)
  const ym = istCurrentMonthYM()
  useEffect(() => {
    let off = false
    Promise.all([
      supabase.from('ta_da_requests').select('id, claim_date, kind, claim_km, claim_amount, city, reason, status, admin_note').eq('user_id', user.id).gte('claim_date', `${ym}-01`).lte('claim_date', lastDay(ym)).order('claim_date', { ascending: false }),
      // Phase 803.1 - rejected days are not paid, so leave them out (was adding them in; Pay tab did not)
      supabase.from('daily_ta').select('km_traveled, bike_amount').eq('user_id', user.id).neq('status', 'rejected').gte('ta_date', `${ym}-01`).lte('ta_date', lastDay(ym)),
    ]).then(([c, t]) => {
      if (off) return
      setD({ claims: c.data || [], km: (t.data || []).reduce((a, r) => a + (Number(r.km_traveled) || 0), 0), bike: (t.data || []).reduce((a, r) => a + (Number(r.bike_amount) || 0), 0) })
    })
    return () => { off = true }
  }, [user.id, ym])
  if (!d) return <Spin />
  const KIND = { ta_override: 'Km correction', da_night: 'DA night', hotel: 'Hotel', other: 'Expense' }
  return (
    <div className="pp">
      <Card title="Travel and expense claims" sub={monthName(ym, true)} pad={false}
        action={<Link to={`/people?tab=approvals&sub=ta&user=${user.id}`} className="pp-btn">Review claims <ChevronRight size={14} strokeWidth={1.6} /></Link>}>
        <div className="pp-scroll">
          <div className="pp-row pp-h pp-clm"><span>Date</span><span>Type</span><span>Details</span><span className="r">Amount</span><span className="r">Status</span></div>
          {d.claims.map(r => {
            const st = r.status === 'approved' ? 's' : r.status === 'rejected' ? 'd' : 'w'
            return (
              <div key={r.id} className="pp-row pp-clm">
                <b>{dayLabel(r.claim_date).replace(/^\w+,?\s*/, '')}</b>
                <span>{KIND[r.kind] || r.kind}</span>
                <span className="pp-muted">{[r.city, r.reason, r.admin_note && `Note: ${r.admin_note}`].filter(Boolean).join(' · ') || '—'}</span>
                <span className="r pp-num">{r.kind === 'ta_override' ? `${r.claim_km || 0} km` : inr(r.claim_amount)}</span>
                <span className="r"><span className={`pp-chip ${st}`}>{r.status === 'pending' ? 'Waiting' : r.status[0].toUpperCase() + r.status.slice(1)}</span></span>
              </div>
            )
          })}
          <div className="pp-row pp-clm">
            <b>Daily</b><span>Bike km</span><span className="pp-muted">Auto from GPS, {Math.round(d.km)} km so far (rejected days left out)</span>
            <span className="r pp-num">{inr(d.bike)}</span><span className="r"><span className="pp-chip b">Auto</span></span>
          </div>
        </div>
      </Card>
      <style>{CSS}</style>
    </div>
  )
}

// ── Overview: Phone and tracking ────────────────────────────────────────
export function PhoneTrackingCard({ userId }) {
  const [d, setD] = useState(undefined)
  useEffect(() => {
    let off = false
    Promise.all([
      supabase.from('device_health').select('reported_at, app_version_code, location_perm, battery_unrestricted, gps_on, last_point_at, brand, model').eq('user_id', userId).order('reported_at', { ascending: false }).limit(1),
      supabase.from('device_health').select('app_version_code').order('app_version_code', { ascending: false }).limit(1),
    ]).then(([mine, top]) => { if (!off) setD(mine.error ? null : { row: mine.data?.[0] || null, latest: top.data?.[0]?.app_version_code || null }) })
    return () => { off = true }
  }, [userId])
  if (d === undefined) return null
  if (d === null) return null   // no read right (device_health is admin / co-owner only)
  const r = d.row
  const ver = c => c ? `0.${Math.floor(c / 1000)}.${c % 1000}` : '—'
  const issues = r ? [r.app_version_code < d.latest, r.location_perm !== 'always', r.battery_unrestricted === false, r.gps_on === false].filter(Boolean).length : 1
  const ago = ts => { if (!ts) return 'never'; const m = Math.round((Date.now() - new Date(ts)) / 60000); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago` }
  return (
    <><style>{CSS}</style><Card title="Phone and tracking" action={<span className={`pp-chip ${issues ? 'w' : 's'}`}>{issues ? 'Needs a fix' : 'All good'}</span>}>
      {!r ? <div className="pp-sub">The tracking app has not reported from this person's phone yet.</div> : (
        <div className="pp-list">
          <div className="pp-li"><span>App version</span><span>{ver(r.app_version_code)}{r.app_version_code < d.latest && <em className="w"> · update to {ver(d.latest)}</em>}</span></div>
          <div className="pp-li"><span>Location</span><span className={r.location_perm !== 'always' ? 'w' : ''}>{r.location_perm === 'always' ? 'Allow all the time' : r.location_perm === 'while_using' ? 'Only while using the app' : (r.location_perm || 'Unknown')}{r.gps_on === false ? ' · GPS off' : ''}</span></div>
          <div className="pp-li"><span>Battery</span><span className={r.battery_unrestricted === false ? 'w' : ''}>{r.battery_unrestricted ? 'Unrestricted' : r.battery_unrestricted === false ? 'Restricted (can stop tracking)' : 'Unknown'}</span></div>
          <div className="pp-li"><span>Last location</span><span>{ago(r.last_point_at)}{r.brand ? ` · ${r.brand} ${r.model || ''}` : ''}</span></div>
        </div>
      )}
    </Card></>
  )
}

export const PERSON_CSS = () => <style>{CSS}</style>

const CSS = `
  .pp{display:flex;flex-direction:column;gap:16px}
  .pp-card{background:var(--v2-bg-1,var(--surface));border:1px solid var(--v2-line,var(--border));border-radius:14px;overflow:hidden;min-width:0}
  .pp-ch{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 18px;border-bottom:1px solid var(--v2-line,#334155)}
  .pp-ch h2{margin:0;font:600 16px var(--v2-display,var(--font-display))}
  .pp-cb{padding:16px 18px}
  .pp-sub{font-size:13px;color:var(--v2-ink-2,#94a3b8);margin:2px 0 0;line-height:1.5}
  .pp-muted{color:var(--v2-ink-2,#94a3b8);font-size:14px;min-width:0;overflow-wrap:anywhere}
  .pp-eyb{font:600 12px var(--font-sans,inherit);letter-spacing:.08em;text-transform:uppercase;color:var(--v2-ink-2,#94a3b8)}
  .pp-big{font:700 28px var(--v2-display,var(--font-display));margin-top:4px;font-variant-numeric:tabular-nums}
  .pp-big span{font:500 13px var(--font-sans,inherit);color:var(--v2-ink-2,#94a3b8)}
  .pp-bar{height:6px;border-radius:999px;background:var(--v2-bg-2,#334155);overflow:hidden;margin-top:10px}
  .pp-bar i{display:block;height:100%;border-radius:999px;background:var(--v2-ink-2,#94a3b8)}.pp-bar i.y{background:var(--v2-yellow,#FFE600)}
  .pp-tiles4{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:16px}
  .pp-tiles4.in{gap:10px}
  .pp-tile{background:var(--v2-bg-2,#273449);border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:2px}
  .pp-tile span{font-size:12px;color:var(--v2-ink-2,#94a3b8)}.pp-tile b{font:700 20px var(--v2-display,var(--font-display));font-variant-numeric:tabular-nums}.pp-tile b.y{color:var(--v2-yellow,#FFE600)}
  .pp-tile em{font-style:normal;font-size:12px;color:var(--v2-ink-2,#94a3b8)}
  .pp-grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
  .pp-span2{grid-column:span 2;min-width:0}
  .pp-hist{margin-top:12px;display:flex;flex-direction:column;gap:6px}
  .pp-hrow{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--v2-ink-2,#94a3b8)}
  .pp-hrow i{width:8px;height:8px;border-radius:50%;background:var(--v2-line,#475569)}.pp-hrow.now i{background:var(--v2-yellow,#FFE600)}.pp-hrow.now{color:var(--v2-ink-0,#f1f5f9)}
  .pp-hrow b{margin-left:auto}
  .pp-scroll{overflow-x:auto}
  .pp-row{display:grid;gap:12px;align-items:center;padding:0 18px;min-height:54px;border-bottom:1px solid rgba(255,255,255,.06)}
  .pp-row:last-child{border-bottom:0}
  .pp-h{min-height:42px;font:600 12px var(--font-sans,inherit);letter-spacing:.08em;text-transform:uppercase;color:var(--v2-ink-2,#94a3b8)}
  .pp-row .r{text-align:right;justify-self:end}
  .pp-log{grid-template-columns:1.2fr 1fr 1fr 1fr 1fr 32px;min-width:620px}
  .pp-mp{grid-template-columns:1.5fr repeat(6,minmax(84px,1fr)) minmax(96px,1.1fr);min-width:860px}
  .pp-lv{grid-template-columns:1.4fr .6fr 2fr 1fr 1fr;min-width:620px}
  .pp-clm{grid-template-columns:1fr 1.2fr 2.4fr 1fr 1fr;min-width:660px;padding-top:10px;padding-bottom:10px}
  .pp-go{cursor:pointer;transition:background 120ms}.pp-go:hover{background:var(--v2-bg-2,rgba(51,65,85,.45))}.pp-go:hover .pp-arr{color:var(--v2-yellow,#FFE600)}
  .pp-go:focus-visible{outline:2px solid var(--v2-ink-0,#f1f5f9);outline-offset:-2px}
  .pp-arr{color:var(--v2-ink-2,#64748b);justify-self:end}
  .pp-num{font-family:var(--v2-display,var(--font-display));font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
  .pp-num.strong{font-weight:700}.pp-num.neg,.neg{color:var(--danger,#EF4444)}
  .pp-chip{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font:600 12px var(--font-sans,inherit);white-space:nowrap}
  .pp-chip::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
  .pp-chip.s{background:var(--success-soft,rgba(16,185,129,.12));color:var(--success,#10B981)}
  .pp-chip.w{background:var(--warning-soft,rgba(245,158,11,.12));color:var(--warning,#F59E0B)}
  .pp-chip.d{background:var(--danger-soft,rgba(239,68,68,.12));color:var(--danger,#EF4444)}
  .pp-chip.b{background:var(--blue-soft,rgba(59,130,246,.12));color:var(--blue,#3B82F6)}
  .pp-chip.m{background:var(--v2-bg-2,#334155);color:var(--v2-ink-1,#cbd5e1)}
  .pp-btn{min-height:36px;padding:0 12px;border-radius:10px;border:1px solid var(--v2-line,#475569);background:transparent;color:var(--v2-ink-0,#f1f5f9);font:600 13px var(--font-sans,inherit);display:inline-flex;gap:6px;align-items:center;cursor:pointer;text-decoration:none;transition:background 120ms}
  .pp-btn:hover{background:var(--v2-bg-2,#334155)}
  .pp-btn.y{background:var(--v2-yellow,#FFE600);border-color:var(--v2-yellow,#FFE600);color:var(--accent-fg,#0f172a)}.pp-btn.y:hover{background:var(--accent-hover,#F0D800)}
  .pp-btn:focus-visible{outline:2px solid var(--v2-ink-0,#f1f5f9);outline-offset:2px}
  .pp-list{display:flex;flex-direction:column}
  .pp-li{display:flex;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.06);font-size:14px}
  .pp-li:last-child{border-bottom:0}.pp-li>span:first-child{color:var(--v2-ink-2,#94a3b8)}
  .pp-li .w,.pp-li em.w{color:var(--warning,#F59E0B);font-style:normal}
  .pp-empty{padding:24px;text-align:center;color:var(--v2-ink-2,#94a3b8);display:flex;gap:8px;justify-content:center;align-items:center}
  .pp-spin{animation:spin 1s linear infinite}
  @media (max-width:900px){.pp-grid3{grid-template-columns:1fr}.pp-span2{grid-column:auto}}
`
