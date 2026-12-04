// Phase 771 - how to draw one counted travel stretch on the day track (research report
// "Road route line for sparse GPS"). Pure, so it is tested in plain node.
//   near    consecutive points < 300 m apart, or <= 45 s apart (a 15 s phone on a highway is
//           300 m+ per point) up to 1.5 km -> snapped to the road, solid line
//   bridge  a jump of 300 m .. 25 km within 45 min -> Google road route, dashed ("probable road"),
//           kept only if bridgeOk(); otherwise drawn as nodata
//   nodata  anything else -> grey dotted straight line ("no data")
// Display only: paid km stays the server's km_v2 rule.

const R = 6371000
export function distM(a, b) {
  const toR = (x) => (x * Math.PI) / 180
  const dLat = toR(b.lat - a.lat), dLng = toR(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

// pts: [{ lat, lng, t (ms) }] sorted by time
export function planTrackLine(pts, { nearM = 300, nearS = 45, nearMaxM = 1500, bridgeMaxM = 25000, bridgeMaxS = 2700 } = {}) {
  const pieces = []
  let run = pts.length ? [pts[0]] : []
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]
    const m = distM(a, b)
    const secs = (b.t - a.t) / 1000
    if (m < nearM || (secs <= nearS && m <= nearMaxM)) { run.push(b); continue }
    if (run.length >= 2) pieces.push({ kind: 'near', points: run })
    pieces.push({ kind: m <= bridgeMaxM && secs <= bridgeMaxS ? 'bridge' : 'nodata', a, b, m, secs })
    run = [b]
  }
  if (run.length >= 2) pieces.push({ kind: 'near', points: run })
  return pieces
}

// A routed road between two far points is believable only if it is not a long detour
// (<= 1.5x the straight distance, or straight + 1 km for short hops) and could be driven
// in the time that actually passed (+1 min slack). shortcut: thresholds untuned, tune on real days.
export function bridgeOk(straightM, routeM, routeS, secs) {
  return routeM > 0 && routeM <= Math.max(1.5 * straightM, straightM + 1000) && routeS <= secs + 60
}

// Phase 771: is this phone slowing location down while the person travels? A healthy phone sends a
// point every 15 s while travelling. Among consecutive accurate points (<= 50 m) where the person is
// travelling (motion vehicle/bicycle, or >= 8 km/h between them), count the pairs 60 s - 15 min apart.
// Throttled = >= 5 such gaps AND >= 10% of travelling pairs (real data 3-4 Dec 2026: Vivo 12%,
// one Realme 16%; healthy phones 1-4%, tunnels / weak signal cause a few on every phone).
// pts: [{ lat, lng, t (ms), acc, motion }] sorted by time
export function slowTravelGaps(pts) {
  let slow = 0, travel = 0
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]
    if (!(a.acc <= 50 && b.acc <= 50)) continue
    const secs = Math.max((b.t - a.t) / 1000, 1)
    if (!(['vehicle', 'bicycle'].includes(b.motion) || distM(a, b) / secs * 3.6 >= 8)) continue
    travel++
    if (secs >= 60 && secs <= 900) slow++
  }
  return { slow, travel, throttled: slow >= 5 && slow >= 0.1 * travel }
}

// Phase 772 (Zomato-style replay): give every vertex of a drawn road path a time, spread by distance
// between the piece's start time t0 and end time t1. path: [{ lat, lng }]
export function timePath(path, t0, t1) {
  const cum = [0]
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + distM(path[i - 1], path[i]))
  const total = cum[cum.length - 1] || 1
  return path.map((p, i) => ({ lat: p.lat, lng: p.lng, t: t0 + (t1 - t0) * (cum[i] / total) }))
}

// Where was the person at time t? timeline: [{ lat, lng, t }] sorted by t. Before the first point -> first,
// after the last -> last; between two points -> straight interpolation (the points sit on the road line).
export function positionAt(timeline, t) {
  if (!timeline.length) return null
  if (t <= timeline[0].t) return timeline[0]
  const last = timeline[timeline.length - 1]
  if (t >= last.t) return last
  let lo = 0, hi = timeline.length - 1
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (timeline[mid].t <= t) lo = mid; else hi = mid }
  const a = timeline[lo], b = timeline[hi]
  const f = b.t === a.t ? 1 : (t - a.t) / (b.t - a.t)
  return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f, t }
}

// Join pieces into one timeline in time order. Between pieces (a stop, or a gap with no location)
// the person waits at the last point and appears at the next one: no gliding across fields.
export function joinTimeline(pieces) {
  const out = []
  for (const piece of [...pieces].sort((x, y) => x[0].t - y[0].t)) {
    if (!piece.length) continue
    const prev = out[out.length - 1]
    if (prev && piece[0].t > prev.t) out.push({ lat: prev.lat, lng: prev.lng, t: piece[0].t - 1 })
    for (const p of piece) if (!out.length || p.t >= out[out.length - 1].t) out.push(p)
  }
  return out
}
