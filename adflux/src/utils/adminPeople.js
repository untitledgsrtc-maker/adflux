// Numbers on top of the admin People page. Same rules as the old People page (v2/PeopleV2) and Monthly pay (SalaryAdminV2).
import { supabase } from '../lib/supabase'
import { istTodayISO } from './istDate'
import { countPeopleWaiting } from './peopleWaiting'

const ok = (rs) => rs.map(r => { if (r.error) throw r.error; return r.data || [] })
export const prevMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}` }

// Average score = sales and telecallers only, averaged per person first.
export function averageScore(people, days) {
  const mine = new Set(people.filter(u => ['sales', 'telecaller'].includes(u.role)).map(u => u.id)), per = {}
  for (const d of days) if (mine.has(d.user_id) && Number.isFinite(Number(d.score_pct))) (per[d.user_id] ||= []).push(Number(d.score_pct))
  const each = Object.values(per).map(a => Math.round(a.reduce((x, y) => x + y, 0) / a.length))
  return each.length ? Math.round(each.reduce((x, y) => x + y, 0) / each.length) : null
}

// Still to pay: net pay less what is recorded; a payment marked full closes the month for that person.
export function leftToPay(salaries, payouts) {
  let n = 0, amount = 0
  for (const s of salaries) {
    const mine = payouts.filter(p => p.user_id === s.user_id)
    if (mine.some(p => p.is_full_payment)) continue
    const left = Math.max(0, Number(s.result?.net_payable || 0) - mine.reduce((a, p) => a + Number(p.amount_paid || 0), 0))
    if (left > 0) { n++; amount += left }
  }
  return { n, amount }
}

// Owners do not check in; a full-day leave is not 'not yet'; half-day leave with a check-in counts as in (same as TeamTable).
export function checkInToday({ users, sessions, timers, leaves, sent }) {
  const started = new Set([...sessions.filter(s => s.check_in_at), ...timers].map(r => r.user_id)), off = new Set(leaves.filter(l => !l.is_half_day || !started.has(l.user_id)).map(l => l.user_id))
  const reported = new Set([...sessions.filter(s => s.evening_summary_sent_at), ...sent].map(r => r.user_id))
  const staff = users.filter(u => !['admin', 'co_owner'].includes(u.role)), due = staff.filter(u => !off.has(u.id))
  return { of: due.length, inn: due.filter(u => started.has(u.id)).length, sent: due.filter(u => reported.has(u.id)).length,
    notIn: due.filter(u => !started.has(u.id)).map(u => ({ id: u.id, name: u.name })), onLeave: staff.filter(u => off.has(u.id)).map(u => ({ id: u.id, name: u.name })) }
}

// Offers by step: rows come newest first, only the latest offer of each candidate counts.
const STEP = { pending_approval: 'Waiting for owner', approved: 'Share the link', sent: 'With candidate', filled: 'With candidate', accepted: 'Ready for login' }
export function offerSteps(offers) {
  const seen = new Set(), n = Object.fromEntries(Object.values(STEP).map(l => [l, 0]))
  for (const o of offers) {
    if (o.status === 'cancelled' || seen.has(o.candidate_id)) continue
    seen.add(o.candidate_id)
    if (STEP[o.status] && !o.converted_user_id) n[STEP[o.status]]++
  }
  return Object.entries(n)
}

export async function loadPeopleTop() {
  const today = istTodayISO(), last = prevMonth(today.slice(0, 7)), [y, m] = last.split('-').map(Number)
  const [wait, rest] = await Promise.all([countPeopleWaiting(supabase), Promise.all([
    supabase.from('users').select('id, role').neq('role', 'agency').eq('is_active', true),
    supabase.from('work_sessions').select('user_id, check_in_at').eq('work_date', today).not('check_in_at', 'is', null),
    supabase.from('work_time_entries').select('user_id').gte('started_at', today + 'T00:00:00+05:30'),
    supabase.from('daily_performance').select('user_id, score_pct').gte('work_date', today.slice(0, 8) + '01').lte('work_date', today).eq('is_excluded', false).not('score_pct', 'is', null),
    supabase.rpc('compute_monthly_salaries', { p_year: y, p_month: m }),
    supabase.from('salary_payouts').select('user_id, amount_paid, is_full_payment').eq('month_year', last),
    supabase.from('leaves').select('user_id, is_half_day').eq('leave_date', today).eq('status', 'approved'),
  ])])
  if (!wait) throw new Error('waiting count failed')
  const [people, ins, timers, days, sal, paid, leaves] = ok(rest), day = checkInToday({ users: people, sessions: ins, timers, leaves, sent: [] })
  return { people: people.length, inToday: day.inn, due: day.of, wait, score: averageScore(people, days), last, left: leftToPay(sal, paid) }
}
