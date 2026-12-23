// Top numbers of the admin Sales page. Same follow-up rule as FollowUpsV2: keepInFollowupQueue, up to 7 days ahead.
import { supabase } from '../lib/supabase'
import { fetchAllPages } from './fetchAllPages'
import { keepInFollowupQueue } from './followups'
import { istTodayISO } from './istDate'
import { addDays } from './adminDashboard'

export async function loadSalesTop() {
  const today = istTodayISO(), in60 = addDays(today, 60)
  const head = (t) => supabase.from(t).select('id', { count: 'exact', head: true })
  const res = await Promise.all([
    fetchAllPages((f, t) => supabase.from('follow_ups')
      .select('id, follow_up_date, assigned_to, cadence_type, lead:leads ( name, company, stage ), quote:quotes ( client_name, client_company )')
      .eq('is_done', false).lte('follow_up_date', addDays(today, 7)).order('follow_up_date').order('id').range(f, t)),
    head('leads').not('stage', 'in', '("Won","Lost")'), head('leads'), head('clients'),
    head('quotes').eq('status', 'won').gte('campaign_end_date', today).lte('campaign_end_date', in60),
    supabase.from('users').select('id, name'),
  ])
  const bad = res.find(r => r?.error)
  if (bad) throw bad.error
  const [fu, open, leads, clients, ending, users] = res
  return { fu: fu.data.filter(keepInFollowupQueue), openLeads: open.count, leads: leads.count, clients: clients.count, ending: ending.count, people: Object.fromEntries(users.data.map(u => [u.id, u.name])) }
}

// open follow-ups -> one row a person, most late first
export function lateByPerson(fu, today) {
  const by = new Map()
  for (const f of fu) {
    const r = by.get(f.assigned_to) || { id: f.assigned_to, late: 0, today: 0, next: 0 }
    r[f.follow_up_date < today ? 'late' : f.follow_up_date === today ? 'today' : 'next']++
    by.set(f.assigned_to, r)
  }
  return [...by.values()].sort((a, b) => b.late - a.late || b.today - a.today)
}
