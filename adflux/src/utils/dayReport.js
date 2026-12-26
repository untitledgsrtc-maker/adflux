// src/utils/dayReport.js - the counts behind the evening report (Phase 963.76).

// Same target and maths as compute_daily_score (db/functions), so the WhatsApp report and
// the owner's Team > Evening page show ONE score. Change them together.
export function scoreTarget(role, policy, userTargets) {
  if (role === 'telecaller') return policy?.min_calls || 50
  return policy?.min_meetings || (userTargets?.meetings ?? 5)
}
export function scorePct(done, target) {
  return target === 0 ? 100 : Math.round(Math.min(100, (done / target) * 100))
}

// Follow-ups counted per CLIENT: one call closes every open row on that client, which is one
// piece of work. done = clients called today with a row closed; total = those + clients still due.
export function followUpClients(doneRows, openRows, calledLeadIds) {
  const done = new Set(doneRows.filter(f => f.lead_id && calledLeadIds.has(f.lead_id)).map(f => f.lead_id))
  const all = new Set([...done, ...openRows.map(f => f.lead_id || f.id)])
  return { done: done.size, total: all.size }
}

// A draft has not been sent to anyone.
export const sentQuotes = (rows) => (rows || []).filter(q => q.status !== 'draft')
