// src/pages/v2/TcLeadV2.jsx
//
// Telecaller redesign - lead page (design: telecaller_minimal.html lead()). New address
// /tc/lead/:id. Call uses the shared /tc call chain (useTcCallChain); WhatsApp, note,
// follow-up and the flag switches reuse the old lead page's components and writes.
// Tools the new page does not draw yet (meeting, email, visiting card, upload) open the
// full lead page /leads/:id, which stays as it is. Presentation opens /present/:id and
// comes back here. Desktop (>=1000px): header row + history left, call-back / buying
// chance / note + details right (design: tc_lead_page_minimal.html).

import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  Phone, MessageCircle, FileText, MoreHorizontal, Clock, Repeat, Plus, StickyNote, CalendarDays,
  Presentation, Mail, Contact, Share2, ChevronRight, ChevronDown, Loader2, MapPin, Trash2, Eye, MessageSquare,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import TcBar from '../../components/tc/TcBar'
import Modal from '../../components/tc/TcSheet'   // bottom sheet, same props as primitives/Modal
import WhatsAppSendModal from '../../components/leads/WhatsAppSendModal'
import LogActivityModal from '../../components/leads/LogActivityModal'
import useTcCallChain from '../../hooks/useTcCallChain'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { STAGE_LABELS } from '../../hooks/useLeads'
import { pushToast, toastError, toastSuccess } from '../../components/v2/Toast'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { istTodayISO, istTodayPlusDays } from '../../utils/istDate'
import { formatCurrency } from '../../utils/formatters'
import { buyingChance } from '../../utils/buyingChance'
import { scheduleFollowUpAlarm } from '../../utils/scheduleFollowUpAlarm'
import { closeMeetingBooking } from '../../utils/tcFollowUpActions'
import { isSalesNew } from '../../utils/salesTrial'
import '../../styles/tc-new.css'

const initials = n => String(n || '').replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'
const PICKED = { positive: 'Interested', negative: 'Not interested', no_answer: 'Not answered', callback: 'Busy, call later', neutral: 'Maybe' }
const TYPE = { call: 'Call', whatsapp: 'WhatsApp', meeting: 'Meeting', site_visit: 'Site visit', note: 'Note', email: 'Email', status_change: 'Stage changed', quote: 'Quote', lead_added: 'Lead added' }
const ICON = { presentation: Presentation, call: Phone, whatsapp: MessageCircle, meeting: MapPin, site_visit: MapPin, note: StickyNote, email: Mail, status_change: Repeat, quote: FileText, lead_added: Plus }
const HEAT = { hot: 'Hot', warm: 'Warm', cold: 'Cold' }
const BAND = { Hot: 'var(--v2-green)', Warm: 'var(--v2-amber)', Cold: 'var(--v2-rose)' }
const mmss = s => `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`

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
  const [chance, setChance] = useState(null)
  const [whyOpen, setWhyOpen] = useState(false)
  const [allHist, setAllHist] = useState(false)
  const [err, setErr] = useState('')
  const [more, setMore] = useState(false)
  const [waOpen, setWaOpen] = useState(false)
  const [logType, setLogType] = useState(null)   // 'note' | 'followup'
  const [busy, setBusy] = useState(false)
  const [edit, setEdit] = useState(null)   // { company, email, city, industry } while the Edit details sheet is open
  const [meetFu, setMeetFu] = useState(null)   // today's open meeting booking on this lead (design: I'm here replaces Call)
  const [here, setHere] = useState(false)
  const [meet, setMeet] = useState(null)   // { date, time, note } while the Book a meeting sheet is open
  const [sheetErr, setSheetErr] = useState('')
  const sheetRef = useRef(false)           // same-tick double-tap latch (CLAUDE.md section 47)

  const runRef = useRef(0)
  async function load() {
    const run = ++runRef.current   // a slower older run must not overwrite a newer one
    const { data: l, error } = await supabase.from('leads').select('*').eq('id', id).maybeSingle()
    // a failed background refresh keeps the loaded lead (and the call outcome box) on screen
    if (error || !l) { if (lead?.id !== id || !l && !error) setErr(error?.message || 'This lead could not be found.'); return }
    setErr(''); setLead(l)
    const [a, s, q, f, cl, ps, qb, hx, mf] = await Promise.all([
      supabase.from('lead_activities').select('id, activity_type, outcome, notes, created_at').eq('lead_id', id).neq('activity_type', 'status_change').order('created_at', { ascending: false }).limit(40),
      supabase.from('lead_stage_log').select('id, old_stage, new_stage, lost_reason, changed_at').eq('lead_id', id).order('changed_at', { ascending: false }).limit(40),
      supabase.from('quotes').select('id, quote_number, created_at, created_by, sales_person_name, total_amount').eq('lead_id', id).order('created_at', { ascending: false }).limit(10),
      supabase.from('follow_ups').select('follow_up_date, follow_up_time, note').eq('lead_id', id).eq('is_done', false).order('follow_up_date').order('follow_up_time').limit(1),
      // own rows (RLS); fallback when the Phase 807 lookup returns null
      supabase.from('call_logs').select('duration_seconds, call_at, direction').eq('lead_id', id).gte('duration_seconds', 10).order('call_at', { ascending: false }).limit(200),
      supabase.from('presentation_sessions').select('id, duration_seconds, ended_at').eq('lead_id', id).order('ended_at', { ascending: false }).limit(20),
      // quotes another rep made on HER lead: read-only for the lead's current owner (Phase 344 RPCs)
      supabase.rpc('get_lead_quotes_brief', { p_lead_id: id }),
      // every rep's calls + presentations on this lead, for its current owner (Phase 807); own rows if it answers null
      supabase.rpc('get_lead_history_extras', { p_lead_id: id }),
      supabase.from('follow_ups').select('id, follow_up_date, note').eq('lead_id', id).eq('is_done', false).eq('follow_up_date', istTodayISO()).ilike('note', 'Meeting%').limit(1),
    ])
    const callRows = hx.data?.calls || cl.data || []
    const presRows = hx.data?.presentations || ps.data || []
    const ownIds = new Set((q.data || []).map(r => r.id))
    const others = await Promise.all((qb.data || []).filter(b => !ownIds.has(b.id)).slice(0, 10)
      .map(b => supabase.rpc('get_lead_quote', { p_ref: b.id }).then(r => r.data)))
    const quotes = [...(q.data || []), ...others.filter(Boolean)]
    const st = n => STAGE_LABELS[n] || n
    // shortcut: a call row and its call log are matched by time (within 10 min); there is no id link between them
    const talk = at => { const c = callRows.find(c => c.direction !== 'missed' && Math.abs(Date.parse(c.call_at) - Date.parse(at)) < 6e5); return c ? mmss(c.duration_seconds) : null }
    const rows = [
      ...(a.data || []).map(r => ({ id: r.id, t: r.activity_type, at: r.created_at,
        title: r.activity_type === 'call' && PICKED[r.outcome] ? `Call · ${PICKED[r.outcome]}` : (TYPE[r.activity_type] || 'Activity'),
        d: [said(r.notes), r.activity_type === 'call' && talk(r.created_at)].filter(Boolean).join(' · ') })),
      ...(s.data || []).map(r => ({ id: 's' + r.id, t: 'status_change', at: r.changed_at, title: 'Stage changed',
        d: `${r.old_stage ? st(r.old_stage) + ' to ' : ''}${st(r.new_stage)}${r.lost_reason ? ' · ' + r.lost_reason : ''}` })),
      ...quotes.map(r => {
        const mine = r.created_by === profile?.id || ['admin', 'co_owner'].includes(profile?.role)
        return { id: 'q' + r.id, t: 'quote', at: r.created_at, quoteId: r.id, madeBy: mine ? null : (r.sales_person_name || 'someone else'),
          title: mine || !r.sales_person_name ? 'Quote made' : `Quote made · by ${r.sales_person_name}`,
          d: [r.quote_number, r.total_amount ? formatCurrency(r.total_amount) : null].filter(Boolean).join(' · ') }
      }),
      ...presRows.map(r => ({ id: 'p' + r.id, t: 'presentation', at: r.ended_at, title: r.user_name && r.user_name !== profile?.name ? `Presentation shown · by ${r.user_name}` : 'Presentation shown', d: mmss(r.duration_seconds || 0) })),
      { id: 'added', t: 'lead_added', at: l.created_at, title: 'Lead added', d: l.source ? `From ${l.source}` : '' },
    ].filter(r => r.at).sort((x, y) => Date.parse(y.at) - Date.parse(x.at))
    if (run !== runRef.current) return
    setHist(rows); setFu(f.data?.[0] || null); setMeetFu(mf.data?.[0] || null)
    const acts = a.data || [], calls = callRows.filter(c => c.direction !== 'missed')
    const calOut = acts.filter(r => r.activity_type === 'call' && r.outcome)
    const weekAgo = Date.now() - 7 * 864e5
    setChance(buyingChance({
      stage: l.stage,
      quotes: quotes.length,
      interested: calOut.some(r => r.outcome === 'positive'),
      longestTalkSec: Math.max(0, ...calls.map(c => c.duration_seconds || 0)),
      talkedLast7d: calls.some(c => Date.parse(c.call_at) >= weekAgo) || calOut.some(r => r.outcome !== 'no_answer' && Date.parse(r.created_at) >= weekAgo),
      email: acts.some(r => r.activity_type === 'email'),
      present: presRows.length > 0,
      wa: acts.some(r => r.activity_type === 'whatsapp'),
      noAnswers: calOut.filter(r => r.outcome === 'no_answer').length,
      notInterested: calOut[0]?.outcome === 'negative',   // latest picked outcome is a no
    }))
  }
  useEffect(() => { load() /* eslint-disable-next-line */ }, [id, profile?.id])   // profile: quote lock needs her id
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
    // a quote keeps its lead: the database would only blank quotes.lead_id, leaving the quote with no lead
    const { count, error: qErr } = await supabase.from('quotes').select('id', { count: 'exact', head: true }).eq('lead_id', lead.id)
    if (qErr) { toastError(qErr, 'Could not check this lead\'s quotes. Try again.'); return }
    if (count || hist.some(r => r.t === 'quote')) { pushToast('This lead has a quote, so it cannot be deleted. Mark it Lost instead.', 'danger'); return }
    const ok = await confirmDialog({ title: 'Delete this lead?', message: `Permanently delete "${lead.name || lead.company || 'this lead'}" and all its history. This cannot be undone.`, confirmLabel: 'Delete', danger: true })
    if (!ok) return
    const { error } = await supabase.from('leads').delete().eq('id', lead.id)
    if (error) { toastError(error, 'Could not delete the lead. ' + error.message); return }
    toastSuccess('Lead deleted.')
    navigate('/tc/leads')
  }
  async function saveDetails() {
    if (sheetRef.current) return
    const v = Object.fromEntries(Object.entries(edit).map(([k, x]) => [k, String(x || '').trim()]))
    if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) { setSheetErr('Check the email address.'); return }
    sheetRef.current = true; setBusy(true)
    const patch = { company: v.company || null, email: v.email || null, city: v.city || null, industry: v.industry || null, updated_at: new Date().toISOString() }
    try {
      // .select: a write the database quietly refuses returns no row, not an error
      const { data, error } = await supabase.from('leads').update(patch).eq('id', lead.id).select('id')
      if (error || !data?.length) { setSheetErr('Could not save. ' + (error?.message || 'You may not be allowed to change this lead.')); return }
      setLead(x => ({ ...x, ...patch })); setEdit(null); toastSuccess('Details saved.')
    } catch (e) { setSheetErr('Could not save. Check the internet and try again.') }
    finally { setBusy(false); sheetRef.current = false }
  }
  // Same two writes as the after-call box's Meeting choice (PostCallOutcomeModal): an open follow-up for the
  // booked time + a 'Meeting scheduled' timeline row, which the meeting counters and score leave out (section 33).
  async function saveMeeting() {
    if (sheetRef.current) return
    const { date, time } = meet, note = meet.note.trim()
    if (!date || !time) { setSheetErr('Pick the date and time.'); return }
    if (date < istTodayISO() || (date === istTodayISO() && time <= new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }))) { setSheetErr('That time has already gone. Pick a later time.'); return }
    sheetRef.current = true; setBusy(true)
    try {
    const fuRes = await supabase.from('follow_ups').insert([{ lead_id: lead.id, assigned_to: profile?.id, follow_up_date: date, follow_up_time: time, note: `Meeting \u2014 ${note || 'booked from lead page'}`, is_done: false }]).select('id, is_done')
    const fu = Array.isArray(fuRes.data) ? fuRes.data[0] : fuRes.data
    if (fuRes.error) { setSheetErr('Could not book. ' + fuRes.error.message); return }
    const { error: aErr } = await supabase.from('lead_activities').insert([{ lead_id: lead.id, activity_type: 'meeting', outcome: null, notes: `Meeting scheduled \u00B7 ${date} ${time}${note ? ' \u2014 ' + note : ''}`, created_by: profile?.id }])
    if (aErr) toastError(aErr, 'Meeting booked, but the history line did not save.')
    if (fu?.id && !fu.is_done) scheduleFollowUpAlarm({ id: fu.id, lead_id: lead.id, lead_name: lead.name || 'Lead', follow_up_date: date, follow_up_time: time, note: `Meeting \u2014 ${note || 'booked from lead page'}` }).catch(() => {})
    setMeet(null); toastSuccess(fu?.is_done ? 'This lead is closed, so no meeting reminder was set.' : 'Meeting booked.'); load()
    } catch (e) { setSheetErr('Could not book. Check the internet and try again.') }
    finally { setBusy(false); sheetRef.current = false }
  }
  function quote() {
    navigate(lead.segment === 'GOVERNMENT' ? '/quotes/new' : '/tc/quote/new', { state: { prefill: {
      client_name: lead.name, client_company: lead.company || '', client_phone: lead.phone || '', client_email: lead.email || '',
      client_address: '', client_notes: lead.notes || '', lead_id: lead.id, segment: lead.segment,
    } } })
  }
  function whatsapp() {
    if (lead.wa_opt_out) { pushToast(`${lead.name || 'This lead'} asked for no WhatsApp. Turn off No WhatsApp on this page first.`, 'danger'); return }
    setWaOpen(true)
  }

  const bar = <TcBar title="Lead" sub={lead ? [STAGE_LABELS[lead.stage] || lead.stage, lead.reopened_at && lead.stage !== 'Lost' && Date.now() - new Date(lead.reopened_at) < 30 * 864e5 ? 'Reopened' : null, chance?.band || HEAT[lead.heat]].filter(Boolean).join(' · ') : ''} back={['/tc/leads', 'Back to My leads']} backToHistory />
  if (err) return <div className="tcn pg">{bar}<div className="err">{err}<button type="button" onClick={load}>Try again</button></div></div>
  if (!lead) return <div className="tcn pg">{bar}<div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /></div></div>

  const fullPage = label => [label, () => { setMore(false); navigate(`/leads/${lead.id}`, { state: { full: true } }) }]
  const MORE = [
    [StickyNote, 'Add a note', () => { setMore(false); setLogType('note') }],
    [CalendarDays, 'Book a meeting', () => { setMore(false); setSheetErr(''); setMeet({ date: new Date(istTodayPlusDays(1) + 'T00:00:00Z').getUTCDay() === 0 ? istTodayPlusDays(2) : istTodayPlusDays(1), time: '11:00', note: '' }) }],   // tomorrow; Sunday -> Monday
    [Clock, 'Set a follow-up', () => { setMore(false); setLogType('followup') }],
    [Presentation, 'Show presentation', () => { setMore(false); navigate(`/present/${lead.id}`, { state: { back: `/tc/lead/${lead.id}` } }) }],
    [Mail, ...fullPage('Send email')],
    [Contact, ...fullPage('Scan visiting card')],
    [Share2, ...fullPage('Upload a file')],
  ]
  const desk = typeof window !== 'undefined' && window.matchMedia('(min-width: 1000px)').matches
  const kv = (k, v) => <div className="kv"><span>{k}</span>{v ? <b>{v}</b> : <b className="add-t">Add</b>}</div>

  const meetNow = !!meetFu && isSalesNew(profile)
  return (
    <div className="tcn pg tcl">
      {bar}
      <div className="tcl-top">
        <div className="lhead">
          {chance
            ? <span className="bc-ring" style={{ '--p': chance.score, '--c': BAND[chance.band] }} aria-label={`Buying chance ${chance.score}`}><b className="num">{chance.score}</b></span>
            : <div className="ini" style={{ background: 'var(--tint-blue)', color: 'var(--v2-blue)' }}>{initials(lead.name || lead.company)}</div>}
          <div><h2>{lead.name || lead.company || 'Lead'}</h2>
            <p>{[lead.company && lead.name ? lead.company : null, lead.phone && <span className="num" key="p">{showPhone(lead.phone)}</span>, lead.city, lead.source].filter(Boolean).reduce((a, x, i) => i ? [...a, ' · ', x] : [x], [])}</p></div>
        </div>
        <div className="tcl-acts">
          {meetNow ? (
            <button type="button" className="cta" onClick={() => setHere(true)}><MapPin size={18} strokeWidth={1.6} />I'm here</button>
          ) : (
            <button type="button" className="cta" onClick={() => quickLogCall(lead)} disabled={lead.do_not_call}>
              <Phone size={18} strokeWidth={1.6} />{lead.do_not_call ? 'Do not call is on' : 'Call'}
            </button>
          )}
          <div className="lacts" style={meetNow ? { gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' } : undefined}>
            {meetNow && <button type="button" onClick={() => quickLogCall(lead)} disabled={lead.do_not_call}><Phone size={16} strokeWidth={1.6} />Call</button>}
            <button type="button" onClick={whatsapp}><MessageCircle size={16} strokeWidth={1.6} />WhatsApp</button>
            <button type="button" onClick={quote}><FileText size={16} strokeWidth={1.6} />Quote</button>
            <button type="button" onClick={() => setMore(true)} aria-label="More actions"><MoreHorizontal size={16} strokeWidth={1.6} />More</button>
          </div>
        </div>
      </div>
      <div className="tcl-grid">
        <div className="tcl-side">
          {fu && (
            <div className="nextfu"><Clock size={18} strokeWidth={1.6} />
              <div><b>Call back {dueLabel(fu.follow_up_date, fu.follow_up_time?.slice(0, 5))}</b>{fu.note && <span>{fu.note}</span>}</div>
            </div>
          )}
          {chance && (
            <div className="bc">
              <button type="button" className="bc-head" aria-expanded={whyOpen} onClick={() => setWhyOpen(o => !o)}>
                <span className="bc-ring" style={{ '--p': chance.score, '--c': BAND[chance.band] }}><b className="num">{chance.score}</b></span>
                <span className="bc-t"><b>Buying chance {chance.score} · {chance.band}</b><span style={{ color: chance.score <= 25 && chance.parts.some(x => x.key === 'notint') || lead.stage === 'Lost' ? 'var(--v2-rose)' : undefined }}>{chance.tip}</span><span style={{ display: 'block', color: 'var(--v2-ink-2)' }}>Chance this lead buys. Tap to {whyOpen ? 'hide' : 'see'} why.</span></span>
                <ChevronDown size={16} strokeWidth={1.6} className="chev" />
              </button>
              {whyOpen && (
                <div className="bc-why">
                  <div><span>Start</span><b>10</b></div>
                  {chance.parts.map(x => <div key={x.key}><span>{x.label}</span><b className={x.pts < 0 ? 'mi' : 'pl'}>{x.pts > 0 ? '+' : '\u2212'}{Math.abs(x.pts)}</b></div>)}
                  {lead.stage === 'Lost' ? <div><span>Lead is lost, so the score is</span><b className="mi">0</b></div>
                    : chance.parts.some(x => x.key === 'notint') && <div><span>Said no, so the score stops at</span><b className="mi">25</b></div>}
                </div>
              )}
            </div>
          )}
          <div className="tcl-info">
            {lead.notes && <p className="tcl-note"><MessageSquare size={16} strokeWidth={1.6} /><span>{lead.notes}</span></p>}
            <details className="ldet" open={desk}>
              <summary>Details<ChevronDown size={16} strokeWidth={1.6} className="chev" /></summary>
              {kv('Company', lead.company)}{kv('Email', lead.email)}{kv('Industry', lead.industry)}
              {kv('Created', new Date(lead.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }))}
              {kv('Segment', lead.segment === 'GOVERNMENT' ? 'Government' : 'Private')}
              <button type="button" className="linkbtn" onClick={() => { setSheetErr(''); setEdit({ company: lead.company || '', email: lead.email || '', city: lead.city || '', industry: lead.industry || '' }) }}>Edit details</button>
              <button type="button" className="linkbtn" onClick={() => navigate(`/leads/${lead.id}`, { state: { full: true } })}>Change name or phone on the full lead page</button>
            </details>
            <div className="list tcl-flags">
              {[['Do not call', 'Call button turns off for everyone', 'do_not_call'], ['No WhatsApp', 'Client asked for no WhatsApp', 'wa_opt_out']].map(([label, sub, f]) => (
                <button type="button" key={f} className="row tcl-flag" disabled={busy} onClick={() => setFlag(f)} role="switch" aria-checked={!!lead[f]}>
                  <span className="tx"><b>{label}</b><span>{sub}</span></span><span className={`switch${lead[f] ? ' on' : ''}`} aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="tcl-main">
          <div className="sh"><b>History</b><span>{Math.min(hist.length, 30)}</span></div>
          <div className={`list tcl-hist${allHist ? ' all' : ''}`}>
            {hist.slice(0, 30).map(r => {
              const Icon = ICON[r.t] || StickyNote
              const body = <>
                <span className="mic"><Icon size={16} strokeWidth={1.6} /></span>
                <div className="tx"><b>{r.title}</b>{r.d && <span className="one">{r.d}</span>}
                  {r.madeBy && <em className="tcl-lock"><Eye size={14} strokeWidth={1.6} />Made by {r.madeBy}. You can view it, not change it.</em>}</div>
                <div className="rt">{ago(r.at)}</div>
              </>
              return r.quoteId
                ? <button type="button" className="row tcl-q" key={r.id} onClick={() => navigate(`/tc/quote/${r.quoteId}`)}>{body}</button>
                : <div className="row" key={r.id}>{body}</div>
            })}
          </div>
          {!allHist && hist.length > 4 && <button type="button" className="viewall tcl-more" onClick={() => setAllHist(true)}>Show all {Math.min(hist.length, 30)}</button>}
        </div>
      </div>

      <Modal open={more} onClose={() => setMore(false)} title="More" size="sm">
        <div className="tcn">
          <div className="list menu">
            {MORE.map(([Icon, label, fn]) => (
              <button type="button" key={label} className="row mrow" onClick={fn}>
                <span className="mic"><Icon size={16} strokeWidth={1.6} /></span><b>{label}</b><ChevronRight size={16} strokeWidth={1.6} className="chev" />
              </button>
            ))}
          </div>
          <button type="button" className="signout" style={{ marginTop: 12 }} onClick={remove}><Trash2 size={16} strokeWidth={1.6} />Delete lead</button>
        </div>
      </Modal>
      <Modal open={!!edit} onClose={() => !busy && setEdit(null)} title="Edit details" size="sm">
        {edit && <div className="tcn tcl-sheet">
          {[['company', 'Company'], ['email', 'Email'], ['city', 'City'], ['industry', 'Industry']].map(([k, l]) => (
            <div key={k}><label className="fl" htmlFor={`tcl-${k}`}>{l}</label>
              <input id={`tcl-${k}`} className="tin" type={k === 'email' ? 'email' : 'text'} value={edit[k]} onChange={e => setEdit(x => ({ ...x, [k]: e.target.value }))} /></div>
          ))}
          {sheetErr && <p className="tcl-err" role="alert">{sheetErr}</p>}
          <button type="button" className="cta" disabled={busy} onClick={saveDetails}>{busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Save'}</button>
        </div>}
      </Modal>
      <Modal open={!!meet} onClose={() => !busy && setMeet(null)} title="Book a meeting" size="sm">
        {meet && <div className="tcn tcl-sheet">
          <p className="tcl-sub">{profile?.team_role === 'telecaller' ? 'A sales rep meets the client. You book the time.' : 'Pick when you will meet them.'}</p>
          <div className="tcl-duo">
            <div><label className="fl" htmlFor="tcl-md">Date</label><input id="tcl-md" className="tin" type="date" min={istTodayISO()} value={meet.date} onChange={e => setMeet(x => ({ ...x, date: e.target.value }))} /></div>
            <div><label className="fl" htmlFor="tcl-mt">Time</label><input id="tcl-mt" className="tin" type="time" value={meet.time} onChange={e => setMeet(x => ({ ...x, time: e.target.value }))} /></div>
          </div>
          <div><label className="fl" htmlFor="tcl-mn">Note (optional)</label><input id="tcl-mn" className="tin" placeholder="e.g. Meet at their shop" value={meet.note} onChange={e => setMeet(x => ({ ...x, note: e.target.value }))} /></div>
          {sheetErr && <p className="tcl-err" role="alert">{sheetErr}</p>}
          <button type="button" className="cta" disabled={busy} onClick={saveMeeting}>{busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Book meeting'}</button>
        </div>}
      </Modal>
      <WhatsAppSendModal open={waOpen} lead={lead} initialTemplateId={tpl?.id} onClose={() => setWaOpen(false)} onSent={() => { setWaOpen(false); load() }} />
      {here && (
        <LogActivityModal lead={lead} type="meeting"
          onClose={() => setHere(false)} onSaved={async () => { setHere(false); await closeMeetingBooking(meetFu); load() }} />
      )}
      {logType && (
        <LogActivityModal lead={lead} type="note" focusFollowup={logType === 'followup'}
          onClose={() => setLogType(null)} onSaved={() => { setLogType(null); load() }} />
      )}
      {callModals}
    </div>
  )
}
