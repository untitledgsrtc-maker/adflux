import assert from 'node:assert/strict'
import { cleanCalls, callStats, findCalls, secText } from './teamCalls.js'
const at = (m) => new Date(Date.UTC(2026, 11, 23, 5, m)).toISOString()
const tap = { notes: 'tel-tap audit x', duration_seconds: 0, direction: 'outgoing' }
const rows = [
  { id: 1, user_id: 'a', client_phone: '+91 98250 11111', call_at: at(0), ...tap },                                   // dialled 2 min later: hidden
  { id: 2, user_id: 'a', client_phone: '9825011111', call_at: at(2), duration_seconds: 65, direction: 'outgoing', lead_id: 'l', lead: { name: 'Om Jewellers' } },
  { id: 3, user_id: 'b', client_phone: '9825011111', call_at: at(3), ...tap, lead_id: 'l' },                          // another person: stays, faded
  { id: 4, user_id: 'b', client_phone: '9000000000', call_at: at(4), duration_seconds: 40, direction: 'incoming' },    // no lead: not answered for pay
  { id: 5, user_id: 'b', client_phone: '9000000001', call_at: at(5), duration_seconds: 0, direction: 'missed', lead_id: 'm' },
  { id: 6, user_id: 'b', client_phone: '9000000002', call_at: at(6), notes: 'tel-tap audit x', duration_seconds: 12, lead_id: 'n' }, // tap row that became a real call
]
const c = cleanCalls(rows), s = callStats(c)
assert.deepEqual(c.map(r => r.id), [2, 3, 4, 5, 6])
assert.deepEqual([s.outgoing.n, s.incoming.n, s.missed.n, s.answered, s.total], [2, 1, 1, 2, 5 - 1])
assert.deepEqual(findCalls(c, 'outgoing', '').map(r => r.id), [2, 6])
assert.deepEqual(findCalls(c, 'all', 'om jew').map(r => r.id), [2])
assert.deepEqual(findCalls(c, 'all', '98250 11').map(r => r.id), [2, 3])
assert.deepEqual([secText(9), secText(65), secText(3720)], ['9s', '1m 05s', '1h 2m'])
console.log('teamCalls ok')
