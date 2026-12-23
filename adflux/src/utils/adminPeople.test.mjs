// run: node src/utils/adminPeople.test.mjs
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const src = readFileSync(new URL('./adminPeople.js', import.meta.url), 'utf8')
const pure = src.slice(src.indexOf('export const prevMonth'), src.indexOf('export async function')).replace(/export /g, '')
const { prevMonth, averageScore, leftToPay } = new Function(pure + 'return { prevMonth, averageScore, leftToPay }')()
assert.equal(prevMonth('2027-01'), '2026-12'); assert.equal(prevMonth('2026-12'), '2026-11')
const people = [{ id: 'a', role: 'sales' }, { id: 'b', role: 'telecaller' }, { id: 'c', role: 'hr' }]
assert.equal(averageScore(people, [{ user_id: 'a', score_pct: 100 }, { user_id: 'a', score_pct: 50 }, { user_id: 'b', score_pct: 25 }, { user_id: 'c', score_pct: 0 }]), 50)
assert.equal(averageScore(people, []), null)
const sal = ['a', 'b', 'c', 'd'].map(user_id => ({ user_id, result: { net_payable: user_id === 'd' ? 0 : 1000 } }))
assert.deepEqual(leftToPay(sal, [{ user_id: 'a', amount_paid: 400 }, { user_id: 'b', amount_paid: 900, is_full_payment: true }]), { n: 2, amount: 1600 })
console.log('adminPeople ok')
