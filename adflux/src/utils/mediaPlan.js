// Media plan (design _design_reference/media_plan_click.html, final 28 Dec 2026): the media, their texts and the price rules.
// Rates, lowest prices, packages and extra charges come from the database (buildCat); texts, steps and reach live here.
// A plan line `l` is saved as it is in quote_cities.plan and carries its own copy of packages and charges,
// so a later price change never moves an old plan: amount(l) needs nothing but the line.
import { monthsForDays } from './quoteDuration.js'

export const LED = 'LED screens'
export const CITIES = ['Vadodara', 'Ahmedabad', 'Surat', 'Rajkot', 'Gandhinagar', 'Bhavnagar', 'Jamnagar', 'Junagadh', 'Mehsana', 'Palanpur', 'Bharuch', 'Anand', 'Nadiad']
const BIG = CITIES.slice(0, 4)
export const PROFILES = ['Facebook', 'Instagram', 'X (Twitter)', 'YouTube', 'WhatsApp', 'LinkedIn', 'Snapchat', 'Threads', 'Telegram']
export const LED_LOWEST = 600   // same floor as utils/quotePriceGate

const AUTO_STEPS = ['Advance 50% confirms the order', 'Design and printing: 2 days', 'Pasting: 3 days', 'Report: 8 days', 'Invoice after the report']
const STEPS = ['Advance 50% confirms the order', 'Client approves the artwork', 'Printing and fixing', 'Report with photos', 'Invoice after the report']
const TRI = 'Area photos and geo tag photos daily'
// t: month = rate x quantity x months, day = x days, once = one time, pkg = package a month, ads = fee on ad money.
// rc: people a day for one unit in a big city / town / small town. rte: one quantity for all cities. o0: size name when the price list has none.
export const MEDIA = [
  { n: LED, g: 'LED cities', im: ['led'], u: 'screen', t: 'month', led: true, s: 'Screen size as per city, 10 second ad, 100 times a day.', rep: 'Photos and playback report', b: ['Moving picture, bright day and night', 'Change the ad any time', 'Many cities in one plan'], p: ['Advance confirms the order', 'Send your 10 second video', 'Goes live after approval', 'Photos after it goes live'] },
  { n: 'Auto sticker', g: 'Transit', im: ['auto'], u: 'auto', t: 'month', q0: 100, s: 'Vinyl sticker 3 x 1.5 ft and 1.5 x 2 ft, self adhesive. Printing, fixing, labour and transport included.', rep: 'Auto numbers (some time), geo tag photos if needed', rc: [5000, 3000, 1000], b: ['Runs 50 to 150 km a day across the city', 'Seen by walkers, drivers and passengers', 'Low cost for a wide area'], p: AUTO_STEPS, w: '5 to 10% damage after fixing is normal.' },
  { n: 'Auto hood', g: 'Transit', im: ['autohood'], u: 'auto', t: 'month', q0: 100, o0: 'Full hood', s: 'Back 3 x 1.5 ft, two sides 1.5 x 2 ft, top 2 x 0.5 ft. High quality rexine. All inclusive.', rep: 'Auto numbers (some time), geo tag photos if needed', rc: [5000, 3000, 1000], b: ['Runs 50 to 150 km a day across the city', 'Seen from the back and both sides', 'Rexine lasts longer than a sticker'], p: AUTO_STEPS, w: '5 to 10% damage after fixing is normal.' },
  { n: 'Cab branding', g: 'Transit', im: [], u: 'cab', t: 'month', s: '3 x 2 ft (approx), 4 panels, vinyl. Printing is charged one time.', rep: 'Photos of every cab', rc: [5000, 1000, 50], b: ['On the road all day', 'Seen again by the same passenger', 'Good for local areas'] },
  { n: 'Backlit tricycle', g: 'Transit', im: ['bicycle_backlit'], u: 'tricycle', t: 'month', o0: '9 x 6 ft, backlit', s: '9 x 6 ft 2 panels and 2 x 6 ft 2 panels. Printing, fixing, labour, corporation tax included. Runs 3 pm to 9:30 pm.', rep: TRI, rc: [50000, 15000, 500], b: ['Lit at night, hard to miss', 'Goes where hoardings cannot', 'Route chosen with the client'] },
  { n: 'Non-lit tricycle', g: 'Transit', im: ['bicycle_nonlit'], u: 'tricycle', t: 'month', o0: '6 x 6 ft', s: '6 x 6 ft 2 panels, 1.5 x 6 ft 2 panels, 6 x 1.5 ft 2 panels. All inclusive. Runs 10 am to 6 pm.', rep: TRI, rc: [50000, 15000, 500], b: ['Moves through markets all day', 'Goes where hoardings cannot', 'Route chosen with the client'] },
  { n: 'Canter activity', g: 'Transit', im: ['canter_open', 'canter_closed'], u: 'van', t: 'day', van: true, rte: true, s: 'Tata Ace with branding, one side closed and one side open as a stage. 8 hours a day. Daily charge includes fuel up to 70 km and one extra person. The days include 2 for fixing and 1 for removing. Fabrication with prints and repainting is a one-time charge.', w: 'Permission, road tax, toll, corporation tax and fines are extra, at actual cost.', rep: 'Daily route photos', b: ['Van with sound and display', 'Stops at markets and villages', 'Good for launches'] },
  { n: 'Temporary hoarding', g: 'Outdoor', im: ['temp_hoarding'], u: 'hoarding', t: 'once', q0: 100, s: 'Iron pipe frame with centre support, normal flex, on 15 to 20 ft bamboo. All inclusive.', rep: 'Photos with size, Excel and PPT, GPS location if needed', rc: [70000, 15000, 1500], b: ['Quick to put up for an event or launch', 'Placed where the client wants', 'One-time cost, no monthly rent'], w: 'No responsibility after installation.' },
  { n: 'Pole kiosk', g: 'Outdoor', im: ['pole_kiosk'], u: 'kiosk', t: 'once', q0: 100, s: 'Normal flex on iron frame, hung on the pole. Fixing included.', rep: 'Photos with size', rc: [3000, 1000, 500], b: ['A full road in one brand', 'Eye level for drivers', 'Good for events'], w: 'No responsibility after installation.' },
  { n: 'No parking board', g: 'Boards and print', im: ['no_parking'], u: 'board', t: 'once', q0: 100, s: 'Sunpack / PVC or metal sheet with lamination. Fixing included.', rep: 'Photos of the boards', rcT: 'Town centres and markets', b: ['Useful, so people keep it', 'Seen at every gate', 'Very low cost each'], w: 'No responsibility after installation.' },
  { n: 'Standee', g: 'Boards and print', im: ['standee'], u: 'standee', t: 'once', s: '3 x 6 ft, with print and stand. Transport extra.', rep: 'Photos', b: ['Easy to move', 'Good for shops and events'] },
  { n: 'Social media', g: 'Digital', im: ['social_media'], u: 'month', t: 'pkg', s: 'Monthly calendar, posts, write-up and scheduling.', b: ['Same look on every page', 'Calendar shared before the month starts', 'Our team writes, designs and posts'] },
  { n: 'Google ads', g: 'Digital', im: [], u: 'month', t: 'ads', s: 'Google ads run by our team on the client budget.', rep: 'Monthly spending report', p: ['Client approves the budget and ads', 'Ads go live', 'Report at month end'] },
  { n: 'Influencer', g: 'Digital', im: [], u: 'post', t: 'once', rte: true, ol: 'Influencer name or type', s: 'Posts or reels by the influencer. Client approves the content first.', rep: 'Links of every post', p: ['Pick the influencer', 'Client approves the content', 'Influencer posts', 'Links shared with the client'] },
]
const BY = Object.fromEntries(MEDIA.map(m => [m.n, m]))
export const BUILT_IN = new Set(MEDIA.map(m => m.n))   // written in this file: can be hidden, not deleted
export const med = (n) => BY[n]
// Phase 975: the owner edits media in Set-up > Other media list. A media_types row's plan.spec
// overrides the built-in entry above (or adds a new media); plan.off hides it from new plans.
// Saved plans still find a hidden or renamed media by name. Call before reading MEDIA / med().
export const SPEC_KEYS = ['g', 'im', 'u', 't', 's', 'rep', 'rc', 'b', 'p', 'w', 'q0', 'o0', 'ex']   // ex = name of the one-time charge
export function applySpecs(types = []) {
  for (const t of types) {
    const sp = t.plan?.spec
    let m = BY[t.name]
    if (sp) {
      if (!m) { m = { n: t.name, g: 'Other', im: [], u: 'piece', t: 'once' }; MEDIA.push(m); BY[t.name] = m }
      for (const k of SPEC_KEYS) if (k in sp) m[k] = sp[k]
    }
    if (m) m.off = !!t.plan?.off
  }
}
export const picSrc = (k) => (String(k).includes('/') ? k : `/media/${k}.jpg`)   // built-in photo key or an uploaded photo link

const num = (n) => Math.round(Number(n) || 0).toLocaleString('en-IN')
export const inr = (n) => `₹${num(n)}`
export const plu = (n, u) => `${num(n)} ${u}${Number(n) === 1 ? '' : 's'}`
export const optText = (m, o) => (o || m.o0 || '').replace(/(\d)x(\d)/g, '$1 x $2')
const title = (s) => String(s || '').toLowerCase().replace(/(^|[\s(]+)[^\s(]/g, c => c.toUpperCase())
export const cityName = (s) => title(String(s || '').trim().replace(/\s+/g, ' '))

// ── Price list from the database: { id: {media: type id}, x: {media: extra charges}, opt: {media: {size: [rows]}}, led: {city: row} }
export function buildCat({ types = [], rates = [], cities = [] }) {
  const cat = { id: {}, x: {}, opt: {}, led: {} }, name = {}
  types.forEach(t => { if (BY[t.name]) { name[t.id] = t.name; cat.id[t.name] = t.id; cat.x[t.name] = t.plan || {}; cat.opt[t.name] = {} } })
  rates.forEach(r => {
    const o = cat.opt[name[r.media_type_id]]
    if (o) (o[r.option_label || ''] ||= []).push({ id: r.id, f: Number(r.qty_from) || 1, r: Number(r.rate), lo: r.min_rate == null ? Math.round(r.rate * 0.9) : Number(r.min_rate) })
  })
  Object.values(cat.opt).forEach(o => Object.values(o).forEach(a => a.sort((x, y) => x.f - y.f)))
  cities.forEach(c => {
    if (!(Number(c.offer_rate) > 0)) return
    const s = Number(c.screens) || 0, day = Number(c.impressions_day) || (Number(c.impressions_month) || 0) / 30
    cat.led[title(c.name)] = { r: Number(c.offer_rate), lo: LED_LOWEST, s, imp: s ? Math.round(day / s) : 0 }
  })
  return cat
}

// ── Cities of a line: cs = [{c, q}], q = their total (one shared quantity when the media is rte)
export const cits = (l) => l.cs || [{ c: l.city, q: l.q }]
export const qsum = (l) => l.cs.reduce((s, z) => s + (Number(z.q) || 0), 0)
export const multi = (m) => !m.led && ['month', 'once', 'day'].includes(m.t)
export const cityText = (l) => { const a = cits(l); return a.length < 2 ? a[0].c : a.map(z => med(l.m).rte ? z.c : `${z.c} ${num(z.q)}`).join(', ') }
const cls = (c) => BIG.includes(c) ? 0 : CITIES.includes(c) ? 1 : 2
export function reach(l) {
  const m = med(l.m)
  if (m.led) return (l.imp || 0) * l.q
  if (!m.rc) return 0
  return l.cs && !m.rte ? l.cs.reduce((s, z) => s + m.rc[cls(z.c)] * (Number(z.q) || 0), 0) : m.rc[cls(l.city)] * l.q
}
export function reachText(l) {
  const m = med(l.m), a = cits(l)
  if (m.rcT) return m.rcT
  if (m.led) return l.imp ? `${num(l.imp)} people a day for each screen (approx)` : ''
  if (!m.rc) return ''
  return `${a.length > 1 ? a.map(z => `${z.c} ${num(m.rc[cls(z.c)])}`).join(', ') : num(m.rc[cls(a[0].c)])} people a day for each ${m.u} (approx)`
}

// ── Packages. pk 0 / 1 = package, 2 = typed by hand, cu = package edited for this plan only
export const works = (w) => (w || '').split('\n').map(t => t.trim()).filter(Boolean)
export const included = (p) => p.l.filter(z => z[1]).map(z => z[0]).join('\n')
export function pkg(l) {
  if (Number(l.pk) !== 2 && !l.cu) return l.ps[l.pk]
  return { k: l.pk === 2 ? 'By hand' : (l.k || '').trim() || l.ps[l.pk].k, r: Number(l.r) || 0, fee: Number(l.fee) || 0, pf: PROFILES.length, l: works(l.work).map(t => [t, 1]) }
}
const changed = (l) => !!l.cu && (works(l.work).join('\n') !== included(l.ps[l.pk]) || (Number(l.fee) || 0) < l.ps[l.pk].fee)

// ── Money
export const oneTime = (l) => ((med(l.m).van ? l.x.fab : l.x?.each) || 0) * (Number(l.q) || 0)
export const daily = (l) => med(l.m).van ? ((Number(l.km) || 0) * l.x.fuel + (l.food ? l.x.food : 0)) * l.q * l.days : 0
export function feeOf(l) {
  const t = med(l.m).t
  return t === 'pkg' ? (Number(l.ads) || 0) * pkg(l).fee / 100 : t === 'ads' ? (Number(l.ads) || 0) * (Number(l.r) || 0) / 100 : 0
}
export function amount(l) {
  const t = med(l.m).t, r = Number(l.r) || 0, us = l.pay === 'us' ? Number(l.ads) || 0 : 0
  const a = t === 'pkg' ? (r + feeOf(l) + us) * l.mo
    : t === 'ads' ? (feeOf(l) + us) * l.mo
      : r * (Number(l.q) || 0) * (t === 'month' ? l.mo : t === 'day' ? Number(l.days) || 0 : 1) + oneTime(l) + daily(l)
  return Math.round(a)
}
// List price of the line today: {r, lo, id} or null when the list has none.
export function price(l, cat) {
  const m = med(l.m)
  if (m.t === 'ads') return null
  if (m.t === 'pkg') return Number(l.pk) === 2 ? null : { r: l.ps[l.pk].r, lo: Math.round(l.ps[l.pk].r * 0.9) }
  if (m.led) return cat.led[l.city] || null
  const a = cat.opt[l.m]?.[l.o || '']
  return a ? [...a].reverse().find(x => (Number(l.q) || 0) >= x.f) || a[0] : null
}
// '' = fine, else why the owner has to say yes.
export function lowText(l, cat) {
  const m = med(l.m), p = price(l, cat), r = Number(l.r) || 0
  if (m.t === 'ads') return r < l.x.fee ? `Below our ${l.x.fee}% fee` : ''
  if (!p) return 'No list price'
  if (r < p.lo) return `Below the lowest price ${inr(p.lo)}`
  return m.t === 'pkg' && changed(l) ? 'Work changed or fee lowered' : ''
}
export function totals(p) {
  const s = p.lines.reduce((a, l) => a + amount(l), 0), g = p.gst ? Math.round(s * 0.18) : 0
  return { s, g, t: s + g, re: p.lines.reduce((a, l) => a + reach(l), 0) }
}

// ── A new line with the design's starting values
export function newLine(n, cat, plan) {
  const m = med(n), place = cityName(plan.place), l = { m: n, city: 'Vadodara', o: '', q: m.q0 || 1, r: 0, mo: plan.mo }
  if (m.led) { const c = Object.keys(cat.led); l.city = c.find(z => z === place) || c.find(z => place && z.startsWith(place)) || c.find(z => z === 'Vadodara') || c[0]; l.q = cat.led[l.city].s || 1; l.imp = cat.led[l.city].imp }
  else if (CITIES.includes(place)) l.city = place
  if (cat.opt[n]) l.o = Object.keys(cat.opt[n])[0] || ''
  if (cat.x[n] && !m.led) { const { packages, spec: _s, off: _o, ...x } = structuredClone(cat.x[n]); l.x = x; if (packages) Object.assign(l, { ps: packages, pk: 0, pf: PROFILES.slice(0, packages[0].pf), ads: '', pay: 'client' }) }
  if (m.t === 'ads') Object.assign(l, { r: l.x.fee, ads: '', pay: 'client' })
  if (m.van) Object.assign(l, { days: 30, km: 0, food: true })
  else if (m.t === 'day') l.days = 1   // Phase 975: per-day media added in Set-up (e.g. Auto miking)
  if (multi(m)) l.cs = [{ c: l.city, q: l.q }]
  return reprice(l, cat)
}
export const reprice = (l, cat) => { const p = price(l, cat); return p ? { ...l, r: p.r } : l }

// '' = ready, else what is missing.
export function problem(l) {
  const m = med(l.m), whole = (v) => Number.isInteger(Number(v)) && Number(v) > 0
  if (m.t === 'pkg') {
    if ((l.pk === 2 || l.cu) && !pkg(l).l.length) return 'Type what we will do'
    if (l.pk !== 2 && !l.cu && l.pf.length !== pkg(l).pf) return `Pick ${pkg(l).pf} profiles`
  }
  const z = l.cs && !m.rte && l.cs.find(c => !whole(c.q))
  if (z) return `Type how many in ${z.c}`
  if (!whole(l.q)) return 'Type the quantity'
  if (m.t === 'ads' && !(Number(l.ads) > 0)) return 'Type the ad money'
  if ([l.ads, l.km, l.fee].some(v => Number(v) < 0)) return 'A number cannot be below zero'
  if (!(Number(l.r) > 0)) return m.t === 'ads' ? 'Type the fee' : 'Type the rate'
  if (m.t === 'day' && !(whole(l.days) && l.days <= 365)) return 'Type the days, 1 to 365'
  if (m.van && Number(l.days) < 4) return 'Type 4 days or more, 3 go in fixing and removing'
  return ''
}

// ── Words shown on the plan and the PDF
const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const monthAt = (st, i) => { const [y, m] = st.split('-').map(Number), k = m - 1 + i; return { m: MN[k % 12], y: y + Math.floor(k / 12) } }   // st = 'YYYY-MM'
export function span(st, n, year) {
  const a = monthAt(st, 0), b = monthAt(st, Number(n) - 1), y = (z) => year ? ` ${z.y}` : ''
  return Number(n) < 2 ? a.m + y(a) : `${a.m}${a.y === b.y ? '' : y(a)} - ${b.m}${y(b)}`
}
export const vanText = (l) => med(l.m).van && l.days > 3 ? `${l.days} days include 3 days for fixing and removing. The van runs ${plu(l.days - 3, 'day')}.` : ''
export const period = (l, st) => { const t = med(l.m).t; return t === 'day' ? plu(l.days, 'day') : t === 'once' ? 'One time' : span(st, l.mo) }
export const rateText = (l) => { const t = med(l.m).t; return t === 'ads' ? `${l.r}% fee` : inr(l.r) + { month: ' / month', day: ' / day', pkg: ' / month', once: ' each' }[t] }
export const qtyText = (l) => { const m = med(l.m); return m.t === 'ads' ? `${inr(l.ads)} ads` : m.t === 'pkg' ? pkg(l).k : plu(l.q, m.u) }
export function subText(l) {
  const m = med(l.m)
  if (m.t === 'pkg') { const w = pkg(l).l; return [(l.pk === 2 || l.cu ? w[0] : w[1] || w[0])?.[0], ...l.pf].filter(Boolean).join(', ') }
  if (m.t === 'ads') return `Ad money a month, ${l.pay === 'us' ? 'in this plan' : 'paid by client'}`
  return [optText(m, l.o), cityText(l)].filter(Boolean).join(' · ')
}
export function extraText(l) {
  const m = med(l.m)
  if (m.t === 'pkg') return Number(l.ads) ? `Ad money ${inr(l.ads)} a month${l.pay === 'client' ? ', paid by client to Meta' : ', included'}. Agency fee ${pkg(l).fee}%.` : ''
  if (m.van) return `Fabrication with prints ${inr(oneTime(l))}, one time.${daily(l) ? ` ${[Number(l.km) && 'Extra fuel', l.food && 'Food and stay'].filter(Boolean).join(', ')} ${inr(daily(l))}.` : ''} ${vanText(l)} Permission and taxes extra.`
  return oneTime(l) ? `Includes one-time ${m.ex || 'printing'} ${inr(oneTime(l))}.` : ''
}
export const steps = (l) => { const m = med(l.m); return m.t === 'pkg' ? ['Calendar shared before the month', 'Client approves the posts', 'We post on time', ...(pkg(l).l.some(z => z[1] && /report/i.test(z[0])) ? ['Spending report at month end'] : [])] : m.p || STEPS }

// ── Saving. quote_cities row of one line; the plan's start month and city travel with every line (quotes has no place for them).
export function toRow(l, plan, cat, i = 0) {
  const m = med(l.m), a = amount(l), p = price(l, cat), digital = m.t === 'pkg' || m.t === 'ads'
  const unit = digital ? a / l.mo : Number(l.r), days = m.t === 'day' ? Number(l.days) : null
  return {
    ref_kind: 'FREE_TEXT', city_id: null, city_name: l.m, screens: 0, grade: null,
    description: [m.t === 'pkg' ? pkg(l).k : '', subText(l), m.t === 'day' || m.t === 'once' ? period(l) : plu(l.mo, 'month'), extraText(l)].filter(Boolean).join(' · '),
    qty: Number(l.q), unit_rate: unit, offered_rate: unit, listed_rate: digital ? unit : p?.r ?? unit, amount: a, campaign_total: a,
    duration_months: days ? monthsForDays(days) : m.t === 'once' ? 1 : Number(l.mo), duration_days: days,
    media_type_id: cat.id[l.m] || null, media_rate_id: p?.id || null, price_type: { day: 'per_day', once: 'one_time' }[m.t] || 'campaign',
    plan: { ...l, h: { i, st: plan.st, place: plan.place || '' } },
  }
}
// The plan back from a saved quote and its lines (rows can come in any order: h.i is the place in the plan).
export function planOf(quote, rows) {
  const a = [...rows].sort((x, y) => (x.plan.h.i || 0) - (y.plan.h.i || 0)), { st, place } = a[0].plan.h
  return {
    cl: quote.client_company || quote.client_name || '', person: quote.client_company ? quote.client_name || '' : '', ph: quote.client_phone || '',
    place, st, mo: Number(quote.duration_months) || 1, gst: Number(quote.gst_rate) > 0, lead_id: quote.lead_id || null,
    lines: a.map(({ plan: { h, ...l } }) => l),
  }
}
export const isPlan = (rows) => !!rows?.length && rows.every(r => r.plan?.h)

// "From ..." on the media card
export function fromText(n, cat) {
  const m = med(n)
  if (m.led) return 'Price by city'
  if (m.t === 'ads') return 'Fee on ad money'
  if (m.t === 'pkg') return cat.x[n].packages.map(q => inr(q.r)).join(' or ') + ' a month'
  const a = Object.values(cat.opt[n] || {}).flat().map(x => x.r)
  return a.length ? `From ${inr(Math.min(...a))}${{ month: ' a month', day: ' a day', once: ' each' }[m.t]}` : 'Price on request'
}

// PDF: which blocks go on which page. b = [{h, fresh: start a page, head: table header, row: needs the header above it}]
export function packPages(b, cap) {
  const pages = [[]], head = b.findIndex(x => x.head)
  let used = 0
  b.forEach((x, i) => {
    if (pages.at(-1).length && (x.fresh || used + x.h > cap)) {
      pages.push(x.row ? [head] : []); used = x.row ? b[head].h : 0
    }
    pages.at(-1).push(i); used += x.h
  })
  return pages
}
