import assert from 'node:assert/strict'
import { tagStationCalls, dropTapDoubles } from './stationCalls.js'
const contacts = [
  { phone: '9000000001', name: null, role_en: 'Electrician 1', depot: { name: 'Valsad' } },
  { phone: '+91 90000 00001', name: 'Raju', role_en: 'Electrician 2', depot: { name: 'Chikhli' } },
  { phone: null, name: 'No number', depot: { name: 'Surat' } },
  { phone: '102', name: 'Short', depot: { name: 'Surat' } },
]
const [a, b, c, d] = tagStationCalls([{ client_phone: '919000000001' }, { client_phone: '9000000002' }, { client_phone: null }, { client_phone: '102' }], contacts)
assert.equal(a.station, 'Electrician 1 · Valsad, Raju · Chikhli')
for (const r of [b, c, d]) assert.equal(r.station, undefined)
const tap = { id: 't', notes: 'tel-tap audit', client_phone: '9000000001', call_at: '2026-12-22T10:00:00Z' }
const real = { id: 'r', client_phone: '+919000000001', call_at: '2026-12-22T10:05:00Z' }
assert.deepEqual(dropTapDoubles([tap, real]).map(r => r.id), ['r'])
assert.deepEqual(dropTapDoubles([tap, { ...real, call_at: '2026-12-22T10:20:00Z' }]).length, 2)   // 20 min apart: both stay
assert.deepEqual(dropTapDoubles([{ ...tap, notes: 'Station screen call' }, real]).map(r => r.id), ['r'])
assert.deepEqual(dropTapDoubles([tap]).length, 1)
console.log('stationCalls ok')
