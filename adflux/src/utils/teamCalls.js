// Team > Calls (admin): which call rows are real, and the counts above the table.
const last10 = (p) => String(p || '').replace(/\D/g, '').slice(-10)
// Row written when the Call button is tapped and the phone never dialled. Kept as proof, never counted (same rule as My Calls).
export const isTap = (r) => /^tel-tap audit/i.test(r.notes || '') && !(Number(r.duration_seconds) > 0)
export const typeOf = (r) => r.direction || 'outgoing'
// The rule that counts for pay (Phase 833): 10 seconds or longer, on a lead, not missed.
export const isAnswered = (r) => Number(r.duration_seconds) >= 10 && !!r.lead_id && typeOf(r) !== 'missed'

// Show a call once: drop the tap row when the same person's phone also recorded that number within 15 minutes.
export function cleanCalls(rows) {
  const real = new Map(), key = (r) => r.user_id + '|' + last10(r.client_phone)
  for (const r of rows) if (!isTap(r)) real.set(key(r), [...(real.get(key(r)) || []), Date.parse(r.call_at)])
  return rows.filter(r => !isTap(r) || !(real.get(key(r)) || []).some(t => Math.abs(t - Date.parse(r.call_at)) < 900000))
}

export function callStats(rows) {
  const s = { outgoing: { n: 0, sec: 0 }, incoming: { n: 0, sec: 0 }, missed: { n: 0, sec: 0 }, answered: 0, total: 0 }
  for (const r of rows) {
    if (isTap(r)) continue
    const t = s[typeOf(r)]; if (!t) continue
    t.n++; t.sec += Number(r.duration_seconds) || 0; s.total++
    if (isAnswered(r)) s.answered++
  }
  return s
}

export const findCalls = (rows, type, text) => {
  const q = text.trim().toLowerCase(), d = q.replace(/\D/g, '')
  return rows.filter(r => (type === 'all' || (typeOf(r) === type && !isTap(r)))
    && (!q || (r.lead?.name || '').toLowerCase().includes(q) || (d.length > 2 && String(r.client_phone || '').replace(/\D/g, '').includes(d))))
}

export const secText = (s) => { s = Number(s) || 0; const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h ? `${h}h ${m}m` : m ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s` }
