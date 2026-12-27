import assert from 'node:assert/strict'
import { MEDIA, amount, buildCat, cityName, extraText, lowText, newLine, optText, pkg, price, problem, reach, reprice, span, toRow, totals, planOf, isPlan, fromText, packPages } from './mediaPlan.js'

const PK = [{ k: 'Basic', r: 14999, fee: 20, pf: 2, l: [['Monthly calendar', 1], ['12 posts', 1], ['Monthly spending report', 0]] }, { k: 'Growth', r: 19999, fee: 15, pf: 3, l: [['Monthly calendar', 1], ['9 posts + 3 videos', 1]] }]
const X = { 'Canter activity': { fab: 20000, fuel: 9, food: 300 }, 'Cab branding': { each: 1100 }, 'Google ads': { fee: 15 }, 'Social media': { packages: PK } }
const types = MEDIA.filter(m => !m.led).map(m => ({ id: m.n, name: m.n, plan: X[m.n] || {} }))
const R = (m, o, rows) => rows.map(([f, rate, lo]) => ({ id: `${m}${o}${f}`, media_type_id: m, option_label: o, qty_from: f, rate, min_rate: lo ?? null }))
const rates = [...R('Auto sticker', 'Back sticker', [[1, 175, 158], [100, 160, 140], [500, 140, 120], [1000, 120, 90]]), ...R('Auto hood', '', [[1, 850], [100, 750], [500, 650]]),
  ...R('Cab branding', '4 panels', [[1, 15000]]), ...R('Canter activity', 'Tata Ace', [[1, 4500]]), ...R('Temporary hoarding', '20x10 ft', [[1, 9000], [30, 8400]])]
const cat = buildCat({ types, rates, cities: [{ name: 'VADODARA', screens: 15, offer_rate: 2000, impressions_day: 0, impressions_month: 0 }, { name: 'ANAND', screens: 20, offer_rate: 850, impressions_day: 7400 }, { name: 'SURAT (CITY)', screens: 20, offer_rate: 1000 }] })
const plan = { place: 'anand', mo: 3, st: '2026-12', gst: true }
const mk = (n, x) => ({ ...newLine(n, cat, plan), ...x })

// starting values
assert.equal(mk('LED screens').city, 'Anand'); assert.equal(mk('LED screens').q, 20); assert.equal(mk('LED screens').r, 850)
assert.equal(newLine('LED screens', cat, { place: 'Surat', mo: 1 }).city, 'Surat (City)')
assert.equal(mk('Auto hood').q, 100); assert.equal(mk('Auto hood').r, 750); assert.equal(optText({ o0: 'Full hood' }, ''), 'Full hood'); assert.equal(optText({}, '20x10 ft'), '20 x 10 ft')
MEDIA.forEach(m => { const l = newLine(m.n, cat, plan); assert.ok(l.m && Number.isFinite(amount(l)), m.n) })

// owner's prices: quantity steps, canter 30 days = 1,64,000, cab printing one time
assert.deepEqual([1, 99, 100, 499, 500, 1000].map(q => price(mk('Auto sticker', { q }), cat).r), [175, 175, 160, 160, 140, 120])
assert.equal(amount(mk('Canter activity')), 164000)
assert.equal(amount(mk('Canter activity', { km: 10, food: false })), 4500 * 30 + 20000 + 90 * 30)
assert.equal(amount(mk('Cab branding', { q: 2 })), 2 * 15000 * 3 + 2200)
assert.equal(amount(mk('Temporary hoarding', { q: 12, r: 9000 })), 108000)
// bulk rate uses the total of all cities
assert.equal(reprice(mk('Auto hood', { cs: [{ c: 'Vadodara', q: 300 }, { c: 'Anand', q: 200 }], q: 500 }), cat).r, 650)

// social media and Google ads
const so = mk('Social media', { pk: 1, r: 19999, pf: ['a', 'b', 'c'], ads: 20000 })
assert.equal(amount(so), (19999 + 3000) * 3); assert.equal(amount({ ...so, pay: 'us' }), (19999 + 3000 + 20000) * 3)
assert.equal(lowText(so, cat), ''); assert.equal(lowText({ ...so, r: 17999 }, cat), ''); assert.match(lowText({ ...so, r: 17998 }, cat), /lowest/)
const ed = { ...so, cu: true, k: '', work: 'Monthly calendar\n9 posts + 3 videos', fee: 15 }
assert.equal(lowText(ed, cat), ''); assert.equal(pkg(ed).k, 'Growth'); assert.match(lowText({ ...ed, work: 'x' }, cat), /changed/); assert.match(lowText({ ...ed, fee: 14 }, cat), /fee/)
assert.equal(lowText({ ...so, pk: 2, work: 'x', fee: 15 }, cat), 'No list price')
const ga = mk('Google ads', { ads: 100000 }); assert.equal(amount(ga), 45000); assert.equal(lowText(ga, cat), ''); assert.match(lowText({ ...ga, r: 14 }, cat), /15%/)
// lowest prices
assert.equal(lowText(mk('Auto sticker', { r: 140 }), cat), ''); assert.match(lowText(mk('Auto sticker', { r: 139 }), cat), /140/)
assert.match(lowText(mk('LED screens', { r: 599 }), cat), /600/); assert.equal(lowText(mk('Influencer', { r: 5000 }), cat), 'No list price')

// an old plan does not move when prices change
const old = mk('Canter activity'), dear = structuredClone(cat); dear.x['Canter activity'].fab = 99999; dear.opt['Canter activity']['Tata Ace'][0].r = 9999
assert.equal(amount(old), 164000)

// what is missing
assert.equal(problem(mk('Auto hood')), ''); assert.equal(problem(mk('Auto hood', { cs: [{ c: 'Surat', q: '' }] })), 'Type how many in Surat')
assert.equal(problem(mk('Google ads')), 'Type the ad money'); assert.equal(problem(mk('Influencer')), 'Type the rate'); assert.match(problem(mk('Canter activity', { days: 3 })), /4 days/)
assert.equal(problem({ ...so, pf: ['a'] }), 'Pick 3 profiles'); assert.equal(problem({ ...so, pk: 2, work: ' ' }), 'Type what we will do'); assert.equal(problem(mk('Auto hood', { cs: null, q: 1.5 })), 'Type the quantity')

// reach, totals, dates
assert.equal(reach(mk('Auto hood', { cs: [{ c: 'Vadodara', q: 10 }, { c: 'Anand', q: 10 }, { c: 'Halol', q: 10 }] })), 90000); assert.equal(reach(mk('LED screens')), 7400)
assert.deepEqual(totals({ gst: true, lines: [old] }), { s: 164000, g: 29520, t: 193520, re: 0 }); assert.equal(totals({ gst: false, lines: [old] }).t, 164000)
assert.equal(span('2026-12', 3, true), 'Dec 2026 - Feb 2027'); assert.equal(span('2027-01', 3, true), 'Jan - Mar 2027'); assert.equal(span('2027-01', 1), 'Jan'); assert.equal(cityName('  new  ranip '), 'New Ranip')

// saved rows: quantity x rate explains the amount for digital, and the line comes back as it was
const row = toRow(ga, plan, cat); assert.equal(row.unit_rate * row.duration_months, row.amount); assert.equal(row.price_type, 'campaign')
const vr = toRow(old, plan, cat); assert.equal(vr.duration_days, 30); assert.equal(vr.media_rate_id, 'Canter activityTata Ace1'); assert.match(extraText(old), /20,000/)
const { h, ...back } = vr.plan; assert.deepEqual(back, old); assert.deepEqual(h, { i: 0, st: '2026-12', place: 'anand' })
const saved = { client_company: 'Om Sai', client_name: 'Raj', client_phone: '9', duration_months: 3, gst_rate: 0.18 }
const rb = planOf(saved, [toRow(ga, plan, cat, 1), toRow(old, plan, cat, 0)]); assert.deepEqual(rb.lines, [old, ga]); assert.equal(rb.cl, 'Om Sai'); assert.equal(rb.gst, true); assert.equal(rb.st, '2026-12')
assert.equal(isPlan([]), false); assert.equal(isPlan([{ plan: null }]), false)
assert.equal(fromText('Auto hood', cat), 'From ₹650 a month'); assert.equal(fromText('Influencer', cat), 'Price on request')
// PDF pages: header again on the next page, details start fresh
assert.deepEqual(packPages([{ h: 20 }, { h: 10, head: true }, { h: 50, row: true }, { h: 50, row: true }, { h: 30 }, { h: 20, fresh: true }], 100), [[0, 1, 2], [1, 3, 4], [5]])
console.log('mediaPlan ok')
