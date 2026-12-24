// src/components/team/TeamTable.jsx
//
// Phase 781 (BRAND_GUIDELINES.md, People design board 1): the Team tab as one
// table. Person · Area · Today · Score this month · Sales this month, with a
// total row. Tapping a row opens /people/:id. The row menu keeps Edit,
// Today's route and Deactivate from the old cards. Deactivated people still
// use TeamList (Reactivate / Delete live there).
//
// Data: members come from useTeam (already loaded by TeamV2). Today / score /
// sales are three small reads for the visible month, loaded once.

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { ChevronRight, FileText, MapPin, MoreVertical, Edit3, UserX } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { dayStartISO } from '../../utils/workUtils'
import UserAvatar from '../common/UserAvatar'
import { TeamMemberModal } from './TeamMemberModal'
import { confirmDialog } from '../v2/ConfirmDialog'
import { toastError, toastSuccess } from '../v2/Toast'
import { istTodayISO } from '../../utils/istDate'

const ROLE_LABEL = { sales: 'Sales', telecaller: 'Telecaller', agency: 'Agency', admin: 'Admin', co_owner: 'Co-owner', hr: 'HR', accounts: 'Accounts', staff: 'Office staff', office_staff: 'Office staff', operation_executive: 'Operations', operation_head: 'Operations head' }
const SELLERS = ['sales', 'telecaller', 'agency']
const SCORED = ['sales', 'telecaller']
const ROLE_GROUP = (r) => (r === 'sales' ? 'sales' : r === 'telecaller' ? 'telecaller' : 'office')
const fmtINR = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`
const fmtTime = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

// chips = the new admin People page: owners get their own group and every group shows its count
export function TeamTable({ members, search, onDeactivate, onChanged, chips = false }) {
  const groupOf = (r) => chips && ['admin', 'co_owner'].includes(r) ? 'admin' : ROLE_GROUP(r)
  const navigate = useNavigate()
  const [group, setGroup] = useState('all')
  const [onlyNotIn, setOnlyNotIn] = useState(false)
  const [live, setLive] = useState({ sessions: {}, leave: new Set(), score: {}, sales: {} })
  const [menu, setMenu] = useState(null)
  const [editing, setEditing] = useState(null)

  useEffect(() => {
    let off = false
    ;(async () => {
      const today = istTodayISO()
      const monthStart = today.slice(0, 8) + '01'
      const [ws, lv, dp, qt, wt] = await Promise.all([
        supabase.from('work_sessions').select('user_id, check_in_at, check_out_at').eq('work_date', today),
        supabase.from('leaves').select('user_id, is_half_day').eq('leave_date', today).eq('status', 'approved'),
        supabase.from('daily_performance').select('user_id, score_pct').gte('work_date', monthStart).lte('work_date', today)
          .eq('is_excluded', false).not('score_pct', 'is', null),
        // Phase 803 - won this month by the real win date (won_at, filled on every won quote);
        // updated_at counted an old win again whenever it was edited this month.
        supabase.from('quotes').select('created_by, total_amount').eq('status', 'won').gte('won_at', monthStart),
        // Office staff start their day on the Work timer, not the attendance check-in
        supabase.from('work_time_entries').select('user_id, started_at').gte('started_at', dayStartISO(today)).order('started_at'),
      ])
      if (off) return
      const sessions = {}
      for (const s of ws.data || []) sessions[s.user_id] = s
      for (const e of wt.data || []) if (!sessions[e.user_id]?.check_in_at) sessions[e.user_id] = { check_in_at: e.started_at }
      const sums = {}
      for (const r of dp.data || []) {
        const a = sums[r.user_id] || (sums[r.user_id] = [0, 0])
        a[0] += Number(r.score_pct) || 0; a[1] += 1
      }
      const score = {}
      for (const [k, [t, n]] of Object.entries(sums)) score[k] = Math.round(t / n)
      const sales = {}
      for (const q of qt.data || []) sales[q.created_by] = (sales[q.created_by] || 0) + (Number(q.total_amount) || 0)
      setLive({ sessions, leave: new Set((lv.data || []).map(l => l.user_id)), halfOnly: new Set((lv.data || []).filter(l => l.is_half_day && !(lv.data || []).some(x => x.user_id === l.user_id && !x.is_half_day)).map(l => l.user_id)), score, sales })
    })().catch(() => {})
    return () => { off = true }
  }, [])

  const todayOf = (m) => {
    // Owner (5 Dec 2026, co-owner 12 Dec): admin and co-owner do not check in, so leave them out of Today and the count.
    if (m.role === 'admin' || m.role === 'co_owner') return { tone: 'none', text: '', notIn: false }
    const s = live.sessions[m.id]
    // Half-day leave but checked in: show the check-in (owner, 12 Dec 2026)
    if (live.leave.has(m.id) && !(live.halfOnly?.has(m.id) && s?.check_in_at)) return { tone: 'w', text: 'On leave today', notIn: false }
    if (s?.check_out_at) return { tone: 'm', text: `Checked out ${fmtTime(s.check_out_at)}`, notIn: false }
    if (s?.check_in_at) return { tone: 's', text: `Checked in ${fmtTime(s.check_in_at)}`, notIn: false }
    return { tone: 'd', text: 'Not checked in', notIn: true }
  }

  const baseRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return members
      .filter(m => m.is_active && m.role !== 'agency')   // agency = partners, same count as the People header
      .filter(m => group === 'all' || groupOf(m.role) === group)
      .filter(m => !q || m.name?.toLowerCase().includes(q) || m.email?.toLowerCase().includes(q) || m.city?.toLowerCase().includes(q))
      .map(m => ({ m, today: todayOf(m) }))
      .sort((a, b) => (a.m.name || '').localeCompare(b.m.name || ''))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members, search, group, live])
  const rows = useMemo(() => baseRows.filter(r => !onlyNotIn || r.today.notIn), [baseRows, onlyNotIn])

  const staff = members.filter(m => m.is_active && m.role !== 'agency')
  const activeCount = staff.length
  // Phase 803.1 - follows the role + search filters (was always the whole team)
  const notInCount = baseRows.filter(r => r.today.notIn).length
  const totals = useMemo(() => {
    // Phase 803 - same people as the score column (sales + telecaller), one value per person; the People header uses the same rule
    const scored = rows.filter(r => SCORED.includes(r.m.role)).map(r => live.score[r.m.id]).filter(v => v != null)
    return {
      in: rows.filter(r => r.today.tone === 's').length,
      out: rows.filter(r => r.today.tone === 'm').length,
      leave: rows.filter(r => r.today.tone === 'w').length,
      avg: scored.length ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length) : null,
      sales: rows.reduce((s, r) => s + (live.sales[r.m.id] || 0), 0),
    }
  }, [rows, live])

  async function deactivate(m) {
    setMenu(null)
    const ok = await confirmDialog({
      title: `Deactivate ${m.name}?`,
      message: `${m.name} will no longer be able to log in. Their leads, quotes and pay history stay. You can reactivate them from "Left the company".`,
      confirmLabel: 'Deactivate', danger: true,
    })
    if (!ok) return
    const res = await onDeactivate(m.id)
    if (res?.error) { toastError(res.error, 'Could not deactivate.'); return }
    toastSuccess(`${m.name} deactivated.`)
    onChanged?.()
  }

  return (
    <div className="tt">
      <div className="tt-filters">
        <div className="tt-seg" role="group" aria-label="Role">
          {[['all', 'All'], ['sales', 'Sales'], ['telecaller', 'Telecaller'], ['office', 'Office'], ...(chips ? [['admin', 'Admin']] : [])].map(([k, l]) => (
            <button key={k} type="button" className={group === k ? 'on' : ''} aria-pressed={group === k} onClick={() => setGroup(k)}>{l}{chips && <> <span>{staff.filter(m => k === 'all' || groupOf(m.role) === k).length}</span></>}</button>
          ))}
        </div>
        <button type="button" className={`tt-chip ${onlyNotIn ? 'on' : ''}`} aria-pressed={onlyNotIn} onClick={() => setOnlyNotIn(v => !v)}>
          Not checked in · {notInCount}
        </button>
        {(group !== 'all' || onlyNotIn) && (
          <button type="button" className="tt-clear" onClick={() => { setGroup('all'); setOnlyNotIn(false) }}>Clear all</button>
        )}
      </div>

      <div className="tt-card">
        <div className="tt-row tt-h">
          <span>Person</span><span>Area</span><span>Today</span><span>Score this month</span><span className="r">Sales this month</span><span />
        </div>
        {rows.length === 0 && (
          <div className="tt-empty">No one matches these filters. <button type="button" onClick={() => { setGroup('all'); setOnlyNotIn(false) }}>Clear filters</button></div>
        )}
        {rows.map(({ m, today }, i) => {
          const sc = SCORED.includes(m.role) ? live.score[m.id] : null
          const sale = SELLERS.includes(m.role) ? (live.sales[m.id] || 0) : null
          return (
            <div key={m.id} className={`tt-row tt-go${menu === m.id ? ' menu-open' : ''}`} style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }}
              role="link" tabIndex={0}
              onClick={() => navigate(`/people/${m.id}`)}
              onKeyDown={e => { if (e.key === 'Enter') navigate(`/people/${m.id}`) }}>
              <span className="tt-who">
                <UserAvatar name={m.name} url={m.profile_image_url} style={{ width: 36, height: 36, borderRadius: '50%', flex: 'none' }} />
                <span><b>{m.name}</b><em>{m.designation || ROLE_LABEL[m.role] || m.role}</em></span>
              </span>
              <span className="tt-muted"><MapPin size={14} strokeWidth={1.6} /> {m.city || '—'}</span>
              <span>{today.tone === 'none' ? null : <span className={`tt-pill ${today.tone}`}>{today.text}</span>}</span>
              <span>{sc == null ? (SCORED.includes(m.role) || m.role === 'admin' || m.role === 'co_owner'
                ? <span className="tt-dash">—</span>
                : <span className="tt-dash" title="Office and operations pay uses the Work on-time score, shown on their profile">Work score</span>) : (
                <span className="tt-score"><span className="tt-bar"><i className={sc < 50 ? 'low' : ''} style={{ width: `${Math.min(100, sc)}%` }} /></span><b className={sc < 50 ? 'low' : ''}>{sc}%</b></span>
              )}</span>
              <span className="r tt-num">{sale == null ? <span className="tt-dash">—</span> : fmtINR(sale)}</span>
              <span className="tt-act" onClick={e => e.stopPropagation()}>
                <button type="button" aria-label={`More for ${m.name}`} onClick={() => setMenu(menu === m.id ? null : m.id)}><MoreVertical size={16} strokeWidth={1.6} /></button>
                {menu === m.id && (
                  <>
                    <div className="tt-scrim" onClick={() => setMenu(null)} />
                    <div className="tt-menu" role="menu">
                      <button type="button" role="menuitem" onClick={() => { setMenu(null); setEditing(m) }}><Edit3 size={14} strokeWidth={1.6} /> Edit</button>
                      <button type="button" role="menuitem" onClick={() => { setMenu(null); navigate(`/admin/gps/${m.id}`) }}><MapPin size={14} strokeWidth={1.6} /> Today's route</button>
                      {chips && !['admin', 'co_owner', 'agency'].includes(m.role) && <button type="button" role="menuitem" onClick={() => { setMenu(null); navigate(`/h/people?person=${m.id}`) }}><FileText size={14} strokeWidth={1.6} /> HR file and letters</button>}
                      {chips && <button type="button" role="menuitem" onClick={() => { setMenu(null); navigate(`/hr/offer/${m.id}`) }}><FileText size={14} strokeWidth={1.6} /> Offer letter</button>}
                      <button type="button" role="menuitem" className="danger" onClick={() => deactivate(m)}><UserX size={14} strokeWidth={1.6} /> Deactivate</button>
                    </div>
                  </>
                )}
                <ChevronRight size={16} strokeWidth={1.6} className="tt-arr" />
              </span>
            </div>
          )
        })}
        {rows.length > 0 && (
          <div className="tt-row tt-t">
            <span>{rows.length === activeCount ? `${rows.length} people` : `${rows.length} shown of ${activeCount}`}</span>
            <span />
            <span className="tt-muted">{totals.in} in · {totals.out} out · {totals.leave} on leave</span>
            <span className="tt-num">{totals.avg == null ? '—' : `${totals.avg}% average`}</span>
            <span className="r tt-num">{fmtINR(totals.sales)}</span>
            <span />
          </div>
        )}
      </div>
      <div className="tt-foot">Score bar turns red below 50%. Sales = quotes won this month, by win date (Profitability counts money received). Office staff are scored on Work on-time, on their profile. Tap a person to open their profile.</div>

      {/* Phase 803.1 - portal to body: .tt is a size container, which pinned the fixed popup inside the table (off-centre) */}
      {editing && createPortal(
        <TeamMemberModal mode="edit" member={editing} onClose={() => setEditing(null)} onSuccess={() => { setEditing(null); onChanged?.() }} />,
        document.body,
      )}

      <style>{`
        .tt{container-type:inline-size}
        .tt-filters{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:14px}
        .tt-seg{display:inline-flex;background:var(--v2-bg-0,#0b1222);border:1px solid var(--v2-line,#334155);border-radius:10px;padding:3px}
        .tt-seg button{min-height:38px;padding:0 14px;border-radius:8px;border:0;background:transparent;color:var(--v2-ink-2,#94a3b8);font:500 13px var(--font-sans,inherit);cursor:pointer;transition:background 120ms,color 120ms}
        .tt-seg button:hover{color:var(--v2-ink-0,#f1f5f9)}.tt-seg button.on{background:var(--v2-bg-2,#334155);color:var(--v2-ink-0,#f1f5f9)}
        .tt-chip{min-height:38px;padding:0 14px;border-radius:999px;border:1px solid var(--v2-line,#475569);background:transparent;color:var(--v2-ink-0,#f1f5f9);font:500 13px var(--font-sans,inherit);cursor:pointer}
        .tt-chip.on{border-color:var(--danger,#EF4444);color:var(--danger,#EF4444);background:var(--danger-soft,rgba(239,68,68,.12))}
        .tt-clear{background:none;border:0;color:var(--v2-yellow,#FFE600);font:500 13px var(--font-sans,inherit);cursor:pointer;min-height:38px}
        .tt-card{background:var(--v2-bg-1,var(--surface));border:1px solid var(--v2-line,var(--border));border-radius:14px}
        .tt-t{border-radius:0 0 13px 13px}
        .tt-go.menu-open{position:relative;z-index:5;animation:none}
        .tt-row{display:grid;grid-template-columns:2.1fr 1.2fr 1.5fr 1.5fr 1.2fr 64px;gap:14px;align-items:center;padding:0 18px;min-height:60px;border-bottom:1px solid rgba(255,255,255,.06)}
        .tt-h{min-height:44px;font:600 12px var(--font-sans,inherit);letter-spacing:.08em;text-transform:uppercase;color:var(--v2-ink-2,#94a3b8);border-bottom:1px solid var(--v2-line,#334155)}
        .tt-go{cursor:pointer;transition:background 120ms;animation:ttRise 200ms cubic-bezier(.2,.8,.2,1) both}
        .tt-go:hover{background:var(--v2-bg-2,rgba(51,65,85,.45))}.tt-go:hover .tt-arr{color:var(--v2-yellow,#FFE600)}
        .tt-go:focus-visible{outline:2px solid var(--v2-ink-0,#f1f5f9);outline-offset:-2px}
        .tt-t{background:var(--v2-bg-2,#273449);font-weight:700;border-bottom:0}
        .tt-who{display:flex;gap:12px;align-items:center;min-width:0}.tt-who b{display:block;font-weight:600}.tt-who em{font-style:normal;font-size:13px;color:var(--v2-ink-2,#94a3b8)}
        .tt-muted{color:var(--v2-ink-2,#94a3b8);display:inline-flex;gap:6px;align-items:center;font-size:14px}
        .tt-pill{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font:600 12px var(--font-sans,inherit);white-space:nowrap}
        .tt-pill::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
        .tt-pill.s{background:var(--success-soft,rgba(16,185,129,.12));color:var(--success,#10B981)}
        .tt-pill.w{background:var(--warning-soft,rgba(245,158,11,.12));color:var(--warning,#F59E0B)}
        .tt-pill.d{background:var(--danger-soft,rgba(239,68,68,.12));color:var(--danger,#EF4444)}
        .tt-pill.m{background:var(--v2-bg-2,#334155);color:var(--v2-ink-1,#cbd5e1)}
        .tt-score{display:flex;gap:10px;align-items:center}.tt-bar{width:100px;height:6px;border-radius:999px;background:var(--v2-bg-2,#334155);overflow:hidden}
        .tt-bar i{display:block;height:100%;border-radius:999px;background:#94a3b8}.tt-bar i.low{background:var(--danger,#EF4444)}
        .tt-score b{font:700 14px var(--v2-display,var(--font-display));min-width:40px}.tt-score b.low{color:var(--danger,#EF4444)}
        .tt-num{font-family:var(--v2-display,var(--font-display));font-weight:600;font-variant-numeric:tabular-nums}
        .tt-row .r{text-align:right;justify-self:end}.tt-dash{color:var(--v2-ink-2,#64748b)}
        .tt-act{display:flex;align-items:center;justify-content:flex-end;gap:4px;position:relative}
        .tt-act>button{width:32px;height:32px;border-radius:8px;border:0;background:transparent;color:var(--v2-ink-2,#94a3b8);display:grid;place-items:center;cursor:pointer}
        .tt-act>button:hover{background:var(--v2-bg-2,#334155);color:var(--v2-ink-0,#f1f5f9)}
        .tt-arr{color:var(--v2-ink-2,#64748b);transition:color 120ms}
        .tt-scrim{position:fixed;inset:0;z-index:99}
        .tt-menu{position:absolute;right:28px;top:34px;z-index:100;background:var(--v2-bg-1,#1e293b);border:1px solid var(--v2-line,#334155);border-radius:10px;padding:4px;min-width:170px;box-shadow:0 10px 30px rgba(0,0,0,.45)}
        .tt-menu button{display:flex;gap:10px;align-items:center;width:100%;min-height:40px;padding:0 12px;border:0;border-radius:8px;background:transparent;color:var(--v2-ink-0,#f1f5f9);font:500 13px var(--font-sans,inherit);cursor:pointer;text-align:left}
        .tt-menu button:hover{background:var(--v2-bg-2,#334155)}.tt-menu button.danger{color:var(--danger,#EF4444)}
        .tt-empty{padding:28px;text-align:center;color:var(--v2-ink-2,#94a3b8)}.tt-empty button{background:none;border:0;color:var(--v2-yellow,#FFE600);cursor:pointer;font:inherit}
        .tt-foot{font-size:13px;color:var(--v2-ink-2,#94a3b8);margin-top:10px}
        @keyframes ttRise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
        @media (prefers-reduced-motion:reduce){.tt-go{animation:none}}
        @container (max-width:760px){
          .tt-h{display:none}
          .tt-row{grid-template-columns:1fr auto;gap:6px 12px;padding:12px 14px}
          .tt-row>span:nth-child(2),.tt-row>span:nth-child(5){display:none}
          .tt-t>span:nth-child(3),.tt-t>span:nth-child(4){display:none}
        }
      `}</style>
    </div>
  )
}
