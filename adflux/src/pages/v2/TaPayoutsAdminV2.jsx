// src/pages/v2/TaPayoutsAdminV2.jsx
//
// Phase 33H (item D) — admin TA Payouts page.
//
// What it does:
//   • Pick a rep + month.
//   • Show per-day breakdown: date, primary city, km, DA, bike, hotel,
//     total, status. Admin can approve/reject/edit hotel inline.
//   • "Recompute month" button → calls backfill_ta() Edge RPC. Useful
//     after GPS issues are fixed or new pings come in late.
//   • CSV export — what finance opens in Excel for the month-end payout.
//   • Aggregate totals at the bottom.
//
// Sales / agency / telecaller can't reach this page (route is gated
// by <RequirePrivileged>). RLS on daily_ta also enforces this.
//
// v1 keeps the UI tight:
//   • One rep, one month at a time. Multi-rep dashboard can come later.
//   • Hotel is an inline editable number — admin manually adds hotel
//     claims after reviewing GPS trail (auto-hotel-detect is v2).
//   • CSV export is client-side (papaparse-free; we just build the
//     string and use a Blob download).

import { Face } from '../../components/work/Face'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Wallet, RefreshCw, Download, Check, X, AlertTriangle, MapPin,
  Settings2, ChevronDown,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import V2Hero from '../../components/v2/V2Hero'
import { toastError, toastSuccess } from '../../components/v2/Toast'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { RingMilestoneRow } from '../../components/v2/RingMilestone'
import { taLastClosedDate } from '../../utils/istDate'

function fmtINR(n) {
  return '₹' + new Intl.NumberFormat('en-IN').format(Math.round(Number(n) || 0))
}

function fmtDateShort(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleDateString('en-IN', {
      day: '2-digit', month: 'short',
    })
  } catch { return iso }
}

function fmtDow(iso) {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleDateString('en-IN', { weekday: 'short' })
  } catch { return '' }
}

function monthISO(d = new Date()) {
  // Phase 34Z.70 — IST month-start so a 1:00 AM UTC visit (which is
  // 6:30 AM IST same day) still resolves to the current Indian month
  // instead of the previous UTC day.
  // Phase 36.2 — owner reported (16 May 2026) that the month picker
  // showed April 2026 as the latest option on 16 May 2026. Root
  // cause: `new Date(y, m, 1)` constructs a LOCAL-TZ midnight, and
  // `.toISOString()` then shifts BACK by the UTC offset (IST = +5:30),
  // landing on the 30th of the previous month. Build the ISO date
  // string directly from UTC components — no round-trip through a
  // local-tz Date constructor.
  const ist = new Date(d.getTime() + (5.5 * 60 * 60 * 1000))
  const y = ist.getUTCFullYear()
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0')
  return `${y}-${m}-01`
}

// Month label like "May 2026".
function monthLabel(iso) {
  if (!iso) return ''
  // Phase 36.2 — parse YYYY-MM-DD without going through Date's
  // TZ-aware parser. `new Date('2026-05-01')` is interpreted as
  // UTC midnight; on the client side (IST) that renders as
  // April 30 22:30 IST → toLocaleDateString → 'April 2026' (wrong
  // month). Read year + month from the string itself.
  const [yStr, mStr] = iso.split('-')
  const y = parseInt(yStr, 10)
  const m = parseInt(mStr, 10) - 1
  if (!Number.isFinite(y) || !Number.isFinite(m)) return iso
  // Use UTC midnight + explicit timeZone:'UTC' so locale formatter
  // doesn't shift the date back into the previous month.
  const d = new Date(Date.UTC(y, m, 1))
  return d.toLocaleDateString('en-IN', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  })
}

// Phase 34Z.70 — owner reported (15 May 2026) the month picker showed
// April first instead of the current month. Root cause: lastSixMonths
// used the browser's `new Date()` which on Vercel edge / mistuned
// devices can drift one month. Force the current IST month to be the
// first option, then walk back 5 months from there.
function lastSixMonths() {
  // Phase 36.2 — same fix as monthISO above. Build ISO strings
  // directly from year + month numbers; never round-trip through
  // `new Date(y, m, 1).toISOString()` because the local-TZ midnight
  // shifts to the previous month under any positive UTC offset
  // (IST = +5:30 → result lands on day 30/31 of prior month).
  const out = []
  const now = new Date()
  const ist = new Date(now.getTime() + (5.5 * 60 * 60 * 1000))
  let y = ist.getUTCFullYear()
  let m = ist.getUTCMonth() // 0..11
  for (let i = 0; i < 6; i++) {
    const mm = String(m + 1).padStart(2, '0')
    out.push(`${y}-${mm}-01`)
    m -= 1
    if (m < 0) { m = 11; y -= 1 }
  }
  return out
}

// Phase 39 — `embedded` prop suppresses own page-head when mounted
// inside PeopleV2 (which renders the shared "People" head once).
export default function TaPayoutsAdminV2({ embedded = false }) {
  const navigate = useNavigate()
  const profile = useAuthStore(s => s.profile)
  const isAdmin = ['admin', 'co_owner', 'accounts', 'hr', 'office_admin'].includes(profile?.role) // Phase 182 accounts + 2026-08-03 HR (approve TA/DA)
  // Sales Head (manager P3) — approves her team's TA/DA via the gated
  // sales_head_* RPCs (her RLS denies the direct UPDATE). Page via RequireApprovals.
  const isSalesHead = profile?.is_sales_head === true
  // Phase 644 - a sales head (team_role) approves / rejects HIS reps' travel only,
  // through the gated RPCs. Mark paid, hotel edit, recompute and city ceilings stay admin.
  const isTeamHead = profile?.team_role === 'sales_manager' && !isAdmin
  const canApprove = isAdmin || isSalesHead || isTeamHead
  const viaRpc = (isSalesHead || isTeamHead) && !isAdmin
  // Phase 674 - hide controls the database refuses for this role (they looked like they worked)
  const canTuneTa      = ['admin', 'co_owner'].includes(profile?.role)
  const canRecomputeTa = ['admin', 'co_owner', 'accounts'].includes(profile?.role)
  // Phase 918 - owner 17 Dec 2026: travel claims are decided by Accounts (Diya) only; HR sees them, cannot act
  const hrViewOnly = profile?.role === 'hr'

  useEffect(() => {
    if (profile && !canApprove) navigate('/work')
  }, [profile, canApprove, navigate])

  const [users, setUsers]       = useState([])
  const [otherNames, setOtherNames] = useState({})   // names for rows whose person is not in the active list (left / other role)
  const [rows, setRows]         = useState([])
  // Phase 803.1 - ?user=<id> (from Approvals "Check days") opens that person's days; default = All team (Phase 225)
  const [fUser, setFUser]       = useState(() => new URLSearchParams(window.location.search).get('user') || 'ALL')
  const [fMonth, setFMonth]     = useState(monthISO())
  const [loading, setLoading]   = useState(false)
  const [recomputing, setRecomputing] = useState(false)
  const [err, setErr]           = useState('')
  // Phase 33I (B9 fix) — city ceilings inline editor. Collapsed by
  // default; expands to show all 21 cities with editable daily_da,
  // bike_per_km, hotel_rate, radius_km. Admin can widen a radius
  // when reps report falling outside a city.
  const [ceilingsOpen, setCeilingsOpen] = useState(false)
  const [ceilings, setCeilings] = useState([])
  // Phase 33M — desktop-only polish: status filter + bulk approve.
  // 'all' shows everything, others scope the table down. Bulk approve
  // hits every visible pending row in one supabase update.
  const [statusFilter, setStatusFilter] = useState('all')
  const [bulkBusy, setBulkBusy] = useState(false)
  // Phase 36.3 — rep-side TA/DA claim requests. Reps submit via
  // TaDaRequestPanel (lives on /my-offer); rows land in ta_da_requests
  // with status='pending'. Admin had no view → owner reported the
  // claim queue was invisible. Surface pending requests at the top of
  // /admin/ta-payouts so admin can Approve / Reject in one place.
  const [pendingRequests, setPendingRequests] = useState([])
  const [requestActingOn, setRequestActingOn] = useState(null)
  const [reqErr, setReqErr] = useState('')   // §HR: claim-queue load failed — was a silent blank (admin blind to pending claims)

  // Load rep list once.
  useEffect(() => {
    if (!canApprove) return
    ;(async () => {
      let q = supabase.from('users').select('id, name, role')
      if (isTeamHead) q = q.eq('manager_id', profile.id)   // Phase 644 - his reps only
      const { data } = await q
        // Phase 225 — agency (Phase 101.A2) + telecaller dropped: neither does
        // field travel, so neither earns TA/DA (TCs are phone-only). Active
        // reps only — deactivated members shouldn't clutter the TA list.
        // Phase 621 - ops technicians earn TA too (their rows showed '—')
        .in('role', ['sales', 'operation_executive', 'operation_head'])
        .eq('is_active', true)
        .order('name', { ascending: true })
      setUsers(data || [])
      // Default filter is 'ALL' (see fUser useState) — no auto-select-first-rep.
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canApprove])

  // Load TA rows whenever rep or month changes.
  // Phase 87.1 — fUser='ALL' loads rows across every active rep.
  async function loadRows(silent) {
    if (!fUser || !fMonth) { setRows([]); return }
    // A silent reload (auto-refresh / after an action) keeps the table on screen; a filter
    // change always shows the spinner so old rows never sit under a new filter.
    if (silent !== true) setLoading(true)
    setErr('')
    const monthEnd = (() => {
      const d = new Date(fMonth)
      d.setMonth(d.getMonth() + 1)
      d.setDate(0)
      return d.toISOString().slice(0, 10)
    })()
    let q = supabase.from('daily_ta')
      .select('*')
      .gte('ta_date', fMonth)
      .lte('ta_date', monthEnd)
      .order('ta_date', { ascending: true })
    if (fUser !== 'ALL') q = q.eq('user_id', fUser)
    if (viaRpc) q = q.neq('user_id', profile?.id)   // Phase 644 - his reps' days, never his own
    const { data, error } = await q
    setLoading(false)
    if (error) { setErr(error.message); return }
    setRows(data || [])
    const missing = [...new Set((data || []).map(r => r.user_id))].filter(id => !users.some(u => u.id === id) && !otherNames[id])
    if (missing.length) {
      const { data: more } = await supabase.from('users').select('id, name').in('id', missing)
      if (more?.length) setOtherNames(o => ({ ...o, ...Object.fromEntries(more.map(u => [u.id, u.name])) }))
    }
  }
  useEffect(() => { loadRows() }, [fUser, fMonth]) // eslint-disable-line

  // Phase 36.3 — pending claim requests across all reps. Pulled
  // independently of the per-rep daily_ta table so admin sees the
  // global queue regardless of which rep is selected in the filter.
  async function loadRequests() {
    // Phase 36.6 — owner reported the rep claim queue panel never
    // rendered despite 4 pending rows visible to admin in SQL. Root
    // cause: PostgREST `users(name)` embed silently returns null /
    // empty under some FK / RLS combos, and the array we set was
    // either empty or had no `.users` field, breaking the {req.users?.name}
    // render. Fix — split into two plain selects and merge client-side.
    // No FK embed = no edge cases.
    setReqErr('')
    let reqQ = supabase
      .from('ta_da_requests')
      .select('id, user_id, claim_date, kind, claim_km, claim_amount, city, reason, receipt_url, status, created_at')
      .eq('status', 'pending')
    if (viaRpc) reqQ = reqQ.neq('user_id', profile?.id)   // Phase 644 - a head never decides his own claim
    const { data: reqs, error: reqError } = await reqQ
      .order('created_at', { ascending: false })
      .limit(50)
    if (reqError) {
      // §HR: a FAILED read must NOT look like "no pending claims" — the panel
      // hides when empty, so a silent error left admin blind to the queue.
      setReqErr('Could not load rep claim requests. Please retry.')
      setPendingRequests([])
      return
    }
    if (!reqs || reqs.length === 0) {
      setPendingRequests([])
      return
    }
    const ids = [...new Set(reqs.map(r => r.user_id))]
    const { data: usersRows } = await supabase
      .from('users')
      .select('id, name')
      .in('id', ids)
    const nameById = Object.fromEntries((usersRows || []).map(u => [u.id, u.name]))
    setPendingRequests(reqs.map(r => ({ ...r, users: { name: nameById[r.user_id] || '—' } })))
  }
  useEffect(() => { if (canApprove) loadRequests() }, [canApprove])
  // Phase 34Z.70 — refetch on tab-resume so admin sees newly-pinged
  // rows the moment they switch back from another tab.
  // Phase 34Z.88 — dropped enabled gate. loadRows itself returns early
  // when fUser / fMonth missing (line 134), so unconditional mount
  // covers the case where admin clears filters then returns to tab.
  useAutoRefresh(() => loadRows(true))

  // Load city ceilings the first time the admin expands the editor.
  async function loadCeilings() {
    const { data, error } = await supabase.from('city_da_ceilings')
      .select('*')
      .order('display_order', { ascending: true })
    if (!error) setCeilings(data || [])
  }
  useEffect(() => { if (ceilingsOpen && ceilings.length === 0) loadCeilings() }, [ceilingsOpen]) // eslint-disable-line

  // Inline-save a single ceiling field. Saves on blur. Recomputes
  // nothing — admin can hit "Recompute month" after if they want the
  // change to flow into existing daily_ta rows.
  async function saveCeilingField(row, field, valueRaw) {
    const num = Math.max(0, Number(valueRaw))
    if (Number.isNaN(num) || num === Number(row[field])) return
    const { error } = await supabase.from('city_da_ceilings')
      .update({ [field]: num }).eq('id', row.id)
    if (error) { toastError(error, `Save failed: ${error.message}`); return }
    loadCeilings()
  }

  // Phase 87.2 — hide zero-value rows from the approval list.
  // Owner directive 24 May 2026: "with 0 amount why we need to
  // approve it? it should not show if all value is 0". When a rep
  // has no GPS pings for a day, compute_daily_ta auto-creates a
  // row with km=0, da=0, bike=0, hotel=0, total=0. Surfacing 22
  // such rows per rep × 6 reps was noise.
  // Toggle `showEmpty` lets admin opt back in if they want to see
  // the full calendar including idle days.
  const [showEmpty, setShowEmpty] = useState(false)
  const isZeroRow = (r) =>
    Number(r.km_traveled || 0) === 0 &&
    Number(r.da_amount   || 0) === 0 &&
    Number(r.bike_amount || 0) === 0 &&
    Number(r.hotel_amount|| 0) === 0 &&
    Number(r.total_amount|| 0) === 0

  // Phase 33M — scope rows to status filter. Totals + bulk operations
  // act on the FILTERED set so admin can "approve all visible
  // pending" without affecting other statuses.
  const visibleRows = useMemo(() => {
    const byStatus = statusFilter === 'all'
      ? rows
      : rows.filter(r => r.status === statusFilter)
    return showEmpty ? byStatus : byStatus.filter(r => !isZeroRow(r))
  }, [rows, statusFilter, showEmpty])

  // Status counts — recompute on the non-empty subset by default so
  // the chip badges match what admin actually sees.
  const statusCounts = useMemo(() => {
    const source = showEmpty ? rows : rows.filter(r => !isZeroRow(r))
    const out = { all: source.length, pending: 0, approved: 0, paid: 0, rejected: 0 }
    source.forEach(r => { out[r.status] = (out[r.status] || 0) + 1 })
    return out
  }, [rows, showEmpty])

  const hiddenZeroCount = rows.filter(isZeroRow).length

  // Bulk approve every visible pending row. Confirmation required.
  async function bulkApprovePending() {
    // Phase 925: a day can be approved only once it is over (8:15 PM IST); the DB refuses earlier ones.
    const targets = visibleRows.filter(r => r.status === 'pending' && r.ta_date <= taLastClosedDate())
    if (targets.length === 0) {
      toastError(new Error('No pending rows'), 'No pending rows in the current filter.')
      return
    }
    // Phase 41.8 — confirmDialog instead of native confirm() per §26.
    if (!(await confirmDialog({
      title: 'Approve all pending TA rows?',
      message: `Approve all ${targets.length} pending TA rows for this rep + month? This credits the rep's TA total.`,
      confirmLabel: 'Approve all',
    }))) return
    setBulkBusy(true)
    const ids = targets.map(r => r.id)
    let error
    if (viaRpc) {
      const r = await supabase.rpc('sales_head_approve_ta_rows', { p_ids: ids })
      error = r.error
    } else {
      const r = await supabase.from('daily_ta').update({
        status: 'approved',
        approved_by: profile?.id,
        approved_at: new Date().toISOString(),
      }).in('id', ids)
      error = r.error
    }
    setBulkBusy(false)
    if (error) { toastError(error, 'Bulk approve failed: ' + error.message); return }
    toastSuccess('Pending rows approved.')
    loadRows(true)
  }

  // Aggregate footer.
  const totals = useMemo(() => {
    return visibleRows.reduce((acc, r) => {
      acc.km     += Number(r.km_traveled)  || 0
      acc.da     += Number(r.da_amount)    || 0
      acc.bike   += Number(r.bike_amount)  || 0
      acc.hotel  += Number(r.hotel_amount) || 0
      acc.total  += Number(r.total_amount) || 0
      if (r.status === 'approved') acc.approvedTotal += Number(r.total_amount) || 0
      if (r.status === 'paid')     acc.paidTotal     += Number(r.total_amount) || 0
      return acc
    }, { km: 0, da: 0, bike: 0, hotel: 0, total: 0, approvedTotal: 0, paidTotal: 0 })
  }, [visibleRows])   // §HR fix: was [rows] — footer/grand-total now recalcs when the status filter or empty-days toggle changes

  // Phase 36.3 — request approval handlers. Single-row flip on
  // ta_da_requests. Approve → status='approved'; Reject → status=
  // 'rejected' with an optional admin_note prompt. compute_monthly_salary
  // can read approved requests on a follow-up commit.
  async function handleApproveRequest(req) {
    setRequestActingOn(req.id)
    let error
    if (viaRpc) {
      const r = await supabase.rpc('sales_head_approve_ta_request', { p_id: req.id })
      error = r.error
    } else {
      const r = await supabase.from('ta_da_requests').update({
        status: 'approved',
        decided_at: new Date().toISOString(),
        decided_by: profile?.id,
      }).eq('id', req.id)
      error = r.error
    }
    setRequestActingOn(null)
    if (error) { toastError(error, 'Approve failed: ' + error.message); return }
    loadRequests()
  }
  async function handleRejectRequest(req) {
    const note = prompt(`Reject ${req.users?.name || 'this'} claim — note for the rep (optional):`)
    if (note === null) return
    setRequestActingOn(req.id)
    let error
    if (viaRpc) {
      const r = await supabase.rpc('sales_head_reject_ta_request', { p_id: req.id, p_note: note?.trim() || null })
      error = r.error
    } else {
      const r = await supabase.from('ta_da_requests').update({
        status: 'rejected',
        admin_note: note?.trim() || null,
        decided_at: new Date().toISOString(),
        decided_by: profile?.id,
      }).eq('id', req.id)
      error = r.error
    }
    setRequestActingOn(null)
    if (error) { toastError(error, 'Reject failed: ' + error.message); return }
    loadRequests()
  }

  async function handleRecompute() {
    if (!fUser || !fMonth) return
    // Phase 41.8 — confirmDialog instead of native confirm() per §26.
    if (!(await confirmDialog({
      title: 'Recompute this month?',
      message: 'Recompute TA for the whole month for this rep? Approved + paid days are preserved.',
      confirmLabel: 'Recompute',
    }))) return
    setRecomputing(true); setErr('')
    const { error } = await supabase.rpc('backfill_ta', {
      p_user_id: fUser, p_month_start: fMonth,
    })
    setRecomputing(false)
    if (error) { setErr(error.message); return }
    loadRows(true)
  }

  // Inline status flip — admin tags a row approved / rejected / paid.
  async function setStatus(row, nextStatus) {
    if ((nextStatus === 'approved' || nextStatus === 'paid') && row.ta_date > taLastClosedDate()) {
      toastError(new Error('TA_DAY_NOT_OVER'), 'This day is not over yet. Travel can be approved after 8:15 PM.')
      return
    }
    if (viaRpc) {   // Phase 644 - approve / reject only
      const fn = nextStatus === 'approved' ? 'sales_head_approve_ta_rows'
               : nextStatus === 'rejected' ? 'sales_head_reject_ta_rows' : null
      if (!fn) return
      const { error } = await supabase.rpc(fn, { p_ids: [row.id] })
      if (error) { toastError(error, 'Status update failed: ' + error.message); return }
      loadRows(true)
      return
    }
    const patch = { status: nextStatus }
    if (nextStatus === 'approved') {
      patch.approved_by = profile?.id
      patch.approved_at = new Date().toISOString()
    }
    const { error } = await supabase.from('daily_ta')
      .update(patch).eq('id', row.id)
    if (error) { toastError(error, 'Status update failed: ' + error.message); return }
    loadRows(true)
  }

  // Inline hotel edit. Saves on blur.
  async function setHotel(row, hotelValueRaw) {
    const hotelValue = Math.max(0, Math.round(Number(hotelValueRaw) || 0))
    if (hotelValue === Number(row.hotel_amount || 0)) return  // no change
    const newTotal = Number(row.da_amount || 0)
                   + Number(row.bike_amount || 0)
                   + hotelValue
    const { error } = await supabase.from('daily_ta')
      .update({ hotel_amount: hotelValue, total_amount: newTotal })
      .eq('id', row.id)
    if (error) { toastError(error, 'Hotel save failed: ' + error.message); return }
    loadRows(true)
  }

  // CSV export — what finance opens in Excel.
  function exportCsv() {
    if (visibleRows.length === 0) return
    const repName = users.find(u => u.id === fUser)?.name || 'rep'
    const lines = [
      ['Date','Day','City','Category','KM','DA','Bike','Hotel','Total','Status','GPS pings','Notes'].join(','),
    ]
    visibleRows.forEach(r => {
      lines.push([
        r.ta_date,
        fmtDow(r.ta_date),
        `"${(r.primary_city || '—').replace(/"/g, '""')}"`,
        r.city_category || '',
        Number(r.km_traveled || 0).toFixed(2),
        Math.round(r.da_amount || 0),
        Math.round(r.bike_amount || 0),
        Math.round(r.hotel_amount || 0),
        Math.round(r.total_amount || 0),
        r.status,
        r.gps_pings_count || 0,
        `"${(r.notes || '').replace(/"/g, '""')}"`,
      ].join(','))
    })
    lines.push([
      'TOTAL','','','',
      totals.km.toFixed(2),
      Math.round(totals.da),
      Math.round(totals.bike),
      Math.round(totals.hotel),
      Math.round(totals.total),
      '','','',
    ].join(','))
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `TA_${repName.replace(/\s+/g, '_')}_${fMonth}.csv`
    document.body.appendChild(a); a.click(); a.remove()
    URL.revokeObjectURL(url)
  }

  if (!canApprove) return null

  // Phase 34R+ — rep name + month label for the hero.
  const selectedRepName = useMemo(
    () => users.find(u => u.id === fUser)?.name || (fUser === 'ALL' ? 'All team' : 'Select a rep'),
    [users, fUser],
  )

  // Phase 34R+ — split totals by status so the ring milestones can
  // show approved / paid / pending share of the month at a glance.
  const statusSplit = useMemo(() => {
    const out = { approved: 0, paid: 0, pending: 0 }
    for (const r of rows) {
      const amt = Number(r.total_amount || 0)   // §HR fix: was r.total (undefined → rings read ₹0)
      if (r.status === 'paid')     out.paid     += amt
      else if (r.status === 'approved') out.approved += amt
      else                          out.pending  += amt
    }
    out.total = out.approved + out.paid + out.pending   // month total (all rows) — the ring denominator
    return out
  }, [rows])

  return (
    <div className="v2d-ta" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Phase 624: page head now sits ABOVE the hero, and the hero eyebrow is just the
          month, so "HR · Finance" no longer shows twice. */}
      {!embedded && (
        <div className="v2d-page-head">
          <div>
            <div className="v2d-page-kicker">HR · Finance</div>
            <h1 className="v2d-page-title">TA Claims</h1>
            <div className="v2d-page-sub">
              Bike TA is worked out from each rep's GPS (₹3/km, max 200 km a day). DA and
              hotel are added only when a rep sends a claim{hrViewOnly ? <> (capped at the city's limit). <b>View only. Diya in Accounts approves and pays travel claims.</b></> : <> and you approve it (capped at the
              city's limit). Approve before finance pays out.</>}
            </div>
          </div>
        </div>
      )}

      {/* Phase 34R+ — V2Hero header. Replaces the bare page-head
          block. Eyebrow + selected rep + the month's grand total. */}
      <V2Hero
        eyebrow={monthLabel(fMonth)}
        value={selectedRepName}
        label={fUser ? (() => { const n = rows.filter(r => Number(r.total_amount) > 0).length; return `${n} day${n === 1 ? '' : 's'} with TA · grand total ${fmtINR(totals.total)}` })() : 'pick a rep below'}
        chip={fUser && rows.length ? `${Math.round(totals.km)} km this month` : null}
        accent={false}
      />

      {/* Phase 34R+ — Approved / Paid / Pending split as ring
          milestones. Targets = grand total so each ring shows the
          share of this month that's in each status bucket. Skipped
          when no rep selected or no rows yet. */}
      {fUser && rows.length > 0 && (
        <RingMilestoneRow
          items={[
            { value: Math.round(statusSplit.approved), target: Math.max(1, Math.round(statusSplit.total)), center: statusSplit.total ? Math.round(100 * statusSplit.approved / statusSplit.total) + '%' : '0%', color: 'var(--v2-blue, #3b82f6)', label: 'Approved', sub: fmtINR(statusSplit.approved) },
            { value: Math.round(statusSplit.paid),     target: Math.max(1, Math.round(statusSplit.total)), center: statusSplit.total ? Math.round(100 * statusSplit.paid / statusSplit.total) + '%' : '0%', color: 'var(--v2-green, #22c55e)', label: 'Paid',     sub: fmtINR(statusSplit.paid) },
            { value: Math.round(statusSplit.pending),  target: Math.max(1, Math.round(statusSplit.total)), center: statusSplit.total ? Math.round(100 * statusSplit.pending / statusSplit.total) + '%' : '0%', color: 'var(--v2-amber, #f59e0b)', label: 'Pending',  sub: fmtINR(statusSplit.pending) },
          ]}
        />
      )}

      {/* §HR: claim-queue load failed — the panel below hides when empty,
          so surface the error (with retry) instead of a silent blank. */}
      {reqErr && (
        <div className="v2d-panel" style={{ padding: 14, textAlign: 'center', color: 'var(--danger, #EF4444)' }}>
          {reqErr} <button type="button" onClick={loadRequests} style={{ marginLeft: 6, background: 'none', border: 'none', color: 'var(--blue, #3B82F6)', cursor: 'pointer', textDecoration: 'underline', font: 'inherit' }}>Retry</button>
        </div>
      )}

      {/* Phase 36.3 — Pending rep-side TA/DA claim requests. Hidden
          when zero pending. Shows across ALL reps so admin sees the
          global queue regardless of the per-rep filter below. */}
      {pendingRequests.length > 0 && (
        <div className="v2d-panel" style={{ padding: 16 }}>
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            marginBottom: 12,
          }}>
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: 8,
              fontSize: 13, fontWeight: 600, color: 'var(--accent, #FFE600)',
              letterSpacing: '0.04em', textTransform: 'uppercase',
            }}>
              <span style={{
                width: 8, height: 8, borderRadius: 999,
                background: 'var(--accent, #FFE600)',
                boxShadow: '0 0 0 4px rgba(255,230,0,0.18)',
              }} />
              <span>Rep claim requests</span>
              <span style={{
                padding: '1px 7px', borderRadius: 999,
                background: 'var(--accent, #FFE600)',
                color: 'var(--accent-fg, #0f172a)',
                fontSize: 12, fontWeight: 700,
                fontFamily: 'var(--font-mono, monospace)',
              }}>{pendingRequests.length}</span>
            </div>
          </div>
          <div style={{ overflowX: 'auto' }}>
            {/* Phase 679 - claim requests are labelled cards on a phone too, so Approve / Reject are in view */}
            <style>{TA_CARD_CSS}</style>
            <table className="ta-days" style={{ width: '100%', borderCollapse: 'collapse', minWidth: 800 }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--v2-line)', color: 'var(--v2-ink-2)' }}>
                  <th style={thStyle}>Rep</th>
                  <th style={thStyle}>Date</th>
                  <th style={thStyle}>Kind</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>Claim</th>
                  <th style={thStyle}>City</th>
                  <th style={thStyle}>Reason</th>
                  <th style={{ ...thStyle, width: 180, textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {pendingRequests.map(req => {
                  const busy = requestActingOn === req.id
                  const claimDisplay = req.kind === 'ta_override'
                    ? `${req.claim_km || 0} km`
                    : fmtINR(req.claim_amount || 0)
                  // Phase 36.7 — 4 kinds: ta_override, da_night, hotel, other.
                  const kindMeta = {
                    ta_override: { label: 'TA km',    bg: 'rgba(90,176,255,0.14)',  fg: '#5AB0FF' },
                    da_night:    { label: 'DA night', bg: 'rgba(255,230,0,0.14)',   fg: 'var(--accent, #FFE600)' },
                    hotel:       { label: 'Hotel',    bg: 'rgba(168,139,255,0.14)', fg: '#A88BFF' },
                    other:       { label: 'Other',    bg: 'rgba(255,255,255,0.06)', fg: 'var(--v2-ink-1)' },
                  }[req.kind] || { label: req.kind, bg: 'rgba(255,255,255,0.06)', fg: 'var(--v2-ink-1)' }
                  return (
                    <tr key={req.id} style={{ borderBottom: '1px solid var(--v2-line)' }}>
                      <td data-label="Rep" style={tdStyle}>
                        <span style={{ fontWeight: 600, color: 'var(--v2-ink-0)' }}>
                          <Face id={req.user_id} name={req.users?.name} size={28} />{req.users?.name || '—'}
                        </span>
                      </td>
                      <td data-label="Date" style={tdStyle}>
                        <div style={{ fontWeight: 600, color: 'var(--v2-ink-0)' }}>{fmtDateShort(req.claim_date)}</div>
                        <div style={{ fontSize: 12, color: 'var(--v2-ink-2)' }}>{fmtDow(req.claim_date)}</div>
                      </td>
                      <td data-label="Kind" style={tdStyle}>
                        <span style={{
                          display: 'inline-block', padding: '2px 10px',
                          borderRadius: 999, fontSize: 12, fontWeight: 600,
                          background: kindMeta.bg,
                          color: kindMeta.fg,
                        }}>
                          {kindMeta.label}
                        </span>
                      </td>
                      <td data-label="Claim" style={{ ...tdStyle, textAlign: 'right', fontFamily: 'var(--font-mono, monospace)', fontWeight: 600 }}>
                        {claimDisplay}
                      </td>
                      <td data-label="City" style={tdStyle}>
                        <span style={{ color: 'var(--v2-ink-1)' }}>{req.city || '—'}</span>
                      </td>
                      <td data-label="Reason" style={tdStyle}>
                        <span style={{
                          color: 'var(--v2-ink-2)', fontSize: 12,
                          display: 'inline-block', maxWidth: 220,
                          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                        }} title={req.reason}>
                          {req.reason || '—'}
                        </span>
                      </td>
                      <td data-label="Action" style={{ ...tdStyle, textAlign: 'right' }}>
                        {hrViewOnly ? <span style={{ color: 'var(--v2-ink-2)', fontSize: 12 }}>Accounts decides</span> : <div style={{ display: 'inline-flex', gap: 6, justifyContent: 'flex-end' }}>
                          <button
                            onClick={() => handleApproveRequest(req)}
                            disabled={busy}
                            className="v2d-ghost"
                            title="Approve claim"
                            style={approveBtn}
                          >
                            <Check size={14} strokeWidth={1.6} /> Approve
                          </button>
                          <button
                            onClick={() => handleRejectRequest(req)}
                            disabled={busy}
                            className="v2d-ghost"
                            title="Reject claim"
                            style={rejectBtn}
                          >
                            <X size={14} strokeWidth={1.6} /> Reject
                          </button>
                        </div>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ─── City ceilings editor (collapsible) ───────── */}
      {/* Phase 33I (B9 fix) — admin can adjust DA, bike rate, hotel
          and radius per city without going to Supabase Studio. Useful
          when reps report falling outside a city's detection radius. */}
      {canTuneTa && (   /* Phase 674: only admin / co-owner can save city limits */
      <div className="v2d-panel" style={{ padding: 0, overflow: 'hidden' }}>
        <button
          type="button"
          onClick={() => setCeilingsOpen(v => !v)}
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            width: '100%', padding: '12px 16px', background: 'transparent',
            border: 0, cursor: 'pointer', color: 'var(--v2-ink-0)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600 }}>
            <Settings2 size={14} /> City ceilings{ceilings.length ? ` · ${ceilings.length} cities` : ''}
          </span>
          <ChevronDown
            size={14}
            style={{
              transform: ceilingsOpen ? 'rotate(180deg)' : 'rotate(0)',
              transition: 'transform .15s',
              color: 'var(--v2-ink-2)',
            }}
          />
        </button>
        {ceilingsOpen && (
          <div style={{ borderTop: '1px solid var(--v2-line)', overflowX: 'auto' }}>
            <table className="v2d-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--v2-line)', color: 'var(--v2-ink-2)' }}>
                  <th style={thStyle}>City</th>
                  <th style={thStyle}>Cat</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>Daily DA (₹)</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>Bike (₹/km)</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>Hotel (₹)</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>Radius (km)</th>
                </tr>
              </thead>
              <tbody>
                {ceilings.map(c => (
                  <tr key={c.id} style={{ borderBottom: '1px solid var(--v2-line)' }}>
                    <td style={tdStyle}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <MapPin size={12} style={{ color: 'var(--v2-ink-2)' }} />
                        <span style={{ fontWeight: 600, color: 'var(--v2-ink-0)' }}>{c.city_name}</span>
                        {c.is_home && (
                          <span style={{
                            padding: '1px 7px', borderRadius: 999, fontSize: 12, fontWeight: 700,
                            background: 'var(--v2-tint-yellow, rgba(255,230,0,0.14))', color: 'var(--accent, #FFE600)',
                            textTransform: 'uppercase', letterSpacing: '.06em',
                          }}>HQ</span>
                        )}
                      </div>
                    </td>
                    <td style={tdStyle}>
                      <span style={catChipStyle(c.category)}>{c.category}</span>
                    </td>
                    {['daily_da','bike_per_km','hotel_rate','radius_km'].map(field => (
                      <td key={field} style={{ ...tdStyle, textAlign: 'right' }}>
                        <input
                          type="number"
                          step={field === 'radius_km' || field === 'bike_per_km' ? '0.1' : '1'}
                          defaultValue={c[field] || 0}
                          onBlur={e => saveCeilingField(c, field, e.target.value)}
                          style={{
                            width: 90, textAlign: 'right',
                            padding: '4px 8px', borderRadius: 6,
                            background: 'var(--v2-bg-2)',
                            border: '1px solid var(--v2-line)',
                            color: 'var(--v2-ink-0)', fontSize: 12,
                            fontFamily: 'inherit',
                          }}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ padding: '8px 14px', fontSize: 12, color: 'var(--v2-ink-2)', borderTop: '1px solid var(--v2-line)' }}>
              Changes save on blur. Hit <strong>Recompute month</strong> above for ceiling changes to flow into existing TA rows (only pending rows update — approved/paid are preserved).
            </div>
          </div>
        )}
      </div>
      )}

      {/* ─── Filters ──────────────────────────────────── */}
      <div className="v2d-panel" style={{ padding: 14 }}>
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
          gap: 10, alignItems: 'end',
        }}>
          <div>
            <label style={labelStyle}>Team member</label>
            <select value={fUser} onChange={e => setFUser(e.target.value)} style={inputStyle}>
              {/* Phase 87.1 — "All team" option. fUser='ALL' loads
                  aggregated rows across all reps for the month.
                  Recompute button disables when ALL is selected
                  (per-rep operation only). */}
              <option value="ALL">All team</option>
              {users.map(u => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label style={labelStyle}>Month</label>
            <select value={fMonth} onChange={e => setFMonth(e.target.value)} style={inputStyle}>
              {lastSixMonths().map(m => (
                <option key={m} value={m}>{monthLabel(m)}</option>
              ))}
            </select>
          </div>
          {canRecomputeTa && <button   /* Phase 674: recompute is refused for other roles */
            type="button"
            onClick={handleRecompute}
            disabled={recomputing || !fUser || fUser === 'ALL'}
            className="v2d-ghost"
            style={{ alignSelf: 'end', height: 38 }}
            title={fUser === 'ALL'
              ? 'Pick a specific rep to recompute their month'
              : 'Re-run compute_daily_ta for every day in this month. Approved/paid days are preserved.'}
          >
            <RefreshCw size={14} /> {recomputing ? 'Recomputing…' : 'Recompute month'}
          </button>}
          <button
            type="button"
            onClick={exportCsv}
            disabled={visibleRows.length === 0}
            className="v2d-ghost"
            style={{ alignSelf: 'end', height: 38 }}
          >
            {/* Phase 632 — ghost: "Approve all pending" is the one yellow action on this page. */}
            <Download size={14} strokeWidth={1.6} /> Export CSV
          </button>
        </div>
        {err && (
          <div style={{
            marginTop: 10, padding: '8px 12px', borderRadius: 'var(--radius-sm, 6px)',
            background: 'var(--v2-tint-danger, rgba(239,68,68,0.14))', color: 'var(--danger, #EF4444)',
            fontSize: 13, display: 'flex', alignItems: 'center', gap: 6,
          }}>
            <AlertTriangle size={14} /> {err}
          </div>
        )}
      </div>

      {/* ─── Status filter + bulk approve (Phase 33M) ──── */}
      <div style={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center',
        gap: 10, justifyContent: 'space-between',
      }}>
        <div style={{
          display: 'inline-flex', gap: 4, padding: 3,
          background: 'var(--v2-bg-2)', borderRadius: 999,
          border: '1px solid var(--v2-line)',
          maxWidth: '100%', overflowX: 'auto',  // Phase 679: phone was clipping Paid / Rejected
        }}>
          {[
            { key: 'all',      label: 'All' },
            { key: 'pending',  label: 'Pending' },
            { key: 'approved', label: 'Approved' },
            { key: 'paid',     label: 'Paid' },
            { key: 'rejected', label: 'Rejected' },
          ].map(o => (
            <button
              key={o.key}
              type="button"
              onClick={() => setStatusFilter(o.key)}
              style={{
                padding: '5px 12px', borderRadius: 999, border: 'none',
                cursor: 'pointer', fontSize: 12, fontWeight: 600,
                background: statusFilter === o.key ? 'var(--v2-ink-0)' : 'transparent',
                color:      statusFilter === o.key ? 'var(--v2-bg-0)' : 'var(--v2-ink-2)',
                display: 'inline-flex', alignItems: 'center', gap: 6,
              }}
            >
              {o.label}
              <span style={{
                padding: '1px 7px', borderRadius: 999, fontSize: 12, fontWeight: 700,
                background: statusFilter === o.key ? 'rgba(0,0,0,.18)' : 'rgba(255,255,255,.06)',
                color: 'inherit',
              }}>
                {statusCounts[o.key] || 0}
              </span>
            </button>
          ))}
        </div>
        {/* Phase 87.2 — show-empty-days toggle. Default OFF (clean
            list). Click to re-include zero-amount auto-rows. */}
        {hiddenZeroCount > 0 && (
          <button
            type="button"
            onClick={() => setShowEmpty(v => !v)}
            style={{
              padding: '5px 10px', borderRadius: 999, border: '1px solid var(--v2-line)',
              background: 'transparent', color: 'var(--v2-ink-2)',
              fontSize: 12, fontWeight: 600, cursor: 'pointer',
              fontFamily: 'inherit',
            }}
            title={showEmpty ? 'Hide days with no TA earned' : 'Show all days including idle ones'}
          >
            {showEmpty
              ? `Hide ${hiddenZeroCount} empty day${hiddenZeroCount === 1 ? '' : 's'}`
              : `Show ${hiddenZeroCount} empty day${hiddenZeroCount === 1 ? '' : 's'}`}
          </button>
        )}
        {!hrViewOnly && <button
          type="button"
          onClick={bulkApprovePending}
          disabled={bulkBusy || statusCounts.pending === 0}
          className="v2d-cta"
          title="Approve every pending row in the current rep + month view"
        >
          <Check size={14} /> {bulkBusy ? 'Approving…' : `Approve all pending (${visibleRows.filter(r => r.status === 'pending').length})`}
        </button>}
      </div>

      {/* ─── Totals strip ─────────────────────────────── */}
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12,
      }}>
        {/* Phase 632 — days, km and grand total live in the hero above; this strip only splits the money. */}
        <TotalCard label="Bike"   value={totals.bike} />
        <TotalCard label="DA"     value={totals.da} />
        <TotalCard label="Hotel"  value={totals.hotel} />
      </div>

      {/* ─── Body ─────────────────────────────────────── */}
      <div className="v2d-panel" style={{ overflow: 'hidden', padding: 0 }}>
        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: 'var(--v2-ink-2)' }}>
            Loading TA rows…
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="v2d-empty-card" style={{ padding: 40, textAlign: 'center' }}>
            <div className="v2d-empty-ic" style={{ marginBottom: 12 }}>
              <Wallet size={28} strokeWidth={1.6} />
            </div>
            <div className="v2d-empty-t">No TA computed yet</div>
            <div className="v2d-empty-s" style={{ marginBottom: 14 }}>
              Click <strong>Recompute month</strong> above to run the GPS aggregator
              for every day this month. Rows appear here for every day the rep had
              GPS pings inside one of the ceiling cities.
            </div>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            {/* Phase 674 - on a phone each TA day is a labelled card instead of a 10-column table */}
            <style>{TA_CARD_CSS}</style>
            <table className="v2d-table ta-days" style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--v2-line)', color: 'var(--v2-ink-2)' }}>
                  <th style={thStyle}>Date</th>
                  {/* Phase 87.1 — Rep column shown only when "All
                      team" is selected; per-rep view doesn't need it. */}
                  {fUser === 'ALL' && <th style={thStyle}>Rep</th>}
                  <th style={thStyle}>City</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>KM</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>DA</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>Bike</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>Hotel</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>Total</th>
                  <th style={thStyle}>Status</th>
                  {!hrViewOnly && <th style={{ ...thStyle, width: 190, textAlign: 'right' }}>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map(r => (
                  <tr key={r.id}
                    onClick={() => navigate(`/admin/gps/${r.user_id}/${r.ta_date}`)}
                    title="Open this day's GPS route"
                    style={{ borderBottom: '1px solid var(--v2-line)', cursor: 'pointer' }}>
                    <td data-label="Date" style={tdStyle}>
                      <div style={{ fontWeight: 600, color: 'var(--v2-ink-0)' }}>{fmtDateShort(r.ta_date)}</div>
                      <div style={{ fontSize: 12, color: 'var(--v2-ink-2)' }}>{fmtDow(r.ta_date)}</div>
                    </td>
                    {fUser === 'ALL' && (
                      <td data-label="Rep" style={tdStyle}>
                        <span style={{ fontWeight: 600, color: 'var(--v2-ink-0)' }}>
                          <Face id={r.user_id} name={users.find(u => u.id === r.user_id)?.name || otherNames[r.user_id]} size={28} />{users.find(u => u.id === r.user_id)?.name || otherNames[r.user_id] || '—'}
                        </span>
                      </td>
                    )}
                    <td data-label="City" style={tdStyle}>
                      {r.primary_city ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <MapPin size={12} style={{ color: 'var(--v2-ink-2)' }} />
                          <span>{r.primary_city}</span>
                          {r.city_category && (
                            <span style={catChipStyle(r.city_category)}>{r.city_category}</span>
                          )}
                        </div>
                      ) : (
                        <span style={{ color: 'var(--v2-ink-2)' }}>—</span>
                      )}
                      <div style={{ fontSize: 12, color: 'var(--v2-ink-2)', marginTop: 2 }}>
                        {r.gps_pings_count || 0} GPS pings
                      </div>
                      {/* Phase 725 - label only (new app days): 30+ min outside the person's home city */}
                      {r.is_outstation && (
                        <div style={{
                          display: 'inline-block', marginTop: 4, padding: '2px 8px', borderRadius: 999,
                          fontSize: 12, fontWeight: 600, color: 'var(--v2-amber)', border: '1px solid var(--v2-amber)',
                        }}>
                          Outstation{r.outstation_minutes ? ` · ${r.outstation_minutes} min away` : ''}
                        </div>
                      )}
                    </td>
                    <td data-label="KM" style={{ ...tdStyle, textAlign: 'right', fontFamily: 'inherit' }}>
                      {Number(r.km_traveled || 0).toFixed(1)}
                    </td>
                    <td data-label="DA" style={{ ...tdStyle, textAlign: 'right', fontFamily: 'inherit' }}>
                      {fmtINR(r.da_amount)}
                    </td>
                    <td data-label="Bike" style={{ ...tdStyle, textAlign: 'right', fontFamily: 'inherit' }}>
                      {fmtINR(r.bike_amount)}
                    </td>
                    <td data-label="Hotel" style={{ ...tdStyle, textAlign: 'right' }}>
                      {r.status === 'pending' && !viaRpc && !hrViewOnly ? (
                        <label onClick={e => e.stopPropagation()} title="Hotel for this day (when the rep stayed overnight)"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 8px',
                                   borderRadius: 'var(--v2-r-sm, 10px)', border: '1px dashed var(--v2-ink-2)',
                                   background: 'var(--v2-bg-2)', cursor: 'text' }}>
                          <span style={{ color: 'var(--v2-ink-2)', fontSize: 12 }}>₹</span>
                          <input
                            type="number"
                            min="0"
                            defaultValue={r.hotel_amount ? r.hotel_amount : ''}
                            placeholder="add"
                            aria-label="Hotel amount"
                            onBlur={e => setHotel(r, e.target.value)}
                            style={{
                              width: 72, minHeight: 32, textAlign: 'right', padding: '4px 0', border: 0, outline: 'none',   // Phase 674: bigger box
                              background: 'transparent', color: 'var(--v2-ink-0)', fontSize: 14, fontFamily: 'inherit',
                            }}
                          />
                        </label>
                      ) : (
                        <span style={{ fontFamily: 'inherit' }}>{fmtINR(r.hotel_amount)}</span>
                      )}
                    </td>
                    <td data-label="Total" style={{ ...tdStyle, textAlign: 'right', fontFamily: 'inherit', fontWeight: 600, color: 'var(--v2-ink-0)' }}>
                      {fmtINR(r.total_amount)}
                    </td>
                    <td data-label="Status" style={tdStyle}>
                      <span style={statusChipStyle(r.status)}>{r.status}</span>
                    </td>
                    {!hrViewOnly && <td data-label="Actions" style={{ ...tdStyle, textAlign: 'right' }}>
                      {<div onClick={e => e.stopPropagation()} style={{ display: 'inline-flex', gap: 4 }}>
                        {r.status === 'pending' && (
                          <>
                            <button
                              onClick={() => setStatus(r, 'approved')}
                              className="v2d-ghost"
                              title="Approve this day"
                              style={approveBtn}
                            ><Check size={14} strokeWidth={1.6} /> Approve</button>
                            <button
                              onClick={() => setStatus(r, 'rejected')}
                              className="v2d-ghost"
                              title="Reject this day"
                              style={rejectBtn}
                            ><X size={14} strokeWidth={1.6} /> Reject</button>
                          </>
                        )}
                        {r.status === 'approved' && !viaRpc && (
                          <button
                            onClick={() => setStatus(r, 'paid')}
                            className="v2d-ghost"
                            style={paidBtn}
                          >Mark paid</button>
                        )}
                        {(r.status === 'rejected' || r.status === 'paid') && !viaRpc && (
                          <button
                            onClick={() => setStatus(r, 'pending')}
                            className="v2d-ghost"
                            title="Re-open"
                            style={{ fontSize: 12 }}
                          >Re-open</button>
                        )}
                      </div>}
                    </td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

function TotalCard({ label, value, kind, suffix, accent }) {
  const display = kind === 'count'
    ? (Number(value) || 0).toLocaleString('en-IN')
    : kind === 'raw'
      ? `${value}${suffix || ''}`
      : `₹${new Intl.NumberFormat('en-IN').format(Math.round(Number(value) || 0))}`
  return (
    <div className="v2d-panel" style={{ padding: '12px 16px' }}>
      <div style={{
        fontSize: 12, letterSpacing: '.14em', textTransform: 'uppercase',
        fontWeight: 700, color: 'var(--v2-ink-2)',
      }}>{label}</div>
      <div style={{
        fontFamily: 'var(--v2-display)', fontSize: 20, fontWeight: 700,
        color: accent ? 'var(--v2-yellow, #FFE600)' : 'var(--v2-ink-0)',
        marginTop: 4, lineHeight: 1.1,
      }}>{display}</div>
    </div>
  )
}

function statusChipStyle(status) {
  const map = {
    pending:  { bg: 'var(--v2-tint-warning, rgba(245,158,11,0.14))', fg: 'var(--warning, #F59E0B)' },
    approved: { bg: 'var(--v2-tint-blue,    rgba(59,130,246,0.14))', fg: 'var(--blue,    #3B82F6)' },
    paid:     { bg: 'var(--v2-tint-success, rgba(16,185,129,0.14))', fg: 'var(--success, #10B981)' },
    rejected: { bg: 'var(--v2-tint-danger,  rgba(239,68,68,0.14))',  fg: 'var(--danger,  #EF4444)' },
  }
  const c = map[status] || map.pending
  return {
    display: 'inline-block', padding: '2px 10px', borderRadius: 999,
    background: c.bg, color: c.fg,
    fontSize: 12, fontWeight: 700, letterSpacing: '.08em',
    textTransform: 'uppercase',
  }
}

function catChipStyle(cat) {
  const map = { A: '#10B981', B: '#3B82F6', C: '#94A3B8' }
  const fg = map[cat] || '#94A3B8'
  return {
    display: 'inline-block', padding: '1px 7px', borderRadius: 999,
    fontSize: 12, fontWeight: 700, letterSpacing: '.06em',
    background: 'rgba(255,255,255,.06)', color: fg,
  }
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
  borderRadius: 'var(--v2-r-sm, 10px)',
  color: 'var(--v2-ink-0)',
  fontSize: 13, outline: 'none',
  fontFamily: 'inherit', height: 38,
}
// Phase 632 — row action buttons: labelled, 32px tall, tokens only.
const actionBase = { minHeight: 32, padding: '0 10px', fontSize: 12, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }
const approveBtn = { ...actionBase, color: 'var(--v2-green, #22c55e)', borderColor: 'var(--v2-green, #22c55e)', background: 'var(--v2-green-soft, rgba(34,197,94,.12))' }
const rejectBtn  = { ...actionBase, color: 'var(--v2-rose, #f43f5e)',  borderColor: 'var(--v2-rose, #f43f5e)',  background: 'var(--v2-rose-soft, rgba(244,63,94,.12))' }
const paidBtn    = { ...actionBase, color: 'var(--v2-ink-0)', borderColor: 'var(--v2-line)' }
// Phase 674 / 679 - on a phone each TA day and each claim request is a labelled card, not a wide table
const TA_CARD_CSS = `@media (max-width: 720px) {
  .ta-days { min-width: 0 !important; }
  .ta-days thead { display: none; }
  .ta-days, .ta-days tbody, .ta-days tr, .ta-days td { display: block; width: 100%; }
  .ta-days tr { border: 1px solid var(--v2-line, var(--border)); border-radius: 14px; margin-bottom: 10px; padding: 6px 12px; }
  .ta-days td { display: flex; justify-content: space-between; align-items: center; gap: 12px; text-align: right !important; padding: 6px 0 !important; border: 0 !important; }
  .ta-days td::before { content: attr(data-label); color: var(--v2-ink-2, var(--text-muted)); font-size: 12px; text-transform: uppercase; letter-spacing: .06em; text-align: left; }
  .ta-days td span[title] { white-space: normal !important; max-width: 70% !important; }
}`
const thStyle = { padding: '10px 14px', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', textTransform: 'uppercase', letterSpacing: '.08em' }
const tdStyle = { padding: '12px 14px', fontSize: 13, color: 'var(--v2-ink-1)', verticalAlign: 'top' }
