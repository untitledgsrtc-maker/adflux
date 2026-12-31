// Phase 941 (owner 22 Dec 2026): full screens for (1) an urgent nudge on one of my tasks and (2) a thank-you
// for a task I finished. Mounted once in V2AppShell. Reads work_my_alerts(); answers with work_nudge_seen /
// work_thanks_seen. If those functions are not there yet, it shows nothing (the rest of the app is untouched).
// The nudge screen has no close cross and ignores Escape on purpose: one of its buttons must be tapped.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, Play, ExternalLink, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { toastError } from '../v2/Toast'
import { fmtTimeIST } from '../../utils/workUtils'
import '../../styles/work-alert.css'
import { ThanksBurst } from '../v2/ThanksPopup'

const fmtDue = (ymd, hhmm) => {
  if (!ymd) return ''
  const d = new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })
  if (!hhmm) return d
  const [h, m] = hhmm.split(':').map(Number)
  return `${d}, ${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

function beep() {
  try {
    const a = new (window.AudioContext || window.webkitAudioContext)()
    ;[0, 0.22, 0.44].forEach((t) => {
      const o = a.createOscillator(); const g = a.createGain(); o.frequency.value = 880
      g.gain.setValueAtTime(0.12, a.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + t + 0.18)
      o.connect(g).connect(a.destination); o.start(a.currentTime + t); o.stop(a.currentTime + t + 0.2)
    })
  } catch { /* no sound on this device */ }
}

export default function WorkAlertGate() {
  const uid = useAuthStore((s) => s.profile?.id)
  const myName = useAuthStore((s) => s.profile?.name)
  const tech = useAuthStore((s) => s.profile?.role === 'operation_executive')   // Phase 970: station nudges
  const navigate = useNavigate()
  const [queue, setQueue] = useState([])
  const [busy, setBusy] = useState(false)
  const [held, setHeld] = useState(false)   // another popup (call outcome, a form) is open: wait, so it is never covered or lost
  const shown = useRef(new Set())
  const btn = useRef(null)

  const load = useCallback(async () => {
    if (!uid) return
    // Phase 974: unread owner messages (Team page Nudge / Send a message) from the last 48 h, closed with the X
    const since = new Date(Date.now() - 48 * 3600 * 1000).toISOString()
    const [{ data, error }, ops, am] = await Promise.all([supabase.rpc('work_my_alerts'), tech ? supabase.rpc('ops_my_nudges') : {},
      supabase.from('admin_messages').select('id, title, body, created_at, sender:sender_id(name)').eq('recipient_id', uid).is('read_at', null).gte('created_at', since).order('created_at').limit(10)])
    if (error || !data) return
    const q = [...(am.data || []).map((m) => ({ id: m.id, kind: 'msg', at: m.created_at, title: m.title, body: m.body, sender: m.sender?.name })),
      ...(ops.data || []).map((n) => ({ ...n, kind: 'ops' })), ...(data.nudges || []).map((n) => ({ ...n, kind: 'nudge' })), ...(data.thanks || []).map((t) => ({ ...t, kind: 'thanks' })),
      ...(data.meet || []).map((t) => ({ ...t, kind: 'meet', emoji: '\u{1F64F}' }))]   // Phase 941.2: Monday-meeting thank-yous
      .sort((a, b) => String(a.at).localeCompare(String(b.at)))
    // Phase 959.1: work_my_alerts returns from_id (giver photo) and team thank-yous too
    setQueue(q)
  }, [uid, tech])

  useEffect(() => {
    if (!uid) return undefined
    load()
    const ch = supabase.channel(`work-alerts-${uid}`)
    if (tech) ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ops_nudges', filter: `user_id=eq.${uid}` }, load)
    ch
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'work_task_nudges', filter: `user_id=eq.${uid}` }, load)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'work_task_thanks', filter: `user_id=eq.${uid}` }, load)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'thank_you_recipients', filter: `user_id=eq.${uid}` }, load)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'admin_messages', filter: `recipient_id=eq.${uid}` }, load)
      .subscribe()
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    return () => { supabase.removeChannel(ch); document.removeEventListener('visibilitychange', onVis) }
  }, [uid, tech, load])

  const top = queue[0]
  useEffect(() => {
    if (!top) return undefined
    const other = () => [...document.querySelectorAll('[aria-modal="true"]')].some((el) => !el.closest('.wa-full, .tyb'))   // Phase 959.2: the photo card (.tyb) is this gate's own screen, not another popup
    setHeld(other())
    const t = setInterval(() => setHeld(other()), 1500)
    return () => clearInterval(t)
  }, [top])
  // the urgent screen ignores Escape, and Escape must not reach a popup behind it either
  useEffect(() => {
    if (!top || held || !['nudge', 'ops'].includes(top.kind)) return undefined
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault() } }
    document.addEventListener('keydown', k, true)
    return () => document.removeEventListener('keydown', k, true)
  }, [top, held])
  useEffect(() => {
    if (!top || held || shown.current.has(top.id)) return
    shown.current.add(top.id)
    if (top.kind === 'nudge' || top.kind === 'ops' || top.kind === 'msg') beep()
    // Windows app: bring its window in front of other programs
    const T = window.__TAURI_INTERNALS__
    if (T) { try { T.invoke('show_window', { label: 'main' }).then(() => T.invoke('bring_to_front', { label: 'main' })).catch(() => {}) } catch { /* not the Windows app */ } }
    btn.current?.focus()
  }, [top, held])

  if (!top || held) return null
  const drop = () => setQueue((q) => q.slice(1))
  const more = queue.length > 1 ? <div className="wa-count">1 of {queue.length}</div> : null

  const answer = async (how) => {
    if (busy) return
    setBusy(true)
    try {
      if (how === 'start') {
        const { error } = await supabase.rpc('work_clock_start', { p_project: null, p_label: null, p_part: top.part_id })
        // not on the timeclock: still close the screen and open the task
        if (error && !/timeclock/i.test(error.message || '')) { toastError(error, 'Could not start the timer.'); return }
      }
      await supabase.rpc('work_nudge_seen', { p_nudge: top.id, p_how: how })   // best effort: the screen closes either way
      drop()
      if (how === 'open' || how === 'start') navigate('/my-work')
    } finally { setBusy(false) }
  }
  const closeThanks = async () => {
    if (busy) return
    setBusy(true)
    try {
      if (top.kind === 'meet') {
        await supabase.rpc('work_meeting_thanks_seen', { p_rec: top.id })
        // the home-page "You were thanked" card should not show this one again
        try { const k = 'thanked_seen_v1'; const a = JSON.parse(localStorage.getItem(k) || '[]'); if (!a.includes(top.thank_id)) localStorage.setItem(k, JSON.stringify([...a, top.thank_id].slice(-200))) } catch { /* storage blocked */ }
        window.dispatchEvent(new Event('thanked-seen'))   // Phase 959.3: home card hides it too
      } else await supabase.rpc('work_thanks_seen', { p_thanks: top.id })
      drop()
    } finally { setBusy(false) }
  }

  if (top.kind === 'msg') {   // Phase 974: owner's nudge / message, full screen until the X or Got it
    const from = (top.sender || 'The office').trim().split(/\s+/)[0]
    const close = async () => {
      if (busy) return
      setBusy(true)
      try {
        await supabase.from('admin_messages').update({ read_at: new Date().toISOString() }).eq('id', top.id).is('read_at', null)   // best effort: closes either way
        drop()
      } finally { setBusy(false) }
    }
    return (
      <div className="wa-full wa-red" role="alertdialog" aria-modal="true" aria-labelledby="wa-who">
        <button type="button" className="wa-x" aria-label="Close" disabled={busy} onClick={close}><X size={22} strokeWidth={1.6} /></button>
        {more}
        <div className="wa-box">
          <div className="wa-ring"><Bell size={40} strokeWidth={1.6} aria-hidden="true" /></div>
          <div className="wa-big">Message</div>
          <div className="wa-who" id="wa-who">From {from}</div>
          <div className="wa-task">
            <div className="wa-t">{top.body || top.title}</div>
            <div className="wa-kv"><span>Sent</span><b>{fmtTimeIST(top.at)}</b></div>
          </div>
          <div className="wa-acts"><button ref={btn} type="button" className="wa-btn y" disabled={busy} onClick={close}>Got it</button></div>
          <div className="wa-note">{from} sees that you have read it.</div>
        </div>
      </div>
    )
  }
  if (top.kind === 'ops') {   // Phase 970: "Nudge" on the Operations page, in the technician's own language
    const gu = localStorage.getItem('ops2_lang') === 'gu'
    const L = (g, e) => (gu ? g : e)
    const from = top.sender || L('ઓફિસ', 'Office')
    const close = async (open) => {
      if (busy) return
      setBusy(true)
      try {
        await supabase.rpc('ops_nudge_seen', { p_nudge: top.id })   // best effort: the screen closes either way
        drop()
        if (open) navigate(`/ops-home?station=${top.depot_id}`)
      } finally { setBusy(false) }
    }
    return (
      <div className="wa-full wa-red" role="alertdialog" aria-modal="true" aria-labelledby="wa-who">
        {more}
        <div className="wa-box">
          <div className="wa-ring"><Bell size={40} strokeWidth={1.6} aria-hidden="true" /></div>
          <div className="wa-big">{L('તાત્કાલિક કામ', 'Urgent task')}</div>
          <div className="wa-who" id="wa-who">{L(`${from} તમારી રાહ જુએ છે`, `${from} is waiting on you`)}</div>
          <div className="wa-task">
            <div className="wa-t">{top.title}</div>
            <div className="wa-kv"><span>{L('બંધ સ્ક્રીન', 'Screens off')}</span><b>{top.off}</b></div>
            <div className="wa-kv"><span>{L('યાદ કરાવ્યું', 'Nudged')}</span><b>{fmtTimeIST(top.at)}</b></div>
          </div>
          <div className="wa-acts">
            <button ref={btn} type="button" className="wa-btn y" disabled={busy} onClick={() => close(true)}><ExternalLink size={18} strokeWidth={1.6} aria-hidden="true" />{L('કામ ખોલો', 'Open the fault')}</button>
            <button type="button" className="wa-btn ghost" disabled={busy} onClick={() => close(false)}>{L('જોયું, હવે આ જ કરીશ', 'Seen, I will do it next')}</button>
          </div>
          <div className="wa-note">{L(`તમે જોયું તે ${from} ને દેખાશે.`, `${from} sees that you have seen it.`)}</div>
        </div>
      </div>
    )
  }
  if (top.kind === 'nudge') {
    return (
      <div className="wa-full wa-red" role="alertdialog" aria-modal="true" aria-labelledby="wa-who">
        {more}
        <div className="wa-box">
          <div className="wa-ring"><Bell size={40} strokeWidth={1.6} aria-hidden="true" /></div>
          <div className="wa-big">Urgent task</div>
          <div className="wa-who" id="wa-who">{top.sender || 'Your head'} is waiting on you</div>
          <div className="wa-task">
            <div className="wa-t">{top.title}</div>
            {top.client && <div className="wa-kv"><span>Client</span><b>{top.client}</b></div>}
            {top.due_date && <div className="wa-kv"><span>Due</span><b>{fmtDue(top.due_date, top.due_time)}</b></div>}
            <div className="wa-kv"><span>Nudged</span><b>{fmtTimeIST(top.at)}</b></div>
          </div>
          <div className="wa-acts">
            <button ref={btn} type="button" className="wa-btn y" disabled={busy} onClick={() => answer('start')}><Play size={18} strokeWidth={1.6} aria-hidden="true" />Start timer now</button>
            <button type="button" className="wa-btn" disabled={busy} onClick={() => answer('open')}><ExternalLink size={18} strokeWidth={1.6} aria-hidden="true" />Open the task</button>
            <button type="button" className="wa-btn ghost" disabled={busy} onClick={() => answer('seen')}>Seen, I will do it next</button>
          </div>
          <div className="wa-note">{top.sender || 'Your head'} sees that you have seen it.</div>
        </div>
      </div>
    )
  }
  if (top.kind === 'meet') {   // Phase 959: photo card (design _design_reference/thankyou_animation.html), stays until Close
    const giver = { name: top.sender || 'A teammate', userId: top.from_id }
    const me = (myName || '').trim().split(/\s+/)[0] || ''
    const mine = me && me === me.toUpperCase() ? me.charAt(0) + me.slice(1).toLowerCase() : me
    return <ThanksBurst key={top.id} pics={[giver]} from={giver} kicker={`${giver.name} thanked you`} title={mine ? `Thank you, ${mine}!` : 'Thank you!'}
      reason={top.line} fromLine={`from ${giver.name} · Monday meeting`} busy={busy} onClose={closeThanks} />
  }
  // on time = finished on/before the due day, and by the due time on that day (IST)
  const finIST = top.finished_at ? new Date(top.finished_at).toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }) : ''
  const onTime = finIST && top.due_date
    ? finIST.slice(0, 10) < top.due_date || (finIST.slice(0, 10) === top.due_date && (!top.due_time || finIST.slice(11, 16) <= top.due_time.slice(0, 5)))
    : null
  return (
    <div className="wa-full wa-grn" role="dialog" aria-modal="true" aria-labelledby="wa-from">
      <div className="wa-conf" aria-hidden="true">
        {Array.from({ length: 12 }, (_, k) => <i key={k} style={{ left: `${k * 8 + 3}%`, background: ['var(--accent,#FFE600)', 'var(--success,#10B981)', 'var(--text,#f1f5f9)'][k % 3], animationDelay: `${(k * 0.37) % 3}s` }} />)}
      </div>
      {more}
      <div className="wa-box">
        <div className="wa-emoji" aria-hidden="true">{top.emoji}</div>
        <div className="wa-from" id="wa-from">{top.sender || 'Your head'} says</div>
        <div className="wa-msg">{top.line}</div>
        {top.kind === 'meet' ? (
          <div className="wa-task">
            <div className="wa-t">Monday meeting</div>
            {top.meeting_date && <div className="wa-kv"><span>Meeting</span><b>{fmtDue(top.meeting_date)}</b></div>}
            <div className="wa-kv"><span>Thanked at</span><b>{fmtTimeIST(top.at)}</b></div>
          </div>
        ) : (
        <div className="wa-task">
          <div className="wa-t">{top.title}</div>
          {top.finished_at && <div className="wa-kv"><span>You finished</span><b>{fmtTimeIST(top.finished_at)}</b></div>}
          {onTime != null && <div className="wa-kv"><span>Due was</span><b>{fmtDue(top.due_date, top.due_time)}{onTime ? ' · on time' : ''}</b></div>}
        </div>
        )}
        <div className="wa-acts"><button ref={btn} type="button" className="wa-btn y" disabled={busy} onClick={closeThanks}>Close</button></div>
      </div>
    </div>
  )
}
