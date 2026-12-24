import assert from 'node:assert/strict'
import { inAdminFrame, adminSection, adminNewHome } from './adminTrial.js'
assert.equal(inAdminFrame('/leads/1'), true)
assert.equal(inAdminFrame('/dashboard'), false)
assert.equal(inAdminFrame('/leads/1'), false) // still in the old admin
assert.equal(inAdminFrame('/a/sales/leads'), true)
assert.equal(inAdminFrame('/quotes/1'), true)
assert.equal(inAdminFrame('/h/hiring'), false)
assert.equal(inAdminFrame('/quotes/1'), true)
for (const [p, to] of [['/quotes/new', '/a/sales'], ['/proposal/1', '/a/sales'], ['/people/1', '/a/people'], ['/admin/gps/1/2026-12-24', '/a/team'], ['/admin/lead-cost', '/a/money'], ['/ops-assign', '/a/operations'], ['/settings', '/a/more']]) assert.equal(adminSection(p).to, to, p)
for (const [p, q, to] of [
  ['/leads', '?stage=Lost', '/a/sales/leads?stage=Lost'], ['/my-work', '?tab=asked', '/a/team/mine?tab=asked'], ['/admin/calls/u1', '', '/a/team/calls/u1'], ['/hr/monday', '', '/a/team/monday'],
  ['/people', '', '/a/people/team'], ['/people', '?tab=salary&month=2026-11', '/a/people/pay?month=2026-11'], ['/people', '?tab=approvals&sub=travel&user=u1', '/a/people/approvals?sub=ta&user=u1'],
  ['/people', '?tab=incentives', '/a/people/settings?sub=incentives'], ['/admin/ta-payouts', '?user=u1', '/a/people/approvals?user=u1&sub=ta'], ['/finance', '?tab=tasks', '/a/money/reminders'], ['/finance', '', '/a/money/profit'],
  ['/ops-command', '', '/a/operations/today'], ['/ops-command', '?old=1', null], ['/ops-log', '?depot=d1', '/a/operations/log?depot=d1'],
  ['/hr/offers', '', null], ['/leads/1', '', null], ['/people/u1', '', null], ['/dashboard', '', null], ['/lead-dashboard', '', null], ['/constructor', '', null],
]) assert.equal(adminNewHome(p, q), to, p + q)
for (const p of ['/leads', '/coach', '/calls', '/hr/monday', '/hr', '/admin/leaves', '/finance', '/campaigns/qr', '/ops-down', '/cities', '/pending-approvals']) assert.ok(adminNewHome(p).startsWith(adminSection(p).to), p)
assert.equal(adminSection('/work-profile').to, '/a/team')
console.log('adminTrial ok')
