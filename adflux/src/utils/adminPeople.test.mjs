// run: node src/utils/adminPeople.test.mjs
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const src = readFileSync(new URL('./adminPeople.js', import.meta.url), 'utf8')
const pure = src.slice(src.indexOf('export const prevMonth'), src.indexOf('export async function')).replace(/export /g, '')
const { prevMonth, averageScore, leftToPay, checkInToday, offerSteps } = new Function(pure + 'return { prevMonth, averageScore, leftToPay, checkInToday, offerSteps }')()
assert.equal(prevMonth('2027-01'), '2026-12'); assert.equal(prevMonth('2026-12'), '2026-11')
const people = [{ id: 'a', role: 'sales' }, { id: 'b', role: 'telecaller' }, { id: 'c', role: 'hr' }]
assert.equal(averageScore(people, [{ user_id: 'a', score_pct: 100 }, { user_id: 'a', score_pct: 50 }, { user_id: 'b', score_pct: 25 }, { user_id: 'c', score_pct: 0 }]), 50)
assert.equal(averageScore(people, []), null)
const sal = ['a', 'b', 'c', 'd'].map(user_id => ({ user_id, result: { net_payable: user_id === 'd' ? 0 : 1000 } }))
assert.deepEqual(leftToPay(sal, [{ user_id: 'a', amount_paid: 400 }, { user_id: 'b', amount_paid: 900, is_full_payment: true }]), { n: 2, amount: 1600 })
const U = (id, role = 'sales') => ({ id, name: id, role })
assert.deepEqual(checkInToday({ users: [U('own', 'admin'), U('in'), U('timer', 'staff'), U('late'), U('off'), U('half')],
  sessions: [{ user_id: 'in', check_in_at: 'x', evening_summary_sent_at: 'x' }, { user_id: 'late', check_in_at: null }, { user_id: 'half', check_in_at: 'x' }],
  timers: [{ user_id: 'timer' }], leaves: [{ user_id: 'off', is_half_day: false }, { user_id: 'half', is_half_day: true }], sent: [{ user_id: 'timer' }] }),
  { of: 4, inn: 3, sent: 2, notIn: [{ id: 'late', name: 'late' }], onLeave: [{ id: 'off', name: 'off' }] })
assert.deepEqual(offerSteps([{ candidate_id: 1, status: 'cancelled' }, { candidate_id: 1, status: 'sent' }, { candidate_id: 1, status: 'approved' }, { candidate_id: 2, status: 'pending_approval' }, { candidate_id: 3, status: 'accepted', converted_user_id: 'u' }]),
  [['Waiting for owner', 1], ['Share the link', 0], ['With candidate', 1], ['Ready for login', 0]])
console.log('adminPeople ok')
