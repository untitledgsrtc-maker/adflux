// Other Media price rules (Phase 930), shared by the quote form and its PDF.
// A media's price rows (media_rates) are picked by option + city + quantity.
// Quantity ranges: from is included, to is not (100 to 500 = 100..499); to null = and above.
// Below the smallest range the smallest range's row is used; above all, the biggest.

export const UNIT_TEXT = { campaign: 'a month', one_time: 'each', per_day: 'a day', per_second: 'a second', per_sqft: 'a sq ft', package: '' }

// rows: active media_rates of one media. Returns the matching row or null.
export function pickRate(rows, { option = '', city = '', qty = 0 } = {}) {
  const c = (city || '').trim().toLowerCase()
  const pool = (rows || []).filter(r => (r.option_label || '') === (option || '')
    && (!r.city || r.city.toLowerCase() === c))
    .sort((a, b) => a.qty_from - b.qty_from)
  if (!pool.length) return null
  const q = Number(qty) || 0
  const hit = pool.find(r => q >= r.qty_from && (r.qty_to === null || r.qty_to === undefined || q < r.qty_to))
  if (hit) return hit
  return q < pool[0].qty_from ? pool[0] : pool[pool.length - 1]
}

// How many times the rate counts: months for a campaign, days for per-day, else 1.
export function periods(priceType, { months = 1, days = 1 } = {}) {
  if (priceType === 'campaign') return Math.max(1, Number(months) || 1)
  if (priceType === 'per_day') return Math.max(1, Number(days) || 1)
  return 1
}

export function lineAmount({ qty, rate, priceType, months, days }) {
  return Math.round((Number(qty) || 0) * (Number(rate) || 0) * periods(priceType, { months, days }))
}

// Options and cities a rep can pick for one media (in price-list order).
export function optionsOf(rows) {
  return [...new Set((rows || []).map(r => r.option_label || ''))]
}
export function citiesOf(rows, option = '') {
  return [...new Set((rows || []).filter(r => (r.option_label || '') === option && r.city).map(r => r.city))]
}
