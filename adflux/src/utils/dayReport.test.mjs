import assert from 'node:assert/strict'
import { scoreTarget, scorePct, followUpClients, sentQuotes, clientsMet } from './dayReport.js'

assert.equal(scoreTarget('telecaller', { min_calls: 0 }), 50)
assert.equal(scoreTarget('telecaller', { min_calls: 80 }), 80)
assert.equal(scoreTarget('sales', { min_meetings: 0 }, { meetings: 4 }), 4)
assert.equal(scoreTarget('sales', { min_meetings: 6 }, { meetings: 4 }), 6)
assert.equal(scoreTarget('sales', null, null), 5)
assert.equal(scorePct(49, 50), 98)
assert.equal(scorePct(69, 50), 100)
assert.equal(scorePct(0, 5), 0)
assert.equal(scorePct(0, 0), 100)

// client a: 3 rows closed by one call, plus one row still open = 1 client; b closed without a call; c still due; one row without a lead
const r = followUpClients(
  [{ lead_id: 'a' }, { lead_id: 'a' }, { lead_id: 'a' }, { lead_id: 'b' }, { lead_id: null }],
  [{ id: 1, lead_id: 'a' }, { id: 2, lead_id: 'c' }, { id: 3, lead_id: 'c' }, { id: 4, lead_id: null }],
  new Set(['a', 'c']))
assert.deepEqual(r, { done: 1, total: 3 })
assert.equal(sentQuotes([{ status: 'draft' }, { status: 'sent' }, { status: 'won' }]).length, 2)
assert.equal(sentQuotes(null).length, 0)
console.log('dayReport ok')

const met = (o) => ({ activity_type: 'meeting', ...o })
assert.deepEqual(clientsMet([
  met({ id: 1, lead_id: 'a', lead: { company: 'Raichura Solar | Waaree' }, outcome: 'positive' }),
  met({ id: 2, lead_id: 'a', lead: { company: 'Raichura Solar | Waaree' } }),   // second row, no answer: keeps the first
  met({ id: 3, lead_id: 'b', notes: 'Meeting scheduled · 28 Dec' }),
  met({ id: 4, lead_id: 'c', notes: "I'm here · auto-check-in" }),
  met({ id: 5, lead_id: 'd', notes: 'Over monthly limit' }),
  { id: 6, lead_id: 'e', activity_type: 'call' },
  met({ id: 7, activity_type: 'site_visit', outcome: 'neutral' }),
]), [{ name: 'Raichura Solar', outcome: 'positive' }, { name: 'Walk-in', outcome: 'neutral' }])
