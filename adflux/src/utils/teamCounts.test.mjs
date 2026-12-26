import assert from 'node:assert/strict'
import { isOffDay, notThankedSince, offLabel, sendsDayReport } from './teamCounts.js'

const off = { holidays: new Set(['2026-12-25']), leave: new Set(['g|2026-12-26']) }
assert.equal(offLabel('2026-12-20', 'g', off), 'Off day') // Sunday
assert.equal(offLabel('2026-12-25', 'g', off), 'Off day') // holiday
assert.equal(offLabel('2026-12-26', 'g', off), 'On leave')
assert.equal(offLabel('2026-12-26', 'k', off), null)
assert.equal(isOffDay('2026-12-26', off.holidays), false)

assert.deepEqual(['staff', 'hr', 'accounts', 'office_admin', 'sales', 'telecaller', 'operation_executive', 'admin', undefined].filter(sendsDayReport),
  ['staff', 'hr', 'accounts', 'office_admin'])

const users = [
  { id: 'aarti', team_role: 'telecaller', created_at: '2026-12-08T05:00:00Z' },
  { id: 'dhruv', team_role: 'sales', created_at: '2026-12-22T05:00:00Z' }, // joined after the team thank-you
  { id: 'head', team_role: 'sales_manager', created_at: '2026-01-01T05:00:00Z' },
  { id: 'khushbu', team_role: 'designer', created_at: '2026-10-15T05:00:00Z' },
  { id: 'riya', team_role: 'hr', created_at: '2026-01-01T05:00:00Z' },
  { id: 'noteam', team_role: null, created_at: '2026-01-01T05:00:00Z' },
]
const thanks = [
  { meeting_date: '2026-12-14', to: [{ user_id: null, team_role: 'telecaller' }, { user_id: null, team_role: 'sales' }] },
  { meeting_date: '2026-12-21', to: [{ user_id: 'riya', team_role: null }] },
  { meeting_date: '2026-11-02', to: [{ user_id: 'khushbu', team_role: null }] }, // too old
]
assert.deepEqual(notThankedSince(users, thanks, '2026-11-29').map((u) => u.id), ['dhruv', 'khushbu', 'noteam'])
console.log('teamCounts ok')
