import assert from 'node:assert/strict'
import { inAdminFrame, adminSection, ADMIN_NEW_HOME } from './adminTrial.js'
assert.equal(inAdminFrame('/leads/1'), true)
assert.equal(inAdminFrame('/dashboard'), false)
assert.equal(inAdminFrame('/leads/1'), false) // still in the old admin
assert.equal(inAdminFrame('/a/sales/leads'), true)
assert.equal(inAdminFrame('/quotes/1'), true)
assert.equal(inAdminFrame('/h/hiring'), false)
assert.equal(inAdminFrame('/quotes/1'), true)
for (const [p, to] of [['/quotes/new', '/a/sales'], ['/proposal/1', '/a/sales'], ['/people/1', '/a/people'], ['/admin/gps/1/2026-12-24', '/a/team'], ['/admin/lead-cost', '/a/money'], ['/ops-assign', '/a/operations'], ['/settings', '/a/more']]) assert.equal(adminSection(p).to, to, p)
for (const [p, to] of Object.entries(ADMIN_NEW_HOME)) assert.ok(to.startsWith(adminSection(p).to))
console.log('adminTrial ok')
