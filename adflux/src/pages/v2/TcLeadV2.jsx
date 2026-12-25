// src/pages/v2/TcLeadV2.jsx
//
// Telecaller redesign - lead page (design: telecaller_minimal.html lead()). New address
// /tc/lead/:id. Call uses the shared /tc call chain (useTcCallChain); WhatsApp, note,
// follow-up and the flag switches reuse the old lead page's components and writes.
// Tools the new page does not draw yet (meeting, email, visiting card, upload) open the
// full lead page /leads/:id, which stays as it is. Presentation opens /present/:id and
// comes back here. Desktop (>=1000px): header row + history left, call-back / buying
// chance / note + details right (design: tc_lead_page_minimal.html).

import { Face } from '../../components/work/Face'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  Phone, MessageCircle, FileText, MoreHorizontal, Clock, Repeat, Plus, StickyNote, CalendarDays,
  Presentation, Mail, Contact, Share2, ChevronRight, ChevronDown, Loader2, MapPin, Trash2, Eye, MessageSquare,
  CircleCheck, PhoneOff, Pencil, XCircle, RotateCcw,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import TcBar from '../../components/tc/TcBar'
import Modal from '../../components/tc/TcSheet'   // bottom sheet, same props as primitives/Modal
import WhatsAppSendModal from '../../components/leads/WhatsAppSendModal'
import MeetingSheet from '../../components/tc/MeetingSheet'
import useTcCallChain from '../../hooks/useTcCallChain'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { STAGE_LABELS } from '../../hooks/useLeads'
import { pushToast, toastError, toastSuccess } from '../../components/v2/Toast'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { istTodayISO, istTodayPlusDays } from '../../utils/istDate'
import { formatCurrency } from '../../utils/formatters'
import { buyingChance } from '../../utils/buyingChance'
import { scheduleFollowUpAlarm, cancelFollowUpAlarm } from '../../utils/scheduleFollowUpAlarm'
import { isSalesNew } from '../../utils/salesTrial'
import { placeOf } from '../../components/sales/MeetingSheets'
import { timeOptions, time12 } from '../../components/tc/TcOutcomeSheet'
import { snoozeDate } from '../../utils/tcFollowUpActions'
import VoiceInput from '../../components/voice/VoiceInput'
import { VOICE_TYPING } from '../../utils/voiceTyping'
import { buildLeadEmailDraft } from '../../utils/leadEmailDraft'
import { shareEmailDirect } from '../../utils/shareDirect'
import { downloadToCache } from '../../utils/downloadToCache'
import { openEmail } from '../../utils/openExternal'
import { findLeadByPhone } from '../../utils/leadDedup'
import '../../styles/tc-new.css'

// Mark as lost (owner 15 Dec 2026): plain words -> leads_lost_reason_check values
const LOST_WHY = [['NoNeed', 'No need now'], ['Price', 'Price too high'], ['Competitor', 'Chose another company'], ['Timing', 'Not the right time'], ['NoResponse', 'Could not reach them'], ['WrongContact', 'Wrong number']]

const initials = n => String(n || '').replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'
const PICKED = { positive: 'Interested', negative: 'Not interested', no_answer: 'Not answered', callback: 'Busy, call me later', neutral: 'Maybe' }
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

const istDay = iso => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
// a done meeting today (section 33: booked and auto-check-in rows are not meetings)
const meetingDone = r => ['meeting', 'site_visit'].includes(r.activity_type) && istDay(r.created_at) === istTodayISO()
  && !/^(Meeting scheduled|I'm here · auto-check-in)/.test(r.notes || '')
const BOOK_TIMES = ['10:00', '11:00', '14:00', '16:00']   // design book()
function bookDays() {   // next 3 working days (Sunday skipped), design: Tomorrow / Monday / Tuesday
  const out = [snoozeDate(istTodayISO())]
  while (out.length < 3) out.push(snoozeDate(out[out.length - 1]))
  return out
}
const dayName = d => d === istTodayPlusDays(1) ? 'Tomorrow' : new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' })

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
  const [busy, setBusy] = useState(false)
  const [edit, setEdit] = useState(null)   // { company, email, city, industry } while the Edit details sheet is open
  const [meetFu, setMeetFu] = useState(null)   // today's open meeting booking on this lead (design: I'm here replaces Call)
  const [here, setHere] = useState(false)
  const [meet, setMeet] = useState(null)   // { date, time, note, rep } while the Book a meeting sheet is open
  const [reps, setReps] = useState(null)   // Phase 865: telecaller picks the sales person (design rule 3)
  const [sheetErr, setSheetErr] = useState('')
  const sheetRef = useRef(false)           // same-tick double-tap latch (CLAUDE.md section 47)
  const [meetDone, setMeetDone] = useState(false)   // a meeting was logged on this lead today
  // sales trial sheets (design sales_minimal.html): note, follow-up, email, delete, log a meeting now
  const [noteDraft, setNoteDraft] = useState(null)
  const [cbOpen, setCbOpen] = useState(false)
  const [cbPick, setCbPick] = useState('')
  const [mail, setMail] = useState(null)   // { to, subject }
  const [delOpen, setDelOpen] = useState(false)
  const [logNow, setLogNow] = useState(false)
  const [lostWhy, setLostWhy] = useState(null)   // null = Mark as lost sheet closed, '' = open, nothing picked

  // This lead's WhatsApp chat (if any): shown on the page with a link to open it.
  const [wa, setWa] = useState(null)
  useEffect(() => {
    if (!id) return
    let off = false
    setWa(null)
    ;(async () => {
      const { data: c } = await supabase.from('whatsapp_conversations').select('id, last_message_at, last_message_direction')
        .eq('lead_id', id).order('last_message_at', { ascending: false, nullsFirst: false }).limit(1).maybeSingle()
      if (off || !c) return
      const { data: m } = await supabase.from('whatsapp_messages').select('body, type, direction')
        .eq('conversation_id', c.id).order('at', { ascending: false }).limit(1).maybeSingle()
      if (!off) setWa({ ...c, text: m ? `${m.direction === 'in' ? 'Client' : 'You'}: ${m.body || `[${m.type || 'media'}]`}` : '' })
    })()
    return () => { off = true }
  }, [id])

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
      supabase.from('follow_ups').select('follow_up_date, follow_up_time, note').eq('lead_id', id).eq('is_done', false).order('follow_up_date').order('follow_up_time').limit(20),
      // own rows (RLS); fallback when the Phase 807 lookup returns null
      supabase.from('call_logs').select('duration_seconds, call_at, direction').eq('lead_id', id).gte('duration_seconds', 10).order('call_at', { ascending: false }).limit(200),
      supabase.from('presentation_sessions').select('id, duration_seconds, ended_at').eq('lead_id', id).order('ended_at', { ascending: false }).limit(20),
      // quotes another rep made on HER lead: read-only for the lead's current owner (Phase 344 RPCs)
      supabase.rpc('get_lead_quotes_brief', { p_lead_id: id }),
      // every rep's calls + presentations on this lead, for its current owner (Phase 807); own rows if it answers null
      supabase.rpc('get_lead_history_extras', { p_lead_id: id }),
      supabase.from('follow_ups').select('id, lead_id, follow_up_date, follow_up_time, note').eq('lead_id', id).eq('is_done', false).eq('follow_up_date', istTodayISO()).ilike('note', 'Meeting%').limit(1),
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
      ...(isSalesNew(profile) ? [] : s.data || []).map(r => ({ id: 's' + r.id, t: 'status_change', at: r.changed_at, title: 'Stage changed',
        d: `${r.old_stage ? st(r.old_stage) + ' to ' : ''}${st(r.new_stage)}${r.lost_reason ? ' · ' + r.lost_reason : ''}` })),
      ...quotes.map(r => {
        const mine = r.created_by === profile?.id || ['admin', 'co_owner'].includes(profile?.role)
        return { id: 'q' + r.id, t: 'quote', at: r.created_at, quoteId: r.id, madeById: r.created_by, madeBy: mine ? null : (r.sales_person_name || 'someone else'),
          title: mine || !r.sales_person_name ? 'Quote made' : `Quote made · by ${r.sales_person_name}`,
          d: [r.quote_number, r.total_amount ? formatCurrency(r.total_amount) : null].filter(Boolean).join(' · ') }
      }),
      ...presRows.map(r => ({ id: 'p' + r.id, t: 'presentation', at: r.ended_at, title: r.user_name && r.user_name !== profile?.name ? `Presentation shown · by ${r.user_name}` : 'Presentation shown', d: mmss(r.duration_seconds || 0) })),
      { id: 'added', t: 'lead_added', at: l.created_at, title: 'Lead added', d: l.source ? `From ${l.source}` : '' },
    ].filter(r => r.at).sort((x, y) => Date.parse(y.at) - Date.parse(x.at))
    if (run !== runRef.current) return
    // sales: a booked meeting shows before the auto call-back (design)
    setHist(rows); setFu((isSalesNew(profile) && (f.data || []).find(x => /^Meeting/.test(x.note || ''))) || f.data?.[0] || null); setMeetFu(mf.data?.[0] || null); setMeetDone((a.data || []).some(meetingDone))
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
    if (isSalesNew(profile)) { setDelOpen(true); return }   // design delAsk sheet
    const ok = await confirmDialog({ title: 'Delete this lead?', message: `Permanently delete "${lead.name || lead.company || 'this lead'}" and all its history. This cannot be undone.`, confirmLabel: 'Delete', danger: true })
    if (!ok) return
    await doDelete()
  }
  async function doDelete() {
    if (sheetRef.current) return
    sheetRef.current = true; setBusy(true)
    const { error } = await supabase.from('leads').delete().eq('id', lead.id)
    setBusy(false); sheetRef.current = false
    if (error) { toastError(error, 'Could not delete the lead. ' + error.message); return }
    setDelOpen(false)
    toastSuccess('Lead deleted.')
    navigate('/tc/leads')
  }
  // Sales note sheet: the lead's note + a 'note' history row (design noteSheet / lnoteSave).
  // Same writes as ChangeStageModal's Lost (stage + reason + status_change row + close open tasks).
  // The database closes the lead's open follow-ups on Lost (trg_z_close_followups_on_terminal); phone alarms cancelled here.
  async function saveLost() {
    if (sheetRef.current) return
    if (!lostWhy) { setSheetErr('Pick a reason.'); return }
    sheetRef.current = true; setBusy(true)
    try {
      const { data: open } = await supabase.from('follow_ups').select('id').eq('lead_id', lead.id).eq('is_done', false)
      const { data, error } = await supabase.from('leads').update({ stage: 'Lost', lost_reason: lostWhy, updated_at: new Date().toISOString() }).eq('id', lead.id).select('id')
      if (error || !data?.length) { setSheetErr('Could not save. ' + (error?.message || 'You may not be allowed to change this lead.')); return }
      const label = LOST_WHY.find(([v]) => v === lostWhy)?.[1] || lostWhy
      const { error: aErr } = await supabase.from('lead_activities').insert([{ lead_id: lead.id, activity_type: 'status_change', notes: `Stage → Lost · Lost reason: ${label}`, created_by: profile?.id }])
      if (aErr) toastError(aErr, 'Marked lost, but the history line did not save.')
      supabase.from('lead_tasks').update({ status: 'done', completed_at: new Date().toISOString() }).eq('lead_id', lead.id).eq('status', 'open').then(() => {}, () => {})
      if (open?.length) Promise.allSettled(open.map(r => cancelFollowUpAlarm(r.id)))
      setLead(x => ({ ...x, stage: 'Lost', lost_reason: lostWhy })); setLostWhy(null); toastSuccess('Lead marked lost.'); load()
    } catch (e) { setSheetErr('Could not save. Check the internet and try again.') }
    finally { setBusy(false); sheetRef.current = false }
  }
  // Won lead back to Working so a repeat order can be booked (Phase 965). The won quote stays won,
  // so the sale and pay are untouched; reopened_at/by match the Phase 848 Lost reopen tag.
  async function reopenWon() {
    setMore(false)
    if (sheetRef.current) return
    const ok = await confirmDialog({ title: 'Reopen this lead?', message: 'It goes back to Working so you can book a meeting or call again. The won quote stays won.', confirmLabel: 'Reopen' })
    if (!ok) return
    sheetRef.current = true
    try {
      const { data, error } = await supabase.from('leads').update({ stage: 'Working', reopened_at: new Date().toISOString(), reopened_by: profile?.id, updated_at: new Date().toISOString() }).eq('id', lead.id).eq('stage', 'Won').select('id')
      if (error || !data?.length) { toastError(error, 'Could not reopen. ' + (error?.message || 'You may not be allowed to change this lead.')); return }
      const { error: aErr } = await supabase.from('lead_activities').insert([{ lead_id: lead.id, activity_type: 'status_change', notes: 'Stage → Working · Reopened from Won', created_by: profile?.id }])
      if (aErr) toastError(aErr, 'Reopened, but the history line did not save.')
      toastSuccess('Lead reopened.'); load()
    } catch (e) { toastError(e, 'Could not reopen. Check the internet and try again.') }
    finally { sheetRef.current = false }
  }
  async function saveNote() {
    if (sheetRef.current) return
    const n = noteDraft.trim()
    if (!n) { setSheetErr('Write the note first.'); return }
    sheetRef.current = true; setBusy(true)
    try {
      if (!isSalesNew(profile)) {   // telecaller design lxNote: a history note only, the lead's own note stays
        const { error } = await supabase.from('lead_activities').insert([{ lead_id: lead.id, activity_type: 'note', notes: n, created_by: profile?.id }])
        if (error) { setSheetErr('Could not save. ' + error.message); return }
        setNoteDraft(null); toastSuccess('Note saved.'); load(); return
      }
      const { data, error } = await supabase.from('leads').update({ notes: n, updated_at: new Date().toISOString() }).eq('id', lead.id).select('id')
      if (error || !data?.length) { setSheetErr('Could not save. ' + (error?.message || 'You may not be allowed to change this lead.')); return }
      const { error: aErr } = await supabase.from('lead_activities').insert([{ lead_id: lead.id, activity_type: 'note', notes: n, created_by: profile?.id }])
      if (aErr) toastError(aErr, 'Note saved, but the history line did not save.')
      setLead(x => ({ ...x, notes: n })); setNoteDraft(null); toastSuccess('Note added.'); load()
    } catch (e) { setSheetErr('Could not save. Check the internet and try again.') }
    finally { setBusy(false); sheetRef.current = false }
  }
  // Sales "Busy. When to call?": the same write as the old Set a follow-up popup (LogActivityModal):
  // a 'note' row with next_action_date / time; the database trigger books or moves the open follow-up.
  async function saveCallBack(date, time, label) {
    if (sheetRef.current) return
    if (!date || !time) { setSheetErr('Pick a day and time first.'); return }
    if (new Date(`${date}T${time}:00+05:30`).getTime() <= Date.now()) { setSheetErr('Pick a future time. That time has already passed.'); return }
    sheetRef.current = true; setBusy(true)
    try {
      const { error } = await supabase.from('lead_activities').insert([{ lead_id: lead.id, activity_type: 'note', notes: 'Follow-up set', next_action: 'Call back', next_action_date: date, next_action_time: time, created_by: profile?.id }])
      if (error) { setSheetErr('Could not save. ' + error.message); return }
      setCbOpen(false); toastSuccess(`Call-back booked: ${label}, ${time12(time)}.`); load()
    } catch (e) { setSheetErr('Could not save. Check the internet and try again.') }
    finally { setBusy(false); sheetRef.current = false }
  }
  // Sales email sheet: same brochure email as the old lead page (LeadDetailV2.handleLeadBrochureEmail).
  async function sendMail() {
    if (sheetRef.current) return
    const to = mail.to.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) { setSheetErr('Check the email address.'); return }
    sheetRef.current = true; setBusy(true)
    try {
      if (to !== (lead.email || '')) {
        const { data, error } = await supabase.from('leads').update({ email: to, updated_at: new Date().toISOString() }).eq('id', lead.id).select('id')
        if (error || !data?.length) { setSheetErr('Could not save the email address. ' + (error?.message || '')); return }
        setLead(x => ({ ...x, email: to }))
      }
      supabase.from('lead_activities').insert([{ lead_id: lead.id, activity_type: 'email', notes: `Email \u2192 ${to}`, created_by: profile?.id }]).then(() => load())
      const { data: company } = await supabase.from('companies').select('name, brochure_url').eq('segment', 'PRIVATE').limit(1).maybeSingle()
      const { body } = buildLeadEmailDraft({ lead: { ...lead, email: to }, company, rep: { name: profile?.name, mobile: profile?.mobile || profile?.phone } })
      const subject = mail.subject.trim() || 'Outdoor advertising'
      const brochureUrl = (company?.brochure_url || '').trim()
      setMail(null)
      try {
        const fileUri = brochureUrl ? await downloadToCache(brochureUrl, 'brochure.pdf') : ''
        const direct = await shareEmailDirect({ to, subject, body, fileUri: fileUri || '' })
        if (direct?.completed) return
      } catch { /* fall through to the email app */ }
      openEmail({ to, subject, body: brochureUrl ? `${body}\n\nBrochure: ${window.location.origin}/api/brochure` : body })
    } catch (e) { setSheetErr('Could not send. Check the internet and try again.') }
    finally { setBusy(false); sheetRef.current = false }
  }
  async function saveDetails() {
    if (sheetRef.current) return
    const v = Object.fromEntries(Object.entries(edit).map(([k, x]) => [k, String(x || '').trim()]))
    if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) { setSheetErr('Check the email address.'); return }
    const ph10 = v.phone.replace(/\D/g, '').slice(-10)
    if (ph10.length !== 10) { setSheetErr('Mobile must be 10 digits.'); return }
    if (!v.name && !v.company) { setSheetErr('Type the person or the company name.'); return }
    sheetRef.current = true; setBusy(true)
    if (ph10 !== String(lead.phone || '').replace(/\D/g, '').slice(-10)) {
      const dup = await findLeadByPhone(ph10).catch(() => null)
      if (dup && dup.id !== lead.id && dup.is_open !== false) { setSheetErr(`This number is already an open lead (${dup.name || dup.company || 'another lead'}) of ${String(dup.owner_name || 'another person').split(' ')[0]}.`); setBusy(false); sheetRef.current = false; return }
    }
    const patch = { name: v.name || v.company, phone: v.phone, company: v.company || null, email: v.email || null, city: v.city || null, industry: v.industry || null, updated_at: new Date().toISOString() }
    try {
      // .select: a write the database quietly refuses returns no row, not an error
      const { data, error } = await supabase.from('leads').update(patch).eq('id', lead.id).select('id')
      if (error || !data?.length) { setSheetErr('Could not save. ' + (error?.message || 'You may not be allowed to change this lead.')); return }
      setLead(x => ({ ...x, ...patch })); setEdit(null); toastSuccess('Lead saved.')
    } catch (e) { setSheetErr('Could not save. Check the internet and try again.') }
    finally { setBusy(false); sheetRef.current = false }
  }
  // Phase 865 (owner 13 Dec): a telecaller books for a sales rep; the lead is shared (she stays on it,
  // the rep is added) and the booking is in the rep's name. One server call does the writes.
  async function bookForRep(date, time, note) {
    const rep = (reps || []).find(r => r.id === meet.rep)
    if (!rep) { setSheetErr('Pick the sales person.'); return }
    sheetRef.current = true; setBusy(true)
    try {
      const { error } = await supabase.rpc('tc_book_meeting_for_rep', { p_lead_id: lead.id, p_rep_id: rep.id, p_date: date, p_time: time, p_place: note || null })
      if (error) { setSheetErr('Could not book. ' + error.message); return }
      setMeet(null); toastSuccess(`Booked for ${rep.name}, ${dueLabel(date, time)}. It shows on their Today and they get a reminder.`); load()
    } catch (e) { setSheetErr('Could not book. Check the internet and try again.') }
    finally { setBusy(false); sheetRef.current = false }
  }
  // Same two writes as the after-call box's Meeting choice (PostCallOutcomeModal): an open follow-up for the
  // booked time + a 'Meeting scheduled' timeline row, which the meeting counters and score leave out (section 33).
  async function saveMeeting() {
    if (sheetRef.current) return
    const { date, time } = meet, note = meet.note.trim()
    if (!date || !time) { setSheetErr('Pick the date and time.'); return }
    if (isTc) return bookForRep(date, time, note)
    if (date < istTodayISO() || (date === istTodayISO() && time <= new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }))) { setSheetErr('That time has already gone. Pick a later time.'); return }
    sheetRef.current = true; setBusy(true)
    try {
    const fuRes = await supabase.from('follow_ups').insert([{ lead_id: lead.id, assigned_to: profile?.id, follow_up_date: date, follow_up_time: time, note: `Meeting \u2014 ${note || 'booked from lead page'}`, is_done: false }]).select('id, is_done')
    const fu = Array.isArray(fuRes.data) ? fuRes.data[0] : fuRes.data
    if (fuRes.error) { setSheetErr('Could not book. ' + fuRes.error.message); return }
    const { error: aErr } = await supabase.from('lead_activities').insert([{ lead_id: lead.id, activity_type: 'meeting', outcome: null, notes: `Meeting scheduled \u00B7 ${date} ${time}${note ? ' \u2014 ' + note : ''}`, created_by: profile?.id }])
    if (aErr) toastError(aErr, 'Meeting booked, but the history line did not save.')
    if (fu?.id && !fu.is_done) scheduleFollowUpAlarm({ id: fu.id, lead_id: lead.id, lead_name: lead.name || 'Lead', follow_up_date: date, follow_up_time: time, note: `Meeting \u2014 ${note || 'booked from lead page'}` }).catch(() => {})
    setMeet(null); toastSuccess(fu?.is_done ? 'This lead is closed, so no meeting reminder was set.' : isSalesNew(profile) ? `Meeting booked: ${dueLabel(date, time)}. It shows on that day's Today.` : 'Meeting booked.'); load()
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
  const sales = isSalesNew(profile)
  const isTc = profile?.team_role === 'telecaller'   // Phase 865: telecaller books for a sales rep
  const openBook = () => {
    setMore(false); setSheetErr(''); setMeet({ date: bookDays()[0], time: '11:00', note: sales ? (placeOf(meetFu) || '') : '', rep: null })
    if (isTc && !reps) supabase.from('users').select('id, name, segment_access').eq('is_active', true).eq('role', 'sales').in('team_role', ['sales', 'sales_manager']).order('name')
      .then(({ data }) => setReps((data || []).filter(r => ['ALL', lead.segment].includes(r.segment_access || 'ALL'))))
  }
  const openEdit = () => { setMore(false); setSheetErr(''); setEdit({ name: lead.name || '', phone: lead.phone || '', company: lead.company || '', email: lead.email || '', city: lead.city || '', industry: lead.industry || '' }) }
  const openNote = () => { setMore(false); setSheetErr(''); setNoteDraft(sales ? (lead.notes || '') : '') }
  const MORE = sales ? [   // design more(): sales order
    [Pencil, 'Edit lead', openEdit],   // owner 19 Dec 2026: Details fold was too hidden on a phone
    [MapPin, 'Log a meeting now', () => { setMore(false); setLogNow(true) }],
    [StickyNote, 'Add a note', openNote],
    [CalendarDays, 'Book a meeting', openBook],
    [Clock, 'Set a follow-up', () => { setMore(false); setSheetErr(''); setCbPick(''); setCbOpen(true) }],
    [Presentation, 'Show presentation', () => { setMore(false); navigate(`/present/${lead.id}`, { state: { back: `/tc/lead/${lead.id}` } }) }],
    [Mail, 'Send email', () => { setMore(false); setSheetErr(''); setMail({ to: lead.email || '', subject: 'Outdoor advertising rates' }) }],
    [Contact, ...fullPage('Scan visiting card')],
    [Share2, ...fullPage('Upload a file')],
  ] : [
    [Pencil, 'Edit lead', openEdit],
    [StickyNote, 'Add a note', openNote],   // design sheets, same writes as the sales ones (13 Dec 2026)
    [CalendarDays, 'Book a meeting', openBook],   // next working day (Sunday skipped)
    [Clock, 'Set a follow-up', () => { setMore(false); setSheetErr(''); setCbPick(''); setCbOpen(true) }],
    [Presentation, 'Show presentation', () => { setMore(false); navigate(`/present/${lead.id}`, { state: { back: `/tc/lead/${lead.id}` } }) }],
    [Mail, 'Send email', () => { setMore(false); setSheetErr(''); setMail({ to: lead.email || '', subject: 'Outdoor advertising rates' }) }],
    [Contact, ...fullPage('Scan visiting card')],
    [Share2, ...fullPage('Upload a file')],
  ]
  if (lead && !['Lost', 'Won'].includes(lead.stage)) MORE.push([XCircle, 'Mark as lost', () => { setMore(false); setSheetErr(''); setLostWhy('') }])
  if (lead?.stage === 'Won') MORE.push([RotateCcw, 'Reopen lead', reopenWon])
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
          {sales && meetFu ? (
            <div className="nextfu"><CalendarDays size={18} strokeWidth={1.6} />
              <div><b>Meeting today{meetFu.follow_up_time ? `, ${time12(meetFu.follow_up_time.slice(0, 5))}` : ''}</b>{placeOf(meetFu) && <span>{placeOf(meetFu)}</span>}</div>
            </div>
          ) : sales && meetDone ? (
            <div className="nextfu" style={{ background: 'var(--tint-success)', borderColor: 'var(--tint-success-bd, var(--v2-green))' }}><CircleCheck size={18} strokeWidth={1.6} style={{ color: 'var(--v2-green)' }} />
              <div><b>Today's meeting done</b><span>Saved and ticked off</span></div>
            </div>
          ) : fu && (sales && /^Meeting/.test(fu.note || '') ? (
            <div className="nextfu"><CalendarDays size={18} strokeWidth={1.6} />
              <div><b>Meeting {dueLabel(fu.follow_up_date, fu.follow_up_time?.slice(0, 5))}</b>{placeOf(fu) && <span>{placeOf(fu)}</span>}</div>
            </div>
          ) : (
            <div className="nextfu"><Clock size={18} strokeWidth={1.6} />
              <div><b>Call back {dueLabel(fu.follow_up_date, fu.follow_up_time?.slice(0, 5))}</b>{fu.note && <span>{fu.note}</span>}</div>
            </div>
          ))}
          {wa && (
            <button type="button" className="nextfu" onClick={() => navigate(`/tc/whatsapp?c=${wa.id}`)}
              style={{ width: '100%', textAlign: 'left', cursor: 'pointer', background: 'var(--tint-success)', borderColor: 'var(--tint-success-bd, var(--v2-green))', color: 'inherit', font: 'inherit' }}>
              <MessageCircle size={18} strokeWidth={1.6} style={{ color: 'var(--v2-green)' }} />
              <div style={{ flex: 1 }}><b>WhatsApp chat{wa.last_message_at ? ` · ${new Date(wa.last_message_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}</b>{wa.text && <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{wa.text}</span>}</div>
              <ChevronRight size={18} strokeWidth={1.6} />
            </button>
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
            {lead.notes && (sales
              ? <button type="button" className="tcl-note tcl-notebtn" onClick={openNote} aria-label="Change the note"><Pencil size={16} strokeWidth={1.6} /><span>{lead.notes}</span></button>
              : <p className="tcl-note"><MessageSquare size={16} strokeWidth={1.6} /><span>{lead.notes}</span></p>)}
            <details className="ldet" open={desk}>
              <summary>Details<ChevronDown size={16} strokeWidth={1.6} className="chev" /></summary>
              {kv('Company', lead.company)}{kv('Email', lead.email)}
              {!sales && kv('Industry', lead.industry)}
              {!sales && kv('Created', new Date(lead.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }))}
              {kv('Segment', lead.segment === 'GOVERNMENT' ? 'Government' : 'Private')}
              {sales && kv('Source', lead.source)}
              <button type="button" className="linkbtn" onClick={openEdit}>Edit details</button>
              <button type="button" className="linkbtn" onClick={() => navigate(`/leads/${lead.id}`, { state: { full: true } })}>Open the full lead page</button>
            </details>
            {!sales && <div className="list tcl-flags">
              {[['Do not call', 'Call button turns off for everyone', 'do_not_call'], ['No WhatsApp', 'Client asked for no WhatsApp', 'wa_opt_out']].map(([label, sub, f]) => (
                <button type="button" key={f} className="row tcl-flag" disabled={busy} onClick={() => setFlag(f)} role="switch" aria-checked={!!lead[f]}>
                  <span className="tx"><b>{label}</b><span>{sub}</span></span><span className={`switch${lead[f] ? ' on' : ''}`} aria-hidden="true" />
                </button>
              ))}
            </div>}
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
                  {r.madeBy && <em className="tcl-lock"><Eye size={14} strokeWidth={1.6} /><Face id={r.madeById} name={r.madeBy} size={20} />Made by {r.madeBy}. You can view it, not change it.</em>}</div>
                <div className="rt">{ago(r.at)}</div>
              </>
              return r.quoteId
                ? <button type="button" className="row tcl-q" key={r.id} onClick={() => navigate(`/tc/quote/${r.quoteId}`)}>{body}</button>
                : <div className="row" key={r.id}>{body}</div>
            })}
          </div>
          {hist.length > 4 && <button type="button" className="viewall tcl-more" onClick={() => setAllHist(v => !v)}>{allHist ? 'Show less' : `Show all ${Math.min(hist.length, 30)}`}</button>}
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
            {sales && [[PhoneOff, 'Do not call', 'do_not_call'], [MessageSquare, 'No WhatsApp', 'wa_opt_out']].map(([Icon, label, f]) => (
              <button type="button" key={f} className="row mrow" disabled={busy} role="switch" aria-checked={!!lead[f]} onClick={() => setFlag(f)}>
                <span className="mic"><Icon size={16} strokeWidth={1.6} /></span><b style={{ flex: 1 }}>{label}</b>
                <span style={{ fontWeight: 600, color: lead[f] ? 'var(--v2-rose)' : 'var(--tcn-muted)' }}>{lead[f] ? 'On' : 'Off'}</span>
              </button>
            ))}
          </div>
          <button type="button" className="signout" style={{ marginTop: 12 }} onClick={remove}><Trash2 size={16} strokeWidth={1.6} />Delete lead</button>
        </div>
      </Modal>
      <Modal open={!!edit} onClose={() => !busy && setEdit(null)} title="Edit lead" size="sm">
        {edit && <div className="tcn tcl-sheet">
          {[['name', 'Person'], ['phone', 'Mobile'], ['company', 'Company'], ['email', 'Email'], ['city', 'City'], ['industry', 'Industry']].map(([k, l]) => (
            <div key={k}><label className="fl" htmlFor={`tcl-${k}`}>{l}</label>
              <input id={`tcl-${k}`} className="tin" type={k === 'email' ? 'email' : k === 'phone' ? 'tel' : 'text'} inputMode={k === 'phone' ? 'tel' : undefined} value={edit[k]} onChange={e => setEdit(x => ({ ...x, [k]: e.target.value }))} /></div>
          ))}
          {sheetErr && <p className="tcl-err" role="alert">{sheetErr}</p>}
          <button type="button" className="cta" disabled={busy} onClick={saveDetails}>{busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Save'}</button>
        </div>}
      </Modal>
      <Modal open={!!meet} onClose={() => !busy && setMeet(null)} title="Book a meeting" size="sm">
        {meet && <div className="tcn tcl-sheet">
          {sales ? <>
            <label className="fl">Day</label>
            <div className="pick">
              {bookDays().map(d => <button type="button" key={d} className={meet.date === d ? 'on' : ''} onClick={() => setMeet(x => ({ ...x, date: d }))}>{dayName(d)}</button>)}
              <input type="date" className="tin" style={{ width: 160, height: 40 }} aria-label="Pick a date" min={istTodayISO()} value={bookDays().includes(meet.date) ? '' : meet.date} onChange={e => e.target.value && setMeet(x => ({ ...x, date: e.target.value }))} />
            </div>
            <label className="fl">Time</label>
            <div className="pick">
              {BOOK_TIMES.map(t => <button type="button" key={t} className={meet.time === t ? 'on' : ''} onClick={() => setMeet(x => ({ ...x, time: t }))}>{time12(t)}</button>)}
              <input type="time" className="tin" style={{ width: 130, height: 40 }} aria-label="Pick a time" value={BOOK_TIMES.includes(meet.time) ? '' : meet.time} onChange={e => e.target.value && setMeet(x => ({ ...x, time: e.target.value }))} />
            </div>
            <label className="fl" htmlFor="tcl-mp">Place</label>
            <input id="tcl-mp" className="tin" placeholder="e.g. Their shop" value={meet.note} onChange={e => setMeet(x => ({ ...x, note: e.target.value }))} />
          </> : <>
          <p className="tcl-sub">{isTc ? 'A sales rep meets the client. You book the time.' : 'Pick when you will meet them.'}</p>
          {isTc && <>
            <label className="fl">Which sales person?</label>
            <div className="pick">
              {reps == null ? <Loader2 size={16} strokeWidth={1.6} className="spin" />
                : reps.length ? reps.map(r => <button type="button" key={r.id} className={meet.rep === r.id ? 'on' : ''} onClick={() => setMeet(x => ({ ...x, rep: r.id }))}>{r.name}</button>)
                : <span className="tcl-sub">No sales person found for this lead.</span>}
            </div>
          </>}
          <div className="tcl-duo">
            <div><label className="fl" htmlFor="tcl-md">Date</label><input id="tcl-md" className="tin" type="date" min={istTodayISO()} value={meet.date} onChange={e => setMeet(x => ({ ...x, date: e.target.value }))} /></div>
            <div><label className="fl" htmlFor="tcl-mt">Time</label><input id="tcl-mt" className="tin" type="time" value={meet.time} onChange={e => setMeet(x => ({ ...x, time: e.target.value }))} /></div>
          </div>
          <div><label className="fl" htmlFor="tcl-mn">Note (optional)</label><input id="tcl-mn" className="tin" placeholder="e.g. Meet at their shop" value={meet.note} onChange={e => setMeet(x => ({ ...x, note: e.target.value }))} /></div>
          </>}
          {sheetErr && <p className="tcl-err" role="alert">{sheetErr}</p>}
          <button type="button" className="cta" disabled={busy} onClick={saveMeeting}>{busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : sales ? 'Save meeting' : isTc && meet.rep ? `Book for ${(reps || []).find(r => r.id === meet.rep)?.name || 'them'}` : 'Book meeting'}</button>
        </div>}
      </Modal>
      <WhatsAppSendModal open={waOpen} lead={lead} sheet={sales || isTc} initialTemplateId={tpl?.id} onClose={() => setWaOpen(false)}
        onSent={() => { setWaOpen(false); if (sales || isTc) toastSuccess(`WhatsApp opened with the message for ${lead.name || lead.company || 'this lead'}.`); load() }} />
      <>
        <Modal open={noteDraft != null} onClose={() => !busy && setNoteDraft(null)} title="Note" size="sm">
          {noteDraft != null && <div className="tcn tcl-sheet">
            <VoiceInput multiline rows={4} value={noteDraft} onChange={setNoteDraft} placeholder={VOICE_TYPING ? 'What did they say? You can also speak.' : 'What did they say?'} />
            {sheetErr && <p className="tcl-err" role="alert">{sheetErr}</p>}
            <button type="button" className="cta" disabled={busy} onClick={saveNote}>{busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Save note'}</button>
          </div>}
        </Modal>
        <Modal open={cbOpen} onClose={() => !busy && setCbOpen(false)} title="Busy. When to call?" size="sm">
          {cbOpen && <div className="tcn tcl-sheet">
            <div className="tgrid">
              {timeOptions().map(o => <button key={o.k} type="button" className="tbtn" disabled={busy} onClick={() => saveCallBack(o.date, o.time, o.label)}>{o.label}<small>{time12(o.time)}</small></button>)}
            </div>
            <label className="fl" htmlFor="tcl-cb">Or pick a time</label>
            <input id="tcl-cb" className="tin" type="datetime-local" value={cbPick} onChange={e => setCbPick(e.target.value)} />
            {sheetErr && <p className="tcl-err" role="alert">{sheetErr}</p>}
            <button type="button" className="cta" disabled={busy} onClick={() => { const [d, t] = cbPick.split('T'); saveCallBack(d, (t || '').slice(0, 5), dueLabel(d, null)) }}>{busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Save call-back'}</button>
          </div>}
        </Modal>
        <Modal open={!!mail} onClose={() => !busy && setMail(null)} title={`Email ${lead.name || lead.company || ''}`} size="sm">
          {mail && <div className="tcn tcl-sheet">
            <div><label className="fl" htmlFor="tcl-em">To</label><input id="tcl-em" className="tin" type="email" value={mail.to} onChange={e => setMail(x => ({ ...x, to: e.target.value }))} /></div>
            <div><label className="fl" htmlFor="tcl-es">Subject</label><input id="tcl-es" className="tin" value={mail.subject} onChange={e => setMail(x => ({ ...x, subject: e.target.value }))} /></div>
            <p className="tcl-sub">The brochure goes in the mail.</p>
            {sheetErr && <p className="tcl-err" role="alert">{sheetErr}</p>}
            <button type="button" className="cta" disabled={busy} onClick={sendMail}>{busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Send email'}</button>
          </div>}
        </Modal>
      </>
      <Modal open={lostWhy !== null} onClose={() => !busy && setLostWhy(null)} title="Mark as lost" size="sm">
        {lostWhy !== null && <div className="tcn tcl-sheet">
          <p className="tcl-sub">{lead.name || lead.company || 'Lead'}</p>
          <div className="fl">Why is it lost?</div>
          <div role="radiogroup" aria-label="Why is it lost?">
            {LOST_WHY.map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={lostWhy === v} className={`lpick${lostWhy === v ? ' on' : ''}`} onClick={() => { setLostWhy(v); setSheetErr('') }}>{l}</button>
            ))}
          </div>
          {sheetErr && <p className="tcl-err" role="alert">{sheetErr}</p>}
          <button type="button" className="cta danger" disabled={busy} onClick={saveLost}>{busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Mark as lost'}</button>
          <p className="lead-in" style={{ fontSize: 12, textAlign: 'center', margin: 0 }}>Its call-backs close. No call is counted.</p>
        </div>}
      </Modal>
      {sales && <>
        <Modal open={delOpen} onClose={() => !busy && setDelOpen(false)} size="sm">
          {delOpen && <div className="tcn tcl-sheet">
            <h4>Delete this lead?</h4>
            <p className="tcl-sub">It goes from your list with its history. This cannot be undone.</p>
            <button type="button" className="cta danger" disabled={busy} onClick={doDelete}>{busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Delete lead'}</button>
            <button type="button" className="linkbtn" disabled={busy} onClick={() => { setDelOpen(false); setMore(true) }}>Keep it</button>
          </div>}
        </Modal>
        {logNow && <MeetingSheet lead={lead} booking={meetFu} onClose={() => setLogNow(false)} onSaved={() => load()} />}
      </>}
      {here && (
        <MeetingSheet lead={lead} booking={meetFu} onClose={() => setHere(false)} onSaved={() => load()} />
      )}
      {callModals}
    </div>
  )
}
