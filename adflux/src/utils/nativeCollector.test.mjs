// Run: node --test src/utils/nativeCollector.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shouldRunWebTracker } from './nativeCollectorRule.js'

test('old_shell_runs_web_tracker', () => {
  assert.equal(shouldRunWebTracker(null), true)
  assert.equal(shouldRunWebTracker(undefined), true)
  assert.equal(shouldRunWebTracker({}), true)
  assert.equal(shouldRunWebTracker({ collectorVer: 0 }), true)
})
test('new_shell_does_not', () => {
  assert.equal(shouldRunWebTracker({ collectorVer: 1 }), false)
  assert.equal(shouldRunWebTracker({ collectorVer: 2, trackingOn: false }), false)
})
test('junk_value_runs_web_tracker', () => {
  assert.equal(shouldRunWebTracker({ collectorVer: 'yes' }), true)
  assert.equal(shouldRunWebTracker('1'), true)
})
