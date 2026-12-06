// src/pages/v2/MyPerformanceV2.jsx
//
// v2 "My Performance" page.
//
// Phase 33G (I5) — old MyPerformanceView slab card removed in favour
// of PerformanceScoreCard alone.
//
// Phase 34Z.34 (15 May 2026) — owner reported the rich revenue /
// active campaigns / 12-month history view was missing here. That
// content moved to /incentives during Phase 33G but reps go to
// /my-performance from the sidebar. Brought both back into one
// page: meeting-score card on top, revenue + slab + history below.

import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import PerformanceScoreCard from '../../components/incentives/PerformanceScoreCard'
import TcWeeklyTiles from '../../components/incentives/TcWeeklyTiles'
import { MyPerformance } from '../../components/incentives/MyPerformance'
import TotalPayableCard from '../../components/incentives/TotalPayableCard'
import PresentationStatCard from '../../components/incentives/PresentationStatCard' // Phase 181
import SalarySlipsCard from '../../components/incentives/SalarySlipsCard' // Phase 185
import DailyScoresCard from '../../components/incentives/DailyScoresCard' // Phase 186
import MyLeadCostCard from '../../components/incentives/MyLeadCostCard' // Phase 639
import AgencyEarningsView from '../../components/agency/AgencyEarningsView'
import MyPayView from '../../components/incentives/MyPayView' // Phase 797
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { useAuthStore } from '../../store/authStore'
import '../../styles/incentives.css'

export default function MyPerformanceV2() {
  // Phase 34Z.59 — bump a refresh key on tab-resume so the three
  // self-fetching cards (PerformanceScoreCard / MyPerformance /
  // TotalPayableCard) remount and re-pull. Owner reported saves not
  // reflecting on the dashboard until a tab switch.
  const [refreshKey, setRefreshKey] = useState(0)
  useAutoRefresh(() => setRefreshKey(k => k + 1))

  // Phase 101.A2 — agency = commission-only partner. Routes to
  // dedicated AgencyEarningsView ledger instead of the score /
  // variable / TA / salary cards. Same /my-performance URL preserved
  // (sidebar label already says "My Earnings" for agency via Phase
  // 11g AGENCY_NAV — V2AppShell.jsx:135-139). Non-agency rendering
  // below is byte-identical to baseline; useAutoRefresh mount
  // preserved per CLAUDE.md §28 sales-frozen contract.
  const profile = useAuthStore(s => s.profile)
  // Phase 797 - "My performance | My pay" switch (design). The performance view
  // below is unchanged; My pay is an extra view (?view=pay). Hooks stay above the
  // agency early-return so the hook order never changes.
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'pay' ? 'pay' : 'performance'
  if (profile?.role === 'agency') {
    return <AgencyEarningsView refreshKey={refreshKey} />
  }

  return (
    <div className="v2d-perf">
      <div className="v2d-page-head">
        <div>
          <div className="v2d-page-kicker">Your numbers</div>
          <h1 className="v2d-page-title">My Performance</h1>
          <div className="v2d-page-sub">
            Monthly score, salary projection, revenue, active campaigns
            and 12-month history.
          </div>
        </div>
      </div>

      <div className="v2d-mp-seg" role="tablist" aria-label="My performance or my pay">
        {[['performance', 'My performance'], ['pay', 'My pay']].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={view === k} className={view === k ? 'on' : ''}
            onClick={() => setParams(k === 'pay' ? { view: 'pay' } : {}, { replace: true })}>{l}</button>
        ))}
        <style>{`.v2d-mp-seg{display:flex;background:var(--v2-bg-0,#0b1222);border:1px solid var(--v2-line,#334155);border-radius:10px;padding:3px;margin:4px 0 14px;max-width:560px}
          .v2d-mp-seg button{flex:1;min-height:44px;border:0;border-radius:var(--v2-r-sm,10px);background:transparent;color:var(--v2-ink-2,#94a3b8);font:600 14px var(--font-sans,inherit);cursor:pointer;transition:background 120ms,color 120ms}
          .v2d-mp-seg button.on{background:var(--v2-bg-2,#334155);color:var(--v2-ink-0,#f1f5f9)}
          .v2d-mp-seg button:focus-visible{outline:2px solid var(--v2-ink-0,#f1f5f9);outline-offset:2px}`}</style>
      </div>

      {view === 'pay' ? <MyPayView key={`pay-${refreshKey}`} /> : (<>
      {/* Phase 33E — task-completion score (meetings done vs target)
          + 70/30 base + variable salary projection. */}
      <PerformanceScoreCard key={`score-${refreshKey}`} />

      {/* Phase 186 — per-day score breakdown behind the monthly average. */}
      <DailyScoresCard key={`daily-${refreshKey}`} />

      {/* Phase 53 — TC-only weekly KPI strip + variable-unlock gate.
          Hidden for sales / agency / staff. Surfaces connect rate
          (observability), qualified handoffs / week (gate), quotes /
          week (gate). */}
      <TcWeeklyTiles key={`tc-${refreshKey}`} />

      {/* Phase 34Z.34 — revenue / incentive slab / active campaigns /
          12-month history. Same component /incentives renders for the
          sales role. Two cards same page means reps stop flipping
          between two URLs to read their numbers. */}
      <div style={{ marginTop: 14 }}>
        <MyPerformance key={`perf-${refreshKey}`} />
      </div>

      {/* Phase 34Z.38 — single grand-total summary at the bottom.
          Base + Variable + Incentive + TA/DA = one rupee number the
          rep can read first thing. Owner directive 15 May 2026. */}
      <TotalPayableCard key={`tp-${refreshKey}`} />

      {/* Phase 639 — own cost per lead / meeting / call this month (own row only, server-gated).
          Not keyed on refreshKey: a month-long query, fetched once per visit. */}
      <MyLeadCostCard />

      {/* Phase 181 — time spent presenting the GSRTC deck this month. */}
      <PresentationStatCard key={`present-${refreshKey}`} />

      {/* Phase 185 — download own salary slip (PDF) for any fully-paid month. */}
      <SalarySlipsCard key={`slip-${refreshKey}`} />
      </>)}
    </div>
  )
}
