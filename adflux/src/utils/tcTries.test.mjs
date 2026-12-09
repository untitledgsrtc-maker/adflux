// Run: node --test src/utils/tcTries.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { currentTry } from './tcTries.js'

const na = (day, notes = 'Call · Not answered') => ({ outcome: 'no_answer', notes, day })
const T = '2026-12-10'

test('first_try_with_no_history', () => {
  assert.equal(currentTry([], T), 1)
})
test('counts_different_days_only', () => {
  assert.equal(currentTry([na('2026-12-09'), na('2026-12-08'), na('2026-12-08')], T), 3)
})
test('second_no_answer_today_does_not_add_a_try', () => {
  assert.equal(currentTry([na(T), na('2026-12-09')], T), 2)
})
test('fifth_day_is_the_rest_try', () => {
  assert.equal(currentTry([na('2026-12-09'), na('2026-12-08'), na('2026-12-07'), na('2026-12-05')], T), 5)
})
test('an_answered_call_starts_the_count_again', () => {
  assert.equal(currentTry([na('2026-12-09'), { outcome: 'callback', day: '2026-12-08' }, na('2026-12-07')], T), 2)
})
test('a_rest_starts_the_count_again', () => {
  assert.equal(currentTry([na('2026-12-09', 'Call · Not answered · rested 1 month'), na('2026-12-08')], T), 1)
})
