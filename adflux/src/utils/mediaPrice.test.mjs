// Run: node --test src/utils/mediaPrice.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickRate, lineAmount, optionsOf, citiesOf } from './mediaPrice.js'

const hood = [
  { id: 'a', option_label: '', qty_from: 1, qty_to: 100, rate: 850 },
  { id: 'b', option_label: '', qty_from: 100, qty_to: 500, rate: 750 },
  { id: 'c', option_label: '', qty_from: 500, qty_to: 1000, rate: 650 },
  { id: 'd', option_label: '', qty_from: 1000, qty_to: null, rate: 600 },
]
test('slab_by_quantity_to_not_included', () => {
  assert.equal(pickRate(hood, { qty: 99 }).id, 'a')
  assert.equal(pickRate(hood, { qty: 100 }).id, 'b')
  assert.equal(pickRate(hood, { qty: 499 }).id, 'b')
  assert.equal(pickRate(hood, { qty: 5000 }).id, 'd')
})
test('below_smallest_uses_smallest', () => {
  const r = [{ id: 'x', option_label: '10x10', qty_from: 10, qty_to: 30, rate: 4500 }, { id: 'y', option_label: '10x10', qty_from: 30, qty_to: null, rate: 4200 }]
  assert.equal(pickRate(r, { option: '10x10', qty: 2 }).id, 'x')
})
test('option_and_city_must_match', () => {
  const radio = [{ id: 'v', option_label: 'Red FM', city: 'Vadodara', qty_from: 1, qty_to: null, rate: 16 },
    { id: 's', option_label: 'Red FM', city: 'Surat', qty_from: 1, qty_to: null, rate: 16 },
    { id: 'm', option_label: 'Mirchi', city: 'Surat', qty_from: 1, qty_to: null, rate: 18 }]
  assert.equal(pickRate(radio, { option: 'Red FM', city: 'surat', qty: 1000 }).id, 's')
  assert.equal(pickRate(radio, { option: 'Mirchi', city: 'Vadodara', qty: 1000 }), null)
  assert.deepEqual(optionsOf(radio), ['Red FM', 'Mirchi'])
  assert.deepEqual(citiesOf(radio, 'Red FM'), ['Vadodara', 'Surat'])
})
test('amount_counts_months_or_days_once', () => {
  assert.equal(lineAmount({ qty: 100, rate: 750, priceType: 'campaign', months: 3 }), 225000)
  assert.equal(lineAmount({ qty: 12, rate: 9000, priceType: 'one_time', months: 3 }), 108000)
  assert.equal(lineAmount({ qty: 5, rate: 1800, priceType: 'per_day', days: 4 }), 36000)
  assert.equal(lineAmount({ qty: 1000, rate: 16, priceType: 'per_second' }), 16000)
})
