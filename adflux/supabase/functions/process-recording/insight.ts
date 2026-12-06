// Pure helpers for process-recording (Phase 726). No Deno / network imports,
// so they run under `node --test`.

export const MIN_SECONDS = 30   // shorter calls are not worth a transcript
export const DAILY_CAP = 400    // spend guard: at most this many calls are processed per day

export type Insight = {
  summary: string; client_said: string; objections: string[]
  offer_explained: 'yes' | 'partly' | 'no' | 'unknown'
  next_step: string; coaching: string; worth_listening: boolean
  // Phase 727 - service quality (an AI opinion of a machine-made transcript: a pointer, never a pay input)
  customer_mood: 'happy' | 'neutral' | 'unhappy' | 'unknown'; mood_reason: string
  service_score: number | null; complaint: boolean; complaint_text: string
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
  const mood = String(o.customer_mood || '').toLowerCase()
  const score = o.service_score == null || o.service_score === '' ? NaN : Number(o.service_score)
  return {
    summary: text(o.summary, 1200),
    client_said: text(o.client_said, 800),
    objections: obj.map((x: unknown) => text(x, 160)).filter(Boolean).slice(0, 8),
    offer_explained: (['yes', 'partly', 'no'].includes(oe) ? oe : 'unknown') as Insight['offer_explained'],
    next_step: text(o.next_step, 400),
    coaching: text(o.coaching, 600),
    worth_listening: o.worth_listening === true,
    customer_mood: (['happy', 'neutral', 'unhappy'].includes(mood) ? mood : 'unknown') as Insight['customer_mood'],
    mood_reason: text(o.mood_reason, 300),
    service_score: Number.isFinite(score) && Math.round(score) >= 1 && Math.round(score) <= 5 ? Math.round(score) : null,
    complaint: o.complaint === true,
    complaint_text: o.complaint === true ? text(o.complaint_text, 300) : '',
  }
}

/** File name + type for the transcription service, or null if it does not accept that kind of file. */
export function audioType(path: string): { name: string; mime: string; adts?: boolean } | null {
  const dot = path.lastIndexOf('.')
  const ext = dot >= 0 ? path.slice(dot + 1).toLowerCase() : ''
  const map: Record<string, string> = {
    m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg',
  }
  // Phase 758.1: some phones (AI+) save raw AAC (.aac). The service refuses raw AAC, so the
  // audio is repacked into .m4a first (adts.ts, no re-encoding).
  if (ext === 'aac') return { name: 'call.m4a', mime: 'audio/mp4', adts: true }
  return map[ext] ? { name: `call.${ext}`, mime: map[ext] } : null
}

export const SYSTEM_PROMPT = `You review one recorded phone call between a sales person at an Indian outdoor advertising company (LED screens, hoardings, auto and bus advertising in Gujarat) and a client or prospect. The transcript is machine-made from Gujarati, Hindi and English speech, so it has mistakes; names, numbers and amounts may be wrong. You get TWO machine transcripts of the SAME call (A and B); both have mistakes, so use them together to work out what was really said. Do not invent facts that are in neither. Write every text value in simple Gujarati (Gujarati script) for the business owner and his Gujarati team. Keep the JSON keys and the fixed values (yes/partly/no, happy/neutral/unhappy, true/false) in English.

Reply with ONLY a JSON object, no other text:
{
  "summary": "2-3 sentences: what the call was about and how it ended.",
  "client_said": "The client's main points, in one or two sentences.",
  "objections": ["each objection or worry the client raised, a few words each"],
  "offer_explained": "yes | partly | no  (did the sales person clearly explain what is being offered and the price?)",
  "next_step": "What was agreed to happen next, and when. Empty if nothing was agreed.",
  "coaching": "One specific thing the sales person should do better next time. Empty if the call was handled well.",
  "worth_listening": true or false  (true only if the owner should hear it: a real opportunity, an unhappy client, a pricing dispute, or a badly handled call),
  "customer_mood": "happy | neutral | unhappy  (how the CLIENT sounded by the end of the call)",
  "mood_reason": "The one thing the client said that shows this mood. Empty if neutral.",
  "service_score": 1 to 5, or null if the transcript is too unclear to judge. Score the SALES PERSON's service on this call: 5 = greeted properly, listened, answered the question asked, was clear about offer and price, agreed a next step, stayed polite; 3 = polite but missed one or two of these; 1 = rude, dismissive, wrong information, or left the client without an answer. Judge only what is in the transcript. A short call the client ended is not the sales person's fault.,
  "complaint": true or false  (true only if the client raised a problem with our service: a campaign or screen not running, a billing or payment dispute, a missed promise, no response to earlier calls),
  "complaint_text": "The complaint in the client's terms, one sentence. Empty if complaint is false."
}
If the transcript is empty, unintelligible, or not a business call, set summary to say so, leave the other text fields empty and worth_listening false.`
