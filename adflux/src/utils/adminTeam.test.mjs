// node --import (none): the pure part is copied out of the module text, because its imports need Vite.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { isSystemClose, keepInFollowupQueue } from './followups.js'
const src = readFileSync(new URL('./adminTeam.js', import.meta.url), 'utf8')
const body = src.slice(src.indexOf('const num ='), src.indexOf('async function noOutcome')).replace('export function', 'function')
const teamCards = new Function('isSystemClose', 'keepInFollowupQueue', body + '; return teamCards')(isSystemClose, keepInFollowupQueue)
const now = Date.parse('2026-12-23T12:00:00+05:30'), t = (m) => new Date(now - m * 60000).toISOString()
const [s, tc] = teamCards({
  reps: [{ id: 's', name: 'S', team_role: 'sales' }, { id: 't', name: 'T', team_role: 'telecaller' }],
  sessions: [{ user_id: 's', check_in_at: t(90), daily_counters: { meetings: 2, new_leads: 1 } }],
  calls: [{ user_id: 't', outcome: 'connected' }, { user_id: 't', outcome: 'no_answer' }], policy: [],
  pings: [{ user_id: 's', captured_at: t(10) }], gps_off: [{ user_id: 's', toggled_off_at: t(5) }], push_subs: [{ user_id: 't', last_seen_at: t(3) }],
  callbacks: [{ id: 1, assigned_to: 't', lead_id: 'L' }, { id: 2, assigned_to: 't', lead_id: 'L' }],
  month_quotes: [{ created_by: 's', total_amount: '100' }], month_won: [], overdue_fu: [], qualified: [], chase: [], fu: [],
}, now)
assert.equal(s.state, 'in'); assert.equal(s.meetT, 5); assert.equal(s.callT, 20); assert.deepEqual(s.quotes, [1, 100])
assert.equal(s.gps, false, 'location switched off after the last ping = GPS off')
assert.equal(tc.state, 'not'); assert.equal(tc.callT, 50); assert.equal(tc.calls, 2); assert.equal(tc.conn, 1)
assert.equal(tc.back, 1, 'one lead with two call-backs counts once'); assert.equal(tc.online, true)
const pinSrc = src.slice(src.indexOf('export const meetingPins'), src.indexOf('export const loadMeetingPins')).replace('export ', '')
const pins = new Function(pinSrc + '; return meetingPins')()
const at = { gps_lat: '22.3', gps_lng: '73.1' }
assert.deepEqual(pins([{ id: 1, ...at, notes: 'Meeting scheduled · 2 Jan' }, { id: 2, ...at, notes: "I'm here · auto-check-in x" }, { id: 3, gps_lat: null, gps_lng: null }, { id: 4, ...at, notes: null }]).map(p => [p.id, p.lat, p.client]), [[4, 22.3, 'Field visit']], 'only done meetings with a location')
console.log('adminTeam ok')
