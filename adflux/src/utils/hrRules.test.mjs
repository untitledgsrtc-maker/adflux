// Run: node --test src/utils/hrRules.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dupKey, istGreeting } from './hrRules.js'

test('dupKey_strips_country_code_and_spaces', () => {
  assert.equal(dupKey('+91 98250 41123'), '9825041123')
  assert.equal(dupKey('098250-41123'), '9825041123')
  assert.equal(dupKey(null), '')
})
test('istGreeting_uses_ist_not_utc', () => {
  assert.equal(istGreeting(new Date('2026-12-13T03:00:00Z')), 'Good morning')    // 8:30 AM IST
  assert.equal(istGreeting(new Date('2026-12-13T08:00:00Z')), 'Good afternoon')  // 1:30 PM IST
  assert.equal(istGreeting(new Date('2026-12-13T13:00:00Z')), 'Good evening')    // 6:30 PM IST
  assert.equal(istGreeting(new Date('2026-12-13T19:00:00Z')), 'Good morning')    // 12:30 AM IST next day
})
