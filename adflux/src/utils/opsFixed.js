// Phase 944 - one count of "faults fixed this month" for a technician, used by the new Me / Today
// screens and the old My Performance page so they cannot disagree. Counts every fault resolved this
// month (manual and automatic, however old it was); a client photo request is not a fault.
// shortcut: reads up to 1000 rows (busiest technician ~270 a month), page it if anyone gets near that
import { istTodayISO } from './istDate.js'

export function fixedStats(rows) {
  const mins = (rows || []).map(r => Math.max(0, (Date.parse(r.resolved_at) - Date.parse(r.created_at)) / 60000)).filter(Number.isFinite)
  return { n: (rows || []).length, avgMin: mins.length ? Math.round(mins.reduce((a, b) => a + b, 0) / mins.length) : null }
}

export const monthFixedQuery = (supabase, uid) => supabase.from('ops_tickets').select('created_at, resolved_at')
  .eq('assigned_to', uid).eq('status', 'resolved').neq('type', 'photo_request')
  .gte('resolved_at', `${istTodayISO().slice(0, 8)}01T00:00:00+05:30`).limit(1000)
