// Phase 963.67 (owner 26 Dec 2026) - what the sales lead page has and the admin one did not: buying chance, WhatsApp chat, book a meeting.
// Drawn by LeadDetailV2 for isAdminNew only.
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight, MessageCircle } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { fetchLeadChances, BAND_COLOR } from '../../utils/leadChances'
import { START } from '../../utils/buyingChance'
import { istTodayISO, istTodayPlusDays } from '../../utils/istDate'
import { toastSuccess } from '../v2/Toast'
import { Modal, ActionButton } from '../v2/primitives'
import { LeadScoreRing } from './LeadScore'

const ROW = { display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, padding: '8px 0', borderTop: '1px solid var(--v2-line)' }

export function BuyingChanceCard({ leadId, stage, refreshKey }) {
  const [c, setC] = useState(undefined)   // undefined = loading, null = could not load
  useEffect(() => {
    let off = false
    fetchLeadChances([{ id: leadId, stage }]).then(m => { if (!off) setC(m[leadId] || null) }).catch(() => { if (!off) setC(null) })
    return () => { off = true }
  }, [leadId, stage, refreshKey])
  return (
    <div className="lead-card">
      <div className="lead-card-head"><div className="lead-card-title">Buying chance</div></div>
      <div className="lead-card-pad">
        {!c ? <div role={c === null ? 'alert' : undefined} style={{ color: 'var(--v2-ink-2)', fontSize: 13 }}>{c === null ? 'Could not load the score. Reload the page.' : 'Loading score…'}</div> : <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 8 }}>
            <LeadScoreRing score={c.score} tone={BAND_COLOR[c.band]} title={`Buying chance ${c.score}, ${c.band}`} size={72} />
            <div style={{ fontSize: 13, color: 'var(--v2-ink-1)', lineHeight: 1.5 }}><b style={{ color: BAND_COLOR[c.band] }}>{c.band}</b><div>{c.tip}</div></div>
          </div>
          <div style={{ ...ROW, borderTop: 0 }}><span>Start</span><span className="tabular-nums">{START}</span></div>
          {c.parts.map(p => <div key={p.key} style={ROW}><span>{p.label}</span><span className="tabular-nums" style={{ color: p.pts < 0 ? 'var(--v2-rose)' : 'var(--v2-green)' }}>{p.pts > 0 ? '+' : '−'}{Math.abs(p.pts)}</span></div>)}
          {stage === 'Lost' ? <div style={ROW}><span>Lead is lost, so the score is</span><span className="tabular-nums">0</span></div>
            : c.parts.some(p => p.key === 'notint') && <div style={ROW}><span>Said no, so the score stops at</span><span className="tabular-nums">25</span></div>}
        </>}
      </div>
    </div>
  )
}

// This lead's newest WhatsApp chat; nothing is drawn when there is none.
export function WhatsAppChatCard({ leadId }) {
  const navigate = useNavigate()
  const [wa, setWa] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let off = false
    setWa(null); setFailed(false)
    ;(async () => {
      const { data: c, error } = await supabase.from('whatsapp_conversations').select('id, last_message_at')
        .eq('lead_id', leadId).order('last_message_at', { ascending: false, nullsFirst: false }).limit(1).maybeSingle()
      if (off) return
      if (error) { setFailed(true); return }
      if (!c) return
      const { data: m } = await supabase.from('whatsapp_messages').select('body, type, direction')
        .eq('conversation_id', c.id).order('at', { ascending: false }).limit(1).maybeSingle()
      if (!off) setWa({ ...c, text: m ? `${m.direction === 'in' ? 'Client' : 'Us'}: ${m.body || `[${m.type || 'media'}]`}` : '' })
    })().catch(() => { if (!off) setFailed(true) })
    return () => { off = true }
  }, [leadId])
  if (failed) return <div className="lead-card"><div className="lead-card-head"><div className="lead-card-title">WhatsApp chat</div></div><div className="lead-card-pad" role="alert" style={{ color: 'var(--v2-ink-2)', fontSize: 13 }}>Could not load the chat. Reload the page.</div></div>
  if (!wa) return null
  return (
    <div className="lead-card">
      <div className="lead-card-head"><div className="lead-card-title">WhatsApp chat</div></div>
      <div className="lead-card-body">
        <button type="button" onClick={() => navigate(`/a/campaigns/whatsapp?c=${wa.id}`)}
          style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 44, textAlign: 'left', color: 'inherit', font: 'inherit', cursor: 'pointer', background: 'none', border: 0 }}>
          <MessageCircle size={18} strokeWidth={1.6} style={{ color: 'var(--v2-green)', flex: 'none' }} />
          <span style={{ flex: 1, minWidth: 0, fontSize: 13 }}>
            <span style={{ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden', overflowWrap: 'anywhere' }}>{wa.text || 'Open the chat'}</span>
            {wa.last_message_at && <span style={{ fontSize: 12, color: 'var(--v2-ink-2)' }}>{new Date(wa.last_message_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}</span>}
          </span>
          <ChevronRight size={16} strokeWidth={1.6} style={{ flex: 'none' }} />
        </button>
      </div>
    </div>
  )
}

// Same server call as the telecaller page (tc_book_meeting_for_rep, admin allowed): the meeting lands on the sales person's Today, not the admin's.
export function BookMeetingModal({ lead, onClose, onSaved }) {
  const [reps, setReps] = useState(null)
  const [f, setF] = useState({ rep: '', date: istTodayPlusDays(1), time: '11:00', place: '' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const latch = useRef(false)   // same-tick double tap
  const set = (k, v) => { setErr(''); setF(x => ({ ...x, [k]: v })) }
  useEffect(() => {
    let off = false
    supabase.from('users').select('id, name, segment_access').eq('is_active', true).eq('role', 'sales').in('team_role', ['sales', 'sales_manager']).order('name')
      .then(({ data, error }) => {
        if (off) return
        if (error) { setErr('Could not load the sales team. Close this and try again.'); setReps([]); return }
        const list = data.filter(r => ['ALL', lead.segment].includes(r.segment_access || 'ALL'))
        setReps(list)
        if (list.some(r => r.id === lead.assigned_to)) setF(x => ({ ...x, rep: lead.assigned_to }))
      })
    return () => { off = true }
  }, [lead.assigned_to, lead.segment])
  const rep = (reps || []).find(r => r.id === f.rep)
  const owned = (reps || []).some(r => r.id === lead.assigned_to)   // already with a sales person: only they can be booked
  async function save() {
    if (latch.current) return
    if (!rep) { setErr('Pick the sales person.'); return }
    if (!f.date || !f.time) { setErr('Pick the date and time.'); return }
    latch.current = true; setBusy(true)
    try {
      const { error } = await supabase.rpc('tc_book_meeting_for_rep', { p_lead_id: lead.id, p_rep_id: rep.id, p_date: f.date, p_time: f.time, p_place: f.place.trim() || 'booked by office' })
      if (error) { setErr('Could not book. ' + error.message.replace('ask the admin to move it', 'use Reassign on this page first')); return }
      toastSuccess(`Meeting booked for ${rep.name}. It shows on their Today.`)
      onClose(); onSaved()
    } catch { setErr('Could not book. Check the internet and try again.') }
    finally { latch.current = false; setBusy(false) }
  }
  return (
    <Modal open onClose={() => !busy && onClose()} title="Book a meeting" size="sm"
      footer={<><ActionButton variant="ghost" size="sm" disabled={busy} onClick={onClose}>Cancel</ActionButton><ActionButton size="sm" loading={busy} disabled={busy || !reps} onClick={save}>Book meeting</ActionButton></>}>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
        <div><label className="lead-fld-label" htmlFor="bm-rep">Who will meet them?</label>
          {reps ? <select id="bm-rep" className="lead-inp" value={f.rep} disabled={owned} onChange={e => set('rep', e.target.value)}>
            <option value="">Pick a sales person</option>
            {reps.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select> : <p style={{ fontSize: 13, color: 'var(--v2-ink-2)', margin: 0 }}>Loading the sales team…</p>}
          {rep && !owned && <p style={{ fontSize: 12, color: 'var(--v2-ink-2)', margin: '6px 0 0' }}>This lead will also be given to {rep.name}.</p>}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
          <div><label className="lead-fld-label" htmlFor="bm-date">Date</label><input id="bm-date" className="lead-inp" type="date" min={istTodayISO()} value={f.date} onChange={e => set('date', e.target.value)} /></div>
          <div><label className="lead-fld-label" htmlFor="bm-time">Time</label><input id="bm-time" className="lead-inp" type="time" value={f.time} onChange={e => set('time', e.target.value)} /></div>
        </div>
        <div><label className="lead-fld-label" htmlFor="bm-place">Place (optional)</label><input id="bm-place" className="lead-inp" placeholder="e.g. Their shop" value={f.place} onChange={e => set('place', e.target.value)} /></div>
        {err && <p role="alert" style={{ margin: 0, fontSize: 13, color: 'var(--v2-rose)' }}>{err}</p>}
      </div>
    </Modal>
  )
}
