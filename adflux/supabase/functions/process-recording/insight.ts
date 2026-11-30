// Pure helpers for process-recording (Phase 726). No Deno / network imports,
// so they run under `node --test`.

export const MIN_SECONDS = 30   // shorter calls are not worth a transcript
export const DAILY_CAP = 400    // spend guard: at most this many calls are processed per day

export type Insight = {
  summary: string; client_said: string; objections: string[]
  offer_explained: 'yes' | 'partly' | 'no' | 'unknown'
  next_step: string; coaching: string; worth_listening: boolean
}

const text = (v: unknown, max: number) => (v == null ? '' : String(v)).trim().slice(0, max)

/** Reads the AI reply. Returns null when it is not usable JSON, so the call is marked failed, not guessed. */
export function parseInsight(reply: string): Insight | null {
  const a = reply.indexOf('{'), b = reply.lastIndexOf('}')
  if (a < 0 || b <= a) return null
  let o: any
  try { o = JSON.parse(reply.slice(a, b + 1)) } catch { return null }
  if (!o || typeof o !== 'object') return null
  const obj = Array.isArray(o.objections) ? o.objections : (o.objections ? [o.objections] : [])
  const oe = String(o.offer_explained || '').toLowerCase()
  return {
    summary: text(o.summary, 1200),
    client_said: text(o.client_said, 800),
    objections: obj.map((x: unknown) => text(x, 160)).filter(Boolean).slice(0, 8),
    offer_explained: (['yes', 'partly', 'no'].includes(oe) ? oe : 'unknown') as Insight['offer_explained'],
    next_step: text(o.next_step, 400),
    coaching: text(o.coaching, 600),
    worth_listening: o.worth_listening === true,
  }
}

/** File name + type for the transcription service, or null if it does not accept that kind of file. */
export function audioType(path: string): { name: string; mime: string } | null {
  const dot = path.lastIndexOf('.')
  const ext = dot >= 0 ? path.slice(dot + 1).toLowerCase() : ''
  const map: Record<string, string> = {
    m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg',
  }
  return map[ext] ? { name: `call.${ext}`, mime: map[ext] } : null
}

export const SYSTEM_PROMPT = `You review one recorded phone call between a sales person at an Indian outdoor advertising company (LED screens, hoardings, auto and bus advertising in Gujarat) and a client or prospect. The transcript is machine-made from Gujarati, Hindi and English speech, so it has mistakes; names, numbers and amounts may be wrong. Do not invent facts that are not in the transcript. Write in plain English for the business owner.

Reply with ONLY a JSON object, no other text:
{
  "summary": "2-3 sentences: what the call was about and how it ended.",
  "client_said": "The client's main points, in one or two sentences.",
  "objections": ["each objection or worry the client raised, a few words each"],
  "offer_explained": "yes | partly | no  (did the sales person clearly explain what is being offered and the price?)",
  "next_step": "What was agreed to happen next, and when. Empty if nothing was agreed.",
  "coaching": "One specific thing the sales person should do better next time. Empty if the call was handled well.",
  "worth_listening": true or false  (true only if the owner should hear it: a real opportunity, an unhappy client, a pricing dispute, or a badly handled call)
}
If the transcript is empty, unintelligible, or not a business call, set summary to say so, leave the other text fields empty and worth_listening false.`
