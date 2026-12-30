// src/pages/v2/LeavesAdminV2.jsx
//
// Phase 33G.8 (item 82) — admin Leaves page.
//
// Lets admin / co_owner mark a rep as on approved leave for a date.
// The performance score function (compute_daily_score) reads the
// `leaves` table FIRST when deciding whether to exclude a day from
// the monthly score. Sundays and active holidays are also excluded
// automatically; the rep doesn't need a leave row for those.
//
// Sales / agency / telecaller hit /admin/leaves → bounce home.
//
// Minimal UI by design:
//   • Add form at top: rep dropdown + date + type + reason + Save
//   • Last 60 days of leaves listed below, newest first
//   • Delete button per row (admin-only — RLS enforces same on DB)
//
// No approval workflow, no pending state surface yet — the SQL
// supports it but the v1 UI inserts rows as 'approved' directly so
// the score function picks them up immediately. Add a pending tab
// later if owner needs request → approve flow for reps.

import { Face } from '../../components/work/Face'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Users, Plus, Trash2, Calendar, AlertTriangle, Check, X as XIcon } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { toastError, toastSuccess } from '../../components/v2/Toast'
import { buildLeaveDates } from '../../utils/leaveDates'
import { istCurrentMonthYM } from '../../utils/istDate'   // Phase 273 — month filter default

const LEAVE_TYPES = [
  { key: 'sick',         label: 'Sick'        },
  { key: 'personal',     label: 'Personal'    },
  { key: 'vacation',     label: 'Vacation'    },
  { key: 'bereavement',  label: 'Bereavement' },
  { key: 'other',        label: 'Other'       },
]

// Batch B3 fixer (2026-10-05) — ONLY these roles have a daily performance score.
// compute_daily_score (the frozen §72 canonical) has NO guard for other roles: for
// anyone who is not 'telecaller' it takes the meetings branch (target 5, done 0) and
// UPSERTS a non-excluded score-0 daily_performance row. For ops / office_staff / staff
// / hr / accounts that stray 0.0 row makes monthly_score count one measured day at
// average 0 (variable becomes Rs 0 instead of the "0 days = full cap" path) and, for
// ops executives, overwrites the uptime-driven score the p4 trigger writes (§232 "two
// writers fight the PK"). So this page must only ask for a score recompute when the
// leave belongs to a scored role. FAILS CLOSED: unknown / missing / NULL role -> skip.
// Leave DEDUCTION in pay is unaffected (compute_monthly_salary reads `leaves` directly).
const SCORED_ROLES = ['sales', 'telecaller']

function todayISO() {
  return new Date().toISOString().slice(0, 10)
}

function fmtDate(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleDateString('en-IN', {
      day: 'numeric', month: 'short', year: 'numeric',
    })
  } catch { return iso }
}

// Phase 38 — `embedded` prop suppresses own page-head when mounted
// inside PeopleV2 (which renders the shared "People" head once).
// Phase 803 - readable role names in the person picker (was raw codes like operation_executive)
const ROLE_LABEL = { sales: 'Sales', telecaller: 'Telecaller', agency: 'Agency', admin: 'Admin', co_owner: 'Co-owner', hr: 'HR', accounts: 'Accounts', staff: 'Office staff', office_staff: 'Office staff', office_admin: 'Office admin', operation_executive: 'Operations', operation_head: 'Operations head' }

export default function LeavesAdminV2({ embedded = false }) {
  const navigate = useNavigate()
  const profile = useAuthStore(s => s.profile)
  const isAdmin = ['admin', 'co_owner', 'accounts', 'hr', 'office_admin'].includes(profile?.role) // Phase 182 accounts + 2026-08-03 HR (approve leaves)
  // Sales Head (manager P3) — approves her team's leaves. She's NOT admin/accounts/hr,
  // so her writes go through the gated approve_leave / reject_leave RPCs (below), not
  // the direct UPDATE (which her RLS would deny). Page access via RequireApprovals.
  const isSalesHead = profile?.is_sales_head === true
  // Phase 644 - a sales head (team_role) approves HIS reps only, via the same gated RPCs.
  const isTeamHead = profile?.team_role === 'sales_manager' && !isAdmin
  const canApprove = isAdmin || isSalesHead || isTeamHead
  // Phase 961 - accounts sees leave (for pay) but cannot add, approve, reject or delete it (owner, 30 Dec 2026).
  const canEdit = isAdmin && profile?.role !== 'accounts'
  const viaRpc = (isSalesHead || isTeamHead) && !isAdmin

  // Role gate — admin / co_owner / accounts / hr / sales-head see this page.
  useEffect(() => {
    if (profile && !canApprove) navigate('/work')
  }, [profile, canApprove, navigate])

  const [users, setUsers]       = useState([])
  const [leaves, setLeaves]     = useState([])
  const [loading, setLoading]   = useState(true)
  const [saving, setSaving]     = useState(false)
  const [err, setErr]           = useState('')
  // Phase 35.0 pass 11 — admin approval queue. Status filter
  // defaults to 'pending' so admin opens the page and immediately
  // sees what needs action. Rep-submitted leaves (via Phase 34Z.71
  // Request Leave on MyOfferV2) land as status='pending'; this
  // page now lets admin Approve or Reject them.
  const [statusFilter, setStatusFilter] = useState('pending')
  // Phase 273 — review filters: pick a rep + a month. Month drives the LOAD
  // (any month, not a fixed last-60-days cap that hid older history); rep +
  // status narrow the loaded rows client-side.
  const [fRepFilter, setFRepFilter]     = useState('all')
  const [fMonthFilter, setFMonthFilter] = useState(() => istCurrentMonthYM())
  const [actingOn, setActingOn] = useState(null)  // row id being acted on

  // Form state — defaults pick "today" so common case (rep didn't
  // come in today) is one-tap.
  const [fUser, setFUser]   = useState('')
  const [fDate, setFDate]   = useState(todayISO())
  const [fType, setFType]   = useState('personal')
  const [fReason, setFReason] = useState('')
  // Phase 36 — half-day support. When true the leave row is saved
  // with is_half_day=true and the salary RPC counts it as 0.5.
  const [fHalfDay, setFHalfDay] = useState(false)
  // Phase 121 — optional range end (blank → single day) + paid/unpaid
  // choice. fPaid writes the existing is_paid_request column; the salary
  // RPC already splits paid vs unpaid (Phase 36.10). No schema change.
  const [fEndDate, setFEndDate] = useState('')
  const [fPaid, setFPaid] = useState(null)   // Phase 803 - no default; admin must pick Paid or Unpaid

  async function load() {
    setLoading(true)
    // Phase 273 — load the SELECTED month's leaves + ALL still-pending requests
    // (any date) so the month filter never hides the approval queue. Replaces
    // the old fixed last-60-days window that made older months invisible.
    const mf = fMonthFilter || istCurrentMonthYM()
    const [y, m] = mf.split('-').map(Number)
    const monthStart = `${mf}-01`
    const lastDay = new Date(y, m, 0).getDate()          // day 0 of next month = last day of this
    const monthEnd = `${mf}-${String(lastDay).padStart(2, '0')}`

    const [uRes, lRes] = await Promise.all([
      (isTeamHead ? supabase.from('users').select('id, name, role, is_active').or(`manager_id.eq.${profile.id},id.eq.${profile.id}`)   // Phase 644 - his reps + himself
                  : supabase.from('users').select('id, name, role, is_active'))
        // Phase 273 — include hr + accounts (they take leave too → their name
        // shows in the table + they appear in the rep filter). Agency dropped
        // (commission-only, no leave/payroll).
        // Batch B3 (2026-10-05) — widened to EVERYONE EXCEPT AGENCY, the same rule
        // as the Salary sheet (SalaryAdminV2 + compute_monthly_salaries). The old
        // allow-list lacked operation_executive / operation_head / office_staff /
        // staff, so their leave rows showed "Unknown" and the admin could not pick
        // an ops person when adding a leave.
        .neq('role', 'agency')
        .order('name', { ascending: true }),
      supabase.from('leaves')
        .select('id, user_id, leave_date, leave_type, reason, status, is_half_day, is_paid_request, created_at')
        .or(`and(leave_date.gte.${monthStart},leave_date.lte.${monthEnd}),status.eq.pending`)
        .order('leave_date', { ascending: false })
        .order('created_at', { ascending: false }),
    ])
    setUsers(uRes.data || [])
    setLeaves(lRes.data || [])
    setLoading(false)
  }

  useEffect(() => { if (canApprove) load() }, [canApprove, fMonthFilter])   // Phase 644 - was isAdmin: a sales head saw an empty list

  // Map user_id → name for the table display.
  const userMap = useMemo(() => {
    const m = {}
    users.forEach(u => { m[u.id] = u.name })
    return m
  }, [users])

  // Map user_id → role (from the already-loaded users array — no extra query) so the
  // score recompute can be limited to scored roles (see SCORED_ROLES above).
  const roleMap = useMemo(() => {
    const m = {}
    users.forEach(u => { m[u.id] = u.role })
    return m
  }, [users])
  const isScoredUser = (uid) => SCORED_ROLES.includes(roleMap[uid])

  async function handleSave() {
    if (!fUser)  { setErr('Pick a team member.'); return }
    if (!fDate)  { setErr('Pick a start date.'); return }
    if (fPaid === null) { setErr('Pick Paid or Unpaid.'); return }
    // Phase 121 — expand the (start..end) range into one row per WORKING
    // day (Sundays skipped). Blank/<= start end → single day = the old
    // behaviour. Each date is its own leaves row (unique user+date), so
    // the salary RPC counts them exactly as before — no schema/calc change.
    const dates = buildLeaveDates(fDate, fEndDate)
    if (dates.length === 0) {
      setErr('No working days in that range (Sundays are skipped).')
      return
    }
    const isRange = dates.length > 1
    setErr('')
    setSaving(true)
    // One row per date. A single date colliding with an existing leave
    // (unique user+date) skips THAT day, not the whole range.
    let saved = 0, collided = 0, hardErr = null
    for (const d of dates) {
      const { error } = await supabase.from('leaves').insert({
        user_id:     fUser,
        leave_date:  d,
        leave_type:  fType,
        reason:      (fReason || '').trim() || null,
        status:      'approved',
        // Half-day only applies to a single day; ignored on a range.
        is_half_day: isRange ? false : fHalfDay,
        // Phase 121 — paid/unpaid. Salary RPC already respects it (36.10).
        is_paid_request: fPaid,
        created_by:  profile?.id,
      })
      if (!error) { saved++; continue }
      if (error.code === '23505') { collided++; continue }
      hardErr = error; break
    }
    setSaving(false)
    if (hardErr) { setErr(hardErr.message || 'Save failed.'); return }
    if (saved === 0) {
      setErr('Those dates already have leave rows for this rep.')
      return
    }
    // Recompute each saved day's score so /my-performance reflects it.
    // B3 fixer: scored roles only (sales/telecaller) — see SCORED_ROLES.
    try {
      if (isScoredUser(fUser)) {
        for (const d of dates) {
          await supabase.rpc('compute_daily_score', { p_user_id: fUser, p_date: d })
        }
      }
    } catch (_) { /* ignore */ }
    toastSuccess(
      `Saved ${saved} day${saved > 1 ? 's' : ''}${fPaid ? '' : ' (unpaid)'}` +
      (collided ? ` · ${collided} already had leave` : '')
    )
    // Reset for the next entry.
    setFUser('')
    setFDate(todayISO())
    setFEndDate('')
    setFType('personal')
    setFReason('')
    setFHalfDay(false)
    setFPaid(null)
    load()
  }

  async function handleDelete(row) {
    if (!(await confirmDialog({
      title: 'Delete leave?',
      message: `Delete leave for ${userMap[row.user_id] || 'this rep'} on ${fmtDate(row.leave_date)}?`,
      confirmLabel: 'Delete',
      danger: true,
    }))) return
    const { error } = await supabase.from('leaves').delete().eq('id', row.id)
    if (error) {
      toastError(error, 'Delete failed.')
      return
    }
    // Re-score that day so the rep's performance flips back to
    // "counted" if it was previously excluded.
    // B3 fixer: scored roles only (sales/telecaller) — see SCORED_ROLES.
    try {
      if (isScoredUser(row.user_id)) {
        await supabase.rpc('compute_daily_score', {
          p_user_id: row.user_id, p_date: row.leave_date,
        })
      }
    } catch (_) { /* ignore */ }
    load()
  }

  // Phase 35.0 pass 11 — Approve / Reject handlers for pending
  // leave rows. Both flip status + recompute that rep's daily
  // score so the change is immediately reflected in /my-performance.
  async function handleApprove(row) {
    setActingOn(row.id)
    let error
    if (viaRpc) {
      // Sales Head → gated RPC (does the flip + recompute atomically, is_sales_head-gated).
      const r = await supabase.rpc('approve_leave', { p_leave_id: row.id })
      error = r.error
    } else {
      const r = await supabase.from('leaves').update({ status: 'approved' }).eq('id', row.id)
      error = r.error
      if (!error) {
        // B3 fixer: scored roles only (sales/telecaller) — see SCORED_ROLES.
        try { if (isScoredUser(row.user_id)) await supabase.rpc('compute_daily_score', { p_user_id: row.user_id, p_date: row.leave_date }) }
        catch (_) { /* ignore */ }
      }
    }
    setActingOn(null)
    if (error) { setErr('Approve failed: ' + error.message); return }
    load()
  }
  async function handleReject(row) {
    if (!(await confirmDialog({
      title: 'Reject leave?',
      message: `Reject leave for ${userMap[row.user_id] || 'this rep'} on ${fmtDate(row.leave_date)}. Rep will be marked working for that day.`,
      confirmLabel: 'Reject',
      danger: true,
    }))) return
    setActingOn(row.id)
    let error
    if (viaRpc) {
      const r = await supabase.rpc('reject_leave', { p_leave_id: row.id, p_note: null })
      error = r.error
    } else {
      const r = await supabase.from('leaves').update({ status: 'rejected' }).eq('id', row.id)
      error = r.error
      if (!error) {
        // Re-score with rejected status so the day counts again.
        // B3 fixer: scored roles only (sales/telecaller) — see SCORED_ROLES.
        try { if (isScoredUser(row.user_id)) await supabase.rpc('compute_daily_score', { p_user_id: row.user_id, p_date: row.leave_date }) }
        catch (_) { /* ignore */ }
      }
    }
    setActingOn(null)
    if (error) { setErr('Reject failed: ' + error.message); return }
    load()
  }

  // Filter loaded leaves by rep (Phase 273) then status tab.
  const filteredLeaves = useMemo(() => {
    let rows = leaves
    if (fRepFilter !== 'all') rows = rows.filter(l => l.user_id === fRepFilter)
    if (statusFilter !== 'all') rows = rows.filter(l => (l.status || 'approved') === statusFilter)
    return rows
  }, [leaves, statusFilter, fRepFilter])

  // Count per status for tab badges — respect the rep filter so the badges
  // match what the table shows when a rep is selected (Phase 273).
  const statusCounts = useMemo(() => {
    const base = fRepFilter === 'all' ? leaves : leaves.filter(l => l.user_id === fRepFilter)
    const c = { pending: 0, approved: 0, rejected: 0, all: base.length }
    base.forEach(l => {
      const s = l.status || 'approved'
      if (c[s] != null) c[s] += 1
    })
    return c
  }, [leaves, fRepFilter])

  if (!canApprove) return null

  return (
    <div className="v2d-leaves" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* ─── Header ────────────────────────────────────── */}
      {!embedded && (
        <div className="v2d-page-head">
          <div>
            <div className="v2d-page-kicker">HR · Time off</div>
            <h1 className="v2d-page-title">Leaves</h1>
            <div className="v2d-page-sub">
              Mark approved leave days for the team. The performance score
              excludes these days automatically — reps don't lose variable
              salary for time off.
            </div>
          </div>
        </div>
      )}

      {/* ─── Add leave form ─────────────────────────────── */}
      {(canEdit || err) && (
      <div className="v2d-panel" style={{ padding: 16 }}>
        {canEdit && (
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: 10, alignItems: 'end',
        }}>
          <div>
            <label style={labelStyle}>Team member *</label>
            <select
              value={fUser}
              onChange={e => setFUser(e.target.value)}
              style={inputStyle}
            >
              <option value="">— pick rep —</option>
              {/* Phase 674 - HR / Accounts / Office Admin cannot add their own approved leave (the owner decides it),
                  and leave for the owner / partner is the owner's call */}
              {users.filter(u => u.is_active && u.role !== 'admin'
                && (['admin', 'co_owner'].includes(profile?.role) || (u.id !== profile?.id && u.role !== 'co_owner'))).map(u => (
                <option key={u.id} value={u.id}>{u.name} · {ROLE_LABEL[u.role] || u.role}</option>
              ))}
            </select>
          </div>
          <div>
            <label style={labelStyle}>Start date *</label>
            <input
              type="date"
              value={fDate}
              onChange={e => setFDate(e.target.value)}
              style={inputStyle}
            />
          </div>
          {/* Phase 121 — optional range end. Blank = single day. */}
          <div>
            <label style={labelStyle}>End date (optional)</label>
            <input
              type="date"
              value={fEndDate}
              min={fDate}
              onChange={e => setFEndDate(e.target.value)}
              style={inputStyle}
            />
          </div>
          {/* Phase 121 — paid vs unpaid (writes is_paid_request). */}
          <div>
            <label style={labelStyle}>Pay *</label>
            <select
              value={fPaid === null ? '' : fPaid ? 'paid' : 'unpaid'}
              onChange={e => setFPaid(e.target.value === '' ? null : e.target.value === 'paid')}
              style={inputStyle}
            >
              <option value="">Choose</option>
              <option value="paid">Paid</option>
              <option value="unpaid">Unpaid</option>
            </select>
          </div>
          <div>
            <label style={labelStyle}>Type</label>
            <select
              value={fType}
              onChange={e => setFType(e.target.value)}
              style={inputStyle}
            >
              {LEAVE_TYPES.map(t => (
                <option key={t.key} value={t.key}>{t.label}</option>
              ))}
            </select>
          </div>
          <div style={{ gridColumn: 'span 2', minWidth: 0 }}>
            <label style={labelStyle}>Reason (optional)</label>
            <input
              type="text"
              value={fReason}
              onChange={e => setFReason(e.target.value)}
              placeholder="Sick · family function · etc."
              style={inputStyle}
            />
          </div>
          {/* Phase 36 — half-day checkbox. When checked, the row
              saves with is_half_day=true and the salary RPC counts
              it as 0.5 day against the rep's annual quota. */}
          <div style={{ alignSelf: 'end', display: 'flex', alignItems: 'center', gap: 8, height: 38 }}>
            <label style={{
              display: 'inline-flex', alignItems: 'center', gap: 8,
              fontSize: 13, color: 'var(--v2-ink-1)', cursor: 'pointer',
              userSelect: 'none',
            }}>
              <input
                type="checkbox"
                checked={fHalfDay && !fEndDate}
                disabled={!!fEndDate}
                onChange={e => setFHalfDay(e.target.checked)}
                style={{ width: 16, height: 16, accentColor: 'var(--accent, #FFE600)', cursor: fEndDate ? 'not-allowed' : 'pointer', opacity: fEndDate ? 0.45 : 1 }}
              />
              <span>Half-day (0.5){fEndDate ? ' · single day only' : ''}</span>
            </label>
          </div>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="v2d-cta"
            style={{ alignSelf: 'end', height: 38 }}
          >
            <Plus size={14} /> {saving ? 'Saving…' : 'Save leave'}
          </button>
        </div>
        )}
        {err && (
          <div style={{
            marginTop: 10, padding: '8px 12px', borderRadius: 8,
            background: 'rgba(239,68,68,.08)', color: 'var(--v2-rose, #EF4444)',
            fontSize: 13, display: 'flex', alignItems: 'center', gap: 6,
          }}>
            <AlertTriangle size={14} /> {err}
          </div>
        )}
      </div>
      )}

      {/* Phase 273 — rep + month review filters. Month reloads the list (any
          month); rep + status narrow the loaded rows. Pending requests always
          show regardless of month so the approval queue is never hidden. */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
        <div>
          <label style={labelStyle}>Rep</label>
          <select value={fRepFilter} onChange={e => setFRepFilter(e.target.value)} style={inputStyle}>
            <option value="all">All reps</option>
            {users.filter(u => u.is_active).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </div>
        <div>
          <label style={labelStyle}>Month</label>
          <input type="month" value={fMonthFilter} onChange={e => setFMonthFilter(e.target.value)} style={inputStyle} />
        </div>
      </div>

      {/* Phase 35.0 pass 11 — status filter tabs above the table.
          Defaults to 'pending' so the admin sees the action queue
          first. Counts come from the un-filtered leaves array. */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {[
          { key: 'pending',  label: 'Pending',  tint: 'var(--accent, #FFE600)' },
          { key: 'approved', label: 'Approved', tint: '#2BD8A0' },
          { key: 'rejected', label: 'Rejected', tint: '#FF6F61' },
          { key: 'all',      label: 'All',      tint: 'var(--v2-ink-2)' },
        ].map(t => {
          const active = statusFilter === t.key
          const count = statusCounts[t.key] || 0
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setStatusFilter(t.key)}
              style={{
                padding: '8px 14px', borderRadius: 999,
                border: `1px solid ${active ? t.tint : 'var(--v2-line)'}`,
                background: active ? `${t.tint}22` : 'transparent',
                color: active ? t.tint : 'var(--v2-ink-1)',
                fontSize: 12, fontWeight: 600, cursor: 'pointer',
                display: 'inline-flex', alignItems: 'center', gap: 6,
              }}
            >
              <span>{t.label}</span>
              <span style={{
                padding: '1px 7px', borderRadius: 999,
                background: active ? t.tint : 'var(--v2-bg-2)',
                color: active ? 'var(--accent-fg, #0f172a)' : 'var(--v2-ink-2)',
                fontSize: 12, fontWeight: 700,
                fontFamily: 'var(--font-mono, monospace)',
              }}>{count}</span>
            </button>
          )
        })}
      </div>

      {/* ─── Last 60 days of leaves ──────────────────────── */}
      <div className="v2d-panel" style={{ overflow: 'hidden', padding: 0 }}>
        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: 'var(--v2-ink-2)' }}>
            Loading leaves…
          </div>
        ) : filteredLeaves.length === 0 ? (
          <div className="v2d-empty-card" style={{ padding: 40, textAlign: 'center' }}>
            <div className="v2d-empty-ic" style={{ marginBottom: 12 }}>
              <Calendar size={28} strokeWidth={1.6} />
            </div>
            <div className="v2d-empty-t">
              {statusFilter === 'pending' && 'No pending requests'}
              {statusFilter === 'approved' && 'No approved leaves'}
              {statusFilter === 'rejected' && 'No rejected leaves'}
              {statusFilter === 'all' && 'No leaves recorded'}
            </div>
            <div className="v2d-empty-s">
              {statusFilter === 'pending'
                ? 'Reps can request leave from the My Offer page — requests land here for your approval.'
                : 'When a rep is on approved time off, mark it here so it doesn\'t count against their monthly performance score.'}
            </div>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="v2d-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--v2-line)', color: 'var(--v2-ink-2)' }}>
                  <th style={thStyle}>Date</th>
                  <th style={thStyle}>Team member</th>
                  <th style={thStyle}>Type</th>
                  <th style={thStyle}>Status</th>
                  <th style={thStyle}>Reason</th>
                  <th style={{ ...thStyle, width: 160, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredLeaves.map(row => {
                  const status = row.status || 'approved'
                  const statusTint = status === 'pending'  ? 'var(--accent, #FFE600)'
                                   : status === 'approved' ? '#2BD8A0'
                                   : '#FF6F61'
                  const busy = actingOn === row.id
                  return (
                    <tr key={row.id} style={{ borderBottom: '1px solid var(--v2-line)' }}>
                      <td style={tdStyle}>{fmtDate(row.leave_date)}</td>
                      <td style={tdStyle}>
                        <span style={{ fontWeight: 600, color: 'var(--v2-ink-0)' }}>
                          <Face id={row.user_id} name={userMap[row.user_id]} size={28} />{userMap[row.user_id] || 'Unknown'}
                        </span>
                      </td>
                      <td style={tdStyle}>
                        <div style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
                          <span style={{
                            display: 'inline-block', padding: '2px 10px',
                            borderRadius: 999, fontSize: 12, fontWeight: 600,
                            textTransform: 'capitalize',
                            background: 'rgba(255,255,255,.06)',
                            color: 'var(--v2-ink-1)',
                          }}>
                            {row.leave_type}{row.is_half_day ? ' · ½' : ''}
                          </span>
                          {/* Phase 36.10 — paid / unpaid pill. */}
                          {row.is_paid_request === false ? (
                            <span style={{
                              display: 'inline-block', padding: '2px 8px',
                              borderRadius: 999, fontSize: 12, fontWeight: 700,
                              background: 'rgba(255,111,97,.14)',
                              color: '#FF6F61',
                              border: '1px solid rgba(255,111,97,.35)',
                              textTransform: 'uppercase', letterSpacing: '.04em',
                            }}>Unpaid</span>
                          ) : (
                            <span style={{
                              display: 'inline-block', padding: '2px 8px',
                              borderRadius: 999, fontSize: 12, fontWeight: 700,
                              background: 'rgba(43,216,160,.14)',
                              color: '#2BD8A0',
                              border: '1px solid rgba(43,216,160,.35)',
                              textTransform: 'uppercase', letterSpacing: '.04em',
                            }}>Paid</span>
                          )}
                        </div>
                      </td>
                      <td style={tdStyle}>
                        <span style={{
                          display: 'inline-block', padding: '2px 10px',
                          borderRadius: 999, fontSize: 12, fontWeight: 700,
                          textTransform: 'capitalize',
                          background: `${statusTint}22`,
                          color: statusTint,
                          border: `1px solid ${statusTint}44`,
                        }}>
                          {status}
                        </span>
                      </td>
                      <td style={tdStyle}>
                        <span style={{ color: 'var(--v2-ink-2)' }}>
                          {row.reason || '—'}
                        </span>
                      </td>
                      <td style={{ ...tdStyle, textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 6, justifyContent: 'flex-end' }}>
                          {status === 'pending' && profile?.role !== 'accounts' && (['admin', 'co_owner'].includes(profile?.role) || row.user_id !== profile?.id) && (
                            <>
                              <button
                                onClick={() => handleApprove(row)}
                                disabled={busy}
                                className="v2d-ghost"
                                title="Approve leave"
                                style={{
                                  color: '#2BD8A0',
                                  borderColor: '#2BD8A044',
                                  background: 'rgba(43,216,160,.10)',
                                }}
                              >
                                <Check size={13} /> Approve
                              </button>
                              <button
                                onClick={() => handleReject(row)}
                                disabled={busy}
                                className="v2d-ghost"
                                title="Reject leave"
                                style={{
                                  color: '#FF6F61',
                                  borderColor: '#FF6F6144',
                                  background: 'rgba(255,111,97,.10)',
                                }}
                              >
                                <XIcon size={13} /> Reject
                              </button>
                            </>
                          )}
                          {canEdit && <button
                            onClick={() => handleDelete(row)}
                            className="v2d-ghost"
                            title="Delete leave"
                            style={{ color: 'var(--v2-rose, #EF4444)' }}
                          >
                            <Trash2 size={13} />
                          </button>}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

const labelStyle = {
  display: 'block',
  fontSize: 12, fontWeight: 600,
  color: 'var(--v2-ink-2)',
  marginBottom: 4,
  textTransform: 'uppercase',
  letterSpacing: '.08em',
}
const inputStyle = {
  width: '100%',
  padding: '9px 12px',
  background: 'var(--v2-bg-2)',
  border: '1px solid var(--v2-line)',
  borderRadius: 8,
  color: 'var(--v2-ink-0)',
  fontSize: 13,
  outline: 'none',
  fontFamily: 'inherit',
  height: 38,
}
const thStyle = { padding: '10px 14px', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', textTransform: 'uppercase', letterSpacing: '.08em' }
const tdStyle = { padding: '12px 14px', fontSize: 13, color: 'var(--v2-ink-1)', verticalAlign: 'top' }
