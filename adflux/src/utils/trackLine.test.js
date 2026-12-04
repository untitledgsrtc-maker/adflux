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

import { timePath, positionAt, joinTimeline } from './trackLine.js'
test('timePath spreads time by distance and positionAt interpolates', () => {
  const tp = timePath([{ lat: 21, lng: 70 }, { lat: 21.001, lng: 70 }, { lat: 21.003, lng: 70 }], 0, 3000)
  assert.equal(tp[0].t, 0); assert.equal(tp[2].t, 3000)
  assert.ok(Math.abs(tp[1].t - 1000) < 5)          // 1/3 of the distance -> 1/3 of the time
  const mid = positionAt(tp, 2000)
  assert.ok(Math.abs(mid.lat - 21.002) < 1e-6)
  assert.equal(positionAt(tp, -5).lat, 21); assert.equal(positionAt(tp, 99999).lat, 21.003)
  assert.equal(positionAt([], 0), null)
})

test('joinTimeline holds at the last point during a stop, then appears at the next trip', () => {
  const a = [{ lat: 21, lng: 70, t: 0 }, { lat: 21.01, lng: 70, t: 100 }]
  const b = [{ lat: 21.05, lng: 70, t: 1000 }, { lat: 21.06, lng: 70, t: 1100 }]
  const tl = joinTimeline([b, a])
  assert.equal(positionAt(tl, 500).lat, 21.01)        // waiting at the end of trip 1, not gliding
  assert.equal(positionAt(tl, 1050).lat, 21.055)
})
