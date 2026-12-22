// Operations people call station contacts (Who to call), not leads. Same number match as ops_tech_day_block.
const last10 = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : '' }

// Adds `station` ("Electrician 1 · Valsad Bus Stand") to each call whose number is a saved station contact.
export function tagStationCalls(rows, contacts) {
  const byPhone = {}
  for (const c of contacts) {
    const k = last10(c.phone)
    if (k) (byPhone[k] ||= []).push([c.name || c.role_en, c.depot?.name].filter(Boolean).join(' · '))
  }
  return rows.map(r => {
    const hit = byPhone[last10(r.client_phone)]
    return hit ? { ...r, station: hit.join(', ') || 'Station number' } : r
  })
}

// A tap on Call saves its own row; drop it when the phone also recorded a call to that number within 15 min (same rule as TcCallsV2, plus the technician's own Call button note).
export function dropTapDoubles(rows) {
  const isTap = r => /^(tel-tap audit|Station screen call)/i.test(r.notes || '')
  const real = rows.filter(r => !isTap(r))
  return rows.filter(r => !isTap(r) || !real.some(x => last10(x.client_phone) === last10(r.client_phone) && Math.abs(new Date(x.call_at) - new Date(r.call_at)) < 15 * 60000))
}
