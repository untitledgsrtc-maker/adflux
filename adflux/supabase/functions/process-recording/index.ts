// supabase/functions/process-recording/index.ts
//
// Phase 726 — transcript + AI note for ONE recorded call.
// POST { call_id }  ->  { ok, status: 'done' | 'failed' | 'skipped', reason? }
//
// Who may call it:
//   * ingest-recording, right after a recording is attached (service key), or
//   * an admin / co_owner tapping "Write AI note" on the call log (their login).
// What it does: claims the call (SQL claim_call_insight: recorded, 30 s+, not done,
// under today's limit), downloads the audio from the private bucket, sends it to the
// transcription service (gpt-4o-transcribe, two passes: Phase 798.4), then asks the AI for a short
// note. The note is stored in call_insights. It never changes the call's outcome,
// the lead, follow-ups or any score.
//
// Spend guard: DAILY_CAP calls per day (insight.ts). The audio leaves our storage
// only for transcription; the transcript text goes to the AI for the note.
//
// DEPLOY: npx supabase functions deploy process-recording --no-verify-jwt
//         (the function checks the caller itself, see authorise()).

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.0'
import { parseInsight, audioType, DAILY_CAP, SYSTEM_PROMPT } from './insight.ts'
import { adtsToM4a } from './adts.ts'

const SB_URL        = Deno.env.get('SUPABASE_URL') || ''
const SB_KEY        = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
const ANON_KEY      = Deno.env.get('SUPABASE_ANON_KEY') || ''
const OPENAI_KEY    = Deno.env.get('OPENAI_API_KEY') || ''
const ANTHROPIC_KEY = Deno.env.get('ANTHROPIC_API_KEY') || ''
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
function json(obj: unknown, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'content-type': 'application/json' } })
}

async function authorise(req: Request): Promise<boolean> {
  const bearer = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!bearer) return false
  if (SB_KEY && bearer === SB_KEY) return true                      // our own ingest-recording
  try {                                                             // a signed-in admin / co_owner
    const asUser = createClient(SB_URL, ANON_KEY, { global: { headers: { Authorization: `Bearer ${bearer}` } } })
    const { data, error } = await asUser.rpc('can_request_call_insight')
    return !error && data === true
  } catch { return false }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ ok: false, error: 'method not allowed' }, 405)
  if (!SB_URL || !SB_KEY || !OPENAI_KEY || !ANTHROPIC_KEY) return json({ ok: false, error: 'server not configured' }, 500)
  if (!(await authorise(req))) return json({ ok: false, error: 'not allowed' }, 403)

  let body: any
  try { body = await req.json() } catch { return json({ ok: false, error: 'bad json' }, 400) }
  const callId = String(body?.call_id || '')
  if (!UUID.test(callId)) return json({ ok: false, error: 'call_id required' }, 400)

  const sb = createClient(SB_URL, SB_KEY)
  const { data: claimed, error: cErr } = await sb.rpc('claim_call_insight', { p_call_id: callId, p_daily_cap: DAILY_CAP })
  if (cErr) return json({ ok: false, error: cErr.message }, 500)
  const job = (claimed as any[])?.[0]
  if (!job) return json({ ok: true, status: 'skipped', reason: 'not eligible, already done, in progress, or daily limit reached' })

  const fail = async (reason: string, transcript: string | null = null, language: string | null = null) => {
    await sb.rpc('save_call_insight', { p_call_id: callId, p_status: 'failed', p_transcript: transcript, p_language: language, p_note: null, p_error: reason })
    return json({ ok: true, status: 'failed', reason })
  }

  try {
    const kind = audioType(job.path)
    if (!kind) return await fail('This phone saves recordings in a file type that cannot be transcribed.')

    const { data: file, error: dErr } = await sb.storage.from('call-recordings').download(job.path)
    if (dErr || !file) return await fail('Could not read the recording: ' + (dErr?.message || 'missing file'))

    let audio: Blob = file
    if (kind.adts) {
      const m4a = adtsToM4a(new Uint8Array(await file.arrayBuffer()))
      if (!m4a) return await fail('This recording file could not be read as AAC audio.')
      audio = new Blob([m4a], { type: kind.mime })
    }
    // Phase 798.4: whisper-1 wrote Gujarati calls in Hindi letters (about half the notes said "garbled").
    // Two gpt-4o-transcribe passes (language unset + Gujarati) go to the AI together; on 3 real calls
    // that turned 3 "garbled" notes into 3 usable Gujarati notes.
    const HINT = 'Sales phone call in Gujarati between an advertising company and a client: LED screen, hoarding, GSRTC bus station, auto rickshaw, quotation, rate, GST, meeting, Junagadh, Rajkot, Vadodara.'
    const transcribe = async (lang: string | null) => {
      const fd = new FormData()
      fd.append('file', new File([audio], kind.name, { type: kind.mime }))
      fd.append('model', 'gpt-4o-transcribe')
      if (lang) fd.append('language', lang)
      fd.append('prompt', HINT)
      const r = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST', headers: { Authorization: `Bearer ${OPENAI_KEY}` }, body: fd,
      })
      if (!r.ok) throw new Error('Transcription failed: ' + (await r.text()).slice(0, 300))
      return String((await r.json()).text || '').trim()
    }
    let a = '', b = ''
    try { [a, b] = await Promise.all([transcribe(null), transcribe('gu')]) }
    catch (e) { return await fail(String((e as Error).message)) }
    // stored transcript: the Gujarati pass unless it came back much shorter (it sometimes drops most of the call)
    const transcript = b.length >= a.length / 2 ? b : a
    const language = 'gujarati'
    if (!a && !b) return await fail('The recording had no speech that could be transcribed.')

    const cr = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'claude-haiku-5-5',
        max_tokens: 3000,   // Phase 758: 700 cut off Gujarati notes; 798.4: two transcripts need more room
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: `Call length: ${job.duration_seconds} seconds.\n\nTranscript A:\n${a.slice(0, 8000)}\n\nTranscript B:\n${b.slice(0, 8000)}` }],
      }),
    })
    if (!cr.ok) return await fail('AI note failed: ' + (await cr.text()).slice(0, 300), transcript, language)
    const cj = await cr.json()
    const reply = Array.isArray(cj?.content) ? cj.content.map((b: any) => b?.text || '').join('') : ''
    if (cj?.stop_reason === 'max_tokens') return await fail('The AI note was too long and was cut off.', transcript, language)
    const note = parseInsight(reply)
    if (!note) return await fail('The AI reply could not be read: ' + reply.slice(0, 160), transcript, language)

    const { error: sErr } = await sb.rpc('save_call_insight', {
      p_call_id: callId, p_status: 'done', p_transcript: transcript, p_language: language, p_note: note, p_error: null,
    })
    if (sErr) return json({ ok: false, error: sErr.message }, 500)
    return json({ ok: true, status: 'done' })
  } catch (e) {
    return await fail('Unexpected error: ' + String((e as Error)?.message || e).slice(0, 300))
  }
})
