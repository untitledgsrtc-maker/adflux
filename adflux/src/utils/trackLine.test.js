// Run: node --test src/utils/trackLine.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planTrackLine, bridgeOk, distM } from './trackLine.js'

const p = (lat, lng, min) => ({ lat, lng, t: min * 60000 })

test('dense points form one near run', () => {
  const pts = [p(21, 70, 0), p(21.001, 70, 0.25), p(21.002, 70, 0.5)]   // ~110 m apart
  const out = planTrackLine(pts)
  assert.equal(out.length, 1)
  assert.equal(out[0].kind, 'near')
  assert.equal(out[0].points.length, 3)
})

test('1 km jump in 2 min is a bridge between near runs', () => {
  const pts = [p(21, 70, 0), p(21.001, 70, 0.25), p(21.010, 70, 2.25), p(21.011, 70, 2.5)]
  assert.deepEqual(planTrackLine(pts).map((x) => x.kind), ['near', 'bridge', 'near'])
})

test('highway points 15 s / 400 m apart stay one near run', () => {
  const pts = [p(21, 70, 0), p(21.0036, 70, 0.25), p(21.0072, 70, 0.5)]   // ~400 m per 15 s (96 km/h)
  assert.deepEqual(planTrackLine(pts).map((x) => x.kind), ['near'])
})

test('far or slow jumps are no data', () => {
  assert.equal(planTrackLine([p(21, 70, 0), p(21.3, 70, 30)])[0].kind, 'nodata')     // ~33 km
  assert.equal(planTrackLine([p(21, 70, 0), p(21.01, 70, 50)])[0].kind, 'nodata')    // 50 min
})

test('bridgeOk rejects detours and impossible drive times', () => {
  const s = distM({ lat: 21, lng: 70 }, { lat: 21.01, lng: 70 })   // ~1.1 km
  assert.ok(bridgeOk(s, s * 1.3, 100, 120))
  assert.ok(!bridgeOk(s, s * 3, 100, 120))        // long detour
  assert.ok(!bridgeOk(s, s * 1.2, 600, 120))      // needs 10 min, only 2 passed
  assert.ok(!bridgeOk(s, 0, 0, 120))              // no route
})

import { slowTravelGaps } from './trackLine.js'
test('slowTravelGaps flags a phone that sends sparse points while travelling', () => {
  const q = (lat, min, motion, acc = 20) => ({ lat, lng: 70, t: min * 60000, acc, motion })
  // Vivo-like: ~1 km every 2.5 min in a vehicle, 6 times -> throttled
  const vivo = Array.from({ length: 7 }, (_, i) => q(21 + i * 0.009, i * 2.5, 'vehicle'))
  assert.deepEqual(slowTravelGaps(vivo), { slow: 6, travel: 6, throttled: true })
  // healthy phone: every 15 s, with 2 tunnel gaps among 40 travel pairs -> not throttled
  const ok = Array.from({ length: 41 }, (_, i) => q(21 + i * 0.0005, i * 0.25 + (i > 20 ? 3 : 0) + (i > 30 ? 3 : 0), 'vehicle'))
  const r = slowTravelGaps(ok)
  assert.equal(r.slow, 2); assert.equal(r.throttled, false)
  // standing still with 5-min points and an indoor 250 m jump -> nothing
  assert.equal(slowTravelGaps([q(21, 0, 'still'), q(21.00225, 5, 'still'), q(21, 10, 'still')]).travel, 0)
  // inaccurate points are ignored
  assert.equal(slowTravelGaps([q(21, 0, 'vehicle', 300), q(21.009, 2.5, 'vehicle', 300)]).travel, 0)
})
