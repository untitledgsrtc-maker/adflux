// supabase/functions/ingest-gps/index.ts
//
// Phase 103.D.3 Step 2 — native background GPS ingest.
//
// The Android foreground LocationTrackingService POSTs each location
// fix here WHILE THE APP IS CLOSED. The JS/web layer is dead at that
// point, so it can't write via the normal supabase-js client — the
// native side has no Supabase session. This endpoint is how the ping
// reaches the server without one.
//
// Auth = the device's FCM token (already provisioned per-device in
// push_subscriptions, the same token used for push). We map the token
// to its user_id and insert with the service role. We NEVER trust a
// user_id from the request body — only the token→user mapping.
//
// POST body: { token: string, lat: number, lng: number, accuracy_m?: number }   (old app)
//        or: { token, v: 2, points: [...] }  (native collector, Phase 706 - see handleBatch)
//   token = the device's fcm_token (push_subscriptions.fcm_token)
//
// Returns: { ok: true } on insert (or { ok:true, dup:true } on a
//   same-second duplicate), else { ok:false, error } with a status code.
//
// Security model (audited Phase 103.D.3):
//   • The fcm_token is a per-device secret — same trust level as push.
//     An attacker would need a live rep's FCM token to write pings as
//     them, and can ONLY ever write for that one mapped user_id.
//   • source is pinned to 'interval' (the gps_pings CHECK allows
//     checkin/interval/checkout/manual). The 100m min-segment +
//     speed-cap + 600km/day filters in compute_daily_ta (Phase 68/98.D)
//     bound any abuse to noise.
//   • Service-role insert bypasses RLS BY DESIGN — the native client has
//     no session. The token lookup is the gate.
//   • Bad/garbage tokens cost one indexed push_subscriptions lookup then
//     401 — no write.
//
// Deploy (owner):
//   npx --yes supabase functions deploy ingest-gps --no-verify-jwt
//   (--no-verify-jwt so the native client doesn't need a Supabase JWT;
//    the fcm_token check IS the auth.)

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.0'
import { mapBatch, dropAfterCheckout, istDay } from './batch.ts'

const SB_URL = Deno.env.get('SUPABASE_URL') || ''
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(obj: unknown, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...CORS, 'content-type': 'application/json' },
  })
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ ok: false, error: 'method not allowed' }, 405)

  let body: any
  try {
    body = await req.json()
  } catch {
    return json({ ok: false, error: 'bad json' }, 400)
  }

  const token = typeof body?.token === 'string' ? body.token.trim() : ''
  // Phase 706 — the native collector (new APK) sends { v: 2, points: [...] }.
  // The old single-point body below is untouched for phones still on APK 96019.
  if (body?.v === 2) return await handleBatch(token, body)
  const lat = Number(body?.lat)
  const lng = Number(body?.lng)
  const acc = body?.accuracy_m != null && isFinite(Number(body.accuracy_m))
    ? Math.round(Number(body.accuracy_m))
    : null

  if (!token) return json({ ok: false, error: 'token required' }, 400)
  if (!isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return json({ ok: false, error: 'bad coords' }, 400)
  }

  if (!SB_URL || !SB_KEY) return json({ ok: false, error: 'server not configured' }, 500)
  const sb = createClient(SB_URL, SB_KEY)

  // Phase 741: the app's own upload key first, then the old app's notification token.
  const { data: userId, error: subErr } = await sb.rpc('user_for_device_token', { p_token: token })
  if (subErr) return json({ ok: false, error: subErr.message }, 500)
  if (!userId) return json({ ok: false, error: 'unknown device' }, 401)

  // Phase 103.D.8 — STOP SIGNAL (the "GPS keeps fetching after checkout"
  // fix). If the rep is already checked out for today (manual OR the 8 PM
  // auto-checkout cron), the native foreground service must stop. The JS
  // layer can't relay checkout when the app is fully closed, so the
  // server tells the device here: we DON'T insert the ping (no
  // post-checkout km inflating TA) and return stop:true. The native
  // LocationTrackingService reads that and calls stopSelf — no hardcoded
  // clock, works at ANY checkout time (her 10:02 PM case included).
  // work_sessions.work_date is the IST calendar day.
  const istToday = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10)
  const { data: ses } = await sb
    .from('work_sessions')
    .select('check_out_at')
    .eq('user_id', userId)
    .eq('work_date', istToday)
    .maybeSingle()
  if (ses?.check_out_at) {
    return json({ ok: true, stop: true, reason: 'checked-out' })
  }

  const { error: insErr } = await sb.from('gps_pings').insert([{
    user_id: userId,
    lat: lat.toFixed(7),
    lng: lng.toFixed(7),
    accuracy_m: acc,
    source: 'interval',   // only allowed set: checkin/interval/checkout/manual
  }])
  if (insErr) {
    // Same-second (user_id, captured_at) duplicate — harmless, treat ok.
    if ((insErr as any).code === '23505') return json({ ok: true, dup: true })
    return json({ ok: false, error: insErr.message }, 500)
  }
  return json({ ok: true })
})

// ── Phase 706: batch upload from the native collector ────────────────────────
// Body: { token, v: 2, ver?: number, points: Point[], health?: object }
// Reply: { ok, accepted, dup, rejected, stop? }  — stop:true = checked out today.
// Points are queued on the phone and may arrive hours late, so they are kept
// unless they were captured AFTER that day's check-out (no post-checkout km).
async function handleBatch(token: string, body: any) {
  if (!token) return json({ ok: false, error: 'token required' }, 400)
  let mapped
  try {
    mapped = mapBatch(body.points, Date.now(), Number.isFinite(Number(body.ver)) ? Math.round(Number(body.ver)) : 1)
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 400)
  }
  if (!SB_URL || !SB_KEY) return json({ ok: false, error: 'server not configured' }, 500)
  const sb = createClient(SB_URL, SB_KEY)

  // Phase 741: the app's own upload key first, then the old app's notification token.
  const { data: userId, error: subErr } = await sb.rpc('user_for_device_token', { p_token: token })
  if (subErr) return json({ ok: false, error: subErr.message }, 500)
  if (!userId) return json({ ok: false, error: 'unknown device' }, 401)

  const istToday = istDay(new Date().toISOString())
  const days = Array.from(new Set([istToday, ...mapped.rows.map((r) => istDay(r.captured_at))]))
  const { data: sessions, error: sesErr } = await sb
    .from('work_sessions')
    .select('work_date, check_out_at')
    .eq('user_id', userId)
    .in('work_date', days)
  if (sesErr) return json({ ok: false, error: sesErr.message }, 500)
  const checkoutByDay: Record<string, string | null> = {}
  for (const s of sessions || []) checkoutByDay[s.work_date as string] = s.check_out_at as string | null
  const rows = dropAfterCheckout(mapped.rows, checkoutByDay)
  const afterCheckout = mapped.rows.length - rows.length

  let accepted = 0
  if (rows.length) {
    const { data, error } = await sb.rpc('ingest_points_v2', { p_user_id: userId, p_rows: rows })
    if (error) return json({ ok: false, error: error.message }, 500)
    accepted = Number(data) || 0
  }

  // Phone health rides along; a health failure must never fail the upload.
  if (body.health && typeof body.health === 'object') {
    try { await sb.rpc('record_device_health', { p_user_id: userId, p_health: body.health }) } catch (_) { /* ignore */ }
    if (typeof body.health.diag === 'string' && typeof body.health.device_id === 'string') {   // Phase 749: recorder diagnostics
      try { await sb.rpc('record_device_diag', { p_user_id: userId, p_device_id: body.health.device_id, p_diag: body.health.diag }) } catch (_) { /* ignore */ }
    }
    // Phase 746: internet-off periods recorded on the phone ride with the report.
    if (Array.isArray(body.health.net_gaps) && body.health.net_gaps.length) {
      try { await sb.rpc('record_net_gaps', { p_user_id: userId, p_gaps: body.health.net_gaps.slice(0, 50) }) } catch (_) { /* ignore */ }
    }
    if (Array.isArray(body.health.gps_gaps) && body.health.gps_gaps.length) {   // Phase 748: Location-off periods
      try { await sb.rpc('record_gps_gaps', { p_user_id: userId, p_gaps: body.health.gps_gaps.slice(0, 50) }) } catch (_) { /* ignore */ }
    }
  }

  return json({
    ok: true,
    accepted,
    dup: rows.length - accepted,
    rejected: mapped.rejected + afterCheckout,
    ...(checkoutByDay[istToday] ? { stop: true, reason: 'checked-out' } : {}),
  })
}
