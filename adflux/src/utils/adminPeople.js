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

export async function loadPeopleTop() {
  const today = istTodayISO(), last = prevMonth(today.slice(0, 7)), [y, m] = last.split('-').map(Number)
  const [wait, rest] = await Promise.all([countPeopleWaiting(supabase), Promise.all([
    supabase.from('users').select('id, role').neq('role', 'agency').eq('is_active', true),
    supabase.from('work_sessions').select('user_id').eq('work_date', today).not('check_in_at', 'is', null),
    supabase.from('work_time_entries').select('user_id').gte('started_at', today + 'T00:00:00+05:30'),
    supabase.from('daily_performance').select('user_id, score_pct').gte('work_date', today.slice(0, 8) + '01').lte('work_date', today).eq('is_excluded', false).not('score_pct', 'is', null),
    supabase.rpc('compute_monthly_salaries', { p_year: y, p_month: m }),
    supabase.from('salary_payouts').select('user_id, amount_paid, is_full_payment').eq('month_year', last),
  ])])
  if (!wait) throw new Error('waiting count failed')
  const [people, ins, timers, days, sal, paid] = ok(rest)
  return { people: people.length, inToday: new Set([...ins, ...timers].map(r => r.user_id)).size, wait, score: averageScore(people, days), last, left: leftToPay(sal, paid) }
}
