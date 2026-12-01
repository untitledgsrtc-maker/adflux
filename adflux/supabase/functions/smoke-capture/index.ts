// Phase 752 - test-only endpoint for the Android emulator check (GitHub build).
// The emulator has no login, so the app under test is pointed here instead of the real
// upload endpoints. Every body the app sends is stored under a random run id and can be
// read back by the same run id, so the test can check exactly what the phone sent.
// It touches no staff data: it only writes its own table (smoke_captures).
//   POST /smoke-capture/<run>/<kind>   store the body, answer like the real endpoint
//   GET  /smoke-capture/<run>          list what was stored for that run
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } })

serve(async (req) => {
  const parts = new URL(req.url).pathname.split('/').filter(Boolean)
  const i = parts.indexOf('smoke-capture')
  const run = parts[i + 1] || ''
  const kind = (parts[i + 2] || 'none').slice(0, 40)
  if (!/^[a-z0-9-]{16,64}$/.test(run)) return json({ ok: false, error: 'bad run' }, 400)
  const sb = createClient(Deno.env.get('SUPABASE_URL') || '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '')

  if (req.method === 'GET') {
    const { data, error } = await sb.from('smoke_captures').select('kind, body, created_at').eq('run', run).order('created_at')
    return error ? json({ ok: false, error: error.message }, 500) : json({ ok: true, rows: data })
  }
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405)
  const text = await req.text()
  if (text.length > 300_000) return json({ ok: false, error: 'too big' }, 413)
  let body: unknown = null
  try { body = JSON.parse(text) } catch { body = { raw: text.slice(0, 2000) } }
  await sb.from('smoke_captures').delete().lt('created_at', new Date(Date.now() - 2 * 86400_000).toISOString())
  const { error } = await sb.from('smoke_captures').insert({ run, kind, body })
  if (error) return json({ ok: false, error: error.message }, 500)
  // shaped so every caller in the app treats it as success
  return json({ ok: true, accepted: 0, dup: 0, rejected: 0, inserted: 0, patched: 0, duplicate: 0, skipped: 0, failed: 0, wanted: false })
})
