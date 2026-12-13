// src/pages/v2/TcPayV2.jsx
//
// Telecaller redesign step 2 - "My Pay" (design: _design_reference/telecaller_minimal.html perf()).
// New address /tc/pay, beside the current /my-performance (unchanged). Display only:
// every number comes from the same sources the current pages use
// (compute_monthly_salary, score_history, tc_weekly_stats, monthly_sales_data,
// staff_incentive_profiles, quotes/payments, hr_offers). Nothing is written.

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2, Plus, FileText } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { useOffers } from '../../hooks/useOffers'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { calculateIncentive } from '../../utils/incentiveCalc'
import { istCurrentMonthYM, istTodayISO } from '../../utils/istDate'
import { openExternalUrl } from '../../utils/openExternal'
import TcLeaveSheet from '../../components/tc/TcLeaveSheet'
import ProfilePicUploader from '../../components/profile/ProfilePicUploader'
import SalarySlipsCard from '../../components/incentives/SalarySlipsCard'
import { toastSuccess } from '../../components/v2/Toast'
import TcBar from '../../components/tc/TcBar'
import { isSalesNew } from '../../utils/salesTrial'
import '../../styles/tc-new.css'

const inr = n => '₹' + new Intl.NumberFormat('en-IN').format(Math.round(Number(n) || 0))
const ymShift = (ym, d) => { const [y, m] = ym.split('-').map(Number); const i = y * 12 + m - 1 + d; return `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}` }
const monthName = (ym, style = 'long') => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: style, year: 'numeric', timeZone: 'UTC' }) }
const monthShort = ym => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' }) }
const pct = (a, b) => (b > 0 ? Math.max(0, Math.min(100, Math.round((a / b) * 100))) : 0)
// every type the leave form saves (RepDayTools LEAVE_TYPES) plus older ones
const LEAVE_TYPE = { personal: 'Personal', sick: 'Sick', vacation: 'Vacation', bereavement: 'Bereavement', other: 'Other', casual: 'Casual', emergency: 'Emergency' }
const salaryFor = (uid, ym) => { const [y, m] = ym.split('-').map(Number); return supabase.rpc('compute_monthly_salary', { p_user_id: uid, p_year: y, p_month: m }) }

export default function TcPayV2() {
  const profile = useAuthStore(s => s.profile)
  const sales = isSalesNew(profile)
  const { fetchMyOffer } = useOffers()
  const nowYm = istCurrentMonthYM()
  const navigate = useNavigate()
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')
  const [month, setMonth] = useState(nowYm)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const [tick, setTick] = useState(0)
  useAutoRefresh(() => setTick(t => t + 1), { enabled: !!profile?.id, userId: profile?.id })

  useEffect(() => {
    if (!profile?.id) return
    let off = false
    const uid = profile.id
    const months6 = [-5, -4, -3, -2, -1, 0].map(k => ymShift(nowYm, k))
    ;(async () => {
      const [cur, prev, hist, weekly, sales, sip, sett, camps, myQuotes, offer, lv, meets] = await Promise.all([
        salaryFor(uid, nowYm),
        salaryFor(uid, ymShift(nowYm, -1)),
        supabase.rpc('score_history', { p_user_id: uid, p_months_back: 6 }),
        supabase.rpc('tc_weekly_stats', { p_user_id: uid }),
        supabase.from('monthly_sales_data').select('month_year, new_client_revenue, renewal_revenue').eq('staff_id', uid).order('month_year', { ascending: false }).limit(12),
        supabase.from('staff_incentive_profiles').select('*').eq('user_id', uid).maybeSingle(),
        supabase.from('incentive_settings').select('*').limit(1).maybeSingle(),
        supabase.from('quotes').select('id, quote_number, client_name, total_amount, campaign_end_date').eq('created_by', uid).eq('status', 'won').gte('campaign_end_date', istTodayISO()).order('campaign_end_date', { ascending: true }),
        supabase.from('quotes').select('id, status, revenue_type, subtotal').eq('created_by', uid),
        fetchMyOffer(),
        supabase.from('leaves').select('id, leave_date, leave_type, status, is_half_day, is_paid_request').eq('user_id', uid).order('leave_date', { ascending: false }).limit(50),
        // sales: meetings a day this month = the score's own counts (daily_performance)
        profile.team_role === 'telecaller' ? Promise.resolve({ data: null })
          : supabase.from('daily_performance').select('meetings_done, meetings_target').eq('user_id', uid).eq('is_excluded', false).gte('work_date', `${nowYm}-01`).order('work_date'),
      ])
      if (off) return
      if (cur.error) { setErr(cur.error.message); return }
      // open pipeline + won-not-settled, same rule as components/incentives/MyPerformance.jsx
      const qs = myQuotes.data || []
      let finalSet = new Set()
      if (qs.length) {
        const { data: fp } = await supabase.from('payments').select('quote_id').eq('approval_status', 'approved').eq('is_final_payment', true).in('quote_id', qs.map(q => q.id))
        finalSet = new Set((fp || []).map(p => p.quote_id))
      }
      if (off) return
      const pipe = { newRev: 0, renRev: 0 }
      for (const q of qs) {
        const open = !['lost', 'won'].includes(q.status)
        const wonUnsettled = q.status === 'won' && !finalSet.has(q.id)
        if (!open && !wonUnsettled) continue
        if (q.revenue_type === 'renewal') pipe.renRev += Number(q.subtotal) || 0
        else pipe.newRev += Number(q.subtotal) || 0
      }
      setD({
        cur: cur.data || {}, prev: prev.data || {},
        hist: hist.data || [], weekly: Array.isArray(weekly.data) ? (weekly.data[0] || null) : (weekly.data || null),
        sales: sales.data || [], sip: sip.data || null, sett: sett.data || null,
        camps: camps.data || [], pipe, offer: offer?.data || null, months6, leaves: lv.data || [], meets: meets.data,
      })
    })().catch(e => { if (!off) setErr(e?.message || 'network error') })
    return () => { off = true }
  }, [profile?.id, nowYm, tick, fetchMyOffer])

  if (err) return <div className="tcn pg"><TcBar title="My Pay" back={['/tc/me', 'Back to Me']} /><div className="err" role="alert">Could not load your pay: {err}<button type="button" onClick={() => { setErr(''); setTick(t => t + 1) }}>Try again</button></div></div>
  if (!d) return <div className="tcn pg"><TcBar title="My Pay" back={['/tc/me', 'Back to Me']} /><div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /><span>Working out your pay…</span></div></div>

  const c = d.cur
  const salary = Number(d.sip?.monthly_salary) || Number(c.monthly_salary) || 0
  const scorePct = Math.round(Number(c.score_pct) || 0)
  const payNow = (Number(c.base) || 0) + (Number(c.variable) || 0)
  const cfg = {
    monthlySalary: salary,
    salesMultiplier: Number(d.sip?.sales_multiplier) || Number(d.sett?.default_multiplier) || 5,
    newClientRate: d.sip?.new_client_rate ?? d.sett?.new_client_rate ?? 0.05,
    renewalRate: d.sip?.renewal_rate ?? d.sett?.renewal_rate ?? 0.02,
    flatBonus: d.sip?.flat_bonus ?? d.sett?.default_flat_bonus ?? d.sett?.flat_bonus ?? 10000,
  }
  const target = salary * cfg.salesMultiplier
  const threshold = salary * 2
  const salesOf = ym => d.sales.find(r => r.month_year === ym)
  const md = salesOf(month)
  const newRev = Number(md?.new_client_revenue) || 0
  const renRev = Number(md?.renewal_revenue) || 0
  const total = newRev + renRev
  const earned = calculateIncentive({ ...cfg, newClientRevenue: newRev, renewalRevenue: renRev })
  const proposed = calculateIncentive({ ...cfg, newClientRevenue: newRev + d.pipe.newRev, renewalRevenue: renRev + d.pipe.renRev })
  const joinYm = d.sip?.join_date ? String(d.sip.join_date).slice(0, 7) : null
  const monthOpts = Array.from({ length: 6 }, (_, i) => ymShift(nowYm, -i)).filter(m => !joinYm || m >= joinYm)

  // chart: score from score_history, pay = 70% fixed + 30% x score, business = sales / target
  const scoreBy = {}
  for (const h of d.hist) scoreBy[String(h.month_start).slice(0, 7)] = Number(h.avg_score_pct) || 0
  const M = d.months6
  const sc = M.map(m => Math.min(100, scoreBy[m] ?? 0))
  const payL = sc.map(v => 70 + 0.3 * v)
  const biz = M.map(m => { const r = salesOf(m); return pct((Number(r?.new_client_revenue) || 0) + (Number(r?.renewal_revenue) || 0), target) })
  const W = 300, H = 120
  const px = i => 40 + i * (W - 52) / (M.length - 1)
  const py = v => 14 + (100 - v) / 100 * (H - 14)
  const lines = [
    ['Pay', payL, 'var(--v2-green)', <><span className="num">{inr(payNow)}</span> of <span className="num">{inr(salary)}</span></>],
    ['Business', biz, 'var(--v2-amber)', <><span className="num">{inr(total)}</span> of <span className="num">{inr(target)}</span></>],
    ['Score', sc, 'var(--v2-blue)', `${scorePct}%`],
  ]

  const w = d.weekly
  const tc = profile?.team_role === 'telecaller'
  const mRows = d.meets || []
  const mPerDay = mRows.length ? Math.round(mRows.reduce((a, r) => a + (Number(r.meetings_done) || 0), 0) / mRows.length * 10) / 10 : 0
  const mAim = Number(mRows[mRows.length - 1]?.meetings_target) || 5
  const connect = Math.round(Number(w?.connect_pct) || 0)
  const connectAim = Number(w?.connect_target_pct) || 30
  const quotesWk = Number(w?.quotes_count) || 0
  const quotesAim = Number(w?.quotes_target) || 2
  const C = 2 * Math.PI * 38
  const perDay = salary / 26
  const prevYm = ymShift(nowYm, -1)
  const prevDays = Number(d.prev.leave_days_unpaid) || 0
  const daysLeft = end => Math.round((new Date(end + 'T00:00:00') - new Date(istTodayISO() + 'T00:00:00')) / 86400000)

  return (
    <div className="tcn pg-wide">
      <TcBar title="My Pay" sub={monthName(nowYm)} back={['/tc/me', 'Back to Me']} />
      <div style={{ marginBottom: 12 }}><ProfilePicUploader /></div>   {/* own photo lives with pay, leave and offer (owner, 13 Dec 2026) */}
      <div className="pay-cols">
        <div>
          <div className="panel">
            <div className="score">
              <div className="donut">
                <svg viewBox="0 0 88 88" aria-hidden="true">
                  <circle cx="44" cy="44" r="38" stroke="var(--tcn-line-2)" />
                  <circle cx="44" cy="44" r="38" stroke="var(--v2-yellow, #FFE600)" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - Math.min(100, scorePct) / 100)} />
                </svg>
                <b className="num">{scorePct}%</b>
              </div>
              <p>Pay this month <b className="big num">{inr(payNow)}</b>
                <small>{scorePct >= 100 ? 'Full pay unlocked.' : `${inr(salary - payNow)} more if your score reaches 100%.`} {tc ? 'Score = answered calls (10 sec or more) ÷ your daily target.' : `Score = meetings done ÷ ${mAim} a day.`}</small></p>
            </div>
          </div>

          <div className="panel">
            <h3>Score, pay and business<span>last 6 months</span></h3>
            <svg className="chart" viewBox={`0 0 ${W} ${H + 20}`} role="img" aria-label={`${monthName(nowYm)}: score ${scorePct}%, pay ${inr(payNow)} of ${inr(salary)}, business ${inr(total)} of ${inr(target)} target.`}>
              {[0, 50, 100].map(v => <g key={v}><line x1="34" x2={W} y1={py(v)} y2={py(v)} className="gl" /><text x="0" y={py(v) + 4} className="cx">{v}%</text></g>)}
              {lines.map(([n, data, col]) => (
                <g key={n}>
                  <polyline points={data.map((v, i) => `${px(i)},${py(v)}`).join(' ')} fill="none" stroke={col} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={n === 'Score' ? '6 5' : undefined} />
                  {data.map((v, i) => <circle key={i} cx={px(i)} cy={py(v)} r={i === M.length - 1 ? 4.5 : 3} fill={col} />)}
                </g>
              ))}
              {M.map((m, i) => <text key={m} x={px(i)} y={H + 16} textAnchor="middle" className="cx">{monthShort(m)}</text>)}
            </svg>
            <p className="lead-in" style={{ margin: '6px 0 0' }}>Each line is out of its own full mark.</p>
            <div className="legend">{lines.map(([n, , col, v]) => <div key={n}><i style={{ background: col }} /><span>{n}</span><b>{v}</b></div>)}</div>
          </div>

          <div className="sgrid">
            {tc ? <div className="stat"><span>Picked up</span><b className="num" style={{ color: connect >= connectAim ? 'var(--v2-green)' : 'var(--v2-amber)' }}>{connect}%</b><small>aim {connectAim}%</small></div>
              : <div className="stat"><span>Meetings a day</span><b className="num" style={{ color: mPerDay >= mAim ? 'var(--v2-green)' : 'var(--v2-amber)' }}>{mPerDay}</b><small>aim {mAim}</small></div>}
            <div className="stat"><span>Quotes · week</span><b className="num">{quotesWk}</b><small style={quotesWk >= quotesAim ? { color: 'var(--v2-green)' } : undefined}>aim {quotesAim}{quotesWk >= quotesAim ? ' · done' : ''}</small></div>
          </div>

          <div className="panel">
            <h3>Sales
              <select className="msel" aria-label="Month" value={month} onChange={e => setMonth(e.target.value)}>
                {monthOpts.map(m => <option key={m} value={m}>{monthName(m, 'short')}</option>)}
              </select>
            </h3>
            <div className="prog"><div className="pl"><span>To incentive start · <span className="num">{inr(threshold)}</span></span><b className="num">{pct(total, threshold)}%</b></div><div className="pt"><i style={{ width: `${pct(total, threshold)}%` }} /></div></div>
            <div className="prog"><div className="pl"><span>To target · <span className="num">{inr(target)}</span></span><b className="num">{pct(total, target)}%</b></div><div className="pt"><i style={{ width: `${pct(total, target)}%` }} /></div></div>
            <div className="kv"><span>New clients</span><b className="num">{inr(newRev)}</b></div>
            <div className="kv"><span>Renewals</span><b className="num">{inr(renRev)}</b></div>
            <div className="kv total"><span>Total</span><b className="num">{inr(total)}</b></div>
            <div className="kv"><span>Incentive earned</span><b>{earned.incentive > 0 ? <span className="num">{inr(earned.incentive)}</span> : 'None yet'}</b></div>
            {month === nowYm && <div className="kv"><span>If open quotes close</span><b className="num">{inr(proposed.incentive)}</b></div>}
          </div>

          <div className="panel">
            <h3>My active campaigns<span>{d.camps.length}</span></h3>
            {d.camps.length === 0
              ? <p className="lead-in" style={{ margin: 0 }}>No running campaigns right now.</p>
              : <div className="list flat">{d.camps.map(q => {
                  const left = daysLeft(q.campaign_end_date)
                  return (
                    <div key={q.id} className="row">
                      <div className="tx"><b>{q.client_name}</b>
                        <span><span className="num">{q.quote_number}</span> · ends {new Date(q.campaign_end_date + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · <span style={{ color: left <= 7 ? 'var(--danger)' : 'var(--v2-green)' }}>{left} day{left === 1 ? '' : 's'} left</span></span></div>
                      <b className="num">{inr(q.total_amount)}</b>
                    </div>
                  )
                })}</div>}
          </div>
        </div>

        <div>
          <div className="panel">
            <h3>My offer<span>per month</span></h3>
            <div className="kv"><span>Monthly salary</span><b className="num">{inr(salary)}</b></div>
            <div className="kv"><span>Fixed part (70%)</span><b className="num">{inr(salary * 0.7)}</b></div>
            <div className="kv"><span>Score-linked part (30%)</span><b className="num">{inr(salary * 0.3)}</b></div>
            {/* Full offer page (letter, TA/DA, leave rules); left the telecaller menu in Phase 809 */}
            <button type="button" className="sec" style={{ width: '100%', marginTop: 12 }} onClick={() => navigate('/my-offer')}><FileText size={16} strokeWidth={1.6} />Open my offer</button>
          </div>

          <div className="panel">
            <h3>Incentive<span>on sales you close</span></h3>
            <div className="kv"><span>{sales ? 'Monthly target' : 'Monthly sales target'}</span><b className="num">{inr(target)}</b></div>
            <div className="kv"><span>New client</span><b>{Math.round(cfg.newClientRate * 1000) / 10}%</b></div>
            <div className="kv"><span>Renewal</span><b>{Math.round(cfg.renewalRate * 1000) / 10}%</b></div>
          </div>

          <div className="panel">
            <h3>Leave<span>unpaid leave cuts pay</span></h3>
            <div className="kv"><span>{monthName(nowYm, 'long').split(' ')[0]} so far</span><b>{Number(c.leave_days_unpaid) || 0} day{Number(c.leave_days_unpaid) === 1 ? '' : 's'}</b></div>
            {prevDays > 0 && <div className="kv"><span>{monthName(prevYm, 'long').split(' ')[0]} · {prevDays} unpaid day{prevDays === 1 ? '' : 's'}</span><b><span className="num">{inr(d.prev.unpaid_deduction)}</span> cut</b></div>}
            <p className="lead-in" style={{ margin: '8px 0 10px' }}>One unpaid day = salary ÷ 26 = <span className="num">{inr(perDay)}</span>.</p>
            <button type="button" className="sec" style={{ width: '100%' }} onClick={() => setLeaveOpen(true)}><Plus size={16} strokeWidth={1.6} />Request leave</button>
            {d.leaves.length > 0 && <div className="list" style={{ marginTop: 10 }}>{d.leaves.map(r => {
              const tag = sales && r.status === 'approved' ? ['Approved', 't-green'] : r.status === 'pending' ? ['Waiting for HR', 't-cb'] : r.status === 'rejected' ? ['Not approved', 't-rose'] : r.is_paid_request ? ['Paid', 't-green'] : ['Unpaid', 't-old']
              return (
                <div key={r.id} className="row">
                  <div className="tx"><b>{new Date(r.leave_date + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</b><span>{sales && r.status === 'approved' ? `${r.is_paid_request ? 'Paid' : 'Unpaid'} · ` : ''}{LEAVE_TYPE[r.leave_type] || 'Leave'}{r.is_half_day ? ' · half day' : sales ? ' · 1 day' : ''}</span></div>
                  <span className={`tag ${tag[1]}`}>{tag[0]}</span>
                </div>
              )
            })}</div>}
          </div>

          <SalarySlipsCard key={`slip-${tick}`} />
          <div style={{ height: 14 }} />
          {d.offer?.offer_pdf_url && (
            <button type="button" className="viewall" onClick={() => openExternalUrl(d.offer.offer_pdf_url)}><FileText size={16} strokeWidth={1.6} />View offer letter</button>
          )}

          <div className="panel">
            <h3>Last 12 months<span>sales and incentive</span></h3>
            {d.sales.filter(r => (Number(r.new_client_revenue) || 0) + (Number(r.renewal_revenue) || 0) > 0).length === 0
              ? <p className="lead-in" style={{ margin: 0 }}>No payments yet. Incentive is added when a client's final payment is recorded.</p>
              : d.sales.map(r => {
                  const t = (Number(r.new_client_revenue) || 0) + (Number(r.renewal_revenue) || 0)
                  if (!t) return null
                  const inc = calculateIncentive({ ...cfg, newClientRevenue: Number(r.new_client_revenue) || 0, renewalRevenue: Number(r.renewal_revenue) || 0 }).incentive
                  return <div key={r.month_year} className="kv"><span>{monthName(r.month_year, 'short')} · <span className="num">{inr(t)}</span></span><b className="num">{inc > 0 ? inr(inc) : 'No incentive'}</b></div>
                })}
          </div>
        </div>
      </div>

      {leaveOpen && profile?.id && (
        <TcLeaveSheet userId={profile.id} onClose={() => setLeaveOpen(false)}
          onSaved={() => { toastSuccess('Leave request sent. HR or admin will approve.'); setLeaveOpen(false); setTick(t => t + 1) }} />
      )}
    </div>
  )
}
