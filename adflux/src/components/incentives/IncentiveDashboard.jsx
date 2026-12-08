// src/components/incentives/IncentiveDashboard.jsx
import { useEffect, useState } from 'react'
import { Trophy, TrendingUp, Users, IndianRupee, AlertCircle, ChevronLeft, ChevronRight } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useIncentive } from '../../hooks/useIncentive'
import { useTeam } from '../../hooks/useTeam'
import { calculateIncentive, calculateStreak, isIncrementEligible } from '../../utils/incentiveCalc'
import { formatCurrency, formatMonthYear } from '../../utils/formatters'
import { StaffTable } from './StaffTable'
import { StaffModal } from './StaffModal'
import { WhatIfSimulator } from './WhatIfSimulator'
import { IncentiveSettings } from './IncentiveSettings'
// HR D1 (§290, 2026-09-14): the separate Incentive Payout flow is RETIRED — net_payable
// now includes EARNED incentive (Sept 2026+), paid once via the Salary payout. The modal
// mount + the StaffTable payout button are removed here; incentive_payouts stays legacy.

// Build last 12 month options
function buildMonthOptions() {
  const opts = []
  const now  = new Date()
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    opts.push(val)
  }
  return opts
}

export function IncentiveDashboard() {
  const { settings, profiles, monthlySales, fetchSettings, fetchProfiles, fetchMonthlySales } = useIncentive()
  const { members, fetchMembers } = useTeam()

  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  })
  const [activeTab, setActiveTab]   = useState('staff')
  const [group, setGroup]           = useState('sales')
  const [editProfile, setEditProfile] = useState(null)
  const [loading, setLoading]       = useState(true)
  // Per-staff aggregates from the get_team_leaderboard RPC for the
  // selected month — feeds the Proposed (forecast) column. RLS would
  // otherwise block admin from reading every rep's open pipeline +
  // won-unsettled at once; the SECURITY DEFINER RPC bypasses that.
  const [proposedInputs, setProposedInputs] = useState({})

  const monthOptions = buildMonthOptions()

  useEffect(() => {
    async function load() {
      setLoading(true)
      await Promise.all([fetchSettings(), fetchProfiles(), fetchMembers()])
      await fetchMonthlySales(null, 24)
      setLoading(false)
    }
    load()
  }, [])

  // Refetch per-rep proposed inputs whenever the month changes.
  useEffect(() => {
    let cancelled = false
    async function loadProposed() {
      const { data, error } = await supabase.rpc('get_team_leaderboard', { p_month_keys: [selectedMonth] })
      if (cancelled) return
      if (error) { setProposedInputs({}); return }
      const map = {}
      ;(data || []).forEach(r => {
        map[r.user_id] = {
          openNew:   Number(r.open_new)     || 0,
          openRen:   Number(r.open_renewal) || 0,
          wuNew:     Number(r.wu_new)       || 0,
          wuRen:     Number(r.wu_renewal)   || 0,
        }
      })
      setProposedInputs(map)
    }
    loadProposed()
    return () => { cancelled = true }
  }, [selectedMonth])

  // Merge profiles with member info (profiles join users already from fetchProfiles)
  // Flatten: each profile has users embedded
  // Phase 101.A2 — exclude agency rows. Agency = commission-only;
  // their earnings render in AgencyEarningsView, not in the incentive
  // slab/streak grid. Phase 101.A1 already set is_active=false on
  // existing agency staff_incentive_profiles; this filter is the
  // belt-and-braces guard for any historical row that slips through.
  const allProfiles = profiles.filter(p =>
    p.users?.is_active && p.users?.role !== 'agency'
  )
  // Only sales + telecaller carry a sales target / incentive. The summary cards + simulator use just them;
  // the table below follows the role filter (so HR can still reach everyone to edit a salary).
  const INCENTIVE_ROLES = ['sales', 'telecaller']
  const GROUPS = {
    sales:  { label: 'Sales & telecaller', has: (r) => INCENTIVE_ROLES.includes(r) },
    work:   { label: 'Work team',          has: (r) => r === 'staff' },
    ops:    { label: 'Operations',         has: (r) => r === 'operation_executive' || r === 'operation_head' },
    office: { label: 'HR / accounts / office', has: (r) => ['hr', 'accounts', 'office_admin', 'office_staff'].includes(r) },
    all:    { label: 'Everyone',           has: () => true },
  }
  const salesProfiles = allProfiles.filter(p => INCENTIVE_ROLES.includes(p.users?.role))
  const tableProfiles = allProfiles.filter(p => GROUPS[group].has(p.users?.role))

  // Summary for selected month
  const monthData = monthlySales.filter(m => m.month_year === selectedMonth)

  let totalIncentive   = 0
  let totalProposed    = 0
  let staffAboveTarget = 0
  let incrementEligible = []

  salesProfiles.forEach(p => {
    const md = monthData.find(m => m.staff_id === p.user_id)
    const prop = proposedInputs[p.user_id] || { openNew: 0, openRen: 0, wuNew: 0, wuRen: 0 }
    const salary = p.monthly_salary || 0
    const multiplier = p.sales_multiplier || settings?.default_multiplier || 5
    const target = salary * multiplier
    const cfg = {
      monthlySalary:    salary,
      salesMultiplier:  multiplier,
      newClientRate:    p.new_client_rate ?? settings?.new_client_rate ?? 0.05,
      renewalRate:      p.renewal_rate    ?? settings?.renewal_rate    ?? 0.02,
      flatBonus:        p.flat_bonus      ?? settings?.default_flat_bonus ?? settings?.flat_bonus ?? 10000,
    }
    const result = calculateIncentive({
      ...cfg,
      newClientRevenue: md?.new_client_revenue || 0,
      renewalRevenue:   md?.renewal_revenue    || 0,
    })
    const proposed = calculateIncentive({
      ...cfg,
      newClientRevenue: (md?.new_client_revenue || 0) + prop.openNew + prop.wuNew,
      renewalRevenue:   (md?.renewal_revenue    || 0) + prop.openRen + prop.wuRen,
    })
    totalIncentive += result.incentive
    totalProposed  += proposed.incentive
    if (result.targetExceeded) staffAboveTarget++

    const allMd = monthlySales.filter(m => m.staff_id === p.user_id)
    const streak = calculateStreak(allMd, target)
    if (isIncrementEligible(streak)) {
      incrementEligible.push({ name: p.users?.name, streak })
    }
  })

  const totalRevenue = monthData.reduce(
    (s, m) => s + (m.new_client_revenue || 0) + (m.renewal_revenue || 0), 0
  )

  return (
    <div>
      {/* Month selector */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>Viewing:</span>
        <div className="month-picker-row">
          <select
            value={selectedMonth}
            onChange={e => setSelectedMonth(e.target.value)}
          >
            {monthOptions.map(m => (
              <option key={m} value={m}>{formatMonthYear(m)}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Increment alerts */}
      {incrementEligible.length > 0 && (
        <div className="increment-alert-banner">
          <Trophy size={20} className="increment-alert-icon" />
          <div className="increment-alert-text">
            <strong>Increment Alert:</strong>{' '}
            {incrementEligible.map(e => e.name).join(', ')} {incrementEligible.length === 1 ? 'has' : 'have'} hit 6+ consecutive months above target.
            {' '}Consider scheduling a salary review.
          </div>
        </div>
      )}

      {/* Summary cards */}
      <div className="inc-summary-grid">
        <div className="inc-summary-card">
          <p className="inc-summary-label">Total Revenue</p>
          <div className="inc-summary-value">{formatCurrency(totalRevenue)}</div>
          <div className="inc-summary-sub">{formatMonthYear(selectedMonth)}</div>
        </div>
        <div className="inc-summary-card">
          <p className="inc-summary-label">Total Incentive</p>
          <div className="inc-summary-value accent">{formatCurrency(totalIncentive)}</div>
          <div className="inc-summary-sub">
            Liability this month
            {totalProposed > totalIncentive && (
              <> · <span style={{ color: 'var(--accent)' }} title="Forecast only: if every open quote (any date) and every won-but-unpaid quote is paid">{formatCurrency(totalProposed)}</span> if all open quotes win</>
            )}
          </div>
        </div>
        <div className="inc-summary-card">
          <p className="inc-summary-label">Above Target</p>
          <div className="inc-summary-value success">{staffAboveTarget}</div>
          <div className="inc-summary-sub">of {salesProfiles.length} staff</div>
        </div>
        <div className="inc-summary-card">
          <p className="inc-summary-label">Increment Eligible</p>
          <div className="inc-summary-value warning">{incrementEligible.length}</div>
          <div className="inc-summary-sub">6+ month streak</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="inc-tabs">
        {[
          { key: 'staff',    label: 'Staff Profiles' },
          { key: 'simulator', label: 'What-If Simulator' },
          { key: 'settings', label: 'Settings' },
        ].map(t => (
          <button
            key={t.key}
            className={`inc-tab${activeTab === t.key ? ' active' : ''}`}
            onClick={() => setActiveTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Loading…</div>
      ) : activeTab === 'staff' ? (
        <>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '0 0 12px' }}>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Show</span>
          {Object.entries(GROUPS).map(([k, g]) => {
            const n = allProfiles.filter(p => g.has(p.users?.role)).length
            return (
              <button key={k} type="button" className={`btn ${group === k ? 'btn-primary' : 'btn-ghost'}`}
                style={{ padding: '5px 12px', fontSize: 12, borderRadius: 999 }} onClick={() => setGroup(k)}>
                {g.label} <span style={{ opacity: 0.7, marginLeft: 4 }}>{n}</span>
              </button>
            )
          })}
          {group !== 'sales' && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>These roles have no sales target - only their salary can be edited here.</span>}
        </div>
        <StaffTable
          profiles={tableProfiles}
          settings={settings}
          monthlySales={monthlySales}
          selectedMonth={selectedMonth}
          proposedInputs={proposedInputs}
          onEdit={p => {
            // Find the full member to pass to StaffModal
            const m = members.find(mem => mem.id === p.user_id) || p.users || {}
            setEditProfile({ ...p, _member: { ...m, staff_incentive_profiles: [p] } })
          }}
        />
        </>
      ) : activeTab === 'simulator' ? (
        <WhatIfSimulator profiles={salesProfiles} settings={settings} />
      ) : (
        <IncentiveSettings />
      )}

      {/* Staff edit modal */}
      {editProfile && (
        <StaffModal
          member={editProfile._member}
          settings={settings}
          onClose={() => setEditProfile(null)}
          onSaved={() => {
            fetchProfiles()
            setEditProfile(null)
          }}
        />
      )}

    </div>
  )
}
