// run: node src/utils/adminSales.test.mjs
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const src = readFileSync(new URL('./adminSales.js', import.meta.url), 'utf8')
const lateByPerson = new Function(src.slice(src.indexOf('export function lateByPerson')).replace('export function', 'return function'))()
const f = (assigned_to, follow_up_date) => ({ assigned_to, follow_up_date })
assert.deepEqual(lateByPerson([f('a', '2026-12-23'), f('b', '2026-12-22'), f('b', '2026-12-24'), f('a', '2026-12-25')], '2026-12-23'),
  [{ id: 'b', late: 1, today: 0, next: 1 }, { id: 'a', late: 0, today: 1, next: 1 }])
console.log('adminSales ok')
