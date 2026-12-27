// Side-menu counts of the owner's new pages (design nav()). Each uses its own page's rule, so the menu and the page show one number.
// Loaded by V2AppShell only on /a/ pages, a few seconds after the page opens, and kept for 5 minutes.
import { supabase } from '../lib/supabase'
import { istTodayISO } from './istDate'

const KEEP = 5 * 60000
let last = null, at = 0

export const menuCounts = {
  // Team hero "Not in yet"
  '/a/team': async (me) => {
    const { loadPeople } = await import('../pages/h/PeopleV2')
    const r = await loadPeople(me)
    return r.offToday ? 0 : r.people.filter(p => p.is_active && p.today === 'not').length
  },
  // Sales hero "Follow-ups late"
  '/a/sales': async () => {
    const { loadSalesTop } = await import('./adminSales')
    const today = istTodayISO()
    return (await loadSalesTop()).fu.filter(f => f.follow_up_date < today).length
  },
  // Money > To collect
  '/a/money': async () => {
    const [{ loadMoney, moneyNumbers }, { thisMonth }] = await Promise.all([import('./adminDashboard'), import('./period')])
    return moneyNumbers(await loadMoney(), thisMonth(), 'all').due.length
  },
  // Campaigns hero: chats of the last 24 hours waiting for a reply
  '/a/campaigns': async () => {
    const { count, error } = await supabase.from('whatsapp_conversations').select('id', { count: 'exact', head: true })
      .eq('last_message_direction', 'in').gte('last_message_at', new Date(Date.now() - 24 * 3600000).toISOString())
    if (error) throw error
    return count
  },
  // Operations hero "Screens off now": screens off, counted 7 AM to 9 PM only
  '/a/operations': async () => {
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(new Date()))
    if (hour < 7 || hour >= 21) return 0
    const { data, error } = await supabase.from('ops_screens').select('depot_id, depot:ops_depots!inner(is_active)').eq('is_active', true).eq('status', 'offline').eq('depot.is_active', true)
    if (error) throw error
    return data.length
  },
  // Website hero: enquiries not marked done
  '/a/website': async () => {
    const { count, error } = await supabase.from('website_enquiries').select('id', { count: 'exact', head: true }).eq('done', false)
    if (error) throw error
    return count
  },
}

// Approvals page waiting items the shared menu read does not count: location off, internet off, office check-in, meeting place, forgotten time, HR offers, pay and role changes.
export async function countMoreApprovals() {
  const r = await Promise.all(['gps_off_reasons', 'net_off_reasons', 'offsite_checkin_requests', 'meeting_location_requests', 'work_time_entries']
    .map(t => supabase.from(t).select('id', { count: 'exact', head: true }).eq('status', 'pending')).concat([
      supabase.from('hr_change_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('hr_offers').select('id', { count: 'exact', head: true }).eq('status', 'pending_approval'),
    ]))
  return r.reduce((s, x) => s + (x.count || 0), 0)
}

// A count that fails is left out: no badge is better than a wrong one.
export async function loadMenuCounts(me) {
  if (last && Date.now() - at < KEEP) return last
  const keys = Object.keys(menuCounts), r = await Promise.allSettled(keys.map(k => menuCounts[k](me)))
  r.forEach((x, i) => { if (x.status === 'rejected') console.warn('[admin menu]', keys[i], x.reason?.message) })
  last = Object.fromEntries(keys.map((k, i) => [k, r[i].value || 0])); at = Date.now()
  return last
}
