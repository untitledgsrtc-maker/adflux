// Everything that waits for the owner, as one oldest-first list, and the one save per kind.
// Each save repeats the live page's write (PendingApprovalsV2, QuotePriceApprovals, AppLockApprovals, GpsOffReasonApprovals,
// OffsiteCheckinApprovals, MeetingLocationRequests, LeavesAdminV2, TaPayoutsAdminV2, TeamWorkV2). Keep identical until switch day.
import { supabase } from '../lib/supabase'
import { fetchPendingApprovals, fetchApprovedPayments } from '../hooks/usePayments'
import { groupLeaves, prevMonthStart } from './peopleWaiting'
import { taLastClosedDate } from './istDate'
import { PRICE_FLOOR } from './quotePriceGate'
import { durationShort } from './quoteDuration'
import { fmtTimeIST, istHourOf } from './workUtils'

export const rs = (n) => { const v = Math.round(Number(n) || 0); return (v < 0 ? '−₹' : '₹') + Math.abs(v).toLocaleString('en-IN') }
export const dayText = (d) => d ? new Date(d.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : ''
export const shortDay = (iso) => iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : ''
const at = (iso) => iso ? `${shortDay(iso)} ${fmtTimeIST(iso)}` : 'still off'
const mapUrl = (a, b) => `https://www.google.com/maps?q=${a},${b}`
const quoteTo = (q) => q ? (q.segment === 'GOVERNMENT' ? `/proposal/${q.id}` : `/quotes/${q.id}`) : null
const cap = (s) => s ? s[0].toUpperCase() + s.slice(1).replace(/_/g, ' ') : ''

const LEAVE = { personal: 'Personal', sick: 'Sick', bereavement: 'Bereavement', other: 'Other', unpaid_absent: 'Absent' }
const CLAIM = { ta_override: 'Travel', da_night: 'Night stay allowance', hotel: 'Hotel', other: 'Other' }
const OFF = { phone_off: 'Phone was switched off', battery_dead: 'Battery died', saving_battery: 'Turned it off to save battery', no_signal: 'No network where I was', data_finished: 'Mobile data finished', turned_off_by_mistake: 'Turned it off by mistake', other: 'Other' }
const ALREADY = 'This request changed or was already decided by someone else. The list is refreshed.'

const ok = (r) => { if (r.error) throw r.error; return r.data || [] }
const leaveLine = (g) => {
  const ds = [...g.dates].sort(), n = ds.length * (g.is_half_day ? 0.5 : 1)
  return `${dayText(ds[0])}${ds.length > 1 ? ' to ' + dayText(ds.at(-1)) : ''} · ${n === 0.5 ? 'half day' : `${n} day${n === 1 ? '' : 's'}`} · ${LEAVE[g.leave_type] || cap(g.leave_type)} · ${g.is_paid_request ? 'paid' : 'unpaid'}${g.reason ? ` · ${g.reason}` : ''}`
}
const claimAmt = (c) => c.kind === 'ta_override' ? `${c.claim_km || 0} km` : rs(c.claim_amount)

// Item: { key, g: money|people|track, kind, c: tag colour, uid, who, title, amt, line, since, w: warning, to+toLabel, lines, maps, row, yes, no, open }
export async function loadApprovals() {
  const [pp, qp, lk, go, no, oc, ml, lv, wt, tr, td, of, us] = (await Promise.all([
    fetchPendingApprovals(),
    supabase.from('quote_price_approvals').select('id, quote_id, requested_by, min_rate, floor_rate, status, created_at').eq('status', 'pending').order('created_at').limit(200),
    supabase.from('app_locks').select('id, user_id, locked_at, off_count, detail').is('unlocked_at', null),
    supabase.from('gps_off_reasons').select('id, event_id, user_id, reason_code, reason_note, created_at').eq('status', 'pending'),
    supabase.from('net_off_reasons').select('id, event_id, user_id, reason_code, reason_note, created_at').eq('status', 'pending'),
    supabase.from('offsite_checkin_requests').select('id, user_id, work_date, reason, lat, lng, created_at').eq('status', 'pending'),
    supabase.from('meeting_location_requests').select('id, user_id, company, pin_lat, pin_lng, rep_lat, rep_lng, rep_accuracy_m, distance_m, reason, created_at').eq('status', 'pending'),
    supabase.from('leaves').select('id, user_id, leave_date, leave_type, reason, status, is_half_day, is_paid_request, created_at').eq('status', 'pending').limit(500),
    supabase.from('work_time_entries').select('id, user_id, task_label, note, started_at, ended_at, created_at').eq('status', 'pending').limit(200),
    supabase.from('ta_da_requests').select('id, user_id, claim_date, kind, claim_km, claim_amount, city, reason, created_at').eq('status', 'pending').limit(500),
    supabase.from('daily_ta').select('user_id, ta_date').eq('status', 'pending').gt('total_amount', 0).gte('ta_date', prevMonthStart()).lte('ta_date', taLastClosedDate()).limit(1000),
    supabase.from('hr_offers').select('id, candidate_name, position, fixed_salary_monthly, updated_at').eq('status', 'pending_approval').limit(100),
    supabase.from('users').select('id, name'),
  ])).map(ok)
  const name = Object.fromEntries(us.map(u => [u.id, u.name])), who = (id) => name[id] || 'Someone'
  const ids = (a, k) => [...new Set(a.map(x => x[k]))]
  const none = { data: [] }
  const [qs, qc, ge, ne] = (await Promise.all([
    qp.length ? supabase.from('quotes').select('id, quote_number, client_name, client_company, segment').in('id', ids(qp, 'quote_id')).limit(200) : none,
    qp.length ? supabase.from('quote_cities').select('quote_id, city_name, screens, offered_rate, duration_months, duration_days').in('quote_id', ids(qp, 'quote_id')).limit(1000) : none,
    go.length ? supabase.from('gps_off_events').select('id, toggled_off_at, toggled_on_at').in('id', ids(go, 'event_id')) : none,
    no.length ? supabase.from('network_off_events').select('id, lost_at, regained_at').in('id', ids(no, 'event_id')) : none,
  ])).map(ok)
  const quote = Object.fromEntries(qs.map(q => [q.id, q]))
  const gev = Object.fromEntries(ge.map(e => [e.id, [e.toggled_off_at, e.toggled_on_at]])), nev = Object.fromEntries(ne.map(e => [e.id, [e.lost_at, e.regained_at]]))
  const off = (x, table, kind, ev) => ({ key: table + x.id, g: 'track', kind, c: 't-amber', uid: x.user_id, who: who(x.user_id), row: x, table, since: x.created_at, yes: 'Excused', no: 'Not excused',
    line: `${OFF[x.reason_code] || x.reason_code}${x.reason_note ? ` · ${x.reason_note}` : ''}${ev ? ` · ${at(ev[0])} to ${at(ev[1])}` : ''}` })
  const days = td.reduce((m, r) => { (m[r.user_id] ||= []).push(r.ta_date); return m }, {})

  return [
    ...pp.map(x => ({ key: 'p' + x.id, g: 'money', kind: 'Payment', c: 't-green', uid: x.received_by, who: x.quotes?.client_name || 'Client', by: x.users?.name || who(x.received_by), amt: Number(x.amount_received) || 0, row: x, since: x.created_at, yes: 'Approve', no: 'Reject',
      line: [x.payment_mode && cap(x.payment_mode), x.reference_number, `added by ${x.users?.name || who(x.received_by)}`].filter(Boolean).join(' · '), to: quoteTo(x.quotes), toLabel: x.quotes?.quote_number,
      w: [Number(x.discount_amount) > 0 && `Includes a discount of ${rs(x.discount_amount)}: ${x.discount_reason}. It lowers the incentive.`, x.is_final_payment && 'Final payment: approving marks the quote Won and counts the incentive.'].filter(Boolean).join(' ') || null })),
    ...qp.map(x => { const q = quote[x.quote_id]; return { key: 'q' + x.id, g: 'money', kind: 'Quote price', c: 't-amber', uid: x.requested_by, who: q?.client_name || 'Client', by: who(x.requested_by), price: Number(x.min_rate), row: x, since: x.created_at, yes: 'Approve', no: 'Reject',
      line: `from ${rs(x.min_rate)} a screen, the lowest is ${rs(PRICE_FLOOR)} · asked by ${who(x.requested_by)}`, to: quoteTo(q), toLabel: q?.quote_number,
      lines: qc.filter(c => c.quote_id === x.quote_id).map(c => ({ low: Number(c.offered_rate) < PRICE_FLOOR, t: `${c.city_name} · ${c.screens} screens · ${durationShort(c)} · ${rs(c.offered_rate)} a screen` })) } }),
    ...lk.map(x => ({ key: 'k' + x.id, g: 'track', kind: 'App locked', c: 't-red', uid: x.user_id, who: who(x.user_id), row: x, since: x.locked_at, yes: 'Unlock', line: `Location or internet was off ${x.off_count || 'several'} times${typeof x.detail === 'string' && x.detail ? ` · ${x.detail}` : ''}` })),
    ...go.map(x => off(x, 'gps_off_reasons', 'Location off', gev[x.event_id])),
    ...no.map(x => off(x, 'net_off_reasons', 'Internet off', nev[x.event_id])),
    ...oc.map(x => ({ key: 'o' + x.id, g: 'track', kind: 'Office check-in', c: 't-blue', uid: x.user_id, who: who(x.user_id), row: x, since: x.created_at, yes: 'Approve', no: 'Reject', line: `Away from the office · ${dayText(x.work_date)}${x.reason ? ` · ${x.reason}` : ''}`,
      maps: x.lat != null ? [['Where they were', mapUrl(x.lat, x.lng)]] : [] })),
    ...ml.map(x => ({ key: 'm' + x.id, g: 'track', kind: 'Meeting place', c: 't-blue', uid: x.user_id, who: who(x.user_id), row: x, since: x.created_at, yes: 'Approve', no: 'Reject', line: `${x.company || 'Client'} · ${Math.round(x.distance_m || 0).toLocaleString('en-IN')} m from the saved place, the limit is 200 m${x.reason ? ` · ${x.reason}` : ''}`,
      maps: [x.pin_lat != null && ['Saved place', mapUrl(x.pin_lat, x.pin_lng)], x.rep_lat != null && ['Where they stood', mapUrl(x.rep_lat, x.rep_lng)]].filter(Boolean) })),
    ...groupLeaves(lv).map(g => ({ key: 'l' + g.ids[0], g: 'people', kind: 'Leave', c: 't-violet', uid: g.user_id, who: who(g.user_id), row: g, since: g.created_at, yes: 'Approve', no: 'Reject', line: leaveLine(g) })),
    ...tr.map(x => ({ key: 'c' + x.id, g: 'people', kind: 'Travel claim', c: 't-blue', uid: x.user_id, who: who(x.user_id), eff: claimAmt(x), row: x, since: x.created_at, yes: 'Approve', no: 'Reject', line: [CLAIM[x.kind] || cap(x.kind), dayText(x.claim_date), x.city, x.reason].filter(Boolean).join(' · ') })),
    ...Object.entries(days).map(([uid, ds]) => ({ key: 'd' + uid, g: 'people', kind: 'Travel days', c: 't-blue', uid, who: who(uid), eff: `${ds.length} day${ds.length === 1 ? '' : 's'} to check`, since: ds.sort()[0] + 'T00:00:00+05:30', line: `Oldest ${dayText(ds[0])}`, open: `/a/people/approvals?sub=ta&user=${uid}`, openLabel: 'Check days' })),
    ...of.map(x => ({ key: 'f' + x.id, g: 'people', kind: 'Offer', c: 't-violet', who: x.candidate_name, eff: x.position || 'Job offer', since: x.updated_at, line: `${rs(x.fixed_salary_monthly)} a month · job offer waiting for your yes`, open: '/hr/offers?offer=' + x.id, openLabel: 'Check offer' })),
    ...wt.map(x => { const early = istHourOf(x.started_at) < 7; return { key: 't' + x.id, g: 'people', kind: 'Forgotten time', c: 't-grey', uid: x.user_id, who: who(x.user_id), row: x, since: x.created_at, yes: 'Approve', no: 'Reject',
      line: `${dayText(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(x.started_at)))} · ${fmtTimeIST(x.started_at)} to ${x.ended_at ? fmtTimeIST(x.ended_at) : 'no end'}${x.task_label || x.note ? ` · ${x.task_label || x.note}` : ''}`,
      w: early ? `Starts at ${fmtTimeIST(x.started_at)}. Check it was not meant as PM.` : null } }),
  ].sort((a, b) => Date.parse(a.since) - Date.parse(b.since))
}

// Kinds whose table has somewhere to keep the reason; the others have none, and the popup says so.
export const keepsReason = (x) => ['Payment', 'Quote price', 'Leave', 'Travel claim'].includes(x.kind)
export const moneyBadge = (items) => items.filter(x => x.g === 'money' || x.kind === 'App locked').length

export async function decide(x, yes, why, me) {
  const now = new Date().toISOString(), by = { decided_by: me.id, decided_at: now }, id = x.row?.id
  const one = async (q) => { if (!ok(await q.select('id')).length) throw new Error(ALREADY) }
  if (!yes && keepsReason(x) && !why?.trim()) throw new Error('Write a reason.')
  switch (x.kind) {
    case 'Payment':
      await one(supabase.from('payments').update({ approval_status: yes ? 'approved' : 'rejected', approved_by: me.id, decided_at: now, rejection_reason: yes ? null : why, ...(yes ? {} : { sales_notified_at: null }) }).eq('id', id).eq('approval_status', 'pending'))
      if (yes && x.row.is_final_payment) {
        const { error } = await supabase.from('quotes').update({ status: 'won' }).eq('id', x.row.quote_id)
        if (error) return 'The payment is approved, but the quote was not marked Won. Open the quote and mark it Won.'
      }
      return
    case 'Quote price': return one(supabase.from('quote_price_approvals').update({ status: yes ? 'approved' : 'rejected', ...(yes ? {} : { decision_note: why }) }).eq('id', id).eq('status', 'pending').eq('min_rate', x.row.min_rate))
    case 'App locked': return void ok(await supabase.rpc('unlock_app', { p_lock_id: id, p_note: null }))
    case 'Location off':
    case 'Internet off': return one(supabase.from(x.table).update({ status: yes ? 'excused' : 'not_excused', ...by }).eq('id', id).eq('status', 'pending'))
    case 'Office check-in': return void ok(await supabase.rpc('decide_offsite_checkin', { p_request_id: id, p_approve: yes }))
    case 'Meeting place': return one(supabase.from('meeting_location_requests').update({ status: yes ? 'approved' : 'rejected', ...by }).eq('id', id).eq('status', 'pending'))
    case 'Leave': return one(supabase.from('leaves').update(yes ? { status: 'approved' } : { status: 'rejected', admin_note: why }).in('id', x.row.ids).eq('status', 'pending'))
    case 'Forgotten time': return void ok(await supabase.rpc('work_decide_time', { p_entry: id, p_approve: yes }))
    case 'Travel claim': return one(supabase.from('ta_da_requests').update({ status: yes ? 'approved' : 'rejected', ...(yes ? {} : { admin_note: why }), ...by }).eq('id', id).eq('status', 'pending'))
    default: throw new Error('Open the page to decide this one.')
  }
}

// History, 12 months: payments by the day paid (same as the old page), claims by the day decided, leave by the day off (leaves keeps no decided date).
export async function loadHistory() {
  const d = new Date(); d.setMonth(d.getMonth() - 12, 1)
  const since = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d)
  const [pa, pr, tr, lv, us] = (await Promise.all([
    fetchApprovedPayments(since),
    supabase.from('payments').select('id, amount_received, payment_mode, payment_date, is_final_payment, decided_at, rejection_reason, received_by, quotes(id, quote_number, client_name, segment)').eq('approval_status', 'rejected').gte('payment_date', since).limit(500),
    supabase.from('ta_da_requests').select('id, user_id, claim_date, kind, claim_km, claim_amount, city, status, admin_note, decided_at').in('status', ['approved', 'rejected']).gte('decided_at', since).order('decided_at', { ascending: false }).limit(1000),
    supabase.from('leaves').select('id, user_id, leave_date, leave_type, reason, status, is_half_day, is_paid_request, admin_note, created_at').in('status', ['approved', 'rejected']).gte('leave_date', since).order('leave_date', { ascending: false }).limit(1000),
    supabase.from('users').select('id, name'),
  ])).map(ok)
  const name = Object.fromEntries(us.map(u => [u.id, u.name])), who = (id) => name[id] || 'Someone'
  const pay = (yes) => (x) => ({ key: 'p' + x.id, uid: x.received_by, who: who(x.received_by), what: 'Payment', final: x.is_final_payment, line: `${x.quotes?.client_name || 'Client'} · ${rs(x.amount_received)}`, amt: yes ? Number(x.amount_received) || 0 : 0, to: quoteTo(x.quotes), toLabel: x.quotes?.quote_number, mode: cap(x.payment_mode), yes, why: x.rejection_reason, on: x.payment_date })
  const rows = [
    ...pa.map(pay(true)), ...pr.map(pay(false)),
    ...tr.map(x => ({ key: 'c' + x.id, uid: x.user_id, who: who(x.user_id), what: 'Travel claim', line: [CLAIM[x.kind] || cap(x.kind), x.city, claimAmt(x)].filter(Boolean).join(' · '), yes: x.status === 'approved', why: x.admin_note, on: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(x.decided_at)) })),
    ...groupLeaves(lv).map(g => ({ key: 'l' + g.ids[0], uid: g.user_id, who: who(g.user_id), what: 'Leave', line: leaveLine(g), yes: g.status === 'approved', why: g.admin_note, on: [...g.dates].sort()[0] })),
  ].sort((a, b) => b.on.localeCompare(a.on))
  const months = new Map()
  for (const r of rows) { const m = r.on.slice(0, 7); if (!months.has(m)) months.set(m, []); months.get(m).push(r) }
  return [...months].map(([m, list]) => ({ m, label: new Date(m + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }), list, ok: list.filter(r => r.yes).length, pay: list.reduce((s, r) => s + (r.amt || 0), 0) }))
}
