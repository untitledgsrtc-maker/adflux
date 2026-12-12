// src/pages/v2/PeopleV2.jsx
//
// People module. Phase 776 (05-12-2026) restyle to BRAND_GUIDELINES.md:
// teal hero + 5 tabs (Team · Monthly pay · Approvals · Profitability ·
// Settings). Every tab still mounts the existing page in `embedded` mode, so
// no RPC, modal, column or money rule changes. Approvals groups Leaves + TA
// Claims; Settings groups Incentives + Reporting lines (Assign).
//
// Old ?tab= keys (team, incentives, salary, profit, leaves, ta, assign) keep
// working: they map onto the new tab + sub-switch.
//
// Role gate: admin / co_owner / accounts. Others bounce to /dashboard.

import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom'
import { Users, Wallet, CheckCircle2, TrendingUp, Settings as SettingsIcon } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import V2Hero from '../../components/v2/V2Hero'
import SegmentToggle from '../../components/v2/SegmentToggle'
import { formatCurrency } from '../../utils/formatters'
import { istTodayISO, istCurrentMonthLabel } from '../../utils/istDate'
import { dayStartISO } from '../../utils/workUtils'

import TeamV2            from './TeamV2'
import IncentivesV2      from './IncentivesV2'
import SalaryAdminV2     from './SalaryAdminV2'
import LeavesAdminV2     from './LeavesAdminV2'
import TaPayoutsAdminV2  from './TaPayoutsAdminV2'
import TeamManagerAssignV2 from './TeamManagerAssignV2'
import EmployeeProfitV2 from './EmployeeProfitV2'
import ApprovalsQueue from '../../components/people/ApprovalsQueue'
import { countPeopleWaiting } from '../../utils/peopleWaiting'
import SettingsOverview from '../../components/people/SettingsOverview'

// Phase 785 - Approvals: one Waiting list (design) + Done this month; full Leave / Travel pages stay as their own views.
const WaitingQueue = () => <ApprovalsQueue mode="waiting" />
const DoneQueue = () => <ApprovalsQueue mode="done" />

const PAYROLL = ['admin', 'accounts']

const TABS = [
  { key: 'team',      label: 'Team',          icon: Users },
  { key: 'pay',       label: 'Monthly pay',   icon: Wallet },
  { key: 'approvals', label: 'Approvals',     icon: CheckCircle2 },
  { key: 'profit',    label: 'Profitability', icon: TrendingUp, adminOnly: true },   // Phase 789 - owner: accounts sees revenue, not profit
  { key: 'settings',  label: 'Settings',      icon: SettingsIcon },
]
const SUBS = {
  approvals: [{ k: 'waiting', label: 'Waiting', Comp: WaitingQueue }, { k: 'leave', label: 'Leave', Comp: LeavesAdminV2 }, { k: 'ta', label: 'Travel and expense', Comp: TaPayoutsAdminV2 }, { k: 'done', label: 'Done this month', Comp: DoneQueue }],
  settings:  [{ k: 'overview', label: 'Overview', Comp: SettingsOverview }, { k: 'incentives', label: 'Incentives', Comp: IncentivesV2 }, { k: 'assign', label: 'Reporting lines', Comp: TeamManagerAssignV2, privOnly: true }],
}
const SINGLE = { team: TeamV2, pay: SalaryAdminV2, profit: EmployeeProfitV2 }
// Old tab keys -> [new tab, sub]
const LEGACY = {
  salary: ['pay'], leaves: ['approvals', 'leave'], ta: ['approvals', 'ta'],
  incentives: ['settings', 'incentives'], assign: ['settings', 'assign'],
}

export default function PeopleV2() {
  const navigate = useNavigate()
  const profile  = useAuthStore(s => s.profile)
  const isAdmin  = ['admin', 'co_owner', 'accounts'].includes(profile?.role) // Phase 182 — accounts = payroll access
  const isPayroll = PAYROLL.includes(profile?.role)

  const [params, setParams] = useSearchParams()
  const location = useLocation()
  // Phase 93.29: router state first, query string fallback (APK-safe).
  const rawTab = location.state?.tab || params.get('tab') || 'team'
  const [mappedTab, mappedSub] = LEGACY[rawTab] || [rawTab]
  const visibleTabs = useMemo(() => TABS.filter(t => (!t.payrollOnly || isPayroll) && (!t.adminOnly || profile?.role === 'admin')), [isPayroll, profile?.role])
  const active = visibleTabs.find(t => t.key === mappedTab) || visibleTabs[0]
  // Reporting lines is admin / co-owner only (TeamManagerAssignV2 bounces anyone else)
  const subs = SUBS[active.key]?.filter(o => !o.privOnly || ['admin', 'co_owner'].includes(profile?.role))
  const SUB_ALIAS = { travel: 'ta' }   // Phase 803.1 - ?sub=travel opens Travel and expense
  const wantSub = params.get('sub') || mappedSub
  const sub = subs ? (subs.find(s => s.k === (SUB_ALIAS[wantSub] || wantSub)) || subs[0]) : null

  const go = (tab, subKey) => {
    const next = new URLSearchParams(params)
    next.set('tab', tab)
    next.delete('user')   // Phase 803.1 - a person filter from Check days does not follow you to other tabs
    if (subKey) next.set('sub', subKey); else next.delete('sub')
    setParams(next, { replace: false })
  }

  // Hero + badge numbers. Cheap counts; the pay total is one batch RPC and
  // only for payroll roles (co-owner never sees org-wide pay, section 153).
  const [s, setS] = useState({ people: null, inToday: null, leaves: null, ta: null, wait: null, score: null, net: null })
  useEffect(() => {
    if (!isAdmin) return
    let cancelled = false
    ;(async () => {
      const today = istTodayISO()
      const monthStart = today.slice(0, 8) + '01'
      const [peopleRes, inRes, waitRes, scoreRes, wtRes] = await Promise.all([
        supabase.from('users').select('id, role').neq('role', 'agency').eq('is_active', true),
        supabase.from('work_sessions').select('user_id').eq('work_date', today).not('check_in_at', 'is', null),
        // Phase 803 - same "waiting" count as the Waiting list and the sidebar badge (one per request / per person's travel days)
        countPeopleWaiting(supabase),
        supabase.from('daily_performance').select('user_id, score_pct').gte('work_date', monthStart).lte('work_date', today)
          .eq('is_excluded', false).not('score_pct', 'is', null),
        // Office staff start their day on the Work timer (same rule as the Team table)
        supabase.from('work_time_entries').select('user_id').gte('started_at', dayStartISO(today)),
      ])
      if (cancelled) return
      // Phase 803 - same rule as the Team table total: sales + telecaller, averaged per person
      const scored = new Set((peopleRes.data || []).filter(u => ['sales', 'telecaller'].includes(u.role)).map(u => u.id))
      const per = {}
      for (const r of scoreRes.data || []) {
        const v = Number(r.score_pct)
        if (!scored.has(r.user_id) || !Number.isFinite(v)) continue
        const a = per[r.user_id] || (per[r.user_id] = [0, 0]); a[0] += v; a[1] += 1
      }
      const avgs = Object.values(per).map(([t, n]) => Math.round(t / n))
      setS(p => ({
        ...p,
        people: peopleRes.data ? peopleRes.data.length : null,
        inToday: inRes.error ? null : new Set([...(inRes.data || []), ...(wtRes.data || [])].map(r => r.user_id)).size,
        leaves: waitRes ? waitRes.leave : null,
        ta: waitRes ? waitRes.claims + waitRes.travel : null,
        wait: waitRes ? waitRes.total : null,
        score: avgs.length ? Math.round(avgs.reduce((a, b) => a + b, 0) / avgs.length) : null,
      }))
      if (isPayroll) {
        const [y, m] = today.split('-').map(Number)
        const { data, error } = await supabase.rpc('compute_monthly_salaries', { p_year: y, p_month: m })
        if (!cancelled && !error) {
          setS(p => ({ ...p, net: (data || []).reduce((a, b) => a + Number(b?.result?.net_payable || 0), 0) }))
        }
      }
    })()
    return () => { cancelled = true }
  }, [isAdmin, isPayroll])

  useEffect(() => {
    if (profile && !isAdmin) navigate('/dashboard', { replace: true })
  }, [profile, isAdmin, navigate])

  if (!isAdmin) return null

  const pending = s.wait ?? 0
  const dash = v => (v == null ? '—' : v)
  const footerStats = [
    { label: 'checked in today', value: s.inToday == null ? '—' : `${s.inToday} / ${dash(s.people)}` },
    { label: 'waiting for approval', value: s.wait == null ? '—' : String(pending) },
    { label: 'average score this month', value: s.score == null ? '—' : `${s.score}%` },
  ]
  const badge = {
    team: s.people != null ? { text: String(s.people) } : null,
    approvals: pending > 0 ? { text: String(pending), red: true } : null,
  }
  const subCount = { waiting: s.wait == null ? null : pending, leave: s.leaves, ta: s.ta }

  const Active = sub ? sub.Comp : SINGLE[active.key]

  return (
    <div className="v2d-people" style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
      <div className="v2d-page-head" style={{ marginBottom: 14 }}>
        <div>
          <h1 className="v2d-page-title">People</h1>
          <div className="v2d-page-sub">
            {s.people != null ? `${s.people} people` : 'Your team'} · Untitled Adflux and Untitled Advertising
          </div>
        </div>
      </div>

      {isPayroll ? (
        <V2Hero
          eyebrow={`Monthly pay · ${istCurrentMonthLabel()} so far`}
          value={s.net == null ? '—' : formatCurrency(s.net)}
          label="Net pay if the month ended today"
          accent
          footerStats={footerStats}
        />
      ) : (
        <V2Hero
          eyebrow="Team today"
          value={s.inToday == null ? '—' : `${s.inToday} / ${dash(s.people)}`}
          label="checked in today"
          accent
          footerStats={footerStats.slice(1)}
        />
      )}

      <div role="tablist" style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--v2-line, #334155)', margin: '14px 0 18px', overflowX: 'auto' }}>
        {visibleTabs.map(t => {
          const Icon = t.icon
          const on = t.key === active.key
          const b = badge[t.key]
          return (
            <button
              key={t.key}
              role="tab"
              aria-selected={on}
              onClick={() => go(t.key)}
              onMouseEnter={e => { if (!on) e.currentTarget.style.color = 'var(--v2-ink-0, #f1f5f9)' }}
              onMouseLeave={e => { if (!on) e.currentTarget.style.color = 'var(--v2-ink-2, #94a3b8)' }}
              style={{
                background: 'transparent', border: 'none', padding: '12px 16px', minHeight: 44,
                fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer',
                color: on ? 'var(--v2-ink-0, #f1f5f9)' : 'var(--v2-ink-2, #94a3b8)',
                borderBottom: `2px solid ${on ? 'var(--v2-yellow, #FFE600)' : 'transparent'}`,
                display: 'inline-flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap',
                transition: 'color 120ms ease',
              }}
            >
              <Icon size={16} strokeWidth={1.6} />
              {t.label}
              {b && (
                <span style={{
                  fontFamily: 'var(--font-display, "Space Grotesk", sans-serif)', fontSize: 12, fontWeight: 600,
                  padding: '1px 8px', borderRadius: 999,
                  background: b.red ? 'var(--danger-soft, rgba(239,68,68,.14))' : 'var(--v2-bg-2, #334155)',
                  color: b.red ? 'var(--danger, #EF4444)' : 'var(--v2-ink-1, #cbd5e1)',
                }}>{b.text}</span>
              )}
            </button>
          )
        })}
      </div>

      {subs && (
        <SegmentToggle
          value={sub.k}
          onChange={k => go(active.key, k)}
          opts={subs.map(o => ({ k: o.k, label: subCount[o.k] ? `${o.label} · ${subCount[o.k]}` : o.label }))}
          style={{ marginBottom: 16 }}
        />
      )}

      {/* key remounts on switch: frees in-flight requests + resets local state */}
      <div key={`${active.key}-${sub?.k || ''}`}>
        <Active embedded />
      </div>
    </div>
  )
}
