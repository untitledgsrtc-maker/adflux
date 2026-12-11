// src/components/tc/TcChat.jsx
//
// Telecaller redesign: one WhatsApp chat (opened from /tc/whatsapp?c=<id>), in the /tc look.
// Same data and send paths as the admin inbox (CampaignInboxV2), nothing new on the server:
// reads whatsapp_conversations + whatsapp_messages (RLS: own threads), replies via
// POST /api/wa/send inside the 24h window, approved templates via POST /api/wa/send-template
// after it. Both endpoints re-check role, ownership, window and opt-out.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2, FileText, Send, AlertTriangle } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { toastError, toastSuccess } from '../v2/Toast'
import { istTodayISO, istTodayPlusDays } from '../../utils/istDate'
import TcBar from './TcBar'

// Same four standalone templates the inbox offers when the window is closed.
const TPLS = [
  { key: 'positive', label: 'Thank you + brochure' },
  { key: 'neutral', label: 'Follow-up + brochure' },
  { key: 'nurture', label: 'Stay in touch' },
  { key: 'negative', label: 'Polite sign-off' },
]
const ATTACH_RE = /\n*\(attachment: ([^)]+)\)\s*$/   // server appends this to the logged text
const dayOf = iso => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const timeOf = iso => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).toUpperCase()
function dayLabel(iso) {
  const d = dayOf(iso)
  if (d === istTodayISO()) return 'Today'
  if (d === istTodayPlusDays(-1)) return 'Yesterday'
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
}
const windowOpen = iso => !!iso && new Date(iso).getTime() > Date.now()
function windowLeft(iso) {
  const s = (new Date(iso).getTime() - Date.now()) / 1000
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m left`
}
const fmtPhone = w => { const d = String(w || '').replace(/\D/g, ''); return d.length === 12 && d.startsWith('91') ? `+91 ${d.slice(2, 7)} ${d.slice(7)}` : d ? `+${d}` : '' }

async function postJson(url, body) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.access_token) throw new Error('Session expired. Please sign in again.')
  const resp = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify(body) })
  const data = await resp.json().catch(() => ({}))
  return { ok: resp.ok, status: resp.status, data }
}

export default function TcChat({ convId }) {
  const navigate = useNavigate()
  const [conv, setConv] = useState(null)
  const [msgs, setMsgs] = useState(null)
  const [err, setErr] = useState('')
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const sendingRef = useRef(false)   // same-tick ghost-click latch (CLAUDE.md §47)
  const endRef = useRef(null)

  const sigRef = useRef('')
  const load = useCallback(async (silent = false) => {
    const msgQ = cols => supabase.from('whatsapp_messages').select(cols)
      .eq('conversation_id', convId).order('at', { ascending: true }).limit(500)
    let [c, m] = await Promise.all([
      supabase.from('whatsapp_conversations').select('*').eq('id', convId).maybeSingle(),
      msgQ('id, direction, type, body, status, at, media_id, media_url, error_detail'),
    ])
    // Same fallback as the inbox: a DB without these newer columns still shows the chat.
    if (m.error && /error_detail|media_url/i.test(m.error.message || '')) m = await msgQ('id, direction, type, body, status, at, media_id')
    if (silent && (c.error || m.error || !c.data)) return   // a background refresh never replaces the open chat with an error
    const e = c.error || m.error
    if (e) { setErr(e.message); return }
    if (!c.data) { setErr('This chat was not found, or it is not assigned to you.'); return }
    setErr(''); setConv(c.data)
    const rows = m.data || []
    const sig = rows.map(r => `${r.id}:${r.status || ''}`).join('|')
    if (!(silent && sig === sigRef.current)) { sigRef.current = sig; setMsgs(rows) }   // skip re-render when nothing changed
  }, [convId])

  useEffect(() => {
    load()
    const t = setInterval(() => { if (!document.hidden) load(true) }, 15000)
    return () => clearInterval(t)
  }, [load])
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }) }, [msgs?.length])

  async function run(fn) {
    if (sendingRef.current) return
    sendingRef.current = true; setSending(true)
    try { await fn() } catch (e) { toastError(e, 'Could not send.') } finally { sendingRef.current = false; setSending(false) }
  }
  const sendReply = () => run(async () => {
    const text = draft.trim()
    if (!text) return
    const r = await postJson('/api/wa/send', { conversation_id: convId, text })
    if (!r.ok) throw new Error(r.data?.detail || r.data?.error || `Send failed (${r.status})`)
    setDraft(''); await load(true)
  })
  const sendTemplate = key => run(async () => {
    const r = await postJson('/api/wa/send-template', { lead_id: conv.lead_id, template_key: key })
    if (!r.ok) throw new Error(r.data?.error === 'already_sent_today' ? 'Already messaged this lead in the last 24 hours.' : (r.data?.detail || r.data?.error || `Send failed (${r.status})`))
    toastSuccess('Sent from the company number. Their reply re-opens the chat.')
    // The template can land in a sibling chat (marketing number): open that one.
    const landed = r.data?.conversation_id
    if (landed && landed !== convId) navigate(`/tc/whatsapp?c=${landed}`, { replace: true })
    else await load(true)
  })

  const back = ['/tc/whatsapp', 'Back to chats']
  if (err) return <><TcBar title="Chat" back={back} /><div className="err" role="alert"><AlertTriangle size={16} strokeWidth={1.6} /><span>Could not open the chat. {err}</span><button type="button" onClick={() => load()}>Try again</button></div></>
  if (!conv || !msgs) return <><TcBar title="Chat" back={back} /><div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /><span>Loading…</span></div></>

  const open = windowOpen(conv.window_expires_at)
  const name = conv.customer_name || fmtPhone(conv.customer_wa_id) || 'Chat'
  let lastDay = ''
  return (
    <div className="wa-chat">
      <TcBar eye={conv.customer_name ? fmtPhone(conv.customer_wa_id) : 'WhatsApp'} title={name} back={back} />
      <div className={`wa-state${open ? ' on' : ''}`}>{open ? `Reply window open · ${windowLeft(conv.window_expires_at)}` : 'Reply window closed: send an approved message'}
        {conv.lead_id && <button type="button" className="linkbtn" onClick={() => navigate(`/tc/lead/${conv.lead_id}`)}>Open lead</button>}
      </div>
      <div className="wa-thread" aria-live="polite">
        {msgs.length === 0 && <div className="done"><span>No messages yet.</span></div>}
        {msgs.map(m => {
          const day = dayOf(m.at); const sep = day !== lastDay; lastDay = day
          const out = m.direction === 'out'
          const src = (m.media_url && /^https?:\/\//i.test(m.media_url)) ? m.media_url : m.media_id ? `/api/wa/media?id=${encodeURIComponent(m.media_id)}` : null
          const isImg = m.type === 'image' || m.type === 'sticker'
          const docName = (m.body || '').match(ATTACH_RE)?.[1]
          const body = src ? (m.body || '').replace(ATTACH_RE, '') : m.body
          return (
            <div key={m.id}>
              {sep && <div className="wa-day">{dayLabel(m.at)}</div>}
              <div className={`wa-b${out ? ' out' : ''}`}>
                {src && (isImg
                  ? <a href={src} target="_blank" rel="noreferrer"><img src={src} alt={m.body || 'Photo'} loading="lazy" /></a>
                  : <a className="wa-doc" href={src} target="_blank" rel="noreferrer"><FileText size={16} strokeWidth={1.6} />{docName || 'Open attachment'}</a>)}
                {body ? <div className="wa-tx">{body}</div> : !src && <div className="wa-tx"><em>[{m.type || 'media'}]</em></div>}
                <div className={`wa-meta${m.status === 'failed' ? ' bad' : ''}`}>{timeOf(m.at)}{out && m.status && ` · ${m.status === 'failed' ? `Not sent${m.error_detail ? `: ${m.error_detail}` : ''}` : m.status}`}</div>
              </div>
            </div>
          )
        })}
        <div ref={endRef} />
      </div>
      {open ? (
        <div className="wa-compose">
          <textarea value={draft} onChange={e => setDraft(e.target.value)} rows={2} placeholder="Type a reply" aria-label="Reply" maxLength={4000} />
          <button type="button" className="cta" disabled={sending || !draft.trim()} onClick={sendReply} aria-label="Send reply">
            {sending ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : <Send size={18} strokeWidth={1.6} />}
          </button>
        </div>
      ) : conv.lead_id ? (
        <div className="wa-tpl">
          <p>Send an approved message from the company number. Their reply re-opens the chat.</p>
          <div className="wa-tpl-grid">
            {TPLS.map(t => <button key={t.key} type="button" className="sec" disabled={sending} onClick={() => sendTemplate(t.key)}>{t.label}</button>)}
          </div>
        </div>
      ) : <p className="lead-in" style={{ marginTop: 12 }}>The reply window is closed and this chat has no lead linked, so a message cannot be sent from here.</p>}
    </div>
  )
}
