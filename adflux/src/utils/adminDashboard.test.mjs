// run: node src/utils/adminDashboard.test.mjs
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const src = readFileSync(new URL('./adminDashboard.js', import.meta.url), 'utf8')
const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b))
const pure = (cut('const DAY', 'const ok =') + cut('export const inSeg', 'export async function loadMoney') + cut('export function moneyNumbers', '// Monday to Sunday')).replace(/export /g, '')
const { moneyNumbers, privateCollected } = new Function('istTodayISO', 'wonDate', pure + 'return { moneyNumbers, privateCollected }')(() => '2026-12-23', q => (q.won_at || '').slice(0, 10))
const now = Date.parse('2026-12-23T12:00:00Z'), ago = (n) => new Date(now - n * 86400000).toISOString()
const q = (id, status, total, days, segment = 'PRIVATE') => ({ id, status, segment, total_amount: total, updated_at: ago(days), won_at: ago(days) })
const raw = { profiles: [], settings: {},
  quotes: [q('a', 'won', 1000, 10), q('b', 'won', 500, 60, 'GOVERNMENT'), q('c', 'won', 300, 59), q('full', 'won', 200, 5), q('final', 'won', 900, 5), q('sent', 'sent', 700, 5), q('lost', 'lost', 800, 5)],
  pays: [{ quote_id: 'a', amount_received: 400, payment_date: '2026-12-20' }, { quote_id: 'full', amount_received: 200, payment_date: '2026-12-20' }, { quote_id: 'final', amount_received: 850, is_final_payment: true, payment_date: '2026-11-30' }] }
const p = { startIso: '2026-12-01', endIso: '2027-01-01' }, m = moneyNumbers(raw, p, 'all', '2026-12-23', now)
// to collect = won and not fully paid: no sent, lost or fully paid quotes; a 'final' payment that leaves a balance still counts
assert.deepEqual(m.due.map(x => [x.id, x.bal, x.age]), [['a', 600, 10], ['b', 500, 60], ['c', 300, 59], ['final', 50, 5]])
assert.equal(m.owe, 1450)
assert.deepEqual(m.ages, [650, 300, 500])
assert.equal(m.ages.reduce((s, x) => s + x, 0), m.due.reduce((s, x) => s + x.bal, 0))
assert.equal(m.got, 600); assert.equal(m.open, 700)
assert.deepEqual(moneyNumbers(raw, p, 'gov', '2026-12-23', now).due.map(x => x.id), ['b'])
// Top 5: adds each person's private payments; government and quotes that cannot be read are left out
assert.deepEqual(privateCollected([[{ created_by: 'm', segment: 'PRIVATE' }, 12000], [{ created_by: 'm', segment: 'PRIVATE' }, '7005'], [{ created_by: 'g', segment: 'GOVERNMENT' }, 1168200], [null, 50]]), { m: 19005 })
// target leaves out people whose login is off
assert.equal(moneyNumbers({ ...raw, profiles: [{ monthly_salary: 100, sales_multiplier: 5, who: { is_active: true } }, { monthly_salary: 900, sales_multiplier: 5, who: { is_active: false } }] }, p, 'all', '2026-12-23', now).target, 500)
// the target is measured against private money: a government payment stays in 'got' only
const g = moneyNumbers({ ...raw, pays: [...raw.pays, { quote_id: 'b', amount_received: 5000, payment_date: '2026-12-20' }] }, p, 'all', '2026-12-23', now)
assert.equal(g.got, 5600); assert.equal(g.gotPrivate, 600)
console.log('adminDashboard ok')
