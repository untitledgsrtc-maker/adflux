import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scheduleText, nextRun, firstMatching, isoDow, timeText } from './workRepeat.js'

test('weekday names in plain words', () => {
  assert.equal(scheduleText({ repeat_kind: 'weekly', weekdays: [6, 2, 4] }), 'Tue, Thu and Sat')
  assert.equal(scheduleText({ repeat_kind: 'weekly', weekday: 3 }), 'Wed')
  assert.equal(scheduleText({ repeat_kind: 'daily' }), 'every working day')
  assert.equal(timeText('17:00:00'), '5 PM')
  assert.equal(timeText('09:30'), '9:30 AM')
})

test('next date: Tue, Thu, Sat from Wed 2 Dec 2026 is Thu 3 Dec', () => {
  assert.equal(isoDow('2026-12-02'), 3)
  const t = { is_active: true, repeat_kind: 'weekly', weekdays: [2, 4, 6], start_date: '2026-12-03', end_date: null, last_run_date: null }
  assert.equal(nextRun(t, '2026-12-02'), '2026-12-03')
  assert.equal(nextRun({ ...t, last_run_date: '2026-12-03' }, '2026-12-03'), '2026-12-05')
  assert.equal(nextRun({ ...t, paused_at: '2026-12-02T10:00:00Z' }, '2026-12-02'), null)
  assert.equal(nextRun({ ...t, end_date: '2026-12-02' }, '2026-12-02'), null)
})

test('daily skips Sunday', () => {
  const t = { is_active: true, repeat_kind: 'daily', start_date: '2026-12-01', last_run_date: '2026-12-05' }
  assert.equal(nextRun(t, '2026-12-05'), '2026-12-07')
})

test('start is the first chosen day from tomorrow', () => {
  assert.equal(firstMatching('2026-12-03', [2, 4, 6]), '2026-12-03')
  assert.equal(firstMatching('2026-12-04', [2, 4, 6]), '2026-12-05')
})
