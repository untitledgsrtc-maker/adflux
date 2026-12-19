// Phase 933 - a meeting the rep punched in at the client ("Start meeting") but has not answered yet.
// Kept on this phone only (localStorage): nothing is saved to the database until the rep answers
// "How did it go?", so the meeting counts only then (owner, 19 Dec 2026).
// Record: { key, userId, lead, draft, booking, startedAt, gps, distanceM, pres: null | 'opened' | 'skipped', shown }
// key = lead id, or 'new:<mobile>' for a new client (the lead is made when the answer is saved).

const KEY = 'startedMeetings:v1'
const MAX_AGE_MS = 3 * 864e5   // shortcut: older punches are dropped silently; a server record would keep them

function readAll() {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(all) ? all.filter(r => r && r.key && Date.now() - r.startedAt < MAX_AGE_MS) : []
  } catch { return [] }
}
function writeAll(all) {
  try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* storage full or blocked: the punch is just not kept */ }
}

export const listStarted = (userId) => readAll().filter(r => r.userId === userId).sort((a, b) => a.startedAt - b.startedAt)
export const saveStarted = (rec) => writeAll([...readAll().filter(r => r.key !== rec.key), rec])
export const patchStarted = (key, patch) => writeAll(readAll().map(r => (r.key === key ? { ...r, ...patch } : r)))
export const dropStarted = (key) => writeAll(readAll().filter(r => r.key !== key))
