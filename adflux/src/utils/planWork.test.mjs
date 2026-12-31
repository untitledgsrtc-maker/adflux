import assert from 'node:assert'
import { givenRows, planSteps } from './planWork.js'
const L = (...m) => m.map(n => ({ plan: n && { m: n } })), keys = s => s.map(x => x.k.slice(5)).join()
let s = planSteps(L('Auto sticker', 'Standee'), '2027-01-01', '2027-01-31', '2026-12-31')
assert.equal(keys(s), 'design,qty,vendor,follow,report')                      // two printed media = one set, not two
assert.deepEqual(s.slice(0, 3).map(x => x.due), ['2027-01-01', '2027-01-02', '2027-01-04'])   // 3 Jan is a Sunday
s = planSteps(L('LED screens', 'Google ads'), '2026-12-01', '2027-01-31', '2026-12-31')
assert.equal(keys(s), 'video,start,log,end,digital,monthly'); assert.equal(s[1].due, '2026-12-31')   // started already = due today
assert.equal(keys(planSteps(L(null), '2027-01-01', '2027-01-31', '2026-12-31')), 'design,qty,vendor,follow,report')   // old form line
assert.equal(keys(planSteps(L('Social media'), '2026-10-01', '2026-10-31', '2026-12-31')), 'digital')   // campaign over = nothing repeats
const T = (i, on = true) => ({ id: 't' + i, govt_kind: 'plan_follow_' + i, title: `Vendor work follow-up (${i} PM) - A - B (UA-1)`, assignee_id: 'x', is_active: on, end_date: '2027-01-31' })
const g = givenRows([{ title: 'Quantity approved - A', work_task_parts: [{ id: 'p', assignee_id: 'x', due_date: '2026-12-30', status: 'assigned' }] }], [T(1), T(2), T(3)], '2026-12-31')
assert.equal(g.length, 2); assert.equal(g[0].late, true); assert.equal(g[1].tpl.length, 3); assert.equal(g[1].t, 'Vendor work follow-up'); assert.equal(g[1].st, 'repeats')
assert.equal(g[0].plan, true)
assert.equal(givenRows([{ title: 'Raise tax invoice - A', work_task_parts: [{ id: 'p' }] }], [], '2026-12-31')[0].plan, false)   // the invoice alone = work not given
const sql = (await import('node:fs')).readFileSync(new URL('../../supabase_phase963_83_plan_work.sql', import.meta.url), 'utf8')
for (const m of (await import('node:fs')).readFileSync(new URL('./planWork.js', import.meta.url), 'utf8').match(/GIVEN = \[(.*)\]/)[1].matchAll(/'([^']+)'/g)) assert.ok(sql.includes(`'${m[1]}'`), m[1])   // same titles as the database
console.log('planWork ok')
