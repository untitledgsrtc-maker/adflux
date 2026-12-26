import assert from 'node:assert/strict'
import { dayChecks, untouchedRows, clock12, clockIST, dayIST, isCheck } from './opsChecks.js'
const p = (due_date, due_time, finished_at, needs_proof = true, title = 'Screen check x') => ({ due_date, due_time, status: finished_at ? 'finished' : 'assigned', finished_at, task: { title, needs_proof } })
const now = Date.parse('2026-12-29T19:10:00+05:30')
const rows = dayChecks([
  p('2026-12-29', '21:30:00'), p('2026-12-29', '15:00:00'), p('2026-12-29', '11:00:00', '2026-12-29T12:10:00+05:30'),
  p('2026-12-29', '09:30:00', '2026-12-29T09:41:00+05:30'), p('2026-12-29', '19:00:00', '2026-12-29T09:42:00+05:30'),
  p('2026-12-28', '21:30:00', '2026-12-28T21:35:00+05:30'), p('2026-12-26', '21:30:00'), p('2026-12-28', '15:00:00'), p('2026-12-29', '17:00:00', null, true, 'Submit bill'),
], '2026-12-29', now)
assert.deepEqual(rows.map(r => `${r.day.slice(8)} ${r.time} ${r.state}`), ['28 21:30 done', '29 09:30 done', '29 11:00 late', '29 15:00 missed', '29 19:00 early', '29 21:30 next'])
assert.equal(isCheck(p('2026-12-29', null)), false); assert.equal(isCheck(p('2026-12-29', '16:00:00', null, false)), false)
assert.equal(dayChecks([p('2026-12-29', '21:30:00', '2026-12-29T21:28:00+05:30')], '2026-12-29', now)[0].state, 'done')
assert.equal(clock12('21:30'), '9:30 PM'); assert.equal(clock12('12:05:00'), '12:05 PM'); assert.equal(clockIST('2026-12-29T04:11:00Z'), '9:41 AM')
const f = (screen_id, kind, started_at, is_active = true) => ({ screen_id, kind, started_at, depot: { name: 'Anand' }, screen: { is_active } })
assert.deepEqual(untouchedRows([f('a', 'offline', '2026-12-08'), f('b', 'offline', '2026-12-07'), f('c', 'offline', '2026-12-01'), f('d', 'camera', '2026-12-09'), f('e', 'camera', '2026-12-01', false)], [{ screen_id: 'c' }]),
  [{ station: 'Anand', kind: 'offline', since: '2026-12-07', n: 2 }, { station: 'Anand', kind: 'camera', since: '2026-12-09', n: 1 }])
assert.equal(dayIST('2026-12-28T19:00:00Z'), '2026-12-29')
console.log('opsChecks ok')
