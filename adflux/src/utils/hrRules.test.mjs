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

import { candidateStep, callLine, daysAgoText } from './hrRules.js'
const T = '2026-12-14'
const cand = (o = {}) => ({ id: 'c1', stage: 'applied', created_at: '2026-12-05T06:00:00Z', converted_user_id: null, ...o })

test('candidateStep_new_candidate_is_call_and_mine', () => {
  assert.deepEqual(candidateStep(cand(), null, [], null, T),
    { stage: 'call', status: 'Not called yet', tone: 'blue', button: { key: 'call', label: 'Call' }, mine: true })
})
test('candidateStep_called_once_is_call_again', () => {
  const s = candidateStep(cand(), null, [{ outcome: 'no_answer' }], null, T)
  assert.equal(s.stage, 'again'); assert.equal(s.button.label, 'Call'); assert.equal(s.mine, true)
})
test('candidateStep_shortlisted_and_interview', () => {
  assert.equal(candidateStep(cand({ stage: 'shortlisted' }), null, [], null, T).button.label, 'Fix interview')
  assert.equal(candidateStep(cand({ stage: 'interview' }), null, [], null, T).button.label, 'Interview result')
})
test('candidateStep_offer_states', () => {
  const s = st => candidateStep(cand({ stage: 'hired' }), { status: st, approval_note: null }, [], null, T)
  assert.deepEqual(s('approved').button, { key: 'send', label: 'Send link' }); assert.equal(s('approved').mine, true)
  assert.equal(s('pending_approval').mine, false); assert.equal(s('pending_approval').status, 'Offer is with the owner')
  assert.equal(s('sent').status, 'Offer link sent · waiting for the candidate'); assert.equal(s('sent').mine, false)
  assert.deepEqual(s('accepted').button, { key: 'login', label: 'Make login' })
  assert.equal(s('declined').stage, 'dropped'); assert.equal(s('declined').button, null)
  assert.equal(candidateStep(cand(), { status: 'draft', approval_note: 'Salary too high' }, [], null, T).status, 'Owner sent the offer back')
})
test('candidateStep_selected_without_offer_fills_offer', () => {
  assert.deepEqual(candidateStep(cand({ stage: 'hired' }), null, [], null, T).button, { key: 'offer', label: 'Fill offer' })
})
test('candidateStep_rejected_is_dropped', () => {
  assert.equal(candidateStep(cand({ stage: 'rejected' }), null, [], null, T).stage, 'dropped')
})
test('candidateStep_converted_is_joining_with_counts', () => {
  const run = { joined_on: '2026-12-08', training: [1, 3], jobs: [7, 13] }
  const s = candidateStep(cand({ stage: 'hired', converted_user_id: 'u1' }), { status: 'converted_to_user' }, [], run, T)
  assert.equal(s.stage, 'joining'); assert.equal(s.mine, false)
  assert.equal(s.status, 'Joined 8 Dec · training 1 of 3 · your jobs 7 of 13')
  assert.deepEqual(s.button, { key: 'joining', label: 'Joining list' })
})
test('callLine_and_days', () => {
  assert.equal(callLine([], '2026-12-05T06:00:00Z', T), 'No call yet · added 9 days ago')
  assert.equal(callLine([{ call_at: '2026-12-11T06:35:00Z', duration_seconds: 360, outcome: 'connected' }], null, T),
    '1 call · last Fri 11 Dec, 12:05 PM · 6 min')
  assert.equal(callLine([{ call_at: '2026-12-11T06:35:00Z', duration_seconds: 0, outcome: 'no_answer' }, { call_at: '2026-12-10T06:35:00Z', duration_seconds: 0, outcome: 'no_answer' }], null, T),
    '2 calls · last Fri 11 Dec, 12:05 PM · not picked up')
  assert.equal(daysAgoText('2026-12-14T03:00:00Z', T), 'today')
  assert.equal(daysAgoText('2026-12-13T03:00:00Z', T), '1 day')
})
