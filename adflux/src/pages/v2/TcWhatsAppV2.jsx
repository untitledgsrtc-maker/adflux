// src/pages/v2/TcWhatsAppV2.jsx
//
// Telecaller redesign step 2 - "WhatsApp" (design: telecaller_minimal.html wa()).
// New address /tc/whatsapp, beside the current /campaigns/inbox (unchanged).
// Chats tab: this person's assigned conversations (same rule as the inbox for a rep);
// tapping one opens it in the existing inbox (?c=id), where replies are sent.
// Templates tab: active whatsapp_templates, read only. Nothing here sends.

import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { istTodayISO, istTodayPlusDays } from '../../utils/istDate'
import TcBar from '../../components/tc/TcBar'
import TcChat from '../../components/tc/TcChat'
import '../../styles/tc-new.css'

const dayOf = iso => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
function when(iso) {
  if (!iso) return ''
  const d = dayOf(iso)
  if (d === istTodayISO()) return new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).replace(/\b(am|pm)\b/, s => s.toUpperCase())
  if (d === istTodayPlusDays(-1)) return 'Yesterday'
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
}
const fmtPhone = w => { const d = String(w || '').replace(/\D/g, ''); return d.length === 12 && d.startsWith('91') ? `+91 ${d.slice(2, 7)} ${d.slice(7)}` : d ? `+${d}` : 'Unknown' }
const initials = s => String(s || '?').replace(/[^A-Za-z0-9 ]/g, '').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'

export default function TcWhatsAppV2() {
  const profile = useAuthStore(s => s.profile)
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const convId = params.get('c')
  const [tab, setTab] = useState('chats')
  const [chats, setChats] = useState(null)
  const [previews, setPreviews] = useState({})   // conversation id -> { text, unread }
  const [tpls, setTpls] = useState(null)
  const [err, setErr] = useState('')
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!profile?.id || convId) return   // chat open: the list loads when she comes back
    let off = false
    ;(async () => {
      const [c, t] = await Promise.all([
        supabase.from('whatsapp_conversations').select('*').eq('assigned_to', profile.id)
          .order('last_message_at', { ascending: false, nullsFirst: false }).limit(50),
        supabase.from('whatsapp_templates').select('id, name, body, display_order').eq('is_active', true)
          .order('display_order', { ascending: true }),
      ])
      if (off) return
      if (c.error) { setErr(c.error.message); return }
      setErr(''); setChats(c.data || []); setTpls(t.error ? { error: t.error.message } : (t.data || []))
      const ids = (c.data || []).map(r => r.id)
      if (!ids.length) return
      const by = {}
      const add = list => { for (const m of list || []) (by[m.conversation_id] ||= []).push(m) }
      const sel = 'conversation_id, body, type, at, direction'
      const { data: pm } = await supabase.from('whatsapp_messages').select(sel)
        .in('conversation_id', ids).order('at', { ascending: false }).limit(500)
      add(pm)
      // a busy chat can fill the batch: fetch the last few for any chat it left out
      const missing = ids.filter(id => !by[id])
      if (missing.length) (await Promise.all(missing.map(id => supabase.from('whatsapp_messages').select(sel)
        .eq('conversation_id', id).order('at', { ascending: false }).limit(10)))).forEach(r => add(r.data))
      if (off) return
      const map = {}
      for (const id of ids) {
        const list = by[id] || []
        if (!list.length) continue
        const firstOut = list.findIndex(m => m.direction === 'out')
        map[id] = { text: list[0].body || `[${list[0].type || 'media'}]`, unread: firstOut === -1 ? list.length : firstOut }
      }
      setPreviews(map)
    })()
    return () => { off = true }
  }, [profile?.id, tick, convId])

  // An open chat shows in the /tc look on this same page (was: the admin inbox).
  if (convId) return <div className="tcn pg"><TcChat key={convId} convId={convId} /></div>

  return (
    <div className="tcn pg">
      <TcBar title="WhatsApp" back={['/tc/me', 'Back to Me']} />
      <div className="seg" role="tablist" aria-label="Chats or templates">
        {[['chats', 'Chats'], ['tpl', 'Templates']].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {err ? <div className="err" role="alert">Could not load WhatsApp: {err}<button type="button" onClick={() => setTick(t => t + 1)}>Try again</button></div>
        : chats === null ? <div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /><span>Loading…</span></div>
        : tab === 'chats' ? <>
            {chats.length === 0 ? <div className="list"><div className="row"><div className="tx"><span>No chats assigned to you yet.</span></div></div></div>
              : <div className="list">{chats.map(c => {
                  const name = c.customer_name || fmtPhone(c.customer_wa_id)
                  const unread = c.last_message_direction === 'in' ? Math.max(1, previews[c.id]?.unread || 1) : 0
                  const open = () => navigate(`/tc/whatsapp?c=${c.id}`)
                  return (
                    <div key={c.id} className="row tap" role="link" tabIndex={0} onClick={open} onKeyDown={e => { if (e.key === 'Enter') open() }}>
                      <div className="ini t-int" style={{ width: 44, height: 44, fontSize: 15 }}>{initials(name)}</div>
                      <div className="tx"><b>{name}</b><span className="one">{previews[c.id]?.text || '…'}</span></div>
                      <div className="rt">{when(c.last_message_at || c.last_inbound_at)}{unread > 0 && <><br /><span className="unread" aria-label={`${unread} new`}>{unread > 9 ? '9+' : unread}</span></>}</div>
                    </div>
                  )
                })}</div>}
            <p className="lead-in" style={{ marginTop: 12 }}>You can reply freely within 24 hours of their last message. After that, send a template.</p>
          </>
        : tpls.error ? <div className="err" role="alert">Could not load templates: {tpls.error}<button type="button" onClick={() => setTick(t => t + 1)}>Try again</button></div>
        : tpls.length === 0 ? <div className="list"><div className="row"><div className="tx"><span>No templates yet.</span></div></div></div>
        : <div className="list">{tpls.map(t => (
            <div key={t.id} className="row">
              <div className="tx"><b>{t.name}</b><span style={{ whiteSpace: 'normal', display: 'block' }}>{t.body}</span></div>
              <button type="button" className="sec" style={{ width: 64, height: 40, flex: 'none' }} onClick={() => navigate('/tc/leads', { state: { tpl: { id: t.id, name: t.name } } })} aria-label={`Use ${t.name}: pick a lead`}>Use</button>
            </div>
          ))}</div>}
    </div>
  )
}
