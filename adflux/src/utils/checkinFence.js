// Phase 725 — reading the office check-in fence's refusals (Phase 707 trigger).
// The database raises messages that start with CHECKIN_OUTSIDE_SITE or CHECKIN_NO_FIX.
// Pure, so it runs under `node --test`.
export function fenceErrorKind(message) {
  const m = String(message || '')
  if (m.startsWith('CHECKIN_OUTSIDE_SITE')) return 'outside'
  if (m.startsWith('CHECKIN_NO_FIX')) return 'no_fix'
  return null
}

/** The part after the code, as a sentence for the person. */
export function fenceErrorText(message) {
  const m = String(message || '')
  if (!fenceErrorKind(m)) return m
  const rest = m.slice(m.indexOf(':') + 1).trim()
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) + '.' : m
}
