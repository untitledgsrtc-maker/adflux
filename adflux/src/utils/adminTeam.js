// Admin Team page numbers. A person's card comes from team_dashboard_bundle, the same bundle as the old TeamDashboardV2,
// except three that loadTeam reads itself (owner 26 Dec 2026): month quotes without drafts, call-backs without leads
// hidden from the person's list, and the connect rate over all calls.
import { supabase } from '../lib/supabase'
import { fetchAllPages } from './fetchAllPages'
import { thisMonth } from './period'
import { isSystemClose, keepInFollowupQueue } from './followups'
import { applyPendingOutcomeFilters, applyResolvedCallFilters, excludeResolvedSiblings, PENDING_CLOSED_STAGES } from '../hooks/usePendingOutcomes'

const num = (v) => Number(v) || 0
const ok = (r) => { if (r.error) throw r.error; return r.data || [] }
const minus = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') - n * 86400000).toISOString().slice(0, 10)
const count = (rows, key) => rows.reduce((m, r) => { if (r[key]) m[r[key]] = (m[r[key]] || 0) + 1; return m }, {})

// b = the bundle, now = ms. One card per sales person / telecaller.
export function teamCards(b, now) {
  const by = (rows) => Object.fromEntries((rows || []).map(r => [r.user_id, r]))
  const S = by(b.sessions), P = by(b.pings), T = by(b.policy), push = by(b.push_subs)
  const calls = count(b.calls || [], 'user_id'), conn = count((b.calls || []).filter(c => c.outcome === 'connected'), 'user_id')
  const late = count((b.overdue_fu || []), 'assigned_to'), qual = count(b.qualified || [], 'created_by')
  const chase = Object.fromEntries((b.chase || []).map(c => [c.created_by, c]))
  const gpsOff = {}; for (const g of b.gps_off || []) gpsOff[g.user_id] = Math.max(gpsOff[g.user_id] || 0, Date.parse(g.toggled_off_at))
  const fu = {}
  for (const f of b.fu || []) {
    const e = (fu[f.assigned_to] ||= { done: 0, open: 0 })
    if (f.is_done) { if (!isSystemClose(f.done_note)) e.done++ } else if (keepInFollowupQueue(f)) e.open++
  }
  const back = {}; for (const c of b.callbacks || []) (back[c.assigned_to] ||= new Set()).add(c.lead_id || c.id) // one lead = one call-back
  const sum = (rows, id) => { const l = (rows || []).filter(q => q.created_by === id); return [l.length, l.reduce((s, q) => s + num(q.total_amount), 0)] }
  return (b.reps || []).map(r => {
    const s = S[r.id], c = s?.daily_counters || {}, tc = r.team_role === 'telecaller', j = r.daily_targets || {}, p = P[r.id], f = fu[r.id] || { done: 0, open: 0 }
    const out = !!(s?.check_out_at || s?.auto_checked_out), pingAt = p ? Date.parse(p.captured_at) : 0
    return {
      id: r.id, name: r.name, team_role: r.team_role, city: r.city, photo: r.profile_image_url, app: r.app_version, tc,
      state: out ? 'out' : s?.check_in_at ? 'in' : 'not', outAt: s?.check_out_at,
      calls: calls[r.id] || 0, conn: conn[r.id] || 0, callT: num(T[r.id]?.min_calls) || (tc ? 50 : num(j.calls) || 20),
      meet: num(c.meetings), meetT: tc ? 0 : num(j.meetings) || 5, leads: num(c.new_leads), leadT: tc ? 0 : num(j.new_leads) || 10,
      late: late[r.id] || 0, qual: qual[r.id] || 0, fuDone: f.done, fuAll: f.done + f.open, back: back[r.id]?.size || 0,
      qChase: num(chase[r.id]?.quote_chase), pChase: num(chase[r.id]?.pay_chase), quotes: sum(b.month_quotes, r.id), won: sum(b.month_won, r.id),
      ping: p, gps: now - pingAt <= 3600000 && pingAt > (gpsOff[r.id] || 0),
      online: !out && !!push[r.id]?.last_seen_at && now - Date.parse(push[r.id].last_seen_at) <= 86400000, alerts: !!push[r.id],
    }
  })
}

async function noOutcome() { // calls tapped in the last 3 days with no outcome saved: the person's own rule (usePendingOutcomes)
  const acts = ok(await applyPendingOutcomeFilters(supabase.from('lead_activities').select('created_by, lead_id, created_at')).limit(1000))
  if (!acts.length) return {}
  const done = ok(await fetchAllPages((f, t) => applyResolvedCallFilters(supabase.from('lead_activities').select('lead_id, created_by, created_at')).order('created_at', { ascending: false }).order('id').range(f, t)))
  const left = excludeResolvedSiblings(acts, done)
  if (!left.length) return {}
  const closed = new Set(ok(await supabase.from('leads').select('id, stage').in('id', [...new Set(left.map(a => a.lead_id))])).filter(l => PENDING_CLOSED_STAGES.includes(l.stage)).map(l => l.id))
  return count(left.filter(a => !closed.has(a.lead_id)), 'created_by')
}

export async function loadTeam(period) {
  const day = period.startIso, m = thisMonth(), at = (d) => d + 'T00:00:00+05:30'
  const [bundle, wonRows, phones, wa, none, quoteRows, backRows] = await Promise.all([
    supabase.rpc('team_dashboard_bundle', { p_start_of_day: at(day), p_end_of_day: at(period.endIso), p_period_start: day, p_period_end: period.endIso, p_today: day, p_cb_floor: minus(day, 7), p_month_start: m.startIso, p_month_end: m.endIso }).then(r => { if (r.error) throw r.error; return r.data }),
    supabase.from('quotes').select('created_by, total_amount, won_at').eq('status', 'won').gte('won_at', at(day < m.startIso ? day : m.startIso)).lt('won_at', at(m.endIso)).then(ok),
    supabase.from('device_health_status').select('user_id, name, status, fix_text, brand, model, last_upload_at, queue_len, recorder_files_found').order('name').then(ok),
    supabase.from('users').select('id, whatsapp_number').eq('is_active', true).then(ok),
    noOutcome().catch(() => ({})),
    fetchAllPages((f, t) => supabase.from('quotes').select('id, created_by, total_amount').neq('status', 'draft').gte('created_at', at(m.startIso)).lt('created_at', at(m.endIso)).order('id').range(f, t)).then(ok),
    fetchAllPages((f, t) => supabase.from('follow_ups').select('id, assigned_to, lead_id, cadence_type, lead:leads(stage)').eq('is_done', false).gte('follow_up_date', minus(day, 7)).lte('follow_up_date', day).order('id').range(f, t)).then(ok),
  ])
  // connect rate = answered out of every call made or taken; missed calls are not counted
  const tried = (id) => supabase.from('call_logs').select('id', { count: 'exact', head: true }).eq('user_id', id).gte('call_at', at(day)).lt('call_at', at(period.endIso)).or('direction.is.null,direction.neq.missed')
  const rate = Object.fromEntries(await Promise.all((bundle.reps || []).filter(r => r.team_role === 'telecaller').map(async r => {
    const [all, conn] = await Promise.all([tried(r.id), tried(r.id).eq('outcome', 'connected')])
    return [r.id, all.error || conn.error || !all.count ? null : { all: all.count, pct: Math.round(conn.count / all.count * 100) }]
  })))
  const num10 = Object.fromEntries(wa.map(u => [u.id, u.whatsapp_number]))
  // month wins by won date: the bundle's month_won goes by updated_at, so an old win edited this month would count again
  const inRange = (q, a, b) => Date.parse(q.won_at) >= Date.parse(at(a)) && Date.parse(q.won_at) < Date.parse(at(b))
  const won = wonRows.filter(q => inRange(q, day, period.endIso))
  const cards = teamCards({ ...bundle, month_quotes: quoteRows, callbacks: backRows.filter(keepInFollowupQueue), month_won: wonRows.filter(q => inRange(q, m.startIso, m.endIso)) }, Date.now()).map(c => ({ ...c, wa: num10[c.id], none: none[c.id] || 0, rate: rate[c.id] }))
  return { cards, phones, wa: num10, leads: num(bundle.new_leads_count), won: won.reduce((s, q) => s + num(q.total_amount), 0), wonN: won.length }
}

// Every done meeting of the last 90 days that has a location: same rule as the old team dashboard map (section 33:
// booked-for-later and auto check-in rows are not meetings).
export const meetingPins = (rows) => rows
  .filter(a => !/^(Meeting scheduled|I'm here · auto-check-in)/.test(a.notes || '') && a.gps_lat != null && a.gps_lng != null)
  .map(a => ({ id: a.id, lat: Number(a.gps_lat), lng: Number(a.gps_lng), at: a.created_at, outcome: a.outcome, who: a.rep?.name || '',
    leadId: a.lead?.id || null, client: a.lead?.company || a.lead?.name || 'Field visit' }))
export const loadMeetingPins = async () => meetingPins(ok(await fetchAllPages((f, t) => supabase.from('lead_activities')
  .select('id, created_at, outcome, gps_lat, gps_lng, notes, rep:created_by(name), lead:lead_id(id, name, company)')
  .in('activity_type', ['meeting', 'site_visit']).gte('created_at', new Date(Date.now() - 90 * 86400000).toISOString())
  .order('created_at', { ascending: false }).order('id').range(f, t))))
