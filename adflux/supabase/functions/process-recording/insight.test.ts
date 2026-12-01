// Run: node --test supabase/functions/process-recording/insight.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseInsight, audioType, DAILY_CAP, MIN_SECONDS } from './insight.ts'

test('parses_clean_json', () => {
  const r = parseInsight('{"summary":"Client wants 2 screens in Rajkot.","client_said":"Budget is tight","objections":["price"],"offer_explained":"partly","next_step":"Send revised quote Friday","coaching":"Ask for the budget earlier.","worth_listening":true}')
  assert.equal(r.summary, 'Client wants 2 screens in Rajkot.')
  assert.deepEqual(r.objections, ['price'])
  assert.equal(r.offer_explained, 'partly')
  assert.equal(r.worth_listening, true)
})

test('parses_json_wrapped_in_text_or_fences', () => {
  const r = parseInsight('Here is the note:\n```json\n{"summary":"Short call.","worth_listening":false}\n```')
  assert.equal(r.summary, 'Short call.')
  assert.equal(r.worth_listening, false)
  assert.deepEqual(r.objections, [])
  assert.equal(r.offer_explained, 'unknown')
})

test('bad_values_are_made_safe', () => {
  const r = parseInsight('{"summary":123,"objections":"price","offer_explained":"maybe","worth_listening":"yes","next_step":null}')
  assert.equal(r.summary, '123')
  assert.deepEqual(r.objections, ['price'])
  assert.equal(r.offer_explained, 'unknown')
  assert.equal(r.worth_listening, false)
  assert.equal(r.next_step, '')
})

test('not_json_returns_null', () => {
  assert.equal(parseInsight('I could not understand the call.'), null)
  assert.equal(parseInsight(''), null)
  assert.equal(parseInsight('{"summary": '), null)
})

test('long_text_is_cut', () => {
  const r = parseInsight(JSON.stringify({ summary: 'x'.repeat(5000), objections: Array(40).fill('o') }))
  assert.equal(r.summary.length, 1200)
  assert.equal(r.objections.length, 8)
})

test('audio_types_the_transcriber_accepts', () => {
  assert.deepEqual(audioType('a/b/c.m4a'), { name: 'call.m4a', mime: 'audio/mp4' })
  assert.deepEqual(audioType('x.MP3'), { name: 'call.mp3', mime: 'audio/mpeg' })
  assert.deepEqual(audioType('x.wav'), { name: 'call.wav', mime: 'audio/wav' })
  assert.deepEqual(audioType('x.ogg'), { name: 'call.ogg', mime: 'audio/ogg' })
  assert.equal(audioType('x.amr'), null)
  assert.equal(audioType('x.3gp'), null)
  assert.deepEqual(audioType('Music/call recording/2026-12-01_17.58.10.235.aac'), { name: 'call.m4a', mime: 'audio/mp4', adts: true })
  assert.equal(audioType('noext'), null)
})

test('service_score_mood_and_complaint', () => {
  const r = parseInsight('{"summary":"s","customer_mood":"Unhappy","mood_reason":"Screen was off for two days","service_score":2,"complaint":true,"complaint_text":"LED off at Rajkot bus stand"}')
  assert.equal(r.customer_mood, 'unhappy')
  assert.equal(r.mood_reason, 'Screen was off for two days')
  assert.equal(r.service_score, 2)
  assert.equal(r.complaint, true)
  assert.equal(r.complaint_text, 'LED off at Rajkot bus stand')
})

test('score_out_of_range_or_missing_is_null_not_a_guess', () => {
  assert.equal(parseInsight('{"summary":"s","service_score":9}').service_score, null)
  assert.equal(parseInsight('{"summary":"s","service_score":0}').service_score, null)
  assert.equal(parseInsight('{"summary":"s","service_score":"4"}').service_score, 4)
  assert.equal(parseInsight('{"summary":"s","service_score":3.6}').service_score, 4)
  const r = parseInsight('{"summary":"s"}')
  assert.equal(r.service_score, null)
  assert.equal(r.customer_mood, 'unknown')
  assert.equal(r.complaint, false)
  assert.equal(r.complaint_text, '')
  assert.equal(parseInsight('{"summary":"s","customer_mood":"angry","complaint":"yes"}').customer_mood, 'unknown')
  assert.equal(parseInsight('{"summary":"s","complaint":"yes"}').complaint, false)
})

test('limits', () => { assert.equal(DAILY_CAP, 400); assert.equal(MIN_SECONDS, 30) })
