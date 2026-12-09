// src/pages/v2/TcLeadV2.jsx
//
// Telecaller redesign - lead page (design: telecaller_minimal.html lead()). New address
// /tc/lead/:id. Call uses the shared /tc call chain (useTcCallChain); WhatsApp, note,
// follow-up and the flag switches reuse the old lead page's components and writes.
// Tools the new page does not draw yet (meeting, presentation, email, visiting card,
// upload) open the full lead page /leads/:id, which stays as it is.

import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  Phone, MessageCircle, FileText, MoreHorizontal, Clock, Repeat, Plus, StickyNote, CalendarDays,
  Presentation, Mail, Contact, Share2, PhoneOff, ChevronRight, Loader2, MapPin, Trash2,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import TcBar from '../../components/tc/TcBar'
import Modal from '../../components/v2/primitives/Modal'
import WhatsAppSendModal from '../../components/leads/WhatsAppSendModal'
import LogActivityModal from '../../components/leads/LogActivityModal'
import useTcCallChain from '../../hooks/useTcCallChain'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { STAGE_LABELS } from '../../hooks/useLeads'
import { pushToast, toastError, toastSuccess } from '../../components/v2/Toast'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { istTodayISO, istTodayPlusDays } from '../../utils/istDate'
import '../../styles/tc-new.css'

const initials = n => String(n || '').replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'
const PICKED = { positive: 'interested', negative: 'not interested', no_answer: 'not answered', callback: 'call later', neutral: 'maybe' }
const TYPE = { call: 'Call', whatsapp: 'WhatsApp', meeting: 'Meeting', site_visit: 'Site visit', note: 'Note', email: 'Email', status_change: 'Stage changed', quote: 'Quote', lead_added: 'Lead added' }
const ICON = { call: Phone, whatsapp: MessageCircle, meeting: MapPin, site_visit: MapPin, note: StickyNote, email: Mail, status_change: Repeat, quote: FileText, lead_added: Plus }
const HEAT = { hot: 'Hot', warm: 'Warm', cold: 'Cold' }

function ago(iso) {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  if (m < 1440) return `${Math.round(m / 60)} h ago`
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
}
// Call notes are saved as 'Call · Call later — cna'; the row title already says the outcome, so show only what they said.
function said(n) {
  const t = String(n || '').replace(/^Call\s*·\s*[^—·]*[—·]?\s*/, '').trim()   // 'Call · Label — words' or 'Call · Label · words'
  return t && t !== n?.trim() ? `\u201C${t}\u201D` : t
}
// 919725629500 -> 97256 29500 (as the design shows numbers)
function showPhone(p) {
  const d = String(p || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '')
  return d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : p
}
function dueLabel(d, t) {
  const day = d === istTodayISO() ? 'today' : d === istTodayPlusDays(1) ? 'tomorrow'
    : new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  if (!t) return day
  const [h, m] = t.split(':').map(Number)
  return `${day}, ${(h % 12) || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

export default function TcLeadV2() {
  const { id } = useParams()
  const profile = useAuthStore(s => s.profile)
  const location = useLocation()
  const tpl = location.state?.tpl || null   // template picked on WhatsApp > Templates
  const navigate = useNavigate()
  const [lead, setLead] = useState(null)
  const [hist, setHist] = useState([])
  const [fu, setFu] = useState(null)
  const [score, setScore] = useState(null)
  const [err, setErr] = useState('')
  const [more, setMore] = useState(false)
  const [waOpen, setWaOpen] = useState(false)
  const [logType, setLogType] = useState(null)   // 'note' | 'followup'
  const [busy, setBusy] = useState(false)

  async function load() {
    const { data: l, error } = await supabase.from('leads').select('*').eq('id', id).maybeSingle()
    // a failed background refresh keeps the loaded lead (and the call outcome box) on screen
    if (error || !l) { if (lead?.id !== id || !l && !error) setErr(error?.message || 'This lead could not be found.'); return }
    setErr(''); setLead(l)
    const [a, s, q, f, sc] = await Promise.all([
      supabase.from('lead_activities').select('id, activity_type, outcome, notes, created_at').eq('lead_id', id).neq('activity_type', 'status_change').order('created_at', { ascending: false }).limit(40),
      supabase.from('lead_stage_log').select('id, old_stage, new_stage, lost_reason, changed_at').eq('lead_id', id).order('changed_at', { ascending: false }).limit(40),
      supabase.from('quotes').select('id, quote_number, created_at').eq('lead_id', id).order('created_at', { ascending: false }).limit(10),
      supabase.from('follow_ups').select('follow_up_date, follow_up_time, note').eq('lead_id', id).eq('is_done', false).order('follow_up_date').order('follow_up_time').limit(1),
      supabase.from('lead_scores').select('score').eq('lead_id', id).maybeSingle(),
    ])
    const st = n => STAGE_LABELS[n] || n
    const rows = [
      ...(a.data || []).map(r => ({ id: r.id, t: r.activity_type, at: r.created_at,
        title: r.activity_type === 'call' && PICKED[r.outcome] ? `Call · ${PICKED[r.outcome]}` : (TYPE[r.activity_type] || 'Activity'), d: said(r.notes) })),
      ...(s.data || []).map(r => ({ id: 's' + r.id, t: 'status_change', at: r.changed_at, title: 'Stage changed',
        d: `${r.old_stage ? st(r.old_stage) + ' to ' : ''}${st(r.new_stage)}${r.lost_reason ? ' · ' + r.lost_reason : ''}` })),
      ...(q.data || []).map(r => ({ id: 'q' + r.id, t: 'quote', at: r.created_at, title: 'Quote made', d: r.quote_number })),
      { id: 'added', t: 'lead_added', at: l.created_at, title: 'Lead added', d: l.source ? `From ${l.source}` : '' },
    ].filter(r => r.at).sort((x, y) => Date.parse(y.at) - Date.parse(x.at))
    setHist(rows); setFu(f.data?.[0] || null); setScore(sc.data?.score ?? null)
  }
  useEffect(() => { load() /* eslint-disable-next-line */ }, [id])
  // came from WhatsApp > Templates > Use: open the send box once the lead is loaded
  useEffect(() => {
    if (!tpl || lead?.id !== id) return
    if (!lead.wa_opt_out) setWaOpen(true)
    // open once: drop the template from the browser entry so a refresh / back does not reopen it.
    // (window.history, not navigate(): a router navigation remounts this page and closes the box)
    window.history.replaceState({ ...window.history.state, usr: null }, '')
    /* eslint-disable-next-line */
  }, [tpl?.id, lead?.id])
  useAutoRefresh(load, { enabled: !!profile?.id, userId: profile?.id })
  const { quickLogCall, callModals } = useTcCallChain({ onSaved: load })

  async function setFlag(field) {
    if (busy) return
    setBusy(true)
    const next = !lead[field]
    const patch = field === 'do_not_call'
      ? { do_not_call: next, dnc_at: next ? new Date().toISOString() : null, updated_at: new Date().toISOString() }
      : { wa_opt_out: next, updated_at: new Date().toISOString() }
    const { error } = await supabase.from('leads').update(patch).eq('id', lead.id)
    setBusy(false)
    if (error) toastError(error, 'Could not change this setting.')
    else setLead(x => ({ ...x, ...patch }))
  }
  async function remove() {
    setMore(false)
    const ok = await confirmDialog({ title: 'Delete this lead?', message: `Permanently delete "${lead.name || lead.company || 'this lead'}" and all its history. This cannot be undone.`, confirmLabel: 'Delete', danger: true })
    if (!ok) return
    const { error } = await supabase.from('leads').delete().eq('id', lead.id)
    if (error) { toastError(error, 'Could not delete the lead. ' + error.message); return }
    toastSuccess('Lead deleted.')
    navigate('/tc/leads')
  }
  function quote() {
    navigate('/quotes/new', { state: { prefill: {
      client_name: lead.name, client_company: lead.company || '', client_phone: lead.phone || '', client_email: lead.email || '',
      client_address: '', client_notes: lead.notes || '', lead_id: lead.id, segment: lead.segment,
    } } })
  }
  function whatsapp() {
    if (lead.wa_opt_out) { pushToast(`${lead.name || 'This lead'} asked for no WhatsApp. Turn it off under More first.`, 'danger'); return }
    setWaOpen(true)
  }

  const bar = <TcBar title="Lead" sub={lead ? [STAGE_LABELS[lead.stage] || lead.stage, HEAT[lead.heat]].filter(Boolean).join(' · ') : ''} back={['/tc/leads', 'Back to My leads']} backToHistory />
  if (err) return <div className="tcn pg">{bar}<div className="err">{err}<button type="button" onClick={load}>Try again</button></div></div>
  if (!lead) return <div className="tcn pg">{bar}<div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /></div></div>

  const fullPage = label => [label, () => { setMore(false); navigate(`/leads/${lead.id}`) }]
  const MORE = [
    [StickyNote, 'Add a note', () => { setMore(false); setLogType('note') }],
    [CalendarDays, ...fullPage('Book a meeting')],
    [Clock, 'Set a follow-up', () => { setMore(false); setLogType('followup') }],
    [Presentation, ...fullPage('Send presentation')],
    [Mail, ...fullPage('Send email')],
    [Contact, ...fullPage('Scan visiting card')],
    [Share2, ...fullPage('Upload a file')],
  ]
  const kv = (k, v) => <div className="kv"><span>{k}</span>{v ? <b>{v}</b> : <b className="add-t">Add</b>}</div>

  return (
    <div className="tcn pg">
      {bar}
      <div className="lhead">
        <div className="ini" style={{ background: 'var(--tint-blue)', color: 'var(--v2-blue)' }}>{initials(lead.name || lead.company)}</div>
        <div><h2>{lead.name || lead.company || 'Lead'}</h2>
          <p>{[lead.phone && <span className="num" key="p">{showPhone(lead.phone)}</span>, lead.city, lead.source].filter(Boolean).reduce((a, x, i) => i ? [...a, ' · ', x] : [x], [])}</p></div>
      </div>
      <button type="button" className="cta" onClick={() => quickLogCall(lead)} disabled={lead.do_not_call}>
        <Phone size={18} strokeWidth={1.6} />{lead.do_not_call ? 'Do not call is on' : 'Call'}
      </button>
      <div className="lacts">
        <button type="button" onClick={whatsapp}><MessageCircle size={16} strokeWidth={1.6} />WhatsApp</button>
        <button type="button" onClick={quote}><FileText size={16} strokeWidth={1.6} />Quote</button>
        <button type="button" onClick={() => setMore(true)} aria-label="More actions"><MoreHorizontal size={16} strokeWidth={1.6} />More</button>
      </div>
      {fu && (
        <div className="nextfu"><Clock size={18} strokeWidth={1.6} />
          <div><b>Call back {dueLabel(fu.follow_up_date, fu.follow_up_time?.slice(0, 5))}</b>{fu.note && <span>{fu.note}</span>}</div>
        </div>
      )}
      <div className="sh"><b>History</b><span>{Math.min(hist.length, 30)}</span></div>
      <div className="list">
        {hist.slice(0, 30).map(r => {
          const Icon = ICON[r.t] || StickyNote
          return (
            <div className="row" key={r.id}>
              <span className="mic"><Icon size={16} strokeWidth={1.6} /></span>
              <div className="tx"><b>{r.title}</b>{r.d && <span className="one">{r.d}</span>}</div>
              <div className="rt">{ago(r.at)}</div>
            </div>
          )
        })}
      </div>
      <details className="ldet">
        <summary>Details<ChevronRight size={16} strokeWidth={1.6} className="chev" /></summary>
        {kv('Company', lead.company)}{kv('Email', lead.email)}{kv('Industry', lead.industry)}
        {kv('Created', new Date(lead.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }))}
        {kv('Segment', lead.segment === 'GOVERNMENT' ? 'Government' : 'Private')}
        {score != null && kv('Lead score', <span className="num">{score}</span>)}
        <button type="button" className="linkbtn" onClick={() => navigate(`/leads/${lead.id}`)}>Edit details on the full lead page</button>
      </details>

      <Modal open={more} onClose={() => setMore(false)} title="More" size="sm">
        <div className="tcn">
          <div className="list menu">
            {MORE.map(([Icon, label, fn]) => (
              <button type="button" key={label} className="row mrow" onClick={fn}>
                <span className="mic"><Icon size={16} strokeWidth={1.6} /></span><b>{label}</b><ChevronRight size={16} strokeWidth={1.6} className="chev" />
              </button>
            ))}
            {[[PhoneOff, 'Do not call', 'do_not_call'], [MessageCircle, 'No WhatsApp', 'wa_opt_out']].map(([Icon, label, f]) => (
              <button type="button" key={f} className="row mrow" disabled={busy} onClick={() => setFlag(f)} role="switch" aria-checked={!!lead[f]}>
                <span className="mic"><Icon size={16} strokeWidth={1.6} /></span><b>{label}</b><span className={`cnt${lead[f] ? ' on' : ''}`}>{lead[f] ? 'On' : 'Off'}</span>
              </button>
            ))}
          </div>
          <button type="button" className="signout" style={{ marginTop: 12 }} onClick={remove}><Trash2 size={16} strokeWidth={1.6} />Delete lead</button>
        </div>
      </Modal>
      <WhatsAppSendModal open={waOpen} lead={lead} initialTemplateId={tpl?.id} onClose={() => setWaOpen(false)} onSent={() => { setWaOpen(false); load() }} />
      {logType && (
        <LogActivityModal lead={lead} type="note" focusFollowup={logType === 'followup'}
          onClose={() => setLogType(null)} onSaved={() => { setLogType(null); load() }} />
      )}
      {callModals}
    </div>
  )
}
