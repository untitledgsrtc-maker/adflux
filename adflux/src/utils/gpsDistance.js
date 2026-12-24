// src/utils/gpsDistance.js
//
// Phase 34Z.6 — shared GPS distance utility.
//
// Pulled out of GpsTrackV2 so /work can show the rep their own
// distance traveled today without duplicating the filtering logic
// (which has been tuned over Phase 34I / 34U). One source of truth
// for "how many km did this person drive today".
//
// Owner's mental model (14 May 2026):
//   "from a to b distance plus b to c distance plus c to d distance
//    plus d to e... like that. So all the total kilometer will be
//    counted."
//
// That's exactly what `summariseTrack` does — straight-line haversine
// between each consecutive ping, summed, with a few sanity filters so
// stationary GPS drift doesn't inflate the number.

// Straight-line km between two lat/lng pairs.
export function haversineKm(a, b) {
  const R = 6371
  const dLat = (b.lat - a.lat) * Math.PI / 180
  const dLng = (b.lng - a.lng) * Math.PI / 180
  const lat1 = a.lat * Math.PI / 180
  const lat2 = b.lat * Math.PI / 180
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(x))
}

// Filtering rules — MUST MATCH the server-side `compute_daily_ta`
// thresholds in `supabase_phase68_ta_fixes.sql:69-90`. Server is
// the source of truth for `daily_ta.km_traveled`, which is what
// TaPayoutsAdminV2 reads and what reps get paid out. Client-side
// display of km on /admin/gps/<rep>/<date> + RepMapPanel must
// agree with that payout number so reps don't argue "the map
// says X but my TA shows Y".
//
// Phase 98.D (2026-05-28) aligned the 3 movement thresholds to
// Phase 68 server values:
//   accuracy    100m -> 50m
//   segment    0.03km -> 0.10km
//   speed     200km/h -> 120km/h
// MAX_DAILY_KM stays 600 (matches server cap line 145 of phase68).
//
// Phase 103.D.6 (2026-05-31) — drift floor 100m -> 10m. The 100m floor
// was tuned for the OLD sparse 5-min pings; the new native foreground
// service (Phase 103.D.3) writes a fix every ~20s, so real city/slow
// driving makes <100m segments that the 100m floor was wrongly dropping
// (Dixita's 10.7km Google drive came out 3.6 / 7.0). CALIBRATED against
// that exact drive: with accuracy<=50m + speed<=120km/h, summing
// segments >=10m gives 10.79km vs Google 10.7 (raw-no-floor = 41.6 =
// pure jitter; 10m floor cleanly separates jitter from real movement).
// Server compute_daily_ta moves to 10m in the SAME change
// (supabase_phase103_d6_daily_ta_seg10.sql).
//
// If a future migration changes the server thresholds, these 4
// constants MUST move in the same commit.
export const MIN_SEG_KM       = 0.010          // 10 m — drift floor (server: phase103_d6)
export const MAX_SEG_KM_PER_S = 120 / 3600     // 120 km/h ceiling   (server: phase68 line 89)
export const MAX_DAILY_KM     = 600            // sanity cap         (server: phase68 line 145)
export const MAX_ACC_M        = 50             // accuracy filter    (server: phase68 line 75)

// Input: pings array sorted by captured_at ASC, each with
// { lat, lng, captured_at, accuracy_m }.
// Output: { km, kmRaw, pings, usablePings, droppedSegs, capped }.
//
// Behaviour mirrors the loosened accuracy gate from Phase 34U: if
// applying the 100m accuracy filter would discard more than half the
// pings, fall back to using ALL pings (the day had patchy signal,
// dropping everything would show a false zero).
export function summariseTrack(pings) {
  if (!Array.isArray(pings) || pings.length === 0) {
    return { km: '0.0', kmRaw: '0.0', pings: 0, usablePings: 0, droppedSegs: 0, capped: false }
  }

  const usableStrict = pings.filter((p) => {
    const acc = Number(p.accuracy_m)
    return !Number.isFinite(acc) || acc <= MAX_ACC_M
  })
  const tooMuchDropped = pings.length > 0
    && usableStrict.length < Math.floor(pings.length * 0.5)
  const usable = tooMuchDropped ? pings.slice() : usableStrict

  let kmRaw = 0
  let kmKept = 0
  let dropped = 0

  for (let i = 1; i < usable.length; i++) {
    const a = usable[i - 1]
    const b = usable[i]
    const seg = haversineKm(
      { lat: Number(a.lat), lng: Number(a.lng) },
      { lat: Number(b.lat), lng: Number(b.lng) },
    )
    kmRaw += seg
    const dtMs = new Date(b.captured_at).getTime() - new Date(a.captured_at).getTime()
    const dtSec = Math.max(1, dtMs / 1000)
    const speed = seg / dtSec
    if (seg < MIN_SEG_KM)         { dropped++; continue }
    if (speed > MAX_SEG_KM_PER_S) { dropped++; continue }
    kmKept += seg
  }

  const kmCapped = Math.min(kmKept, MAX_DAILY_KM)

  return {
    km:           kmCapped.toFixed(1),
    kmRaw:        kmRaw.toFixed(1),
    pings:        pings.length,
    usablePings:  usable.length,
    droppedSegs:  dropped,
    capped:       kmKept > MAX_DAILY_KM,
  }
}


// Phase 61.3 (19 May 2026) — owner-reported issue: rep day track
// map showed all 394 raw pings + every drift point connected by a
// polyline, so the visualization looked like clusters of dots
// instead of a clean route. cleanTrack returns the filtered ping
// sequence used for polyline rendering. By DEFAULT it uses the same
// strict accuracy/drift/speed thresholds as summariseTrack; callers
// drawing the LINE pass loose opts (Phase 169) for a fuller route —
// the km number is read separately from server daily_ta, so a looser
// line never changes a paid km.
export function cleanTrack(pings, opts = {}) {
  if (!Array.isArray(pings) || pings.length === 0) return []

  // Phase 169 — the ROUTE LINE and the KM are two different jobs. KM must be
  // strict (it's the paid number → server daily_ta thresholds). But the route
  // line should show the FULLER drive (owner: "the path they actually drove,
  // jitter is fine") — the strict 50m/120km/h clean dropped most pings on
  // every rep, so the line looked sparse/incomplete. Callers that draw the
  // line pass loose opts; callers measuring km pass nothing → strict defaults
  // unchanged. So loosening the line CANNOT change any km/pay number.
  const accM      = opts.accM     ?? MAX_ACC_M
  const speedMaxS = opts.speedKmh ? (opts.speedKmh / 3600) : MAX_SEG_KM_PER_S
  const minSegKm  = opts.minSegKm ?? MIN_SEG_KM

  // Accuracy filter (matches summariseTrack by default; loose for the line).
  const usableStrict = pings.filter((p) => {
    const acc = Number(p.accuracy_m)
    return !Number.isFinite(acc) || acc <= accM
  })
  const tooMuchDropped = pings.length > 0
    && usableStrict.length < Math.floor(pings.length * 0.5)
  const usable = tooMuchDropped ? pings.slice() : usableStrict
  if (usable.length === 0) return []

  // Drop drift (sub-30m) + speed-spike segments. Walk forward,
  // keeping only pings that represent real movement.
  const out = [usable[0]]
  for (let i = 1; i < usable.length; i++) {
    const a = out[out.length - 1]
    const b = usable[i]
    const seg = haversineKm(
      { lat: Number(a.lat), lng: Number(a.lng) },
      { lat: Number(b.lat), lng: Number(b.lng) },
    )
    const dtMs  = new Date(b.captured_at).getTime() - new Date(a.captured_at).getTime()
    const dtSec = Math.max(1, dtMs / 1000)
    const speed = seg / dtSec
    if (seg < minSegKm)    continue   // drift
    if (speed > speedMaxS) continue   // spike (teleport)
    out.push(b)
  }
  return out
}


// Phase 61.3 — detect "stops" where the rep stayed within a small
// radius for at least minMinutes. A stop is a sequence of pings
// where consecutive points are < radiusM apart AND the total dwell
// time spans >= minMinutes.
//
// Returns: [{ id, lat, lng, started_at, ended_at, minutes }]
// id starts at 1 so markers can show "1", "2", "3" like the
// owner's reference UI.
//
// Heuristic — naive but good enough for a 1-day track. Greedy:
//   1. Start a candidate at ping[0].
//   2. Extend while next ping is within radiusM of the candidate
//      centroid AND time gap < 30 min (so a parked phone we lost
//      doesn't merge with the next morning).
//   3. If dwell >= minMinutes, emit a stop centered on the
//      candidate's mean lat/lng.
//   4. Otherwise discard the candidate and seek the next start.
export function detectStops(pings, opts = {}) {
  const radiusM     = opts.radiusM     ?? 80      // 80 m clustering radius
  const minMinutes  = opts.minMinutes  ?? 10      // 10 min dwell threshold
  const maxGapMins  = opts.maxGapMins  ?? 30      // break if data missing >30 min
  if (!Array.isArray(pings) || pings.length === 0) return []

  // Use the same accuracy filter as the polyline so noise doesn't
  // create phantom stops.
  const filtered = pings.filter((p) => {
    const acc = Number(p.accuracy_m)
    return !Number.isFinite(acc) || acc <= MAX_ACC_M
  })
  if (filtered.length === 0) return []

  const stops = []
  let cluster = [filtered[0]]
  const mean = (rows) => {
    let lat = 0, lng = 0
    for (const r of rows) { lat += Number(r.lat); lng += Number(r.lng) }
    return { lat: lat / rows.length, lng: lng / rows.length }
  }
  const finalise = () => {
    if (cluster.length < 2) return
    const start = new Date(cluster[0].captured_at).getTime()
    const end   = new Date(cluster[cluster.length - 1].captured_at).getTime()
    const mins  = (end - start) / 60000
    if (mins < minMinutes) return
    const c = mean(cluster)
    stops.push({
      id:         stops.length + 1,
      lat:        c.lat,
      lng:        c.lng,
      started_at: cluster[0].captured_at,
      ended_at:   cluster[cluster.length - 1].captured_at,
      minutes:    Math.round(mins),
    })
  }
  for (let i = 1; i < filtered.length; i++) {
    const p = filtered[i]
    const c = mean(cluster)
    const distKm = haversineKm(c, { lat: Number(p.lat), lng: Number(p.lng) })
    const prev = cluster[cluster.length - 1]
    const gapM = (new Date(p.captured_at).getTime() - new Date(prev.captured_at).getTime()) / 60000
    if (distKm * 1000 <= radiusM && gapM <= maxGapMins) {
      cluster.push(p)
    } else {
      finalise()
      cluster = [p]
    }
  }
  finalise()
  return stops
}

// ─────────────────────────────────────────────────────────────
// Phase 179 — GPS COVERAGE (display-only honesty metric; NEVER feeds km/payout).
// Answers "how much of the shift was the phone actually streaming GPS?" so a low
// km reads as "GPS was dark 6h", not "rep only drove 5km" (§43/§51 dark-window
// undercount). A gap between two consecutive pings counts as TRACKED only when it
// is <= gapMaxS (default 6 min — a dark window is the OS killing the background
// watcher, the ROOT CAUSE of the km undercount). Pure arithmetic on the pings
// already fetched — no query, ZERO effect on compute_daily_ta.
// Returns { trackedH, shiftH, pct } (pct 0-100, rounded).
export function coverageHours(pings, startISO, endISO, gapMaxS = 360) {
  const startMs = startISO ? new Date(startISO).getTime()
    : (pings && pings[0] ? new Date(pings[0].captured_at).getTime() : 0)
  // Day never started: measure first to last ping (none = 0), not from 1970 or up to now.
  const endMs = endISO ? new Date(endISO).getTime()
    : startISO ? Date.now()
    : (pings && pings.length ? new Date(pings[pings.length - 1].captured_at).getTime() : 0)
  const shiftMs = startMs ? Math.max(0, endMs - startMs) : 0
  const shiftH = shiftMs / 3600000
  if (!pings || pings.length < 2 || shiftMs <= 0) {
    return { trackedH: 0, shiftH, pct: 0 }
  }
  const gapMaxMs = gapMaxS * 1000
  let trackedMs = 0
  for (let i = 1; i < pings.length; i++) {
    const prev = new Date(pings[i - 1].captured_at).getTime()
    const cur  = new Date(pings[i].captured_at).getTime()
    const gap  = cur - prev
    if (gap > 0 && gap <= gapMaxMs) trackedMs += gap
  }
  const trackedH = trackedMs / 3600000
  const pct = shiftH > 0 ? Math.min(100, Math.round((trackedH / shiftH) * 100)) : 0
  return { trackedH, shiftH, pct }
}

// ─────────────────────────────────────────────────────────────
// Phase 540 — TRACKING HEALTH (display-only; NEVER feeds km/payout).
// Plain-language read of how well the phone streamed location during the shift:
// delay between check-in and the first ping, the longest stretch with no ping from
// any device, and the share of weak (>100 m) fixes. Pure arithmetic on the pings
// already fetched. Returns { issues: string[], ok: boolean } or null when there is
// no shift to judge.
export function trackingHealth(pings, startISO, endISO, darkMinMin = 10) {
  if (!startISO) return null
  const startMs = new Date(startISO).getTime()
  const endMs = endISO ? new Date(endISO).getTime() : Date.now()
  if (endMs - startMs < 10 * 60000) return null
  const times = (pings || [])
    .map(p => new Date(p.captured_at).getTime())
    .filter(t => t >= startMs - 60000 && t <= endMs)
    .sort((a, b) => a - b)
  const issues = []
  if (!times.length) {
    issues.push('No location received since check-in')
    return { issues, ok: false }
  }
  const delayMin = Math.round((times[0] - startMs) / 60000)
  if (delayMin >= 5) issues.push(`Tracking started ${delayMin} min after check-in`)
  const pts = [times[0], ...times, endMs]
  let best = 0
  for (let i = 1; i < pts.length; i++) best = Math.max(best, pts[i] - pts[i - 1])
  const darkMin = Math.round(best / 60000)
  if (darkMin >= darkMinMin) issues.push(`Longest gap with no location: ${darkMin} min`)
  const weak = (pings || []).filter(p => Number(p.accuracy_m) > 100).length
  const weakPct = pings && pings.length ? Math.round((weak / pings.length) * 100) : 0
  if (weakPct >= 25) issues.push(`${weakPct}% of fixes are weak (over 100 m): check precise location / battery saver`)
  return { issues, ok: issues.length === 0 }
}
