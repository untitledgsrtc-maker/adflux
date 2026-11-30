// supabase/functions/ingest-calls/index.ts
//
// Phase 709 — call list upload from the native call worker (new APK).
// The phone reads its own call list with the app closed and posts new rows
// here. All matching (which lead, tap row, duplicates, talk time) happens in
// ONE place: the SQL function public.ingest_device_call (db/functions/).
//
// Auth = the device's FCM token, exactly like ingest-gps: token -> user via
// push_subscriptions; a user_id in the body is never trusted.
//
// POST { token: string, calls: Call[] }   (max 500)
//   Call = { number: string, type: string, date_ms: number, duration_s?: number, device_call_id?: string }
// Reply { ok, inserted, patched, duplicate, skipped, failed }
// The phone advances its cursor only on ok:true, so a failed post is retried.
//
// DEPLOY: npx supabase functions deploy ingest-calls --no-verify-jwt
// (the device has no login session; the FCM token in the body is the gate, as in ingest-gps).

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.0'
import { replyFor, type Counts } from './reply.ts'

const SB_URL = Deno.env.get('SUPABASE_URL') || ''
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
const MAX_CALLS = 500

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
function json(obj: unknown, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'content-type': 'application/json' } })
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ ok: false, error: 'method not allowed' }, 405)

  let body: any
  try { body = await req.json() } catch { return json({ ok: false, error: 'bad json' }, 400) }

  const token = typeof body?.token === 'string' ? body.token.trim() : ''
  if (!token) return json({ ok: false, error: 'token required' }, 400)
  if (!Array.isArray(body?.calls)) return json({ ok: false, error: 'calls_not_array' }, 400)
  if (body.calls.length > MAX_CALLS) return json({ ok: false, error: 'too_many_calls' }, 400)

  // keep only the fields the SQL function reads; everything else is dropped
  const calls = body.calls
    .filter((c: any) => c && typeof c === 'object')
    .map((c: any) => ({
      number: String(c.number ?? '').slice(0, 40),
      type: String(c.type ?? 'unknown').slice(0, 20),
      date_ms: Number.isFinite(Number(c.date_ms)) ? Math.round(Number(c.date_ms)) : null,
      duration_s: Number.isFinite(Number(c.duration_s)) ? Math.max(0, Math.round(Number(c.duration_s))) : 0,
      device_call_id: c.device_call_id != null ? String(c.device_call_id).slice(0, 80) : null,
    }))

  if (!SB_URL || !SB_KEY) return json({ ok: false, error: 'server not configured' }, 500)
  const sb = createClient(SB_URL, SB_KEY)

  const { data: subs, error: subErr } = await sb
    .from('push_subscriptions')
    .select('user_id')
    .eq('fcm_token', token)
    .order('last_seen_at', { ascending: false })
    .limit(1)
  if (subErr) return json({ ok: false, error: subErr.message }, 500)
  const userId = subs?.[0]?.user_id
  if (!userId) return json({ ok: false, error: 'unknown device' }, 401)

  if (!calls.length) return json({ ok: true, inserted: 0, patched: 0, duplicate: 0, skipped: 0, failed: 0 })

  const { data, error } = await sb.rpc('ingest_device_calls', { p_user_id: userId, p_calls: calls })
  if (error) return json({ ok: false, error: error.message }, 500)
  const r = replyFor(data as Counts)
  return json(r.body, r.status)
})
