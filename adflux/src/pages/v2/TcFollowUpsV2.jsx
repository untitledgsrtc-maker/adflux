// src/pages/v2/TcFollowUpsV2.jsx
//
// Telecaller redesign step 3 - "Follow-ups" (design: telecaller_minimal.html fu()).
// New address /tc/followups beside the current /follow-ups (FollowUpsV2, unchanged).
// Same data as FollowUpsV2 for one person: her open follow_ups. One row per lead.
// Call = the shared frozen call chain (useTcCallChain). Done / Snooze = copies of
// FollowUpsV2's rules (utils/tcFollowUpActions).

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2, Phone, Clock, Check, ExternalLink, MapPin, Navigation, CalendarClock } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import useTcCallChain from '../../hooks/useTcCallChain'
import Modal from '../../components/tc/TcSheet'   // bottom sheet, same props as primitives/Modal
import { pushToast } from '../../components/v2/Toast'
import { markFollowUpsDone, snoozeOneHour } from '../../utils/tcFollowUpActions'
import { istTodayISO, istTodayPlusDays } from '../../utils/istDate'
import TcBar from '../../components/tc/TcBar'
import { fetchLeadChances, BAND_COLOR } from '../../utils/leadChances'
import { dialPhone } from '../../utils/openExternal'
import { isSalesNew } from '../../utils/salesTrial'
import MeetingSheet from '../../components/tc/MeetingSheet'
import MeetingSheets from '../../components/sales/MeetingSheets'
import '../../styles/tc-new.css'

function time12(t) {
  if (!t) return ''
  const [h, m] = String(t).split(':').map(Number)
  if (Number.isNaN(h)) return ''
  return `${h % 12 || 12}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
const dayMonth = d => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
const weekday = d => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' })

export default function TcFollowUpsV2() {
  const navigate = useNavigate()
  const profile = useAuthStore(s => s.profile)
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [tab, setTab] = useState('today')
  const [sheet, setSheet] = useState(null)
  const [busy, setBusy] = useState(false)
  const [mSheet, setMSheet] = useState(null)   // sales: Directions / Move / Cancel a booked meeting
  const [here, setHere] = useState(null)   // sales: I'm here on a booked meeting { lead, fu }
  const today = istTodayISO()
  const sales = isSalesNew(profile)   // sales trial rep: booked meetings marked (design fu(): pin)
  const tomorrow = istTodayPlusDays(1)
  const weekEnd = istTodayPlusDays(7)

  async function load() {
    if (!profile?.id) return
    const { data, error } = await supabase.from('follow_ups')
      .select('id, follow_up_date, follow_up_time, note, lead_id, quote_id, cadence_type, lead:leads ( id, name, company, city, phone, email, segment, stage, qualified_at, do_not_call, wa_opt_out, source ), quote:quotes ( id, client_name, client_phone, lead_id )')
      .eq('is_done', false).eq('assigned_to', profile.id)
      .lte('follow_up_date', weekEnd)
      .order('follow_up_date', { ascending: true })
      .order('follow_up_time', { ascending: true, nullsFirst: false })
      .limit(1000)
    if (error) { setErr(error.message); return }
    setErr(''); setRows(data || [])
  }
  useEffect(() => { load() /* eslint-disable-next-line */ }, [profile?.id])
  useAutoRefresh(load, { enabled: !!profile?.id, userId: profile?.id })
  const { quickLogCall, callModals } = useTcCallChain({ onSaved: () => load() })

  // One item per lead (or per quote for payment follow-ups), earliest row first.
  const groups = useMemo(() => {
    const byKey = new Map()
    for (const r of rows || []) {
      if (r.lead?.stage === 'Lost') continue   // owner 14 Dec 2026: a lost lead's old call-back is not work (Today hides it too); Won stays for payment/renewal
      const key = r.lead_id || r.quote_id || r.id
      if (!byKey.has(key)) byKey.set(key, [])
      byKey.get(key).push(r)
    }
    const out = { today: [], tom: [], week: [] }
    for (const list of byKey.values()) {
      const first = list[0]
      const d = first.follow_up_date
      const item = {
        key: first.id, rows: list, lead: first.lead,
        scoreId: first.lead?.id || first.quote?.lead_id,   // quote follow-ups saved without lead_id still score via the quote's lead
        name: first.lead?.name || first.lead?.company || first.quote?.client_name || 'Lead',
        phone: first.lead?.phone || first.quote?.client_phone,
        note: first.note || first.lead?.company || '',
        late: d < today,
        nurture: list.every(r => r.cadence_type === 'nurture'),
        meeting: sales && /^Meeting/i.test(first.note || '') && !!first.lead,
        when: d < today ? dayMonth(d) : d === today || d === tomorrow ? (time12(first.follow_up_time) || 'Any time') : weekday(d),
      }
      out[d <= today ? 'today' : d === tomorrow ? 'tom' : 'week'].push({ ...item, d })
    }
    // Due today first (by time), then overdue newest-first, so old ones don't bury today's.
    out.today = [...out.today.filter(x => !x.late), ...out.today.filter(x => x.late).sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0))]
    if (sales) {
      // Sales (design dayList): late ones first, then by time.
      const t = x => `${x.d} ${x.rows[0].follow_up_time || '99'}`
      out.today = [...out.today.filter(x => x.late), ...out.today.filter(x => !x.late)].sort((a, b) => (b.late - a.late) || (t(a) < t(b) ? -1 : t(a) > t(b) ? 1 : 0))
    } else {
      // Phase 848: Nurture check-ins go after the real call-backs.
      out.today.sort((a, b) => a.nurture - b.nurture)
    }
    return out
  }, [rows, today, tomorrow, sales])
  const asBooking = item => ({ ...item.rows[0], leads: item.lead })

  // Buying chance ring per row (Phase 813): re-fetched for the open tab on every reload (so a call just made counts), 200 per lookup
  const [chance, setChance] = useState({})
  const list = groups[tab]
  useEffect(() => {
    const need = list.filter(x => x.scoreId).map(x => ({ id: x.scoreId, stage: x.lead?.stage }))
    if (!need.length) return
    let live = true
    ;(async () => {
      for (let i = 0; i < need.length && live; i += 200) {
        const part = need.slice(i, i + 200)
        const got = await fetchLeadChances(part)
        if (live) setChance(p => ({ ...p, ...got }))
      }
    })()
    return () => { live = false }
  }, [list]) // eslint-disable-line react-hooks/exhaustive-deps

  function call(item) {
    if (item.lead) return quickLogCall(item.lead)
    const p = String(item.phone || '').replace(/\D/g, '')
    if (p.length < 10) { pushToast('No phone on this follow-up.', 'danger'); return }
    dialPhone(p)
  }

  async function act(kind) {
    const item = sheet
    if (!item || busy) return
    setBusy(true)
    try {
      if (kind === 'done') {
        const ok = await markFollowUpsDone(item.rows, { userId: profile.id, name: item.name, phone: item.phone })
        if (ok) { setSheet(null); pushToast('Follow-up closed.', 'success'); load() }
      } else {
        const to = await snoozeOneHour(item.rows)
        setSheet(null); pushToast(to.date === today ? `Moved to ${time12(to.time)}.` : `Moved to ${dayMonth(to.date)}, ${time12(to.time)}.`, 'success'); load()
      }
    } catch (e) {
      pushToast(`Could not save: ${e.message || e}`, 'danger')
    } finally { setBusy(false) }
  }

  const TABS = [['today', 'Today'], ['tom', 'Tomorrow'], ['week', 'This week']]

  return (
    <div className="tcn pg">
      <TcBar title="Follow-ups" />
      <div className="seg" role="tablist">
        {TABS.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {l}{rows ? ` ${groups[k].length}` : ''}
          </button>
        ))}
      </div>
      {err ? <div className="err" role="alert">Could not load follow-ups: {err}<button type="button" onClick={load}>Try again</button></div>
        : rows === null ? <div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /><span>Loading…</span></div>
        : list.length === 0 ? <div className="list"><div className="done"><b>Nothing here</b><span>{sales ? 'No follow-ups in this list.' : `No follow-ups ${tab === 'today' ? 'due today' : tab === 'tom' ? 'for tomorrow' : 'later this week'}.`}</span></div></div>
        : <div className="list">{list.map(item => (
            <div key={item.key} className="row tap" role="button" tabIndex={0}
              onClick={() => setSheet(item)} onKeyDown={e => { if (e.key === 'Enter') setSheet(item) }}>
              {(() => { const c = item.scoreId ? chance[item.scoreId] : null; return (
                <span className={`bc-ring ${sales ? 'sm' : 'xs'}`} style={{ '--p': c?.score || 0, '--c': c ? BAND_COLOR[c.band] : 'var(--v2-line)' }}
                  aria-label={c ? `Buying chance ${c.score}, ${c.band}` : 'Buying chance not shown'}><b className="num">{c ? c.score : ''}</b></span>
              ) })()}
              <div className="tx"><b>{item.name}</b><span className="one">{item.note || (item.rows.length > 1 ? `${item.rows.length} follow-ups open` : 'Follow up')}</span>
                <span className="tags"><span className={`tag sm ${item.late ? 't-rose' : 't-cb'}`}>{sales && /^Meeting/i.test(item.rows[0].note || '') ? <><MapPin size={14} strokeWidth={1.6} />Meeting · </> : <Clock size={14} strokeWidth={1.6} />}{item.late && !sales ? 'Overdue · ' : ''}{item.when}</span>{!sales && item.nurture && <span className="tag sm" style={{ whiteSpace: 'nowrap' }}>Nurture · after hot leads</span>}{!sales && item.lead?.source && <span className="tag sm t-new" style={{ whiteSpace: 'nowrap' }}>{item.lead.source}</span>}</span></div>
              {item.meeting
                ? <button type="button" className="callmini" aria-label={`Directions to ${item.name}`} onClick={e => { e.stopPropagation(); setMSheet({ kind: 'dir', fu: asBooking(item) }) }}>
                    <MapPin size={18} strokeWidth={1.6} />
                  </button>
                : <button type="button" className="callmini" aria-label={`Call ${item.name}`} onClick={e => { e.stopPropagation(); call(item) }}>
                    <Phone size={18} strokeWidth={1.6} />
                  </button>}
            </div>
          ))}</div>}
      <p className="lead-in foot">Tap a row to snooze or close it. Each lead is shown once, even if it has more than one follow-up open.</p>

      <Modal open={!!sheet} onClose={() => !busy && setSheet(null)} title={sheet?.name || ''} size="sm">
        <div className="tcn">
          {sales && sheet && <p className="lead-in">{[sheet.note, sheet.when].filter(Boolean).join(' · ')}</p>}
          {sheet?.meeting ? <div className="list menu">
            <button type="button" className="row mrow" onClick={() => { const it = sheet; setSheet(null); setHere({ lead: it.lead, fu: asBooking(it) }) }}>
              <span className="mic"><MapPin size={16} strokeWidth={1.6} /></span><b>I'm here</b>
            </button>
            <button type="button" className="row mrow" onClick={() => { const it = sheet; setSheet(null); setMSheet({ kind: 'dir', fu: asBooking(it) }) }}>
              <span className="mic"><Navigation size={16} strokeWidth={1.6} /></span><b>Directions</b>
            </button>
            <button type="button" className="row mrow" onClick={() => { const it = sheet; setSheet(null); setMSheet({ kind: 'move', fu: asBooking(it) }) }}>
              <span className="mic"><CalendarClock size={16} strokeWidth={1.6} /></span><b>Move this meeting</b>
            </button>
            <button type="button" className="row mrow" onClick={() => { const it = sheet; setSheet(null); call(it) }}>
              <span className="mic"><Phone size={16} strokeWidth={1.6} /></span><b>Call</b>
            </button>
          </div> : <div className="list menu">
            <button type="button" className="row mrow" disabled={busy} onClick={() => { const it = sheet; setSheet(null); call(it) }}>
              <span className="mic"><Phone size={16} strokeWidth={1.6} /></span><b>Call now</b>
            </button>
            <button type="button" className="row mrow" disabled={busy} onClick={() => act('snooze')}>
              <span className="mic"><Clock size={16} strokeWidth={1.6} /></span><b>Snooze 1 hour</b>
            </button>
            <button type="button" className="row mrow" disabled={busy} onClick={() => act('done')}>
              <span className="mic">{busy ? <Loader2 size={16} strokeWidth={1.6} className="spin" /> : <Check size={16} strokeWidth={1.6} />}</span><b>Mark done</b>
            </button>
            {sheet?.lead && (
              <button type="button" className="row mrow" disabled={busy} onClick={() => navigate(`/tc/lead/${sheet.lead.id}`)}>
                <span className="mic"><ExternalLink size={16} strokeWidth={1.6} /></span><b>Open lead</b>
              </button>
            )}
          </div>}
        </div>
      </Modal>
      {sales && <MeetingSheets open={mSheet} setOpen={setMSheet} chance={chance} onChanged={load} />}
      {here && <MeetingSheet lead={here.lead} booking={here.fu} booked={groups.today.filter(x => x.meeting).map(asBooking)} onClose={() => setHere(null)} onSaved={() => load()} />}
      {callModals}
    </div>
  )
}
