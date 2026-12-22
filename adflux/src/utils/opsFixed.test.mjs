import assert from 'node:assert/strict'
import { fixedStats } from './opsFixed.js'
const r = (c, d) => ({ created_at: c, resolved_at: d })
assert.deepEqual(fixedStats([]), { n: 0, avgMin: null })
assert.deepEqual(fixedStats([r('2026-10-01T00:00:00Z', '2026-12-01T00:00:00Z'), r('2026-12-01T00:00:00Z', '2026-12-01T01:00:00Z')]), { n: 2, avgMin: (61 * 1440 + 60) / 2 })
console.log('opsFixed ok')
