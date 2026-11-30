// Pure validation + mapping for the native collector's batch upload (Phase 706).
// No Deno / network imports here so it runs under `node --test` too.

export const MAX_POINTS = 500
const FUTURE_MS = 10 * 60 * 1000          // phone clock may run at most 10 min ahead
const STALE_MS = 14 * 24 * 3600 * 1000    // queued points older than 14 days are dropped
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PROVIDERS = ['gps', 'fused', 'network']
const MOTIONS = ['still', 'walking', 'bicycle', 'vehicle', 'unknown']

export type Row = {
  client_id: string; captured_at: string; lat: number; lng: number
  accuracy_m: number | null; speed_mps: number | null; bearing_deg: number | null
  provider: string | null; motion: string | null; is_mock: boolean | null
  battery_pct: number | null; collector_ver: number; source: 'native_v2'
}

const num = (v: unknown): number | null =>
  v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null
const oneOf = (v: unknown, list: string[]): string | null =>
  typeof v === 'string' && list.includes(v) ? v : null

export function mapBatch(points: unknown, nowMs: number, collectorVer: number): { rows: Row[]; rejected: number } {
  if (!Array.isArray(points)) throw new Error('points_not_array')
  if (points.length > MAX_POINTS) throw new Error('too_many_points')
  const rows: Row[] = []
  let rejected = 0
  for (const p of points as any[]) {
    const lat = num(p?.lat), lng = num(p?.lng)
    const tMs = typeof p?.t === 'string' ? Date.parse(p.t) : NaN
    if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !UUID.test(p.id) ||
        lat == null || lng == null || lat < -90 || lat > 90 || lng < -180 || lng > 180 ||
        !Number.isFinite(tMs) || tMs > nowMs + FUTURE_MS || tMs < nowMs - STALE_MS) {
      rejected++
      continue
    }
    const acc = num(p.acc), batt = num(p.batt)
    rows.push({
      client_id: p.id.toLowerCase(), captured_at: new Date(tMs).toISOString(), lat, lng,
      accuracy_m: acc == null ? null : Math.round(acc),
      speed_mps: num(p.speed), bearing_deg: num(p.bearing),
      provider: oneOf(p.provider, PROVIDERS), motion: oneOf(p.motion, MOTIONS),
      is_mock: typeof p.mock === 'boolean' ? p.mock : null,
      battery_pct: batt == null ? null : Math.round(batt),
      collector_ver: collectorVer, source: 'native_v2',
    })
  }
  return { rows, rejected }
}

/** IST calendar day (YYYY-MM-DD) of an ISO timestamp. */
export function istDay(iso: string): string {
  return new Date(Date.parse(iso) + 5.5 * 3600 * 1000).toISOString().slice(0, 10)
}

/** Drop points captured after the person checked out on that IST day. */
export function dropAfterCheckout(rows: Row[], checkoutByDay: Record<string, string | null | undefined>): Row[] {
  return rows.filter((r) => {
    const out = checkoutByDay[istDay(r.captured_at)]
    return !out || Date.parse(r.captured_at) <= Date.parse(out)
  })
}
