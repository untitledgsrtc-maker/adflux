// Phase 799 (owner 7 Dec 2026) - sales team target for the month.
// Target per person = monthly salary x their incentive multiplier; achieved = the same
// sales figure the incentive uses (approved final payments, new + renewal).
// Numbers come from the team_sales_target RPC: admin sees every head's team, a sales head
// sees his own. Renders nothing for anyone else.
import { Face } from '../work/Face'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Target, Loader2, AlertTriangle, RotateCw } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { formatCurrency } from '../../utils/formatters'
import useAutoRefresh from '../../hooks/useAutoRefresh'

// one team's totals; also used by the evening WhatsApp report
export function teamTotals(rows) {
  const target = rows.reduce((s, r) => s + Number(r.target || 0), 0)
  const achieved = rows.reduce((s, r) => s + Number(r.achieved || 0), 0)
  const daysTotal = rows[0]?.days_total || 0
  const daysLeft = rows[0]?.days_left || 0
  const pct = target > 0 ? Math.round((achieved / target) * 100) : 0
  const perDay = daysLeft > 0 ? Math.max(0, Math.ceil((target - achieved) / daysLeft)) : 0
  // where the team should be by today if it sold evenly through the working days
  const shouldBe = daysTotal > 0 ? Math.round((target * (daysTotal - daysLeft)) / daysTotal) : 0
  return { target, achieved, pct, perDay, daysLeft, shouldBe }
}

export async function fetchTeamTarget() {
  const { data, error } = await supabase.rpc('team_sales_target')
  if (error) throw error
  return data || []
}

function Bar({ pct, tone }) {
  return (
    <div style={{ height: 6, borderRadius: 999, background: 'var(--v2-bg-2)', overflow: 'hidden' }}>
      <div style={{ width: `${Math.min(100, pct)}%`, height: '100%', borderRadius: 999, background: tone }} />
    </div>
  )
}

const toneFor = (pct) => (pct >= 100 ? 'var(--v2-green, #10B981)' : pct >= 50 ? 'var(--v2-amber, #F59E0B)' : 'var(--v2-rose, #f43f5e)')

export default function TeamTargetCard() {
  const [rows, setRows] = useState(null)    // null = loading
  const [err, setErr] = useState(null)

  const load = useCallback(async () => {
    try { setRows(await fetchTeamTarget()); setErr(null) }
    catch (e) { setErr(e); setRows((r) => r || []) }
  }, [])
  useEffect(() => { load() }, [load])
  useAutoRefresh(load, { pollSeconds: 300 })

  const teams = useMemo(() => {
    const m = new Map()
    for (const r of rows || []) { if (!m.has(r.head_id)) m.set(r.head_id, []); m.get(r.head_id).push(r) }
    return [...m.values()]
  }, [rows])

  if (err && err.message?.includes('Not allowed')) return null
  const month = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date())

  return (
    <div className="v2d-panel">
      <div className="v2d-panel-h">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ display: 'inline-flex', width: 36, height: 36, alignItems: 'center', justifyContent: 'center',
            borderRadius: 10, background: 'var(--accent-soft)', color: 'var(--v2-yellow, #FFE600)' }}>
            <Target size={18} strokeWidth={1.6} />
          </span>
          <div>
            <div className="v2d-panel-t">Sales team target · {month}</div>
            <div style={{ fontSize: 12, color: 'var(--v2-ink-2)' }}>Target = salary x multiplier · counts approved payments</div>
          </div>
        </div>
      </div>

      {rows === null && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--v2-ink-2)', fontSize: 13 }}>
          <Loader2 size={16} strokeWidth={1.6} style={{ animation: 'v2d-spin 1s linear infinite' }} /> Loading target
        </div>
      )}

      {err && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderRadius: 10,
          background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 13 }}>
          <AlertTriangle size={16} strokeWidth={1.6} />
          <span style={{ flex: 1 }}>Could not load the target.</span>
          <button type="button" className="btn btn-ghost" onClick={load} style={{ minHeight: 36 }}>
            <RotateCw size={14} strokeWidth={1.6} /> Retry
          </button>
        </div>
      )}

      {rows && !err && teams.length === 0 && (
        <div style={{ color: 'var(--v2-ink-2)', fontSize: 13 }}>No sales team set up yet.</div>
      )}

      {teams.map((team) => {
        const t = teamTotals(team)
        const behind = t.achieved < t.shouldBe
        const head = team.find((r) => r.is_head)
        return (
          <div key={team[0].head_id} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {teams.length > 1 && head && <div style={{ fontSize: 12, color: 'var(--v2-ink-2)' }}><Face id={team[0].head_id} name={head.name} size={20} />{head.name}'s team</div>}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 12px' }}>
              <span className="tabular-nums" style={{ fontFamily: 'var(--v2-display)', fontSize: 22, fontWeight: 700, color: 'var(--v2-ink-0)' }}>
                {formatCurrency(t.achieved)}
              </span>
              <span className="tabular-nums" style={{ fontSize: 13, color: 'var(--v2-ink-2)' }}>of {formatCurrency(t.target)} · {t.pct}%</span>
            </div>
            <Bar pct={t.pct} tone={toneFor(t.pct)} />
            <div className="tabular-nums" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: 13, color: 'var(--v2-ink-1)' }}>
              <span>Need {formatCurrency(t.perDay)} per working day</span>
              <span>{t.daysLeft} working days left</span>
              <span style={{ color: behind ? 'var(--v2-rose, #f43f5e)' : 'var(--v2-green, #10B981)' }}>
                {behind ? `Behind: should be at ${formatCurrency(t.shouldBe)} by today` : 'On pace'}
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {team.map((r) => {
                const pct = Number(r.target) > 0 ? Math.round((Number(r.achieved) / Number(r.target)) * 100) : 0
                return (
                  <div key={r.user_id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: '4px 12px', alignItems: 'center' }}>
                    <span style={{ fontSize: 13, color: 'var(--v2-ink-0)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <Face id={r.user_id} name={r.name} size={20} />{r.name}{r.is_head ? ' (head)' : ''}
                    </span>
                    <span className="tabular-nums" style={{ fontSize: 12, color: 'var(--v2-ink-2)' }}>
                      {formatCurrency(r.achieved)} / {formatCurrency(r.target)} · {pct}%
                    </span>
                    <div style={{ gridColumn: '1 / -1' }}><Bar pct={pct} tone={toneFor(pct)} /></div>
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}
