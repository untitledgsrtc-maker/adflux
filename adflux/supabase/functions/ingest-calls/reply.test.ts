// Run: node --test supabase/functions/ingest-calls/reply.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { replyFor } from './reply.ts'

test('all_stored_is_ok', () => {
  const r = replyFor({ inserted: 3, patched: 1, duplicate: 2, skipped: 1, failed: 0 })
  assert.equal(r.status, 200)
  assert.equal(r.body.ok, true)
  assert.equal(r.body.inserted, 3)
})

// I5: if any call failed to store, the phone must NOT move its cursor forward
test('any_failed_call_is_not_ok', () => {
  const r = replyFor({ inserted: 3, patched: 0, duplicate: 0, skipped: 0, failed: 1 })
  assert.equal(r.body.ok, false)
  assert.equal(r.body.failed, 1)
  assert.equal(r.body.error, 'some_calls_failed')
  assert.equal(r.status, 500)
})
