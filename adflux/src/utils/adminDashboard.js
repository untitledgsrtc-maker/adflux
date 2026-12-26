// Numbers for the new admin Dashboard. Every rule copies AdminDashboardDesktop so both pages agree on the same day.
import { supabase } from '../lib/supabase'
import { fetchAllPages } from './fetchAllPages'
import { istTodayISO, istDayOf } from './istDate'
import { thisMonth } from './period'
import { wonDate } from './wonDate'
import { calculateIncentive } from './incentiveCalc'

const DAY = 86400000
export const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10)
const num = (v) => Number(v) || 0
const sum = (l, f) => l.reduce((s, x) => s + f(x), 0)
const ok = (res) => { const e = res.find(r => r?.error)?.error; if (e) throw e; return res.map(r => r.data) }
export const inSeg = (seg, s) => seg === 'all' || (seg === 'gov') === (s === 'GOVERNMENT')
// approved payments as [quote, amount] -> { person who made the quote: private money received }. Government left out (owner 26 Dec 2026).
export const privateCollected = (rows) => rows.reduce((m, [q, amt]) => { if (q?.created_by && inSeg('private', q.segment)) m[q.created_by] = (m[q.created_by] || 0) + num(amt); return m }, {})

export async function loadMoney() {
  const [quotes, pays, profiles, settings] = ok(await Promise.all([
    fetchAllPages((f, t) => supabase.from('quotes').select('id, quote_number, client_name, client_company, status, segment, total_amount, subtotal, created_by, sales_person_name, won_at, updated_at, created_at, campaign_start_date, campaign_end_date, media_type, lead_id').order('id').range(f, t)),
    fetchAllPages((f, t) => supabase.from('payments').select('id, quote_id, amount_received, payment_date, is_final_payment').eq('approval_status', 'approved').order('id').range(f, t)),
    supabase.from('staff_incentive_profiles').select('*, who:user_id(is_active)').eq('is_active', true),
    supabase.from('incentive_settings').select('*').maybeSingle(),
  ]))
  return { quotes, pays, profiles, settings: settings || {} }
}

// Team page "Sales target": the Dashboard's own collected and target numbers, reading only this month's payments.
export async function loadMonthTarget() {
  const p = thisMonth()
  const [pays, profiles, settings] = ok(await Promise.all([
    fetchAllPages((f, t) => supabase.from('payments').select('id, quote_id, amount_received, payment_date, quote:quote_id(segment)').eq('approval_status', 'approved').gte('payment_date', p.startIso).lt('payment_date', p.endIso).order('id').range(f, t)),
    supabase.from('staff_incentive_profiles').select('*, who:user_id(is_active)').eq('is_active', true),
    supabase.from('incentive_settings').select('*').maybeSingle(),
  ]))
  const { gotPrivate: got, target } = moneyNumbers({ quotes: pays.map(x => ({ id: x.quote_id, segment: x.quote?.segment })), pays, profiles, settings: settings || {} }, p, 'all')
  return { got, target, left: Math.round((Date.parse(p.endIso) - Date.parse(istTodayISO())) / DAY) }
}

// Team page "Top 5 this month": by payment date, whenever the quote was won.
export async function loadTopCollectors() {
  const p = thisMonth()
  const [pays] = ok([await fetchAllPages((f, t) => supabase.from('payments').select('id, amount_received, quote:quote_id(segment, created_by, who:created_by(name))').eq('approval_status', 'approved').gte('payment_date', p.startIso).lt('payment_date', p.endIso).order('id').range(f, t))])
  const name = Object.fromEntries(pays.map(x => [x.quote?.created_by, x.quote?.who?.name]))
  return Object.entries(privateCollected(pays.map(x => [x.quote, x.amount_received]))).map(([id, amt]) => ({ id, name: name[id] || 'Unknown', amt })).sort((a, b) => b.amt - a.amt).slice(0, 5)
}

// raw + period + side -> every money number on the page. Pure, so a period or side change needs no new download.
export function moneyNumbers(raw, p, seg, today = istTodayISO(), now = Date.now()) {
  const quotes = raw.quotes.filter(q => inSeg(seg, q.segment)), ids = new Set(quotes.map(q => q.id))
  const pays = seg === 'all' ? raw.pays : raw.pays.filter(x => ids.has(x.quote_id))
  const gov = new Set(raw.quotes.filter(q => inSeg('gov', q.segment)).map(q => q.id))
  const inP = (d) => (d || '') >= p.startIso && (d || '') < p.endIso
  const paid = {}
  for (const x of pays) paid[x.quote_id] = (paid[x.quote_id] || 0) + num(x.amount_received)
  const bal = (q) => Math.max(0, num(q.total_amount) - (paid[q.id] || 0))
  const touched = (q) => q.updated_at || q.created_at || ''
  const won = quotes.filter(q => q.status === 'won'), wonP = won.filter(q => inP(wonDate(q)))
  const open = quotes.filter(q => q.status === 'sent' || q.status === 'negotiating')
  const cut45 = new Date(now - 45 * DAY).toISOString()
  // 'To collect' is one number everywhere: won and not fully paid, like Finance > Accounts (a 'final' payment can still leave a balance).
  const due = won.filter(q => bal(q) > 0).map(q => ({ ...q, bal: bal(q), age: Math.max(0, Math.floor((now - Date.parse(touched(q))) / DAY)) })).sort((a, b) => b.bal - a.bal)
  const months = Array.from({ length: 6 }, (_, i) => { const [y, m] = today.split('-').map(Number); return new Date(Date.UTC(y, m - 6 + i, 1)).toISOString().slice(0, 7) })
  const six = months.map(m => ({ m, won: sum(won.filter(q => wonDate(q).slice(0, 7) === m), q => num(q.total_amount)), got: sum(pays.filter(x => (x.payment_date || '').slice(0, 7) === m), x => num(x.amount_received)) }))
  const mult = num(raw.settings.default_multiplier ?? 5)
  const count = (s) => quotes.filter(q => q.status === s).length
  return {
    got: sum(pays.filter(x => inP(x.payment_date)), x => num(x.amount_received)),
    gotPrivate: sum(pays.filter(x => inP(x.payment_date) && !gov.has(x.quote_id)), x => num(x.amount_received)), // what the sales target is measured against (owner 26 Dec 2026)
    today: sum(pays.filter(x => x.payment_date === today), x => num(x.amount_received)),
    // people who left keep their pay profile, so count only logins that are on (owner 26 Dec 2026)
    target: sum(raw.profiles.filter(x => x.who?.is_active !== false), x => num(x.monthly_salary) * num(x.sales_multiplier ?? mult)),
    won: sum(wonP, q => num(q.total_amount)), wonN: wonP.length,
    open: sum(open, q => num(q.total_amount)), openN: open.length,
    owe: sum(due, q => q.bal), old45: won.filter(q => touched(q) <= cut45 && (paid[q.id] || 0) < num(q.total_amount)).length,
    stages: [count('draft'), count('sent'), count('negotiating'), wonP.length, quotes.filter(q => q.status === 'lost' && inP(q.updated_at)).length],
    due, ages: [due.filter(q => q.age < 30), due.filter(q => q.age >= 30 && q.age < 60), due.filter(q => q.age >= 60)].map(l => sum(l, q => q.bal)),
    six, ending: won.filter(q => q.campaign_end_date >= today && q.campaign_end_date <= addDays(today, 30)).sort((a, b) => a.campaign_end_date.localeCompare(b.campaign_end_date)),
    running: won.filter(q => q.campaign_end_date >= today).sort((a, b) => a.campaign_end_date.localeCompare(b.campaign_end_date)),
  }
}

// Monday to Sunday, every side. prev = the same days last week.
export function weekNumbers(pays, today = istTodayISO()) {
  const dow = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7, mon = addDays(today, -dow), by = {}
  for (const x of pays) by[x.payment_date] = (by[x.payment_date] || 0) + num(x.amount_received)
  const days = Array.from({ length: 7 }, (_, i) => by[addDays(mon, i)] || 0)
  return { days, now: sum(days, v => v), prev: sum(Array.from({ length: dow + 1 }, (_, i) => by[addDays(mon, i - 7)] || 0), v => v) }
}

export async function loadIncentive(raw, monthKeys) {
  const [data, team] = ok(await Promise.all([
    supabase.from('monthly_sales_data').select('staff_id, month_year, new_client_revenue, renewal_revenue').in('month_year', monthKeys),
    supabase.from('users').select('id').in('role', ['sales', 'telecaller']).eq('is_active', true),
  ]))
  const s = raw.settings
  const rows = raw.profiles.map(p => {
    let inc = 0, hit = false
    for (const m of monthKeys) {
      const d = data.find(x => x.staff_id === p.user_id && x.month_year === m)
      const r = calculateIncentive({ monthlySalary: num(p.monthly_salary), salesMultiplier: num(p.sales_multiplier ?? s.default_multiplier ?? 5), newClientRate: num(p.new_client_rate ?? s.new_client_rate ?? 0.05), renewalRate: num(p.renewal_rate ?? s.renewal_rate ?? 0.02), flatBonus: num(p.flat_bonus ?? s.default_flat_bonus ?? s.flat_bonus ?? 10000), newClientRevenue: num(d?.new_client_revenue), renewalRevenue: num(d?.renewal_revenue) })
      inc += r.incentive; hit = hit || r.targetExceeded
    }
    return { uid: p.user_id, inc, hit }
  }).sort((a, b) => b.inc - a.inc)
  // The total stays the old dashboard's; the head count is the Incentives page's: working sales and telecaller people only.
  const now = new Set(team.map(u => u.id)), mine = rows.filter(r => now.has(r.uid))
  return { total: sum(rows, r => r.inc), above: mine.filter(r => r.hit).length, of: mine.length, top: rows[0]?.inc > 0 ? rows[0] : null }
}

export async function loadTeamDay() {
  const today = istTodayISO(), from = today + 'T00:00:00+05:30'
  const [users, sess, tg, qs, pings] = ok(await Promise.all([
    supabase.from('users').select('id, name, role, team_role, segment_access, daily_targets, profile_image_url').in('role', ['sales', 'telecaller', 'agency']).eq('is_active', true).order('name'),
    supabase.from('work_sessions').select('user_id, check_in_at, check_out_at, auto_checked_out, daily_counters').eq('work_date', today),
    supabase.from('daily_targets').select('user_id, min_calls, min_quotes').is('effective_to', null),
    supabase.from('quotes').select('id, created_by, created_at, status').gte('created_at', from),
    fetchAllPages((f, t) => supabase.from('gps_pings').select('user_id, lat, lng, captured_at, users(name, profile_image_url, segment_access)').gte('captured_at', new Date(Date.now() - 3600000).toISOString()).order('captured_at', { ascending: false }).order('id').range(f, t)),
  ]))
  const [calls] = ok([await fetchAllPages((f, t) => supabase.from('call_logs').select('id, user_id').in('user_id', users.map(u => u.id)).gte('call_at', from).gte('duration_seconds', 10).or('direction.is.null,direction.neq.missed').not('lead_id', 'is', null).order('id').range(f, t))])
  const S = Object.fromEntries(sess.map(s => [s.user_id, s])), T = Object.fromEntries(tg.map(t => [t.user_id, t]))
  const nCalls = {}; for (const c of calls) nCalls[c.user_id] = (nCalls[c.user_id] || 0) + 1
  const nQ = {}; for (const q of qs) if (q.status !== 'draft' && istDayOf(q.created_at) === today) nQ[q.created_by] = (nQ[q.created_by] || 0) + 1
  const rows = users.map(u => {
    const c = S[u.id]?.daily_counters || {}, inn = !!S[u.id]
    return { ...u, inn, calls: nCalls[u.id] || 0, callT: num(T[u.id]?.min_calls ?? (u.role === 'telecaller' ? 50 : 0)), meet: num(c.meetings), meetT: u.role === 'sales' && u.team_role !== 'telecaller' ? num(u.daily_targets?.meetings) || 5 : 0, leads: num(c.new_leads), quotes: nQ[u.id] || 0, quoteT: num(T[u.id]?.min_quotes ?? 2) }
  })
  const live = {}
  for (const p of pings) { const s = S[p.user_id]; if (!live[p.user_id] && !(s?.check_out_at || s?.auto_checked_out)) live[p.user_id] = { id: p.user_id, name: p.users?.name || 'No name', profile_image_url: p.users?.profile_image_url, segment: p.users?.segment_access, lat: p.lat, lng: p.lng, captured_at: p.captured_at } }
  return { rows, live: Object.values(live) }
}
// target = people who checked in today
export function dayTotals(rows) {
  const inn = rows.filter(r => r.inn), pair = (a, b) => [sum(rows, r => r[a]), sum(inn, r => r[b])]
  return { calls: pair('calls', 'callT'), meet: pair('meet', 'meetT'), quotes: pair('quotes', 'quoteT') }
}

export async function loadScreens() {
  const [rows, depots] = ok(await Promise.all([
    fetchAllPages((f, t) => supabase.from('ops_screens').select('id, status, camera_active, depot_id, last_response_at').eq('is_active', true).order('id').range(f, t)),
    supabase.from('ops_depots').select('id, name').eq('is_active', true),
  ]))
  const off = rows.filter(s => s.status === 'offline'), by = {}
  for (const s of off) (by[s.depot_id] ||= []).push(s.last_response_at)
  const old = off.filter(s => s.last_response_at).sort((a, b) => a.last_response_at.localeCompare(b.last_response_at))[0]
  return { total: rows.length, off: off.length, stations: Object.keys(by).length, oldest: old && { name: depots.find(d => d.id === old.depot_id)?.name || 'Station', days: Math.floor((Date.now() - Date.parse(old.last_response_at)) / DAY) } }
}

export async function loadPayOut(raw) {
  const ym = istTodayISO().slice(0, 7), [y, m] = ym.split('-').map(Number)
  const [sal, done, ag, out] = ok(await Promise.all([
    supabase.rpc('compute_monthly_salaries', { p_year: y, p_month: m }),
    supabase.from('salary_payouts').select('user_id, amount_paid, is_full_payment').eq('month_year', ym),
    supabase.from('users').select('id, agency_commission_percent').eq('role', 'agency').eq('is_active', true),
    supabase.from('agency_commission_payouts').select('quote_id, amount_paid, is_full_payment'),
  ]))
  const salaries = sum(sal || [], r => { const mine = done.filter(d => d.user_id === r.user_id); return mine.some(d => d.is_full_payment) ? 0 : Math.max(0, num(r.result?.net_payable) - sum(mine, d => num(d.amount_paid))) })
  const pct = Object.fromEntries(ag.map(a => [a.id, num(a.agency_commission_percent ?? 5)])), clientPaid = new Set(raw.pays.map(p => p.quote_id))
  const agency = sum(raw.quotes.filter(q => q.status === 'won' && q.created_by in pct && clientPaid.has(q.id)), q => { const mine = out.filter(o => o.quote_id === q.id); return mine.some(o => o.is_full_payment) ? 0 : Math.max(0, num(q.subtotal) * pct[q.created_by] / 100 - sum(mine, o => num(o.amount_paid))) })
  return { salaries, agency }
}

export async function loadPipeline(p, seg) {
  const side = (q) => seg === 'all' ? q : seg === 'gov' ? q.eq('segment', 'GOVERNMENT') : q.or('segment.is.null,segment.neq.GOVERNMENT')
  const stages = ['New', 'Working', 'QuoteSent', 'Nurture', 'Won', 'Lost']
  const res = await Promise.all([
    fetchAllPages((f, t) => side(supabase.from('leads').select('id, stage, expected_value').in('stage', ['New', 'Working', 'QuoteSent', 'Nurture']).gt('expected_value', 0)).order('id').range(f, t)),
    fetchAllPages((f, t) => side(supabase.from('leads').select('id, last_contact_at').gte('created_at', p.startIso + 'T00:00:00+05:30').lt('created_at', p.endIso + 'T00:00:00+05:30')).order('id').range(f, t)),
    fetchAllPages((f, t) => supabase.from('lead_activities').select('id, lead_id, leads!inner(id, name, company, stage, segment, assigned_to, telecaller_id)').eq('leads.stage', 'Working').gte('created_at', new Date(Date.now() - 7 * DAY).toISOString()).order('created_at', { ascending: false }).order('id').range(f, t)),
    supabase.rpc('admin_source_attribution', { p_days: 90 }),
    ...stages.map(s => side(supabase.from('leads').select('id', { count: 'exact', head: true }).eq('stage', s))),
  ])
  const [vals, fresh, acts, src] = ok(res), worth = {}, hot = {}
  for (const l of vals) worth[l.stage] = (worth[l.stage] || 0) + num(l.expected_value)
  for (const a of acts) if (inSeg(seg, a.leads.segment)) (hot[a.lead_id] ||= { ...a.leads, n: 0 }).n++
  return { stages: stages.map((s, i) => ({ s, n: res[4 + i].count || 0, worth: worth[s] || 0 })), fresh, hot: Object.values(hot).sort((a, b) => b.n - a.n).slice(0, 3), sources: src || [] }
}
// leads added in the period -> how many got a call, a quote, a win, full payment
export function leadFunnel(fresh, raw) {
  const ids = new Set(fresh.map(l => l.id)), paid = {}, final = new Set(), sent = new Set(), won = new Set(), full = new Set()
  for (const x of raw.pays) { paid[x.quote_id] = (paid[x.quote_id] || 0) + num(x.amount_received); if (x.is_final_payment) final.add(x.quote_id) }
  for (const q of raw.quotes) {
    if (!ids.has(q.lead_id) || q.status === 'draft') continue
    sent.add(q.lead_id)
    if (q.status !== 'won') continue
    won.add(q.lead_id)
    if (final.has(q.id) || (num(q.total_amount) > 0 && (paid[q.id] || 0) >= num(q.total_amount))) full.add(q.lead_id)
  }
  return [['New leads', fresh.length, 'blue'], ['Called', fresh.filter(l => l.last_contact_at).length, 'blue'], ['Quote sent', sent.size, 'violet'], ['Won', won.size, 'green'], ['Paid in full', full.size, 'green']]
}
