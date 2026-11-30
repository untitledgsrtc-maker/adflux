// supabase/functions/ingest-recording/index.ts
//
// Phase 720 — call recordings from the phone's own recorder (new APK).
// Two steps, both authenticated by the device FCM token (as ingest-gps):
//   1. POST { token, device_call_id, date_ms, ext }
//        -> { ok, wanted:false }                         (personal / short / already stored / unknown call)
//        -> { ok, wanted:true, call_id, path, upload_url } (PUT the file bytes to upload_url)
//   2. POST { token, done:true, call_id, path }  -> { ok }   (records the path on the call)
// Only calls linked to a lead or client are wanted (SQL: call_recording_target).
// The bucket is private; admin plays audio through short-lived signed links.
//
// DEPLOY: npx supabase functions deploy ingest-recording --no-verify-jwt

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.0'

const SB_URL = Deno.env.get('SUPABASE_URL') || ''
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
const BUCKET = 'call-recordings'
const EXTS = ['m4a', 'mp3', 'amr', 'aac', 'wav', 'ogg', '3gp', 'opus']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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
  if (!SB_URL || !SB_KEY) return json({ ok: false, error: 'server not configured' }, 500)
  const sb = createClient(SB_URL, SB_KEY)

  const { data: subs, error: subErr } = await sb
    .from('push_subscriptions').select('user_id').eq('fcm_token', token)
    .order('last_seen_at', { ascending: false }).limit(1)
  if (subErr) return json({ ok: false, error: subErr.message }, 500)
  const userId = subs?.[0]?.user_id
  if (!userId) return json({ ok: false, error: 'unknown device' }, 401)

  // step 2: the file is uploaded - record where it is
  if (body.done === true) {
    const callId = String(body.call_id || '')
    const path = String(body.path || '')
    if (!UUID.test(callId) || !path.startsWith(`${userId}/`)) return json({ ok: false, error: 'bad call or path' }, 400)
    const { error } = await sb.rpc('attach_call_recording', { p_user_id: userId, p_call_id: callId, p_path: path })
    if (error) return json({ ok: false, error: error.message }, 500)
    // Phase 726: start the transcript + AI note in the background; the phone does not wait for it.
    const kick = fetch(`${SB_URL}/functions/v1/process-recording`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${SB_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ call_id: callId }),
    }).catch(() => {})
    try { (globalThis as any).EdgeRuntime?.waitUntil?.(kick) } catch (_) { /* best effort */ }
    return json({ ok: true })
  }

  // step 1: does the server want this call's recording?
  const deviceCallId = String(body.device_call_id || '').slice(0, 80)
  const dateMs = Number(body.date_ms)
  const ext = String(body.ext || '').toLowerCase().replace(/[^a-z0-9]/g, '')
  if (!deviceCallId || !Number.isFinite(dateMs)) return json({ ok: false, error: 'device_call_id and date_ms required' }, 400)
  if (!EXTS.includes(ext)) return json({ ok: true, wanted: false, reason: 'file type not accepted' })

  const { data: rows, error: tErr } = await sb.rpc('call_recording_target', {
    p_user_id: userId, p_device_call_id: deviceCallId, p_date_ms: Math.round(dateMs),
  })
  if (tErr) return json({ ok: false, error: tErr.message }, 500)
  const target = (rows as any[])?.[0]
  if (!target?.wanted) return json({ ok: true, wanted: false })

  const month = new Date(dateMs + 5.5 * 3600 * 1000).toISOString().slice(0, 7)   // IST month folder
  const path = `${userId}/${month}/${target.call_id}.${ext}`
  const { data: signed, error: sErr } = await sb.storage.from(BUCKET).createSignedUploadUrl(path)
  if (sErr || !signed?.signedUrl) {
    // "already exists" = uploaded before but never attached: tell the phone to just attach
    if (String(sErr?.message || '').toLowerCase().includes('exist')) {
      return json({ ok: true, wanted: true, call_id: target.call_id, path, upload_url: null })
    }
    return json({ ok: false, error: sErr?.message || 'no upload url' }, 500)
  }
  return json({ ok: true, wanted: true, call_id: target.call_id, path, upload_url: signed.signedUrl })
})
