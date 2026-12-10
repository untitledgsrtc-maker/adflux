// Run: node --test src/utils/buyingChance.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buyingChance } from './buyingChance.js'

const base = { stage: 'Working', quotes: 0, interested: false, longestTalkSec: 0, talkedLast7d: false, email: false, present: false, wa: false, noAnswers: 0, notInterested: false }

test('new_lead_starts_at_10_cold', () => {
  const r = buyingChance(base)
  assert.equal(r.score, 10); assert.equal(r.band, 'Cold')
})
test('sample_lead_scores_63_hot', () => {
  // quote + 2 quotes + 1-3 min talk + whatsapp = 10+30+10+8+5
  assert.equal(buyingChance({ ...base, quotes: 2, longestTalkSec: 100, wa: true }).score, 63)
})
test('three_min_talk_replaces_one_to_three', () => {
  const r = buyingChance({ ...base, longestTalkSec: 200 })
  assert.equal(r.score, 25); assert.ok(!r.parts.some(p => p.key === 'talk1'))
})
test('said_no_caps_at_25', () => {
  assert.equal(buyingChance({ ...base, quotes: 2, interested: true, longestTalkSec: 300, notInterested: true }).score, 25)
})
test('lost_is_zero', () => {
  assert.equal(buyingChance({ ...base, stage: 'Lost', quotes: 3 }).score, 0)
})
