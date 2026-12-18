// src/pages/v2/TcWhatsAppV2.jsx
//
// Telecaller redesign step 2 - "WhatsApp" (design: telecaller_minimal.html wa()).
// New address /tc/whatsapp, beside the current /campaigns/inbox (unchanged).
// Chats tab: this person's assigned conversations (same rule as the inbox for a rep);
// tapping one opens it in the existing inbox (?c=id), where replies are sent.
// Templates tab: active whatsapp_templates, read only. Nothing here sends.

import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Loader2, Search, ChevronRight } from 'lucide-react'
import { isSalesNew } from '../../utils/salesTrial'
import Sheet from '../../components/tc/TcSheet'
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
const windowOpen = iso => !!iso && new Date(iso).getTime() > Date.now()
const NO_SRC = 'Not a lead yet'
const UNKNOWN_SRC = 'Source not known'   // lead exists but its source is blank or not readable
// Same filter rules as the admin inbox (CampaignInboxV2 Phase 258).
const FILTERS = [['all', 'All'], ['reply', 'Reply'], ['open', 'Open'], ['needs', 'Needs template']]
const initials = s => String(s || '?').replace(/[^A-Za-z0-9 ]/g, '').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'

export default function TcWhatsAppV2() {
  const profile = useAuthStore(s => s.profile)
  const navigate = useNavigate()
  const sales = isSalesNew(profile)
  const [pickFor, setPickFor] = useState(null)   // sales: { tpl, leads: null | [] | 'error' }
  async function pickTemplate(t) {
    const tpl = { id: t.id, name: t.name }
    setPickFor({ tpl, leads: null })
    const { data, error } = await supabase.from('leads').select('id, name, company, stage')
      .eq('assigned_to', profile.id).not('stage', 'in', '(Won,Lost)').not('phone', 'is', null)
      .order('updated_at', { ascending: false }).limit(200)
    setPickFor(cur => cur && cur.tpl.id === tpl.id ? { tpl, leads: error ? 'error' : (data || []) } : cur)
  }
  const [params] = useSearchParams()
  const convId = params.get('c')
  const [tab, setTab] = useState('chats')
  const [chats, setChats] = useState(null)
  const [previews, setPreviews] = useState({})   // conversation id -> { text, unread }
  const [tpls, setTpls] = useState(null)
  const [err, setErr] = useState('')
  const [tick, setTick] = useState(0)
  const [q, setQ] = useState('')
  const [filt, setFilt] = useState('all')
  const [src, setSrc] = useState('all')
  const [srcOf, setSrcOf] = useState({})        // lead id -> source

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
      // Where each chat's lead came from (one small read, only on this page).
      const leadIds = [...new Set((c.data || []).map(r => r.lead_id).filter(Boolean))]
      if (leadIds.length) supabase.from('leads').select('id, source').in('id', leadIds).then(({ data, error }) => {
        if (error) console.error('TC WhatsApp: lead sources', error)
        if (off || !data) return
        const m = {}; for (const l of data) m[l.id] = l.source || ''
        setSrcOf(x => ({ ...x, ...m }))
      })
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
      setPreviews(x => ({ ...x, ...map }))
    })()
    return () => { off = true }
  }, [profile?.id, tick, convId])

  // Search reaches all her chats, not only the 50 newest loaded above (number or name, on the server).
  const [found, setFound] = useState([])
  useEffect(() => {
    const sq = q.trim(), dig = sq.replace(/\D/g, '')
    const byPhone = dig.length >= 3 && dig.length === sq.replace(/[\s+()-]/g, '').length
    const name = sq.replace(/[%,()*\\]/g, '')
    if (!profile?.id || convId || (!byPhone && name.length < 2)) { setFound([]); return }
    let off = false
    const t = setTimeout(async () => {
      let qq = supabase.from('whatsapp_conversations').select('*').eq('assigned_to', profile.id)
      qq = byPhone ? qq.ilike('customer_wa_id', `%${dig}%`) : qq.ilike('customer_name', `%${name}%`)
      const { data, error } = await qq.order('last_message_at', { ascending: false, nullsFirst: false }).limit(30)
      if (off) return
      if (error) { console.error('TC WhatsApp: search', error); return }
      setFound(data || [])
      const ids = (data || []).map(c => c.id)
      const leadIds = [...new Set((data || []).map(c => c.lead_id).filter(Boolean))]
      const [pm, ls] = await Promise.all([
        ids.length ? supabase.from('whatsapp_messages').select('conversation_id, body, type, at, direction').in('conversation_id', ids).order('at', { ascending: false }).limit(300) : { data: [] },
        leadIds.length ? supabase.from('leads').select('id, source').in('id', leadIds) : { data: [] },
      ])
      if (off) return
      const p = {}
      for (const m of pm.data || []) if (!p[m.conversation_id]) p[m.conversation_id] = { text: m.body || `[${m.type || 'media'}]`, unread: m.direction === 'in' ? 1 : 0 }
      setPreviews(x => ({ ...p, ...x }))
      const m = {}; for (const l of ls.data || []) m[l.id] = l.source || ''
      setSrcOf(x => ({ ...m, ...x }))
    }, 300)
    return () => { off = true; clearTimeout(t) }
  }, [q, profile?.id, convId])

  const srcFor = c => !c.lead_id ? NO_SRC : (srcOf[c.lead_id] || UNKNOWN_SRC)
  const sources = useMemo(() => [...new Set((chats || []).map(srcFor))].sort(), [chats, srcOf])  // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => {
    const sq = q.trim().toLowerCase(), dig = sq.replace(/\D/g, '')
    const all = [...(chats || []), ...found.filter(f => !(chats || []).some(c => c.id === f.id))]
    return all.filter(c => {
      const isOpen = windowOpen(c.window_expires_at)
      if (filt === 'open' && !isOpen) return false
      if (filt === 'needs' && isOpen) return false
      if (filt === 'reply' && !(c.last_message_direction === 'in' && isOpen)) return false
      if (src !== 'all' && srcFor(c) !== src) return false
      if (!sq) return true
      if (String(c.customer_name || '').toLowerCase().includes(sq)) return true
      if (String(previews[c.id]?.text || '').toLowerCase().includes(sq)) return true
      return dig.length >= 3 && String(c.customer_wa_id || '').replace(/\D/g, '').includes(dig)
    })
  }, [chats, found, previews, q, filt, src, srcOf])  // eslint-disable-line react-hooks/exhaustive-deps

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
            {chats.length > 0 && <>
              <div className="search"><Search size={18} strokeWidth={1.6} aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, number or message" aria-label="Search chats" /></div>
              {sales && <div className="chips" role="group" aria-label="Lead came from">
                {['all', ...sources].map(s => <button key={s} type="button" className={`chip${src === s ? ' on' : ''}`} aria-pressed={src === s} onClick={() => setSrc(s)}>{s === 'all' ? 'All sources' : s}</button>)}
              </div>}
              <div className="chips" role="group" aria-label="Filter chats">
                {FILTERS.map(([k, l]) => <button key={k} type="button" className={`chip${filt === k ? ' on' : ''}`} aria-pressed={filt === k} onClick={() => setFilt(k)}>{l}</button>)}
              </div>
              {!sales && <>
              <label className="fl" htmlFor="tc-wa-src">Lead came from</label>
              <select id="tc-wa-src" className="tin" value={src} onChange={e => setSrc(e.target.value)}>
                <option value="all">All sources</option>
                {sources.map(s => <option key={s} value={s}>{s}</option>)}
              </select></>}
            </>}
            {chats.length === 0 ? <div className="list"><div className="row"><div className="tx"><span>No chats assigned to you yet.</span></div></div></div>
              : shown.length === 0 ? <div className="list"><div className="row"><div className="tx"><b>No chats found</b><span>{q ? `Nothing matches "${q}".` : 'No chats with this filter.'}</span></div><button type="button" className="sec" style={{ width: 'auto', padding: '0 14px', height: 44, flex: 'none' }} onClick={() => { setQ(''); setFilt('all'); setSrc('all') }}>Show all</button></div></div>
              : <div className="list">{shown.map(c => {
                  const name = c.customer_name || fmtPhone(c.customer_wa_id)
                  const unread = c.last_message_direction === 'in' ? Math.max(1, previews[c.id]?.unread || 1) : 0
                  const open = () => navigate(`/tc/whatsapp?c=${c.id}`)
                  return (
                    <div key={c.id} className="row tap" role="link" tabIndex={0} onClick={open} onKeyDown={e => { if (e.key === 'Enter') open() }}>
                      <div className="ini t-int" style={{ width: 44, height: 44, fontSize: 15 }}>{initials(name)}</div>
                      <div className="tx"><b>{name}</b><span className="one">{previews[c.id]?.text || '…'}</span>
                        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}><i className={`tag sm ${windowOpen(c.window_expires_at) ? 't-int' : 't-cb'}`} style={{ fontStyle: 'normal', whiteSpace: 'nowrap' }}>{windowOpen(c.window_expires_at) ? 'Open' : 'Needs template'}</i><i className="tag sm t-new" style={{ fontStyle: 'normal', whiteSpace: 'nowrap' }}>{srcFor(c)}</i></span></div>
                      <div className="rt">{when(c.last_message_at || c.last_inbound_at)}{unread > 0 && <><br /><span className="unread" aria-label={`${unread} new`}>{unread > 9 ? '9+' : unread}</span></>}</div>
                    </div>
                  )
                })}</div>}
            {!sales && <p className="lead-in" style={{ marginTop: 12 }}>You can reply freely within 24 hours of their last message. After that, send a template.</p>}
          </>
        : tpls.error ? <div className="err" role="alert">Could not load templates: {tpls.error}<button type="button" onClick={() => setTick(t => t + 1)}>Try again</button></div>
        : tpls.length === 0 ? <div className="list"><div className="row"><div className="tx"><span>No templates yet.</span></div></div></div>
        : <div className="list">{tpls.map(t => (
            <div key={t.id} className="row">
              <div className="tx"><b>{t.name}</b><span style={{ whiteSpace: 'normal', display: 'block' }}>{t.body}</span></div>
              <button type="button" className="sec" style={{ width: 64, height: 40, flex: 'none' }} onClick={() => sales ? pickTemplate(t) : navigate('/tc/leads', { state: { tpl: { id: t.id, name: t.name } } })} aria-label={`Use ${t.name}: pick a lead`}>Use</button>
            </div>
          ))}</div>}
      {sales && pickFor && (
        <Sheet open onClose={() => setPickFor(null)} title="Send to which client?">
          <div className="tcn tcl-sheet">
            <p className="lead-in" style={{ marginTop: 0 }}>Template: <b>{pickFor.tpl.name}</b></p>
            {pickFor.leads === null ? <div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /><span>Loading…</span></div>
              : pickFor.leads === 'error' ? <div className="err" role="alert">Could not load your leads.<button type="button" onClick={() => pickTemplate(pickFor.tpl)}>Try again</button></div>
              : pickFor.leads.length === 0 ? <p className="lead-in">No open leads with a phone number.</p>
              : <div className="list">{pickFor.leads.map(l => (
                  <button key={l.id} type="button" className="row tap" style={{ width: '100%', textAlign: 'left' }} onClick={() => { const tpl = pickFor.tpl; setPickFor(null); navigate(`/tc/lead/${l.id}`, { state: { tpl } }) }}>
                    <div className="tx"><b>{l.name || l.company || 'Lead'}</b><span className="one">{l.company && l.name ? l.company : (l.stage === 'QuoteSent' ? 'Quote sent' : l.stage)}</span></div>
                    <span className="chev"><ChevronRight size={18} strokeWidth={1.6} /></span>
                  </button>))}</div>}
          </div>
        </Sheet>
      )}
    </div>
  )
}
