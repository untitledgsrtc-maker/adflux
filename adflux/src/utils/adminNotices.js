// Admin half of the bell on the owner's new pages: the same rows, kinds and ids as NotificationPanel.fetchAll,
// so a notice cleared in one bell is gone in the other. Read-only. Keep in step with NotificationPanel until switch day.
import { supabase } from '../lib/supabase'
import { istTodayISO } from './istDate'

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN')
const hm = (t) => t ? String(t).slice(0, 5) : ''
const client = (q) => q?.client_company || q?.client_name || q?.quote_number

export async function loadAdminNotices(uid) {
  const today = istTodayISO(), weekTs = new Date(Date.now() - 7 * 86400000).toISOString(), week = weekTs.slice(0, 10)
  const names = 'quotes(quote_number, client_company, client_name)'
  const res = await Promise.all([
    supabase.from('payments').select(`id, amount_received, created_at, ${names}`).eq('approval_status', 'pending').order('created_at', { ascending: false }).limit(15),
    supabase.from('quote_price_approvals').select('id, quote_id, min_rate, created_at').eq('status', 'pending').order('created_at', { ascending: false }).limit(15),
    supabase.from('follow_ups').select('id, quote_id, lead_id, follow_up_date, follow_up_time, note, quotes(quote_number, client_company, client_name, segment, lead_id), lead:lead_id(id, name, company)')
      .eq('is_done', false).lte('follow_up_date', today).gte('follow_up_date', week).order('follow_up_date').limit(15),
    supabase.from('leads').select('id, name, company, handoff_sla_due_at, stage').not('stage', 'in', '(Won,Lost)')
      .lt('handoff_sla_due_at', new Date().toISOString()).gte('handoff_sla_due_at', weekTs).order('handoff_sla_due_at').limit(15),
    supabase.from('lead_activities').select('id, lead_id, next_action, next_action_date, next_action_time, lead:lead_id(name, company)').eq('next_action_date', today).order('created_at', { ascending: false }).limit(15),
    supabase.from('payments').select(`id, quote_id, amount_received, rejection_reason, decided_at, ${names}`).eq('received_by', uid).eq('approval_status', 'rejected').gte('decided_at', weekTs).order('decided_at', { ascending: false }).limit(10),
  ])
  for (const r of res) if (r.error) console.warn('[admin bell]', r.error.message)
  const [pay, price, fu, sla, act, rej] = res.map(r => r.data || [])
  const pq = price.length ? (await supabase.from('quotes').select('id, quote_number, client_company, client_name').in('id', [...new Set(price.map(r => r.quote_id))]).limit(15)).data || [] : []
  const quote = Object.fromEntries(pq.map(q => [q.id, q]))
  return [
    ...pay.map(r => ({ kind: 'approval', id: r.id, title: `Payment waiting: ${inr(r.amount_received)}`, sub: client(r.quotes) || 'Client', to: '/a/approvals?tab=money' })),
    ...price.map(r => ({ kind: 'approval', id: `qpa-${r.id}`, title: `Quote price to approve: ${inr(r.min_rate)} a screen`, sub: client(quote[r.quote_id]) || 'Client', to: '/a/approvals?tab=money' })),
    ...rej.map(r => ({ kind: 'payRejected', id: `prej:${r.id}:${r.decided_at}`, title: `Payment rejected: ${inr(r.amount_received)}`, sub: [client(r.quotes), r.rejection_reason].filter(Boolean).join(' · ') || 'Open the quote to record it again', to: `/quotes/${r.quote_id}` })),
    ...fu.map(r => {
      const q = r.quotes, lead = r.lead_id || q?.lead_id, t = hm(r.follow_up_time)
      return { kind: 'followup', id: r.id, title: `Follow-up${t ? ` at ${t}` : ''}: ${q?.client_company || q?.client_name || r.lead?.company || r.lead?.name || 'Client'}`, sub: r.note || r.follow_up_date,
        to: lead ? `/leads/${lead}` : q ? (q.segment === 'GOVERNMENT' ? `/proposal/${r.quote_id}` : `/quotes/${r.quote_id}`) : '/a/sales/followups' }
    }),
    ...sla.map(r => ({ kind: 'sla', id: r.id, title: `First call is late: ${r.company || r.name || 'Lead'}`, sub: `Stage ${r.stage} · was due ${new Date(r.handoff_sla_due_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}`, to: `/leads/${r.id}` })),
    ...act.map(r => ({ kind: 'dueAction', id: r.id, title: `Today${r.next_action_time ? ` ${hm(r.next_action_time)}` : ''}: ${r.next_action || 'next action due'}`, sub: r.lead?.company || r.lead?.name || 'Lead', to: `/leads/${r.lead_id}` })),
  ]
}
