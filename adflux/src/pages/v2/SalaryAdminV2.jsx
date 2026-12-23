// src/pages/v2/SalaryAdminV2.jsx
//
// Phase 36 — admin Salary Sheet.
//
// Owner directive (16 May 2026): Mehulbhai/Diya need a per-rep monthly
// salary breakdown that auto-computes leave deduction so they can
// upload exact rupees per rep instead of one lump sum.
//
// Reads from supabase_phase36_salary_policy.sql RPC:
//   compute_monthly_salary(user_id, year, month) → jsonb with
//   base + variable + incentive + ta_da + leave breakdown + NET.
//
// Layout:
//   Month picker (defaults to current IST month)
//   Per-rep table:
//     Name · Base · Variable · Incentive · TA · Leave (paid/unpaid)
//     · Deduction · NET PAYABLE
//   CSV export button (Mehulbhai's monthly upload).
//
// Role gate: admin / co_owner only. Reps cannot see /salary.

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Download, Loader2, AlertTriangle, Wallet, IndianRupee, ChevronLeft, ChevronRight } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { SalaryPayoutModal } from '../../components/incentives/SalaryPayoutModal'
import UserAvatar from '../../components/common/UserAvatar'
import { countPeopleWaiting } from '../../utils/peopleWaiting'

function fmtINR(n) {
  if (n == null || isNaN(n)) return '—'
  return '₹' + new Intl.NumberFormat('en-IN').format(Math.round(Number(n)))
}

// Phase 47.9 — IST current month YYYY-MM via shared util.
import { istCurrentMonthYM } from '../../utils/istDate'
import { peopleLink } from '../../utils/peopleLink'
function currentMonthYM() { return istCurrentMonthYM() }
function shiftMonth(ym, d) {
  const [y, m] = ym.split('-').map(Number)
  const t = new Date(y, m - 1 + d, 1)
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`
}
function monthLabel(ym) {
  const [y, m] = ym.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'long', year: 'numeric' })
}

// Batch B3 (2026-10-05) — the Salary sheet lists EVERYONE ACTIVE EXCEPT AGENCY
// (owner decision). Plain labels for the Role dropdown + the name-cell sub-line.
// Order here = order in the dropdown.
const ROLE_LABELS = {
  sales:               'Sales',
  telecaller:          'Telecaller',
  operation_executive: 'Operations',
  operation_head:      'Operation head',
  hr:                  'HR',
  accounts:            'Accounts',
  office_staff:        'Office staff',
  office_admin:        'Office admin',
  staff:               'Staff',
  admin:               'Admin',
  co_owner:            'Co-owner',
}
const roleLabel = (role) => ROLE_LABELS[role] || role || '—'
// Founders + commission-only never get the "No salary set" chip.
const NO_SALARY_EXEMPT = ['admin', 'co_owner', 'agency']
// Roles whose variable is driven by screen uptime (no daily score rows until
// stations are assigned) — see the "Unmeasured" chip.
const OPS_ROLES = ['operation_executive', 'operation_head']

// Honest per-row flags. `missing` = the users query returned this person but the
// salary function returned NO row for them (page deployed before the SQL ran, or
// the batch call failed) — we show dashes, never an invented number.
function rowFlags(r) {
  const missing = !!r._missing
  const role = r.user?.role
  const noSalary = !missing
    && !NO_SALARY_EXEMPT.includes(role)
    && !(Number(r.monthly_salary) > 0)
  // 0 measured days → the salary function counts the score as 100 by default
  // (variable = full cap). That 100 is not a real score for an ops person.
  const unmeasured = !missing
    && OPS_ROLES.includes(role)
    && Number(r.working_days || 0) === 0
  return { missing, noSalary, unmeasured }
}

// Phase 38 — `embedded` prop suppresses own page-head when mounted
// inside PeopleV2 (which renders the shared "People" head once). When
// embedded, the month picker + CSV export move to a toolbar row above
// the table.
export default function SalaryAdminV2({ embedded = false, startMonth, chips = false }) {
  const navigate = useNavigate()
  const profile = useAuthStore(s => s.profile)
  const isAdmin = ['admin', 'co_owner', 'accounts'].includes(profile?.role) // Phase 182 — accounts = payroll access

  useEffect(() => {
    if (profile && !isAdmin) navigate('/work')
  }, [profile, isAdmin, navigate])

  const [month, setMonth]   = useState(startMonth || currentMonthYM())
  const [rows,  setRows]    = useState([])    // [{ user, salary, ... }]
  const [paidMap, setPaidMap] = useState({})  // { user_id: { paid, hasFull } } from salary_payouts
  // Phase 40 — { user_id: { ta_override, da_night, hotel, other } }
  // from approved ta_da_requests rows in the selected month.
  const [taBreakdown, setTaBreakdown] = useState({})
  const [policy, setPolicy] = useState(null)
  // Phase 390: 30-day divisor from the policy's unpaid_divisor_from month (earlier months keep the old one)
  const divisorFor = (ym) => (policy?.unpaid_divisor_from && policy?.unpaid_divisor_new && ym >= policy.unpaid_divisor_from ? policy.unpaid_divisor_new : (policy?.unpaid_divisor || 26))
  const [err,   setErr]     = useState('')
  const [loading, setLoading] = useState(true)
  const [payoutTarget, setPayoutTarget] = useState(null) // { user_id, name, computed }
  // Phase 38.2 — mockup filter row (embedded mode only).
  const [roleFilter, setRoleFilter] = useState('all')
  const [searchQ, setSearchQ]       = useState('')
  const [waiting, setWaiting]       = useState(0) // pending leave + travel approvals (Monthly pay note)

  async function load(opts) {
    // A silent reload (tab came back) keeps the table on screen instead of flashing the spinner.
    const silent = opts === true
    if (!silent) setLoading(true)
    setErr('')
    const [y, m] = month.split('-').map(n => parseInt(n, 10))
    if (!y || !m) { setErr('Pick a month.'); setLoading(false); return }

    // Pull active reps + policy + salary_payouts + TA claim
    // breakdown in parallel.
    const monthStart = `${month}-01`
    const monthEnd = (() => {
      const d = new Date(y, m, 0)
      return d.toISOString().slice(0, 10)
    })()
    const [usersRes, polRes, payRes, taRes, waitRes] = await Promise.all([
      supabase.from('users')
        .select('id, name, role, profile_image_url')
        // Batch B3 (2026-10-05) — everyone EXCEPT agency (owner decision): adds
        // operation_executive / operation_head / hr / accounts / office_staff /
        // staff. Agency stays out (commission-only, Phase 101.A2). LOCKSTEP with
        // compute_monthly_salaries in supabase_phase323_tier3_batch_rpcs.sql
        // (WHERE is_active AND COALESCE(role,'') <> 'agency') — change both together.
        .neq('role', 'agency')
        .eq('is_active', true)
        .order('name', { ascending: true }),
      supabase.from('salary_policy')
        .select('*')
        .order('effective_from', { ascending: false })
        .limit(1),
      supabase.from('salary_payouts')
        .select('user_id, amount_paid, is_full_payment')
        .eq('month_year', month),
      // Phase 40 — approved TA claims broken down by kind for the
      // hover tooltip on the TA/DA column. (GPS portion is whatever
      // remains after subtracting these from r.ta_da.)
      supabase.from('ta_da_requests')
        .select('user_id, kind, claim_amount, claim_km')
        .eq('status', 'approved')
        .gte('claim_date', monthStart)
        .lte('claim_date', monthEnd),
      // Phase 803 - same waiting count as the Approvals list and the People header
      countPeopleWaiting(supabase),
    ])
    setWaiting(waitRes?.total || 0)
    if (usersRes.error) { setErr(usersRes.error.message); setLoading(false); return }
    setPolicy(polRes.data?.[0] || null)

    // Roll up payouts by user_id.
    const pm = {}
    for (const p of (payRes.data || [])) {
      const k = p.user_id
      if (!pm[k]) pm[k] = { paid: 0, hasFull: false }
      pm[k].paid += Number(p.amount_paid || 0)
      if (p.is_full_payment) pm[k].hasFull = true
    }
    setPaidMap(pm)

    // Phase 40 — TA breakdown by kind. Bike claim_km × ₹3 added to
    // claim_amount for ta_override (legacy field).
    const tb = {}
    for (const c of (taRes.data || [])) {
      const k = c.user_id
      if (!tb[k]) tb[k] = { ta_override: 0, da_night: 0, hotel: 0, other: 0 }
      const amt = Number(c.claim_amount || 0) + Number(c.claim_km || 0) * 3
      const kind = c.kind || 'other'
      if (tb[k][kind] != null) tb[k][kind] += amt
      else tb[k].other += amt
    }
    setTaBreakdown(tb)

    // Phase 323 (audit H6) — ONE server-side batch RPC (was ~24 parallel
    // compute_monthly_salary calls re-fired on every tab-focus). compute_monthly_salaries
    // loops the SAME frozen canonical per user → byte-identical per-user jsonb
    // (shadow-verified). usersRes still drives name/role/order/filter/CSV; join by id.
    const { data: batch, error: batchErr } = await supabase.rpc('compute_monthly_salaries', {
      p_year: y, p_month: m,
    })
    if (batchErr) {
      // deploy-before-SQL / transient: show the people with dashes (never a wrong
      // number) AND say why — the old per-row error was never rendered anywhere.
      setErr(`Could not compute salaries: ${batchErr.message}`)
      setRows((usersRes.data || []).map(u => ({ user: u, error: batchErr.message, _missing: true })))
      setLoading(false)
      return
    }
    const salByUser = new Map((batch || []).map(b => [b.user_id, b.result]))
    const out = (usersRes.data || []).map((u) => {
      const data = salByUser.get(u.id)
      if (data && typeof data === 'object') return { user: u, ...data }
      // Listed by the users query but the salary function returned NO row (the
      // page went live before supabase_phase323_tier3_batch_rpcs.sql ran). Flag
      // it — dashes + one banner — instead of rendering a silent zero.
      return { user: u, _missing: true }
    })
    setRows(out)
    setLoading(false)
  }

  useEffect(() => { if (isAdmin) load() }, [isAdmin, month]) // eslint-disable-line
  // Payroll does not need the all-reps live feed (every call / follow-up by any rep re-ran
  // this whole batch and flashed the table about once a second). Refresh quietly when the
  // admin returns to the tab, and otherwise only on a month change or a button press.
  useEffect(() => {
    if (!isAdmin) return undefined
    let last = 0
    const onShow = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - last < 60000) return
      last = Date.now()
      load(true)
    }
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [isAdmin, month]) // eslint-disable-line

  // Phase 38.2 — apply role + search filters before render. Filters
  // only have visible controls in embedded mode but logic is shared.
  const filteredRows = useMemo(() => {
    return rows.filter(r => {
      if (roleFilter !== 'all' && r.user?.role !== roleFilter) return false
      if (searchQ.trim()) {
        const q = searchQ.toLowerCase()
        if (!(r.user?.name || '').toLowerCase().includes(q)) return false
      }
      return true
    })
  }, [rows, roleFilter, searchQ])

  // Batch B3 — people the users query listed but the salary function returned no
  // row for (SQL not updated yet). Rows with `error` are a failed batch call —
  // that already has its own red banner, so they are not counted here.
  const pendingSqlCount = useMemo(
    () => rows.filter(r => r._missing && !r.error).length,
    [rows],
  )

  const totals = useMemo(() => {
    return filteredRows.reduce((acc, r) => {
      acc.totalSalary += Number(r.monthly_salary || 0)
      acc.base       += Number(r.base || 0)
      acc.variable   += Number(r.variable || 0)
      acc.incentive  += Number(r.incentive || 0)
      acc.ta_da      += Number(r.ta_da || 0)
      acc.deduction  += Number(r.unpaid_deduction || 0)
      acc.net        += Number(r.net_payable || 0)
      return acc
    }, { totalSalary: 0, base: 0, variable: 0, incentive: 0, ta_da: 0, deduction: 0, net: 0 })
  }, [filteredRows])

  function exportCSV() {
    const header = [
      'Name', 'Role', 'Total Salary', 'Base', 'Variable', 'Score %',
      'Incentive', 'TA/DA',
      'Leave Total', 'Leave Paid', 'Leave Unpaid',
      'Unpaid Deduction', 'NET PAYABLE',
    ]
    const lines = filteredRows.map(r => {
      const f = rowFlags(r)
      // A person with no computed figures (salary function not updated yet / call
      // failed) exports name + role with BLANK money cells — never invented zeros.
      const cells = f.missing
        ? [r.user?.name || '', r.user?.role || '', '', '', '', '', '', '', '', '', '', '', '']
        : [
            r.user?.name || '',
            r.user?.role || '',
            r.monthly_salary || 0,
            r.base || 0,
            r.variable || 0,
            // Unmeasured ops rows: the function's default 100 is not a real score → blank.
            f.unmeasured ? '' : (r.score_pct || 0),
            r.incentive || 0,
            r.ta_da || 0,
            r.leave_days_total || 0,
            r.leave_days_paid || 0,
            r.leave_days_unpaid || 0,
            r.unpaid_deduction || 0,
            r.net_payable || 0,
          ]
      return cells.map(v => String(v).replace(/,/g, ' ')).join(',')
    })
    const csv = [header.join(','), ...lines].join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `salary-${month}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  if (!isAdmin) return null

  return (
    <div className="v2d-salary" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {embedded ? (
        // Phase 782 — design toolbar: month switch, draft chip, pay sheet, filters.
        <div className="pt-bar">
          <style>{PT_CSS}</style>
          <div className="pt-month" role="group" aria-label="Month">
            <button type="button" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={16} strokeWidth={1.6} /></button>
            <b>{monthLabel(month)}</b>
            <button type="button" aria-label="Next month" disabled={month >= currentMonthYM()} onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={16} strokeWidth={1.6} /></button>
          </div>
          {month === currentMonthYM() && <span className="pt-chip w">Draft · numbers can still change</span>}
          <select value={roleFilter} onChange={e => setRoleFilter(e.target.value)} aria-label="Role" className="pt-in">
            <option value="all">All roles</option>
            {/* Phase 803.1 - only roles that have someone on this month's sheet */}
            {Object.entries(ROLE_LABELS).filter(([value]) => rows.some(r => r.user?.role === value)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <input type="search" value={searchQ} onChange={e => setSearchQ(e.target.value)} placeholder="Search name" aria-label="Search name" className="pt-in" />
          <div style={{ flex: 1 }} />
          <button type="button" className="pt-btn" onClick={exportCSV} disabled={loading || filteredRows.length === 0}>
            <Download size={16} strokeWidth={1.6} /> Pay sheet
          </button>
        </div>
      ) : (
        <div className="v2d-page-head">
          <div>
            <div className="v2d-page-kicker">HR · Payroll</div>
            <h1 className="v2d-page-title">Salary Sheet</h1>
            <div className="v2d-page-sub">
              Per-person monthly breakdown: base + variable + incentive + TA – leave
              deduction. Policy: {policy ? `every leave deducted · salary ÷ ${divisorFor(month)} per day (sales + telecaller ÷ 26)` : 'loading…'}.
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'end', gap: 8 }}>
            <div>
              <label style={labelStyle}>Month</label>
              <input
                type="month"
                value={month}
                onChange={e => setMonth(e.target.value)}
                style={inputStyle}
              />
            </div>
            <button
              type="button"
              onClick={exportCSV}
              disabled={loading || rows.length === 0}
              className="v2d-cta"
              style={{ height: 38 }}
            >
              <Download size={14} /> Export CSV
            </button>
          </div>
        </div>
      )}

      {/* Phase 38 — 4 summary cards. Matches owner-approved
          people_module_mockup.html. Reuses totals + paidMap already
          computed; no extra query. */}
      {(!embedded || chips) && !loading && rows.length > 0 && (() => { /* chips = the new admin People page */
        const totalPaid = Object.values(paidMap).reduce((s, v) => s + Number(v.paid || 0), 0)
        const pending = Math.max(0, totals.net - totalPaid)
        const repsNotFull = rows.filter(r => {
          const pm = paidMap[r.user.id] || { paid: 0, hasFull: false }
          return !pm.hasFull && Number(r.net_payable || 0) > pm.paid
        }).length
        const totalLeaveDays = rows.reduce((s, r) => s + Number(r.leave_days_unpaid || 0), 0)
        const paidPct = totals.net > 0 ? Math.round((totalPaid / totals.net) * 100) : 0
        return (
          <div style={{ display: 'grid', gridTemplateColumns: chips ? 'repeat(auto-fit, minmax(150px, 1fr))' : 'repeat(4, 1fr)', gap: 14 }}>
            <SummaryCard
              label="Net Payable"
              value={fmtINR(totals.net)}
              sub={`${rows.length} people · ${month}`}
            />
            <SummaryCard
              label="Already Paid"
              value={fmtINR(totalPaid)}
              valueColor="var(--v2-green, #10B981)"
              sub={`${paidPct}% of ${month} payable`}
            />
            <SummaryCard
              label="Pending"
              value={fmtINR(pending)}
              valueColor="var(--v2-amber, #F59E0B)"
              sub={`${repsNotFull} people not paid in full`}
            />
            <SummaryCard
              label="Unpaid Leave Cut"
              value={totals.deduction > 0 ? '−' + fmtINR(totals.deduction) : '—'}
              valueColor={totals.deduction > 0 ? 'var(--v2-rose, #EF4444)' : 'var(--v2-ink-2)'}
              sub={`${totalLeaveDays.toFixed(1)} days · salary ÷ ${divisorFor(month)}`}
            />
          </div>
        )
      })()}

      {err && (
        <div style={{
          padding: '8px 12px', borderRadius: 'var(--v2-r-sm, 10px)',
          background: 'rgba(239,68,68,.08)', color: 'var(--v2-rose, #EF4444)',
          fontSize: 13, display: 'flex', alignItems: 'center', gap: 6,
        }}>
          <AlertTriangle size={14} /> {err}
        </div>
      )}

      {/* Batch B3 deploy-order safety — the page is live but the salary function
          has not been updated yet (supabase_phase323_tier3_batch_rpcs.sql), so
          some listed people have NO computed row. They show dashes; this ONE
          banner says why. Disappears the moment the SQL is run. */}
      {!loading && pendingSqlCount > 0 && (
        <div role="status" style={{
          padding: '8px 12px', borderRadius: 'var(--v2-r-sm, 10px)',
          background: 'var(--tint-warning)', border: '1px solid var(--tint-warning-bd)',
          color: 'var(--warning)',
          fontSize: 12, display: 'flex', alignItems: 'center', gap: 6,
        }}>
          <AlertTriangle size={14} strokeWidth={1.6} />
          {pendingSqlCount} {pendingSqlCount === 1 ? 'person is' : 'people are'} listed but the salary function has not been updated yet - run supabase_phase323_tier3_batch_rpcs.sql
        </div>
      )}

      {payoutTarget && (
        <SalaryPayoutModal
          staff={payoutTarget}
          monthYear={month}
          computed={payoutTarget.computed}
          onClose={() => setPayoutTarget(null)}
          onSaved={() => load()}
        />
      )}

      {embedded ? (
        <PayTable
          loading={loading} rows={rows} filteredRows={filteredRows} totals={totals}
          paidMap={paidMap} month={month}
          // Phase 803.1 - waiting items are this month's and last month's; older months do not show the note
          waiting={month >= shiftMonth(currentMonthYM(), -1) ? waiting : 0}
          onOpen={id => navigate(`/people/${id}`)}
          onApprovals={() => navigate(peopleLink('approvals'))}
          onPay={r => setPayoutTarget({ user_id: r.user.id, name: r.user.name, computed: Number(r.net_payable || 0) })}
        />
      ) : (
      <div className="v2d-panel" style={{ overflow: 'hidden', padding: 0 }}>
        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: 'var(--v2-ink-2)' }}>
            <Loader2 size={20} style={{ animation: 'spin 1s linear infinite' }} />
            <div style={{ marginTop: 8 }}>Computing salary for {month}…</div>
          </div>
        ) : rows.length === 0 ? (
          <div className="v2d-empty-card" style={{ padding: 40, textAlign: 'center' }}>
            <div className="v2d-empty-ic" style={{ marginBottom: 12 }}>
              <Wallet size={28} strokeWidth={1.6} />
            </div>
            <div className="v2d-empty-t">No people to compute</div>
          </div>
        ) : filteredRows.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center', color: 'var(--v2-ink-2)', fontSize: 13 }}>
            No people match the current Role / Search filter. Clear filters to see all {rows.length} people.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="v2d-table" style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1400 }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--v2-line)', color: 'var(--v2-ink-2)' }}>
                  <th style={thStyle}>Name</th>
                  {/* Phase 40 — Total = full monthly salary contract
                      (base + variable cap), shown before Base/Variable
                      breakdown so accounts can see "this rep is on
                      ₹50k slot → after score gets ₹35k variable". */}
                  <th style={thNum}>Total Salary</th>
                  <th style={thNum}>Base</th>
                  <th style={thNum}>Variable</th>
                  <th style={thNum}>Score</th>
                  <th style={thNum}>Incentive</th>
                  <th style={thNum}>TA/DA</th>
                  <th style={thNum}>Leave</th>
                  <th style={thNum}>Deduction</th>
                  <th style={{ ...thNum, color: 'var(--accent, #FFE600)' }}>NET</th>
                  <th style={thNum}>Paid</th>
                  <th style={thNum}>Payout</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map(r => {
                  const flags = rowFlags(r)
                  return (
                  <tr key={r.user.id} style={{ borderBottom: '1px solid var(--v2-line)' }}>
                    <td style={tdStyle}>
                      <div style={{ fontWeight: 600, color: 'var(--v2-ink-0)' }}>
                        {r.user.name}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--v2-ink-2)', textTransform: 'uppercase', letterSpacing: '.08em' }}>
                        {roleLabel(r.user.role)}
                      </div>
                      {/* Batch B3 — honest chips. Only ever shown for a person whose
                          figures WERE computed (a missing row just shows dashes). */}
                      {(flags.noSalary || flags.unmeasured) && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                          {flags.noSalary && (
                            <span
                              style={chipWarnStyle}
                              title="No monthly salary is set for this person, so base and variable are 0. Set it on their profile or offer."
                            >
                              No salary set
                            </span>
                          )}
                          {flags.unmeasured && (
                            <span
                              style={chipWarnStyle}
                              title="No measured working days this month (no stations assigned, or nothing to measure yet), so the variable shown is the full amount by default. Confirm before paying."
                            >
                              Unmeasured - 0 days
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    {/* Phase 40 — Total Salary = monthly_salary
                        contract from staff_incentive_profiles. */}
                    <td style={{ ...tdNum, color: 'var(--v2-ink-0)', fontWeight: 600 }}>
                      {fmtINR(r.monthly_salary)}
                    </td>
                    <td style={tdNum}>{fmtINR(r.base)}</td>
                    <td style={tdNum}>{fmtINR(r.variable)}</td>
                    <td style={tdNum}>
                      {(flags.missing || flags.unmeasured) ? (
                        // Neutral dash: either no computed row, or an ops person with
                        // 0 measured days (the function's default "100%" is not a real score).
                        <span
                          style={{ fontSize: 12, color: 'var(--text-muted)' }}
                          title={flags.unmeasured ? 'No measured days this month - no real score yet' : undefined}
                        >
                          —
                        </span>
                      ) : (
                        <span style={{
                          fontFamily: 'inherit',
                          fontSize: 12,
                          color: (Number(r.score_pct || 0) >= 80) ? 'var(--v2-green, #10B981)'
                               : (Number(r.score_pct || 0) >= 50) ? 'var(--v2-amber, #F59E0B)'
                               :                                    'var(--v2-rose, #EF4444)',
                        }}>
                          {r.score_pct != null ? `${r.score_pct}%` : '—'}
                        </span>
                      )}
                    </td>
                    <td style={tdNum}>{fmtINR(r.incentive)}</td>
                    {/* Phase 40 — TA/DA cell hover tooltip shows
                        breakdown by kind (GPS · DA night · Hotel ·
                        Other). taBreakdown captured separately from
                        approved ta_da_requests; GPS = ta_da - claims. */}
                    {(() => {
                      const tb = taBreakdown[r.user.id] || { ta_override: 0, da_night: 0, hotel: 0, other: 0 }
                      const claimsTotal = tb.ta_override + tb.da_night + tb.hotel + tb.other
                      const gpsOnly = Math.max(0, Number(r.ta_da || 0) - claimsTotal)
                      const tip = `GPS-TA ${fmtINR(gpsOnly)} · DA night ${fmtINR(tb.da_night)} · Hotel ${fmtINR(tb.hotel)} · Other ${fmtINR(tb.other + tb.ta_override)}`
                      return (
                        // Batch B3 — no tooltip on a row with no computed figures (it
                        // would claim "GPS-TA ₹0" while the cell itself shows a dash).
                        <td style={tdNum} title={flags.missing ? undefined : tip}>
                          {fmtINR(r.ta_da)}
                        </td>
                      )
                    })()}
                    <td style={tdNum}>
                      <div style={{
                        fontFamily: 'inherit',
                        fontSize: 12, color: 'var(--v2-ink-1)',
                      }}>
                        {flags.missing ? '—' : `${Number(r.leave_days_total || 0).toFixed(1)}d`}
                      </div>
                      {(r.leave_days_unpaid > 0 || r.leave_days_paid > 0) && (
                        <div style={{ fontSize: 12, color: 'var(--v2-ink-2)' }}>
                          {Number(r.leave_days_paid || 0).toFixed(1)} paid · {Number(r.leave_days_unpaid || 0).toFixed(1)} unpaid
                        </div>
                      )}
                    </td>
                    <td style={{ ...tdNum, color: r.unpaid_deduction > 0 ? 'var(--v2-rose, #EF4444)' : 'var(--v2-ink-2)' }}>
                      {r.unpaid_deduction > 0 ? '-' + fmtINR(r.unpaid_deduction).replace('₹', '₹') : '—'}
                    </td>
                    <td style={{
                      ...tdNum,
                      fontWeight: 700,
                      color: 'var(--accent, #FFE600)',
                    }}>
                      {fmtINR(r.net_payable)}
                    </td>
                    <td style={tdNum}>
                      {(() => {
                        const pm = paidMap[r.user.id] || { paid: 0, hasFull: false }
                        const net = Number(r.net_payable || 0)
                        const pending = Math.max(0, net - pm.paid)
                        return (
                          <div>
                            <div style={{
                              color: pm.paid > 0 ? 'var(--success, #10B981)' : 'var(--v2-ink-2)',
                              fontWeight: pm.paid > 0 ? 600 : 400,
                            }}>
                              {pm.paid > 0 ? fmtINR(pm.paid) : '—'}
                            </div>
                            {pm.hasFull ? (
                              <div style={{ fontSize: 12, color: 'var(--success, #10B981)', textTransform: 'uppercase', letterSpacing: '.06em' }}>
                                FULL
                              </div>
                            ) : pending > 0 && pm.paid > 0 ? (
                              <div style={{ fontSize: 12, color: 'var(--warning, #F59E0B)' }}>
                                pending {fmtINR(pending)}
                              </div>
                            ) : null}
                          </div>
                        )
                      })()}
                    </td>
                    <td style={tdNum}>
                      {(() => {
                        const pm = paidMap[r.user.id] || { paid: 0, hasFull: false }
                        const done = pm.hasFull
                        return (
                          <button
                            type="button"
                            className="btn btn-ghost"
                            // Batch B3 — no computed row (salary function not updated /
                            // call failed) means NO number to pay against: disabled, so a
                            // payout can never be recorded against an invented ₹0.
                            disabled={flags.missing}
                            title={flags.missing ? 'Salary not computed yet - run supabase_phase323_tier3_batch_rpcs.sql' : undefined}
                            style={{
                              padding: '5px 10px', fontSize: 12,
                              ...(flags.missing ? { opacity: 0.45, cursor: 'not-allowed' } : null),
                            }}
                            onClick={() => setPayoutTarget({
                              user_id: r.user.id,
                              name: r.user.name,
                              computed: Number(r.net_payable || 0),
                            })}
                          >
                            <IndianRupee size={13} style={{ marginRight: 4 }} />
                            {done ? 'View' : 'Payout'}
                          </button>
                        )
                      })()}
                    </td>
                  </tr>
                  )
                })}
                <tr style={{ borderTop: '2px solid var(--v2-line)', background: 'rgba(255,255,255,.02)' }}>
                  <td style={{ ...tdStyle, fontWeight: 700, color: 'var(--v2-ink-0)' }}>
                    TOTAL{filteredRows.length !== rows.length ? ` · ${filteredRows.length} of ${rows.length}` : ''}
                  </td>
                  <td style={{ ...tdNum, fontWeight: 700, color: 'var(--v2-ink-0)' }}>{fmtINR(totals.totalSalary)}</td>
                  <td style={tdNum}>{fmtINR(totals.base)}</td>
                  <td style={tdNum}>{fmtINR(totals.variable)}</td>
                  <td style={tdNum}>—</td>
                  <td style={tdNum}>{fmtINR(totals.incentive)}</td>
                  <td style={tdNum}>{fmtINR(totals.ta_da)}</td>
                  <td style={tdNum}>—</td>
                  <td style={{ ...tdNum, color: totals.deduction > 0 ? 'var(--v2-rose, #EF4444)' : 'var(--v2-ink-2)' }}>
                    {totals.deduction > 0 ? '-' + fmtINR(totals.deduction).replace('₹', '₹') : '—'}
                  </td>
                  <td style={{ ...tdNum, fontWeight: 800, color: 'var(--accent, #FFE600)', fontSize: 14 }}>
                    {fmtINR(totals.net)}
                  </td>
                  <td style={{ ...tdNum, fontWeight: 700, color: 'var(--success, #10B981)' }}>
                    {(() => {
                      const tp = Object.values(paidMap).reduce((s, v) => s + Number(v.paid || 0), 0)
                      return tp > 0 ? fmtINR(tp) : '—'
                    })()}
                  </td>
                  <td style={tdNum}>—</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
      )}
    </div>
  )
}

// Phase 782 — Monthly pay table (People → Monthly pay). Display only: every
// number comes from compute_monthly_salaries + salary_payouts, nothing is recalculated.
function PayTable({ loading, rows, filteredRows, totals, paidMap, month, waiting, onOpen, onApprovals, onPay }) {
  if (loading) return (
    <div className="pt-card pt-empty"><Loader2 size={18} strokeWidth={1.6} style={{ animation: 'spin 1s linear infinite' }} /> Working out pay for {monthLabel(month)}…</div>
  )
  if (rows.length === 0) return <div className="pt-card pt-empty"><Wallet size={22} strokeWidth={1.6} /> No people to pay this month.</div>
  const money = (v, missing) => (missing ? <span className="pt-dash">—</span> : fmtINR(v))
  return (
    <div>
      {waiting > 0 && (
        <div className="pt-note" role="status">
          <AlertTriangle size={16} strokeWidth={1.6} />
          <span>{waiting} {waiting === 1 ? 'approval is' : 'approvals are'} waiting. Approve or reject them before paying {monthLabel(month).split(' ')[0]}.</span>
          <button type="button" onClick={onApprovals}>Open approvals</button>
        </div>
      )}
      <div className="pt-card">
        <div className="pt-hint">Scroll sideways to see Leave cut, Net pay and Pay.</div>
        <div className="pt-scroll">
          <div className="pt-row pt-h">
            <span>Person</span><span className="r">Salary</span><span className="r">Base 70%</span><span className="r">Variable</span>
            <span className="r">Incentive</span><span className="r">Travel</span><span className="r">Leave cut</span><span className="r">Net pay</span><span>Status</span>
          </div>
          {filteredRows.length === 0 && <div className="pt-empty">No one matches this role or name.</div>}
          {filteredRows.map((r, i) => {
            const f = rowFlags(r)
            const pm = paidMap[r.user.id] || { paid: 0, hasFull: false }
            const net = Number(r.net_payable || 0)
            const st = f.missing ? null : pm.hasFull ? ['s', 'Paid'] : pm.paid > 0 ? ['w', `Part paid · ${fmtINR(pm.paid)}`] : net > 0 ? ['w', 'To pay'] : ['m', 'Nothing due']
            return (
              <div key={r.user.id} className="pt-row pt-go" style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }}
                role="link" tabIndex={0} onClick={() => onOpen(r.user.id)}
                onKeyDown={e => { if (e.key === 'Enter') onOpen(r.user.id) }}>
                <span className="pt-who">
                  <UserAvatar name={r.user.name} url={r.user.profile_image_url} style={{ width: 36, height: 36, borderRadius: '50%', flex: 'none' }} />
                  <span><b>{r.user.name}</b><em>{roleLabel(r.user.role)}{f.noSalary ? ' · no salary set' : ''}{f.unmeasured ? ' · no measured days' : ''}</em></span>
                </span>
                <span className="r pt-num">{money(r.monthly_salary, f.missing)}</span>
                <span className="r pt-num">{money(r.base, f.missing)}</span>
                <span className="r pt-num">{money(r.variable, f.missing)}</span>
                <span className="r pt-num">{money(r.incentive, f.missing)}</span>
                <span className="r pt-num">{money(r.ta_da, f.missing)}</span>
                <span className="r pt-num">{f.missing || !(r.unpaid_deduction > 0) ? <span className="pt-dash">—</span> : <span className="pt-neg">−{fmtINR(r.unpaid_deduction)}</span>}</span>
                <span className="r pt-num pt-net">{money(r.net_payable, f.missing)}</span>
                <span className="pt-st" onClick={e => e.stopPropagation()}>
                  {st ? <span className={`pt-chip ${st[0]}`}>{st[1]}</span> : <span className="pt-dash">Not worked out</span>}
                  {/* Phase 803 - no Pay button when nothing is due and nothing was paid (owner / partner rows) */}
                  {!f.missing && (net > 0 || pm.paid > 0 || pm.hasFull) && (
                    <button type="button" className="pt-pay" onClick={() => onPay(r)} aria-label={`Record payment for ${r.user.name}`}>
                      <IndianRupee size={14} strokeWidth={1.6} /> {pm.hasFull ? 'View' : 'Pay'}
                    </button>
                  )}
                </span>
              </div>
            )
          })}
          {filteredRows.length > 0 && (
            <div className="pt-row pt-t">
              <span>{filteredRows.length === rows.length ? `${rows.length} people` : `${filteredRows.length} shown of ${rows.length}`}</span>
              <span className="r pt-num">{fmtINR(totals.totalSalary)}</span>
              <span className="r pt-num">{fmtINR(totals.base)}</span>
              <span className="r pt-num">{fmtINR(totals.variable)}</span>
              <span className="r pt-num">{fmtINR(totals.incentive)}</span>
              <span className="r pt-num">{fmtINR(totals.ta_da)}</span>
              <span className="r pt-num">{totals.deduction > 0 ? <span className="pt-neg">−{fmtINR(totals.deduction)}</span> : '—'}</span>
              <span className="r pt-num pt-net">{fmtINR(totals.net)}</span>
              <span />
            </div>
          )}
        </div>
      </div>
      <div className="pt-foot">Net pay = salary after score + incentive + travel − leave cut. Tap a person to open their pay page. Pay records a payment.</div>
    </div>
  )
}

// Phase 803.1 - pay table styles live at module level so the toolbar is styled while the table is still loading
const PT_CSS = `
        .pt-bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
        .pt-month{display:inline-flex;align-items:center;gap:4px;background:var(--v2-bg-0,#0b1222);border:1px solid var(--v2-line,#334155);border-radius:10px;padding:3px}
        .pt-month b{font:600 14px var(--v2-display,var(--font-display));min-width:130px;text-align:center}
        .pt-month button{width:38px;height:38px;border-radius:8px;border:0;background:transparent;color:var(--v2-ink-1,#cbd5e1);display:grid;place-items:center;cursor:pointer}
        .pt-month button:hover:not(:disabled){background:var(--v2-bg-2,#334155);color:var(--v2-ink-0,#f1f5f9)}
        .pt-month button:disabled{opacity:.35;cursor:not-allowed}
        .pt-in{height:44px;padding:0 12px;background:var(--v2-bg-2,#334155);border:1px solid var(--v2-line,#334155);border-radius:10px;color:var(--v2-ink-0,#f1f5f9);font:500 13px var(--font-sans,inherit);min-width:150px}
        .pt-btn{height:44px;padding:0 14px;border-radius:10px;border:1px solid var(--v2-line,#475569);background:transparent;color:var(--v2-ink-0,#f1f5f9);font:600 13px var(--font-sans,inherit);display:inline-flex;gap:8px;align-items:center;cursor:pointer}
        .pt-btn:hover:not(:disabled){background:var(--v2-bg-2,#334155)}.pt-btn:disabled{opacity:.45;cursor:not-allowed}
        .pt-month button:focus-visible,.pt-btn:focus-visible,.pt-pay:focus-visible,.pt-note button:focus-visible,.pt-in:focus-visible{outline:2px solid var(--v2-ink-0,#f1f5f9);outline-offset:2px}
        .pt-chip{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font:600 12px var(--font-sans,inherit);white-space:nowrap}
        .pt-chip::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
        .pt-chip.s{background:var(--success-soft,rgba(16,185,129,.12));color:var(--success,#10B981)}
        .pt-chip.w{background:var(--warning-soft,rgba(245,158,11,.12));color:var(--warning,#F59E0B)}
        .pt-chip.m{background:var(--v2-bg-2,#334155);color:var(--v2-ink-1,#cbd5e1)}
        .pt-note{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:12px 14px;margin-bottom:12px;border-radius:10px;background:var(--warning-soft,rgba(245,158,11,.12));border:1px solid rgba(245,158,11,.3);color:var(--warning,#F59E0B);font-size:13px}
        .pt-note span{flex:1;min-width:200px}
        .pt-note button{min-height:36px;padding:0 12px;border-radius:10px;border:1px solid currentColor;background:transparent;color:inherit;font:600 13px var(--font-sans,inherit);cursor:pointer}
        .pt-card{background:var(--v2-bg-1,var(--surface));border:1px solid var(--v2-line,var(--border));border-radius:14px;overflow:hidden;container-type:inline-size}
        .pt-scroll{overflow-x:auto}
        .pt-hint{display:none;padding:8px 18px;font-size:12px;color:var(--v2-ink-2,#94a3b8);border-bottom:1px solid var(--v2-line,#334155)}
        @container (max-width:1179px){.pt-hint{display:block}}
        .pt-row{display:grid;grid-template-columns:minmax(200px,2fr) repeat(7,minmax(92px,1fr)) minmax(190px,1.6fr);gap:12px;align-items:center;padding:0 18px;min-height:60px;min-width:1180px;border-bottom:1px solid rgba(255,255,255,.06)}
        .pt-h{min-height:44px;font:600 12px var(--font-sans,inherit);letter-spacing:.08em;text-transform:uppercase;color:var(--v2-ink-2,#94a3b8);border-bottom:1px solid var(--v2-line,#334155)}
        .pt-go{cursor:pointer;transition:background 120ms;animation:ptRise 200ms cubic-bezier(.2,.8,.2,1) both}
        .pt-go:hover{background:var(--v2-bg-2,rgba(51,65,85,.45))}
        .pt-go:focus-visible{outline:2px solid var(--v2-ink-0,#f1f5f9);outline-offset:-2px}
        .pt-t{background:var(--v2-bg-2,#273449);font-weight:700;border-bottom:0}
        .pt-row>span:first-child{position:sticky;left:0;z-index:1;align-self:stretch;display:flex;align-items:center;background:var(--v2-bg-1,#1e293b);box-shadow:-18px 0 0 var(--v2-bg-1,#1e293b)}
        .pt-t>span:first-child{background:var(--v2-bg-2,#273449);box-shadow:-18px 0 0 var(--v2-bg-2,#273449)}
        .pt-go:hover>span:first-child{background:var(--v2-bg-2,#273449);box-shadow:-18px 0 0 var(--v2-bg-2,#273449)}
        .pt-who{display:flex;gap:12px;align-items:center;min-width:0}.pt-who b{display:block;font-weight:600}.pt-who em{font-style:normal;font-size:13px;color:var(--v2-ink-2,#94a3b8)}
        .pt-num{font-family:var(--v2-display,var(--font-display));font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
        .pt-row .r{text-align:right;justify-self:end}
        .pt-net{font-weight:700;color:var(--v2-ink-0,#f1f5f9)}
        .pt-neg{color:var(--danger,#EF4444)}.pt-dash{color:var(--v2-ink-2,#64748b)}
        .pt-st{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
        .pt-pay{min-height:32px;padding:0 10px;border-radius:10px;border:1px solid var(--v2-line,#475569);background:transparent;color:var(--v2-ink-0,#f1f5f9);font:600 12px var(--font-sans,inherit);display:inline-flex;gap:4px;align-items:center;cursor:pointer}
        .pt-pay:hover{background:var(--v2-bg-2,#334155)}
        .pt-empty{padding:28px;text-align:center;color:var(--v2-ink-2,#94a3b8);display:flex;gap:8px;justify-content:center;align-items:center}
        .pt-foot{font-size:13px;color:var(--v2-ink-2,#94a3b8);margin-top:10px}
        @keyframes ptRise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
        @media (prefers-reduced-motion:reduce){.pt-go{animation:none}}
        @media (max-width:720px){.pt-in{flex:1 1 140px;min-width:140px}}
`

const labelStyle = {
  display: 'block',
  fontSize: 12, fontWeight: 600,
  color: 'var(--v2-ink-2)',
  marginBottom: 4,
  textTransform: 'uppercase',
  letterSpacing: '.08em',
}
const inputStyle = {
  padding: '9px 12px',
  background: 'var(--v2-bg-2)',
  border: '1px solid var(--v2-line)',
  borderRadius: 'var(--v2-r-sm, 10px)',
  color: 'var(--v2-ink-0)',
  fontSize: 13,
  outline: 'none',
  fontFamily: 'inherit',
  height: 38,
}
// Phase 41.4 — SummaryCard restyled to MATCH the Incentive page
// .inc-summary-card spec exactly (owner directive: copy Incentive
// styling to Salary, not the other way). Surface bg, border-radius
// 12, label 12px 0.5 letter-spacing, value 22px without display
// font — identical to .inc-summary-card / .inc-summary-label /
// .inc-summary-value in incentives.css.
function SummaryCard({ label, value, sub, valueColor }) {
  return (
    <div style={{
      background: 'var(--surface)',
      border: '1px solid var(--border)',
      borderRadius: 12,
      padding: '18px 20px',
    }}>
      <div style={{
        fontSize: 12, color: 'var(--text-muted)',
        textTransform: 'uppercase', letterSpacing: '0.5px',
        margin: '0 0 8px',
      }}>
        {label}
      </div>
      <div style={{
        fontSize: 22, fontWeight: 700,
        color: valueColor || 'var(--text)',
      }}>
        {value}
      </div>
      {sub && (
        <div style={{
          fontSize: 12, color: 'var(--text-muted)', marginTop: 4,
        }}>
          {sub}
        </div>
      )}
    </div>
  )
}

// Phase 41.4 — th/td padding matches .staff-table spec from
// incentives.css (owner directive: copy Incentive styling to
// Salary). th 10/16 + surface2 thead bg + 0.5px letter-spacing,
// td 13/16 + vertical-align middle, no mono font on currency.
const thStyle = { padding: '10px 16px', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', textTransform: 'uppercase', letterSpacing: '0.5px', background: 'var(--surface-2)' }
const thNum   = { ...thStyle, textAlign: 'right' }
const tdStyle = { padding: '13px 16px', fontSize: 13, color: 'var(--text)', verticalAlign: 'middle' }
const tdNum   = { ...tdStyle, textAlign: 'right' }

// Phase 41.4 — toolbar styles use .btn / .btn-y / .btn-ghost class
// names where possible; remaining inline ones use canonical tokens.
const filtColStyle = { display: 'flex', flexDirection: 'column', gap: 4 }
const ghostBtnStyle = {
  background: 'transparent', border: '1px solid var(--border)',
  color: 'var(--text)', padding: '0 12px', height: 36,
  borderRadius: 'var(--v2-r-sm, 10px)', fontWeight: 600, fontSize: 13, cursor: 'pointer',
  display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: 'inherit',
}
// Batch B3 — amber chip + tint pattern (CLAUDE.md §6): --tint-warning bg + border,
// --warning text, pill radius. Used for "No salary set" / "Unmeasured - 0 days".
const chipWarnStyle = {
  display: 'inline-flex', alignItems: 'center',
  padding: '2px 8px', borderRadius: 999,
  fontSize: 12, fontWeight: 600, lineHeight: 1.5, whiteSpace: 'nowrap',
  color: 'var(--warning)',
  background: 'var(--tint-warning)',
  border: '1px solid var(--tint-warning-bd)',
}
const ctaBtnStyle = {
  background: 'var(--accent, #FFE600)', border: 'none',
  color: 'var(--accent-fg, #0f172a)', padding: '0 14px', height: 36,
  borderRadius: 'var(--v2-r-sm, 10px)', fontWeight: 700, fontSize: 13, cursor: 'pointer',
  display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: 'inherit',
}
