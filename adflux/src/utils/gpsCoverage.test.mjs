// Run: node src/utils/gpsCoverage.test.mjs
import assert from 'node:assert/strict'
import { coverageHours } from './gpsDistance.js'

const at = (h, m = 0) => new Date(Date.UTC(2026, 11, 20, h, m)).toISOString()
const pings = [0, 5, 10, 15].map(m => ({ captured_at: at(5, m) }))

assert.equal(coverageHours([], null, null).shiftH, 0)            // not started, no location
assert.equal(coverageHours(undefined, undefined, undefined).shiftH, 0)
assert.equal(coverageHours([], null, at(10)).shiftH, 0)
assert.deepEqual(coverageHours(pings, null, null), { trackedH: 0.25, shiftH: 0.25, pct: 100 }) // not started, past day
assert.deepEqual(coverageHours(pings, at(5), at(6)), { trackedH: 0.25, shiftH: 1, pct: 25 })
assert.ok(Math.abs(coverageHours([], new Date(Date.now() - 7200000).toISOString(), null).shiftH - 2) < 0.01) // still working
console.log('coverageHours ok')
