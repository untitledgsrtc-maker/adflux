// Phase 771 - how to draw one counted travel stretch on the day track (research report
// "Road route line for sparse GPS"). Pure, so it is tested in plain node.
//   near    consecutive points < 300 m apart -> snapped to the road, solid line
//   bridge  a jump of 300 m .. 5 km within 30 min -> Google road route, dashed ("probable road"),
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
export function planTrackLine(pts, { nearM = 300, bridgeMaxM = 5000, bridgeMaxS = 1800 } = {}) {
  const pieces = []
  let run = pts.length ? [pts[0]] : []
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]
    const m = distM(a, b)
    if (m < nearM) { run.push(b); continue }
    if (run.length >= 2) pieces.push({ kind: 'near', points: run })
    const secs = (b.t - a.t) / 1000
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
