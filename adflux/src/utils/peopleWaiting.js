// src/utils/peopleWaiting.js
//
// Phase 803 - ONE definition of "waiting for approval" on the People module, shared by
// the People hero, the Approvals tab badge, the Waiting list and the sidebar badge.
// A request = one leave request (a range saved together is one), one claim, or one
// person's pending travel days. Before this the hero counted single days (15), the
// list counted requests (8) and the sidebar counted leave rows + claims only (3).

import { istCurrentMonthYM, taLastClosedDate } from './istDate'

// Travel days older than last month are already paid; only this month and last month wait for a check.
export function prevMonthStart() {
  const [y, m] = istCurrentMonthYM().split('-').map(Number)
  const d = new Date(y, m - 2, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

// Pending leave rows are one row per day; a range saved together is one request.
export function groupLeaves(rows) {
  const g = new Map()
  for (const l of rows) {
    const k = [l.user_id, l.status, l.leave_type, l.reason || '', l.is_paid_request, l.is_half_day, String(l.created_at).slice(0, 16)].join('|')
    if (!g.has(k)) g.set(k, { ...l, ids: [], dates: [] })
    const x = g.get(k); x.ids.push(l.id); x.dates.push(l.leave_date)
  }
  return [...g.values()]
}

// Returns { leave, claims, travel, total } or null on error. Small reads (pending rows only).
export async function countPeopleWaiting(supabase) {
  const [lr, tr, dr] = await Promise.all([
    supabase.from('leaves').select('id, user_id, leave_date, leave_type, reason, status, is_half_day, is_paid_request, created_at').eq('status', 'pending').limit(500),
    supabase.from('ta_da_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    supabase.from('daily_ta').select('user_id').eq('status', 'pending').gt('total_amount', 0).gte('ta_date', prevMonthStart()).lte('ta_date', taLastClosedDate()).limit(1000),
  ])
  if (lr.error || tr.error || dr.error) return null
  const leave = groupLeaves(lr.data || []).length
  const claims = tr.count || 0
  const travel = new Set((dr.data || []).map(r => r.user_id)).size
  return { leave, claims, travel, total: leave + claims + travel }
}
