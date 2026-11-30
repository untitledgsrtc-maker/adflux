// Run: node --test supabase/functions/ingest-gps/batch.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mapBatch, dropAfterCheckout, istDay } from './batch.ts'

const NOW = Date.parse('2026-12-01T06:00:00Z')
const ID = '7b1c0c2e-5a0f-4d0e-9a53-0d2b6d0d1a11'
const good = { id: ID, t: '2026-12-01T05:59:00Z', lat: 22.3, lng: 73.16, acc: 7.6, speed: 8.2, bearing: 90,
  provider: 'gps', motion: 'vehicle', mock: false, batt: 81 }

test('maps_fields', () => {
  const { rows, rejected } = mapBatch([good], NOW, 3)
  assert.equal(rejected, 0)
  assert.deepEqual(rows[0], {
    client_id: ID, captured_at: '2026-12-01T05:59:00.000Z', lat: 22.3, lng: 73.16, accuracy_m: 8,
    speed_mps: 8.2, bearing_deg: 90, provider: 'gps', motion: 'vehicle', is_mock: false,
    battery_pct: 81, collector_ver: 3, source: 'native_v2',
  })
})

test('rejects_bad', () => {
  const bad = [
    { ...good, lat: 91 }, { ...good, lng: 181 }, { ...good, lat: 'x' },
    { ...good, id: undefined }, { ...good, t: 'not a date' }, null, 'junk', { ...good, id: 'not-a-uuid' },
  ]
  const { rows, rejected } = mapBatch(bad, NOW, 3)
  assert.equal(rows.length, 0)
  assert.equal(rejected, 8)
})

test('rejects_future', () => {
  const at = (min: number) => ({ ...good, t: new Date(NOW + min * 60000).toISOString() })
  assert.equal(mapBatch([at(11)], NOW, 3).rows.length, 0)
  assert.equal(mapBatch([at(9)], NOW, 3).rows.length, 1)
})

test('rejects_stale', () => {
  const old = { ...good, t: new Date(NOW - 15 * 86400000).toISOString() }
  const ok = { ...good, t: new Date(NOW - 13 * 86400000).toISOString() }
  assert.equal(mapBatch([old], NOW, 3).rows.length, 0)
  assert.equal(mapBatch([ok], NOW, 3).rows.length, 1)
})

test('unknown_enum_becomes_null', () => {
  const { rows } = mapBatch([{ ...good, provider: 'wifi', motion: 'running' }], NOW, 3)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].provider, null)
  assert.equal(rows[0].motion, null)
})

test('optional_fields_missing', () => {
  const { rows } = mapBatch([{ id: ID, t: good.t, lat: 22.3, lng: 73.16 }], NOW, 3)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].accuracy_m, null)
  assert.equal(rows[0].speed_mps, null)
  assert.equal(rows[0].is_mock, null)
})

test('caps_500', () => {
  const many = Array.from({ length: 501 }, () => good)
  assert.throws(() => mapBatch(many, NOW, 3), /too_many_points/)
  assert.throws(() => mapBatch('nope', NOW, 3), /points_not_array/)
})

test('ist_day', () => {
  assert.equal(istDay('2026-12-01T18:29:59Z'), '2026-12-01')
  assert.equal(istDay('2026-12-01T18:30:00Z'), '2026-12-02')
})

test('drops_points_after_that_days_checkout', () => {
  const rows = mapBatch([
    { ...good, id: ID, t: '2026-12-01T05:00:00Z' },
    { ...good, id: ID.replace('11', '12'), t: '2026-12-01T05:50:00Z' },
    { ...good, id: ID.replace('11', '13'), t: '2026-11-30T05:50:00Z' },
  ], NOW, 3).rows
  const kept = dropAfterCheckout(rows, { '2026-12-01': '2026-12-01T05:30:00Z' })
  assert.deepEqual(kept.map((r) => r.captured_at), ['2026-12-01T05:00:00.000Z', '2026-11-30T05:50:00.000Z'])
})
