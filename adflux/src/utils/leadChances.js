// Buying chance for many leads at once (Phase 810/812): one lookup, then the same rules as the lead page.
import { supabase } from '../lib/supabase'
import { buyingChance } from './buyingChance'

export const BAND_COLOR = { Hot: 'var(--v2-green)', Warm: 'var(--v2-amber)', Cold: 'var(--v2-rose)' }

// list: [{ id, stage }] -> { [id]: { score, band, tip, parts } }; {} when the lookup fails
export async function fetchLeadChances(list) {
  if (!list.length) return {}
  const { data } = await supabase.rpc('get_leads_chance_facts', { p_ids: list.map(l => l.id) })
  if (!data) return {}
  const stage = Object.fromEntries(list.map(l => [l.id, l.stage]))
  const out = {}
  for (const r of data) out[r.lead_id] = buyingChance({ stage: stage[r.lead_id], quotes: r.quotes, interested: r.interested,
    longestTalkSec: r.longest_talk, talkedLast7d: r.talked_7d, email: r.email, present: r.present, wa: r.wa,
    noAnswers: r.no_answers, notInterested: r.not_interested })
  return out
}
