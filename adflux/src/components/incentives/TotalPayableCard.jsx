// src/components/incentives/TotalPayableCard.jsx
//
// Phase 34Z.38 — single "Total Payable This Month" summary.
//
// Owner directive (15 May 2026):
//   "I also want summary of total salary payable at last
//    BASE SALARY + VARIABLE SALARY + INCENTIVE THIS MONTH + TA/DA"
//
// Renders below the score + revenue cards on /my-performance.
//
// Buckets (each line + grand total):
//   1. Base salary (70% of fixed monthly, from monthly_score RPC)
//   2. Variable salary (30% × score%, from monthly_score RPC)
//   3. Incentive earned (from calculateIncentive on monthly_sales_data,
//      uses Proposed when nothing's been final-paid yet so the rep
//      sees the forecast not just ₹0)
//   4. TA / DA — daily_ta.total_amount summed for current month +
//      approved ta_da_requests.claim_amount/km. Pending claims listed
//      as a hint but not added to total.
//
// All four sourced via Supabase reads — no new RPC.

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { formatCurrency } from '../../utils/formatters'
import { calculateIncentive } from '../../utils/incentiveCalc'
import { useIncentive } from '../../hooks/useIncentive'
import { istCurrentMonthYM, istCurrentMonthLabel } from '../../utils/istDate'

// Phase 163 (Issue 2) — anchor the month to IST, not the device clock.
// The old `new Date().toISOString().slice(0,10)` resolved the previous
// month for the first ~5.5h of the 1st (UTC) and on any non-IST phone,
// so the card pulled last month's salary/incentive at the boundary.
// `istCurrentMonthYM()` is always Asia/Kolkata. (Day-count math via
// `new Date(y, m, 0)` is timezone-independent — a month's length is fixed.)
const monthStart = () => `${istCurrentMonthYM()}-01`
const monthEnd = () => {
  const [y, m] = istCurrentMonthYM().split('-').map(Number)
  const lastDay = new Date(y, m, 0).getDate()
  return `${istCurrentMonthYM()}-${String(lastDay).padStart(2, '0')}`
}
const monthKey = () => istCurrentMonthYM()

export default function TotalPayableCard() {
  const profile = useAuthStore(s => s.profile)
  const { settings, fetchSettings, fetchProfileForUser } = useIncentive()
  const [loading, setLoading] = useState(true)
  const [data, setData] = useState({
    base: 0, variable: 0, variableCap: 0,
    incentive: 0, incentiveProposed: 0,
    taAuto: 0, taDaApproved: 0, taDaPending: 0,
    pendingCount: 0,
  })
  const [payouts, setPayouts] = useState([])   // Phase 778: salary payments received

  useEffect(() => {
    let cancelled = false
    async function load() {
      if (!profile?.id) return
      setLoading(true)
      await fetchSettings()
      const { data: myProfile } = await fetchProfileForUser(profile.id)

      const ms = monthStart()
      const me = monthEnd()
      const mk = monthKey()
      // Phase 36.12 — call compute_monthly_salary RPC. Single source
      // of truth for base + variable + incentive + ta_da + leave
      // deduction + net_payable. Replaces the client-side math that
      // (a) re-implemented base/variable from monthly_score and
      // (b) forgot to subtract unpaid-leave deduction entirely.
      // Phase 163 (Issue 2) — IST month, not device-local (see helpers above).
      const [year, month] = istCurrentMonthYM().split('-').map(Number)

      const [salaryRes, tdaRes, msdRes, payRes] = await Promise.all([
        supabase.rpc('compute_monthly_salary', {
          p_user_id: profile.id,
          p_year: year,
          p_month: month,
        }),
        // Pending claims still surfaced as a hint (RPC only counts
        // approved). Same query as before, narrowed to pending.
        supabase.from('ta_da_requests')
          .select('claim_amount, claim_km')
          .eq('user_id', profile.id)
          .eq('status', 'pending')
          .gte('claim_date', ms).lte('claim_date', me),
        supabase.from('monthly_sales_data')
          .select('new_client_revenue, renewal_revenue')
          .eq('staff_id', profile.id).eq('month_year', mk).maybeSingle(),
        // Phase 778: own salary payments (Phase 37 RLS: rep reads own rows)
        supabase.from('salary_payouts')
          .select('month_year, amount_paid, is_full_payment')
          .eq('user_id', profile.id)
          .order('month_year', { ascending: false })
          .limit(24),
      ])
      if (cancelled) return

      const salary = salaryRes.data || {}
      const base = Number(salary.base || 0)
      const variable = Number(salary.variable || 0)
      // variable_cap not in RPC payload — compute from monthly_salary
      // (30% cap) for the muted-helper line.
      // Phase 593 - base is pro-rated from the joining date (monthly_score, Phase 585),
      // so derive the cap from it (30/70) to show the same cap as the score card.
      const variableCap = base > 0 ? Math.round(base * 0.30 / 0.70) : Number(myProfile?.monthly_salary || 0) * 0.30
      const taDaTotal = Number(salary.ta_da || 0)
      const leaveUnpaid = Number(salary.leave_days_unpaid || 0)
      const unpaidDeduction = Number(salary.unpaid_deduction || 0)
      const netPayable = Number(salary.net_payable || 0)

      // Incentive — RPC returns paid-out portion (incentive_payouts).
      // For forecast display, also run client-side calculateIncentive
      // so rep sees what they'd earn if the month closed today.
      let incentive = Number(salary.incentive || 0)
      let incentiveProposed = 0
      if (myProfile) {
        const cfg = {
          monthlySalary:    Number(myProfile.monthly_salary || 0),
          // Phase 163 (Issue 4) — match MyPerformance + IncentiveDashboard:
          // settings column is `default_multiplier` (not `sales_multiplier`),
          // and the canonical seeded new-client default is 0.05 (was 0.04 here,
          // the lone outlier → the two incentive figures on /my-performance
          // disagreed for a rep with no explicit rate).
          salesMultiplier:  Number(myProfile.sales_multiplier || settings?.default_multiplier || 5),
          newClientRate:    myProfile.new_client_rate ?? settings?.new_client_rate ?? 0.05,
          renewalRate:      myProfile.renewal_rate    ?? settings?.renewal_rate    ?? 0.02,
          flatBonus:        myProfile.flat_bonus      ?? settings?.default_flat_bonus ?? settings?.flat_bonus ?? 10000,
        }
        const earned = calculateIncentive({
          ...cfg,
          newClientRevenue: msdRes.data?.new_client_revenue || 0,
          renewalRevenue:   msdRes.data?.renewal_revenue    || 0,
        })
        incentiveProposed = Number(earned.incentive || 0)
        // If RPC paid-out is 0 but forecast non-zero, show forecast
        // so the rep isn't surprised at month-end.
        if (incentive === 0) incentive = incentiveProposed
      }

      const pendingRows = tdaRes.data || []
      const taDaPending = pendingRows
        .reduce((s, r) => s + Number(r.claim_amount || 0) + Number(r.claim_km || 0) * 3, 0)

      // Phase 778: one line per month (a month can have several part-payments)
      const byMonth = new Map()
      for (const p of payRes.data || []) {
        const m = byMonth.get(p.month_year) || { month_year: p.month_year, paid: 0, full: false }
        m.paid += Number(p.amount_paid || 0); m.full = m.full || !!p.is_full_payment
        byMonth.set(p.month_year, m)
      }
      setPayouts([...byMonth.values()].slice(0, 6))
      setData({
        base, variable, variableCap,
        incentive, incentiveProposed,
        taDaTotal,
        leaveUnpaid, unpaidDeduction, unpaidDivisor: Number(salary.unpaid_divisor || 26),
        lateHalf: Number(salary.late_half_days || 0),
        netPayable,
        taDaPending, pendingCount: pendingRows.length,
      })
      setLoading(false)
    }
    load()
    return () => { cancelled = true }
  }, [profile?.id, settings?.id])

  // Phase 101.A2 — agency = commission-only partner; no salary, no
  // base/variable/incentive/TA/DA math. Defense early-return AFTER
  // hooks so the grand-total card never renders even if a future
  // caller mounts this without the MyPerformanceV2 top-level
  // branch. Phase 101.A1 RPC already returns ok=false + zeros for
  // agency callers; this is belt-and-braces.
  if (profile?.role === 'agency') return null

  if (loading) {
    return (
      <div style={cardStyle}>
        <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} />
        <span style={{ marginLeft: 8, color: 'var(--text-muted)' }}>Computing total payable…</span>
      </div>
    )
  }

  // Phase 36.12 — grand total = NET from RPC (already deducts
  // unpaid leave). No client-side recompute.
  // Phase 778 (BRAND_GUIDELINES.md): net leads the card in Space Grotesk; the page's own hero keeps the one yellow.
  const grand = data.netPayable
  const monthName = (ym) => {
    const [y, m] = ym.split('-').map(Number)
    return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
  }

  return (
    <div style={{ marginTop: 14 }}>
      <div style={cardStyle}>
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', letterSpacing: '.14em', textTransform: 'uppercase' }}>
          My pay · {istCurrentMonthLabel()} so far
        </div>
        <div style={{ fontSize: 30, fontWeight: 700, fontFamily: 'var(--v2-display, "Space Grotesk", system-ui, sans-serif)', marginTop: 4 }}>
          {formatCurrency(grand)}
        </div>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>Net pay if the month ended today</div>
        <Row label="Base salary (70%)"            value={data.base} />
        <Row label="Variable salary (30%)"        value={data.variable} sub={data.variableCap > 0 ? `up to ${formatCurrency(data.variableCap)} by score` : null} />
        {/* Phase 54 F1: RPC incentive = paid-out portion; forecast shown as the sub-line. */}
        <Row
          label="Incentive"
          value={data.incentive}
          sub={data.incentiveProposed > 0 && data.incentiveProposed > data.incentive
            ? `Expected ${formatCurrency(data.incentiveProposed)} once sales close`
            : null}
          muted={data.incentive === 0 && data.incentiveProposed === 0 ? 'Not earned yet this month' : null}
        />
        <Row label="Travel (TA / DA)" value={data.taDaTotal} muted={data.pendingCount > 0 ? `${data.pendingCount} claim${data.pendingCount === 1 ? '' : 's'} waiting · ${formatCurrency(data.taDaPending)} not added yet` : null} />
        {data.unpaidDeduction > 0 && (
          <Row
            label="Leave cut"
            value={-data.unpaidDeduction}
            sub={`${data.leaveUnpaid} day${data.leaveUnpaid === 1 ? '' : 's'} · salary ÷ ${data.unpaidDivisor || 26}${data.lateHalf > 0 ? ` · incl. ${data.lateHalf} for check-in after 11:30` : ''}`}
            negative
          />
        )}
      </div>

      {payouts.length > 0 && (
        <div style={cardStyle}>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', letterSpacing: '.14em', textTransform: 'uppercase', marginBottom: 6 }}>
            Payments received
          </div>
          {payouts.map(p => (
            <div key={p.month_year} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px dashed var(--border)', fontSize: 14 }}>
              <span>{monthName(p.month_year)}</span>
              <span style={{ display: 'inline-flex', gap: 10, alignItems: 'center' }}>
                <b style={{ fontFamily: 'var(--v2-display, "Space Grotesk", sans-serif)' }}>{formatCurrency(p.paid)}</b>
                <span style={{
                  fontSize: 12, fontWeight: 600, padding: '2px 10px', borderRadius: 999,
                  background: p.full ? 'var(--success-soft, rgba(16,185,129,.12))' : 'var(--warning-soft, rgba(245,158,11,.12))',
                  color: p.full ? 'var(--success, #10B981)' : 'var(--warning, #F59E0B)',
                }}>{p.full ? 'Paid' : 'Part paid'}</span>
              </span>
            </div>
          ))}
        </div>
      )}

      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 10, lineHeight: 1.6 }}>
        An estimate: base and variable use today's score. Travel is GPS km × your city rate plus approved claims; claims waiting are added once approved.
      </div>
    </div>
  )
}

const cardStyle = {
  background: 'var(--v2-bg-1, var(--surface))',
  border: '1px solid var(--v2-line, var(--border))',
  borderRadius: 14,
  padding: 16,
  marginTop: 10,
}

function Row({ label, value, sub, muted, negative }) {
  // Phase 36.12 — `negative` prop renders the amount in danger red
  // for deduction lines (unpaid-leave deduction). Value is passed in
  // as a negative number (e.g. -404) so the sign shows.
  const displayValue = value < 0
    ? `- ${formatCurrency(Math.abs(value))}`
    : value > 0
      ? formatCurrency(value)
      : '—'
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'baseline',
      padding: '8px 0', borderBottom: '1px dashed var(--border)',
    }}>
      <div>
        <div style={{ fontSize: 13, color: 'var(--text)' }}>{label}</div>
        {sub && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{sub}</div>}
        {muted && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2, fontStyle: 'italic' }}>{muted}</div>}
      </div>
      <div style={{
        fontFamily: 'var(--v2-display, "Space Grotesk", system-ui, sans-serif)',
        fontWeight: 700,
        color: negative || value < 0
          ? 'var(--danger, #EF4444)'
          : value > 0
            ? 'var(--v2-ink-0, var(--text))'
            : 'var(--v2-ink-2, var(--text-subtle))',
      }}>
        {displayValue}
      </div>
    </div>
  )
}
