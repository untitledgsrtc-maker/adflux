// src/components/incentives/MyPayView.jsx
//
// Phase 797 - rep "My pay" view (design board MyPayV2), the second half of
// /my-performance. Phone-first. Every rupee comes from compute_monthly_salary
// (the same function as People -> Monthly pay and the person page), so the rep
// and the admin always see the same net pay. Display only.

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { istCurrentMonthYM } from '../../utils/istDate'
import V2Hero from '../v2/V2Hero'
import SalarySlipsCard from './SalarySlipsCard'

const inr = n => '₹' + new Intl.NumberFormat('en-IN').format(Math.round(Number(n) || 0))
const ymShift = (ym, d) => { const [y, m] = ym.split('-').map(Number); const i = y * 12 + m - 1 + d; return `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}` }
const monthName = (ym, long) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: long ? 'long' : 'short', year: 'numeric', timeZone: 'UTC' }) }
const lastDay = ym => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}` }
const SELLERS = ['sales', 'telecaller']

export default function MyPayView() {
  const profile = useAuthStore(s => s.profile)
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')
  const nowYm = istCurrentMonthYM()

  useEffect(() => {
    if (!profile?.id) return
    let off = false
    const months = [0, -1, -2, -3].map(k => ymShift(nowYm, k))
    Promise.all([
      ...months.map(ym => { const [y, m] = ym.split('-').map(Number); return supabase.rpc('compute_monthly_salary', { p_user_id: profile.id, p_year: y, p_month: m }) }),
      supabase.from('salary_payouts').select('month_year, amount_paid, is_full_payment').eq('user_id', profile.id).in('month_year', months),
      supabase.from('daily_ta').select('km_traveled').eq('user_id', profile.id).gte('ta_date', `${nowYm}-01`).lte('ta_date', lastDay(nowYm)),
      supabase.from('monthly_sales_data').select('new_client_revenue, renewal_revenue').eq('staff_id', profile.id).eq('month_year', nowYm).maybeSingle(),
      supabase.from('staff_incentive_profiles').select('new_client_rate, join_date').eq('user_id', profile.id).maybeSingle(),
    ]).then(res => {
      if (off) return
      if (res[0].error) { setErr(res[0].error.message); return }
      const pay = {}
      for (const p of res[4].data || []) { const o = pay[p.month_year] || (pay[p.month_year] = { paid: 0, full: false }); o.paid += Number(p.amount_paid) || 0; if (p.is_full_payment) o.full = true }
      setD({
        months: months.map((ym, i) => ({ ym, ...(res[i].data || {}) })),
        pay,
        km: (res[5].data || []).reduce((a, r) => a + (Number(r.km_traveled) || 0), 0),
        // sales figure: monthly_sales_data is self-readable for sales only (telecaller gets nothing back)
        salesLoaded: !res[6].error && res[6].data != null,
        sales: (Number(res[6].data?.new_client_revenue) || 0) + (Number(res[6].data?.renewal_revenue) || 0),
        joinYm: res[7].data?.join_date ? String(res[7].data.join_date).slice(0, 7) : null,
        newRate: Number(res[7].data?.new_client_rate ?? 0.05),
      })
    }).catch(e => { if (!off) setErr(e?.message || 'network error') })
    return () => { off = true }
  }, [profile?.id, nowYm])

  if (err) return <div className="mp-err" role="alert">Could not load your pay: {err}<style>{CSS}</style></div>
  if (!d) return <div className="mp-card mp-empty"><Loader2 size={18} strokeWidth={1.6} className="mp-spin" /> Working out your pay…<style>{CSS}</style></div>

  const c = d.months[0]
  const salary = Number(c.monthly_salary) || 0
  const threshold = salary * 2   // incentive starts after 2 x salary (utils/incentiveCalc.js)
  const seller = SELLERS.includes(profile?.role)
  const showProgress = profile?.role === 'sales' && d.salesLoaded
  const status = (ym, net) => {
    const p = d.pay[ym] || { paid: 0, full: false }
    if (!(Number(net) > 0) && !p.paid) return ['m', 'Nothing due']
    if (p.full) return ['s', 'Paid']
    if (p.paid > 0) return ['w', `Part paid · ${inr(p.paid)}`]
    return ['w', 'To pay']
  }
  const lines = [
    [`Base (70% of ${inr(salary)})`, c.base],
    [`Variable · score ${Math.round(Number(c.score_pct) || 0)}%`, c.variable],
    ...(seller || Number(c.incentive) ? [['Incentive', c.incentive]] : []),   // managers: override counts in net
    [`Travel · ${Math.round(d.km)} km`, c.ta_da],
  ]
  const cut = Number(c.unpaid_deduction) || 0

  return (
    <div className="mp">
      <V2Hero eyebrow={`${monthName(nowYm, true)} · so far`} value={inr(c.net_payable)} label="Net pay if the month ended today" accent />

      <div className="mp-card">
        {lines.map(([k, v]) => (
          <div key={k} className="mp-row"><span>{k}</span><b className={Number(v) ? '' : 'dash'}>{inr(v)}</b></div>
        ))}
        <div className="mp-row"><span>Leave cut{Number(c.leave_days_unpaid) > 0 ? ` · ${Number(c.leave_days_unpaid)} day${Number(c.leave_days_unpaid) === 1 ? '' : 's'}` : ''}</span><b className={cut ? 'neg' : 'dash'}>{cut ? `−${inr(cut)}` : inr(0)}</b></div>
        <div className="mp-row t"><span>Net pay</span><b>{inr(c.net_payable)}</b></div>
      </div>

      {showProgress && threshold > 0 && (
        <div className="mp-card">
          {d.sales < threshold ? (<>
            <div className="mp-split"><b>To start incentive</b><span className="mp-muted">{inr(d.sales)} of {inr(threshold)}</span></div>
            <div className="mp-bar"><i style={{ width: `${Math.min(100, (d.sales / threshold) * 100)}%` }} /></div>
            <span className="mp-muted">{inr(threshold - d.sales)} more sales this month · then {Math.round(d.newRate * 1000) / 10}% on new clients</span>
          </>) : (<>
            <div className="mp-split"><b>Incentive started</b><span className="mp-muted">{inr(d.sales)} sales this month</span></div>
            <div className="mp-bar"><i className="g" style={{ width: '100%' }} /></div>
            <span className="mp-muted">You passed {inr(threshold)} (2 × salary). Incentive this month so far: {inr(c.incentive)}</span>
          </>)}
        </div>
      )}

      <div className="mp-card">
        <div className="mp-eyb">Past months</div>
        {d.months.slice(1).filter(m => !d.joinYm || m.ym >= d.joinYm).map(m => {
          const st = status(m.ym, m.net_payable)
          return (
            <div key={m.ym} className="mp-row">
              <span>{monthName(m.ym)}</span>
              <span className="mp-right"><b>{inr(m.net_payable)}</b><span className={`mp-chip ${st[0]}`}>{st[1]}</span></span>
            </div>
          )
        })}
      </div>

      <SalarySlipsCard />
      <style>{CSS}</style>
    </div>
  )
}

const CSS = `
  .mp{display:flex;flex-direction:column;gap:14px;max-width:560px}
  .mp-card{background:var(--v2-bg-1,var(--surface));border:1px solid var(--v2-line,var(--border));border-radius:14px;padding:14px 16px;display:flex;flex-direction:column;gap:6px}
  .mp-row{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.06);font-size:14px;color:var(--v2-ink-1,#cbd5e1)}
  .mp-row:last-child{border-bottom:0}
  .mp-row b{font:600 15px var(--v2-display,var(--font-display));font-variant-numeric:tabular-nums;color:var(--v2-ink-0,#f1f5f9);white-space:nowrap}
  .mp-row b.dash{color:var(--v2-ink-2,#94a3b8)}.mp-row b.neg{color:var(--danger,#EF4444)}
  .mp-row.t{padding-top:12px;border-top:1px solid var(--v2-line,#334155);border-bottom:0}
  .mp-row.t span{font-weight:700;color:var(--v2-ink-0,#f1f5f9)}.mp-row.t b{font-size:18px;font-weight:700}
  .mp-split{display:flex;justify-content:space-between;gap:12px;font-size:14px}
  .mp-muted{font-size:13px;color:var(--v2-ink-2,#94a3b8)}
  .mp-bar{height:8px;border-radius:999px;background:var(--v2-bg-2,#334155);overflow:hidden;margin:6px 0}
  .mp-bar i{display:block;height:100%;border-radius:999px;background:var(--v2-ink-2,#94a3b8);transition:width 600ms cubic-bezier(.2,.8,.2,1)}
  .mp-bar i.g{background:var(--success,#10B981)}
  .mp-eyb{font:600 12px var(--font-sans,inherit);letter-spacing:.08em;text-transform:uppercase;color:var(--v2-ink-2,#94a3b8);margin-bottom:2px}
  .mp-right{display:inline-flex;align-items:center;gap:8px}
  .mp-chip{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;font:600 12px var(--font-sans,inherit);white-space:nowrap}
  .mp-chip::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
  .mp-chip.s{background:var(--success-soft,rgba(16,185,129,.12));color:var(--success,#10B981)}
  .mp-chip.m{background:var(--v2-bg-2,#334155);color:var(--v2-ink-1,#cbd5e1)}
  .mp-chip.w{background:var(--warning-soft,rgba(245,158,11,.12));color:var(--warning,#F59E0B)}
  .mp-empty{align-items:center;flex-direction:row;justify-content:center;color:var(--v2-ink-2,#94a3b8);padding:24px}
  .mp-err{padding:12px 14px;border-radius:10px;background:var(--danger-soft,rgba(239,68,68,.12));color:var(--danger,#EF4444);font-size:13px}
  .mp-spin{animation:mpSpin 1s linear infinite}@keyframes mpSpin{to{transform:rotate(360deg)}}
  @media (prefers-reduced-motion:reduce){.mp-bar i{transition:none}}
`
