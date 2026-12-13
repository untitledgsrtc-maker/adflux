// src/pages/v2/TcCallsV2.jsx
//
// Telecaller redesign step 2 - "My Calls" (design: telecaller_minimal.html calls()).
// New address /tc/calls, beside the current /calls (unchanged). Reads the same
// call_logs rows as CallLogsV2 for the logged-in person. Read only.

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2, Phone } from 'lucide-react'
import { isSalesNew } from '../../utils/salesTrial'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { istTodayISO, istTodayPlusDays } from '../../utils/istDate'
import TcBar from '../../components/tc/TcBar'
import '../../styles/tc-new.css'

const OUTCOME = {
  connected: 'Connected', no_answer: 'Not answered', busy: 'Busy', wrong_number: 'Wrong number',
  callback_requested: 'Busy, call me later', sales_ready: 'Interested', already_client: 'Already a client', not_interested: 'Not interested',
}
// What she picked in the outcome box (lead_activities.outcome). call_logs keeps 'connected' for both
// Interested and Not interested (connect rate needs that), so the row label comes from here (owner 10 Dec 2026).
const PICKED = { positive: 'Interested', negative: 'Not interested', no_answer: 'Not answered', callback: 'Busy, call me later', neutral: 'Maybe' }
const time = iso => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).replace(/\b(am|pm)\b/, s => s.toUpperCase())
const dur = s => { s = Number(s) || 0; return s >= 60 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${s}s` }
// Row written when the Call button is tapped; the phone's own call record (if the app read it) is a separate row.
const isTap = r => /^tel-tap audit/i.test(r.notes || '')
const last10 = p => String(p || '').replace(/\D/g, '').slice(-10)

export default function TcCallsV2() {
  const profile = useAuthStore(s => s.profile)
  const navigate = useNavigate()
  const [tab, setTab] = useState('today')
  const [rows, setRows] = useState(null)
  const [picked, setPicked] = useState([])
  const [err, setErr] = useState('')
  const [tick, setTick] = useState(0)
  useAutoRefresh(() => setTick(t => t + 1), { userId: profile?.id })

  const today = istTodayISO()
  const yday = istTodayPlusDays(-1)

  useEffect(() => {
    if (!profile?.id) return
    let off = false
    supabase.from('call_logs')
      .select('id, call_at, direction, duration_seconds, outcome, client_phone, lead_id, notes, lead:lead_id(id, name)')
      .eq('user_id', profile.id)
      .gte('call_at', `${yday}T00:00:00+05:30`)
      .lte('call_at', `${today}T23:59:59+05:30`)
      .order('call_at', { ascending: false })
      .limit(500)
      .then(({ data, error }) => { if (off) return; if (error) setErr(error.message); else { setErr(''); setRows(data || []) } })
    // Labels only: if this read fails the rows keep their call_logs label.
    supabase.from('lead_activities')
      .select('lead_id, outcome, created_at')
      .eq('created_by', profile.id).eq('activity_type', 'call').not('outcome', 'is', null)
      .gte('created_at', `${yday}T00:00:00+05:30`)
      .lte('created_at', `${today}T23:59:59+05:30`)
      .limit(1000)
      .then(({ data }) => { if (!off) setPicked(data || []) })
    return () => { off = true }
  }, [profile?.id, today, yday, tick])

  // Closest outcome-box pick on the same lead within 40 min of the call (the save step uses the same window).
  const pickedFor = r => {
    if (!r.lead_id) return null
    const t = new Date(r.call_at)
    let best = null
    for (const a of picked) {
      if (a.lead_id !== r.lead_id) continue
      const gap = Math.abs(new Date(a.created_at) - t)
      if (gap <= 40 * 60000 && (!best || gap < best.gap)) best = { gap, o: a.outcome }
    }
    return best ? PICKED[best.o] : null
  }

  const groups = useMemo(() => {
    const dayOf = r => new Date(r.call_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    // Show a call once: drop the tap row when the phone also recorded a call to that number within 15 min.
    const real = (rows || []).filter(r => !isTap(r))
    const all = (rows || []).filter(r => !isTap(r) || !real.some(x => last10(x.client_phone) === last10(r.client_phone) && Math.abs(new Date(x.call_at) - new Date(r.call_at)) < 15 * 60000))
    const t = all.filter(r => dayOf(r) === today)
    return {
      today: t.filter(r => r.direction !== 'missed'),
      missed: t.filter(r => r.direction === 'missed'),
      yday: all.filter(r => dayOf(r) === yday),
    }
  }, [rows, today, yday])

  // Same rule as the Today page's calls number (TelecallerV2 Phase 114.1): 10s+, lead-tied, not missed.
  const counted = (rows || []).filter(r => Number(r.duration_seconds) >= 10 && r.lead_id && r.direction !== 'missed'
    && new Date(r.call_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) === today).length
  const list = groups[tab]
  const sales = isSalesNew(profile)
  const tabs = [['today', `Today · ${counted}`], ['missed', `Missed · ${groups.missed.length}`], ['yday', 'Yesterday']]

  return (
    <div className="tcn pg">
      <TcBar title="My Calls" back={['/tc/me', 'Back to Me']} />
      <div className="seg" role="tablist" aria-label="Which calls">
        {tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {err ? <div className="err" role="alert">Could not load your calls: {err}<button type="button" onClick={() => setTick(t => t + 1)}>Try again</button></div>
        : rows === null ? <div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /><span>Loading…</span></div>
        : list.length === 0 ? <div className="list"><div className="row"><div className="tx"><span>{tab === 'missed' ? 'No missed calls today.' : 'No calls yet.'}</span></div></div></div>
        : <div className="list">{list.map(r => {
            const unknown = !r.lead_id   // a call to a number that is not one of her leads
            const name = r.lead?.name || (unknown ? 'Unknown number' : r.client_phone) || 'Unknown number'
            const base = r.direction === 'missed' ? 'Missed · call them back'
              : isTap(r) ? 'Tapped, not dialled · does not count'
              : [Number(r.duration_seconds) > 0 && dur(r.duration_seconds), pickedFor(r) || OUTCOME[r.outcome] || (r.direction === 'incoming' ? 'Incoming' : 'Called')].filter(Boolean).join(' · ')
            const sub = unknown ? [r.client_phone, base, 'not one of your leads'].filter(Boolean).join(' · ') : base
            const open = r.lead_id ? () => navigate(`/tc/lead/${r.lead_id}`) : undefined
            return (
              <div key={r.id} className={`row${open ? ' tap' : ''}${isTap(r) ? ' dim' : ''}`} onClick={open} role={open ? 'link' : undefined}
                tabIndex={open ? 0 : undefined} onKeyDown={open ? e => { if (e.key === 'Enter') open() } : undefined}>
                <span className="time num">{time(r.call_at)}</span>
                <div className="tx"><b>{name}</b><span>{sub}</span></div>
                {sales && tab === 'missed' && (r.lead_id
                  ? <button type="button" className="callmini" aria-label="Call back" onClick={e => { e.stopPropagation(); open() }}><Phone size={16} strokeWidth={1.6} /></button>
                  : r.client_phone && <a className="callmini" href={`tel:${r.client_phone}`} aria-label="Call back" onClick={e => e.stopPropagation()}><Phone size={16} strokeWidth={1.6} /></a>)}
              </div>
            )
          })}</div>}
      {sales && <p className="lead-in" style={{ marginTop: 12 }}>Faded rows: the Call button was tapped but the phone did not dial. They do not count.</p>}
    </div>
  )
}
