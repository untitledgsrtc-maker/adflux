import assert from 'node:assert/strict'
import { tagStationCalls } from './stationCalls.js'
const contacts = [
  { phone: '9000000001', name: null, role_en: 'Electrician 1', depot: { name: 'Valsad' } },
  { phone: '+91 90000 00001', name: 'Raju', role_en: 'Electrician 2', depot: { name: 'Chikhli' } },
  { phone: null, name: 'No number', depot: { name: 'Surat' } },
  { phone: '102', name: 'Short', depot: { name: 'Surat' } },
]
const [a, b, c, d] = tagStationCalls([{ client_phone: '919000000001' }, { client_phone: '9000000002' }, { client_phone: null }, { client_phone: '102' }], contacts)
assert.equal(a.station, 'Electrician 1 · Valsad, Raju · Chikhli')
for (const r of [b, c, d]) assert.equal(r.station, undefined)
console.log('stationCalls ok')
