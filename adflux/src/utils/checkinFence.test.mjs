// Run: node --test src/utils/checkinFence.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fenceErrorKind, fenceErrorText } from './checkinFence.js'

test('recognises_the_two_fence_errors', () => {
  assert.equal(fenceErrorKind('CHECKIN_OUTSIDE_SITE: you are 512 m from Vadodara Office (limit 150 m)'), 'outside')
  assert.equal(fenceErrorKind('CHECKIN_NO_FIX: location is needed to check in at Vadodara Office'), 'no_fix')
})
test('other_errors_are_not_fence_errors', () => {
  assert.equal(fenceErrorKind('new row violates row-level security policy'), null)
  assert.equal(fenceErrorKind(''), null)
  assert.equal(fenceErrorKind(null), null)
  assert.equal(fenceErrorKind(undefined), null)
})
test('plain_text_for_the_person', () => {
  assert.equal(fenceErrorText('CHECKIN_OUTSIDE_SITE: you are 512 m from Vadodara Office (limit 150 m)'),
    'You are 512 m from Vadodara Office (limit 150 m).')
  assert.equal(fenceErrorText('CHECKIN_NO_FIX: location is needed to check in at Vadodara Office'),
    'Location is needed to check in at Vadodara Office.')
  assert.equal(fenceErrorText('something else'), 'something else')
})
