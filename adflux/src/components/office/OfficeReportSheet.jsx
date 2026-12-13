// Day report (design office_simple.html report()), Safika trial. The WhatsApp text and the work_mark_report_shared save are
// copies of the old MyWorkV2 EveningCard share (keep them identical until switch day); the old HR hiring block is left out
// (office staff only). Display only, never touches pay.
import { useEffect, useRef, useState } from 'react'
import { Send } from 'lucide-react'
import { Capacitor } from '@capacitor/core'
import { supabase } from '../../lib/supabase'
import { toastError } from '../v2/Toast'
import { openWhatsAppShare } from '../../utils/whatsappSummary'
import { openExternalUrl } from '../../utils/openExternal'
import { fmtDur, fmtTimeIST, istHour, istHourOf, dueState } from '../../utils/workUtils'
import { loadOfficeScores } from '../work/OnTimeScoreCard'
import OfficeSheet from './OfficeSheet'

const minOf = (iso) => { const [h, m] = new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).split(':').map(Number); return h * 60 + m }

export default function OfficeReportSheet({ uid, name, today, entries, items, secs, projName, onClose }) {
  const [note, setNote] = useState('')
  const [shared, setShared] = useState(null)
  const [os, setOs] = useState(null)
  const [busy, setBusy] = useState(false)
  const latch = useRef(false)
  const evening = istHour() >= 19
  useEffect(() => {
    let on = true
    const mine = (rows) => (rows || []).find((x) => x.user_id === uid) || null
    supabase.from('work_report_shares').select('shared_at').eq('user_id', uid).eq('work_date', today).maybeSingle().then(({ data }) => { if (on) setShared(data || null) })
    Promise.all([loadOfficeScores(today, today), loadOfficeScores(today.slice(0, 8) + '01', today)])
      .then(([d, m]) => { if (on) setOs({ day: mine(d), month: mine(m) }) }, () => { if (on) setOs({}) })   // share waits for the score, like the old card had it ready
    return () => { on = false }
  }, [uid, today])

  const ap = (entries || []).filter((e) => e.status === 'approved')
  const running = ap.some((e) => !e.ended_at)
  const inRow = ap.find((e) => !(e.source === 'added_later' && istHourOf(e.started_at) < 7)) || ap[0]
  const last = ap.filter((e) => e.ended_at).slice(-1)[0]
  const lunchRan = ap.some((e) => minOf(e.started_at) < 840 && (e.ended_at ? minOf(e.ended_at) : minOf(new Date().toISOString())) > 780)
  const finished = items.filter((i) => i.status === 'finished' && i.finishedDay === today)
  const routine = items.filter((i) => i.repeat && (i.due === today || i.finishedDay === today))   // same routine rule as Today
  const proc = items.filter((i) => i.status === 'in_process').length
  const stillOpen = items.filter((i) => i.status !== 'finished' && i.status !== 'postponed' && !i.repeat && (!i.due || i.due <= today)).length
  const late = items.filter((i) => i.status !== 'finished' && i.status !== 'postponed' && dueState(i.due, i.status).cls === 'bad').length
  const proofs = finished.filter((i) => i.finishNote)
  const osDay = os?.day?.score != null ? os.day : null
  const osMonth = os?.month?.score != null ? os.month : null
  const osTxt = (o) => `Tasks ${Math.round(o.task_pts)}/20 · Hours ${Math.round(o.hours_pts)}/50 · In by 10:15 ${Math.round(o.punct_pts)}/30`
  // Same day-score estimate as the old card (on time = before the due day, or on it by the due time).
  const scored = finished.filter((i) => i.due)
  const onTimeToday = scored.filter((i) => {
    if (i.finishedDay < i.due) return true
    if (i.finishedDay > i.due) return false
    if (!i.dueTime) return true
    return new Date(i.finishedAt).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hourCycle: 'h23' }) <= String(i.dueTime).slice(0, 8).padEnd(8, ':00')
  }).length
  const dayScore = scored.length ? Math.round(onTimeToday / scored.length * 100) : null
  const span = (() => {
    if (!ap.length) return null
    const end = running ? Date.now() : Math.max(...ap.filter((e) => e.ended_at).map((e) => new Date(e.ended_at).getTime()))
    const atWork = Math.max(0, (end - new Date(inRow.started_at).getTime()) / 1000)
    return { atWork, gap: Math.max(0, atWork - secs) }
  })()

  // WhatsApp must open straight from the tap (iPhone blocks a link opened after an await), so the text is built from what
  // is on screen, opened first, and the "shared" mark is saved afterwards. Text copied from MyWorkV2 EveningCard.
  const share = () => {
    if (latch.current) return
    latch.current = true; setBusy(true)
    try {
      const byProj = new Map(); let total = 0
      ap.forEach((e) => {
        const s = Math.max(0, ((e.ended_at ? new Date(e.ended_at) : new Date()) - new Date(e.started_at)) / 1000 - (e.break_seconds || 0))
        total += s; byProj.set(e.project_id, (byProj.get(e.project_id) || 0) + s)
      })
      if (!ap.length) total = secs
      const dateLbl = new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })
      const proj = [...byProj.entries()].sort((x, y) => y[1] - x[1])
      const lines = [
        '🟡 UNTITLED · DAY SUMMARY',
        `📅 ${dateLbl}`,
        `👤 ${name || 'Team member'} · Work team`,
        '',
        '📋 *TASKS*',
        `• Finished:   ${finished.length}`,
        `• In process: ${proc}${proc ? ' 🟡' : ''}`,
        `• Late:       ${late}${late ? ' 🔴' : ''}`,
        ...(osDay
          ? [`⭐ *DAY SCORE: ${Math.round(osDay.score)}/100* (${osTxt(osDay)})`, ...(osMonth ? [`📈 Month so far: ${Math.round(osMonth.score)}/100`] : [])]
          : [dayScore != null
            ? `⭐ *DAY SCORE (estimate): ${dayScore}%* (${onTimeToday} of ${scored.length} finished on time)`
            : '⭐ *DAY SCORE (estimate): -* (no task finished today with a due date)']),
        '',
        '⏱ *TIME*',
        `• Clock in:  ${inRow ? fmtTimeIST(inRow.started_at) : '-'}`,
        `• Clock out: ${running ? `${fmtTimeIST(new Date().toISOString())} (timer still running)` : (last ? fmtTimeIST(last.ended_at) : '-')}`,
        `• Hours:     ${fmtDur(total)}`,
        ...(span ? [`• At work (clock in to clock out): ${fmtDur(span.atWork)}`, `• On tasks: ${fmtDur(total)} · Not on a task: ${fmtDur(Math.max(0, span.atWork - total))}`] : []),
        '',
        '📊 *BY CLIENT*',
        ...(proj.length ? proj.map(([pid, sec]) => `• ${projName(pid) || 'Other'}: ${fmtDur(sec)}`) : ['• -']),
        ...(proofs.length ? ['', '📝 *WHAT I DID*', ...proofs.map((i) => `• ${i.title}: ${i.finishNote}`)] : []),
      ]
      if (note.trim()) lines.push('', `Note: ${note.trim()}`)
      const text = lines.join('\n')
      if (Capacitor.isNativePlatform()) openWhatsAppShare(text)
      else openExternalUrl(`https://wa.me/?text=${encodeURIComponent(text)}`)
      supabase.rpc('work_mark_report_shared', { p_date: today, p_note: note.trim() || null })
        .then(({ error }) => { if (error) console.warn('report mark failed', error.message); else setShared({ shared_at: new Date().toISOString() }) })
    } catch (e) { toastError(e, 'Could not open WhatsApp.') } finally { setTimeout(() => { latch.current = false; setBusy(false) }, 1500) }
  }

  const kv = (a, b, color) => <div className="kv"><span>{a}</span><b className="num" style={color ? { color } : undefined}>{b}</b></div>
  const inTime = inRow ? fmtTimeIST(inRow.started_at) : null
  return (
    <OfficeSheet title="Day report" onClose={onClose} foot={<>
      <button type="button" className="btn o" onClick={onClose}>Close</button>
      <button type="button" className="btn y" disabled={busy || !evening || os === null} onClick={share}><Send size={18} strokeWidth={1.6} aria-hidden="true" />Share to team group</button>
    </>}>
      {kv('Hours today', `${fmtDur(secs)} of 8h`)}
      {kv('Clock in', inTime ? `${inTime} · ${minOf(inRow.started_at) <= 615 ? 'on time' : 'late'}` : '-', inRow && minOf(inRow.started_at) > 615 ? 'var(--rose-t)' : null)}
      {kv('Clock out', running ? 'Still working' : last ? fmtTimeIST(last.ended_at) : '-')}
      {span && kv('At work vs on a job', `${fmtDur(span.atWork)} · ${fmtDur(secs)}`)}
      {kv('Lunch 1-2 PM', lunchRan ? 'Timer ran, counted' : 'Not counted')}
      {kv('Finished', finished.length)}
      {routine.length > 0 && kv('Daily routine', `${routine.filter((i) => i.status === 'finished').length} of ${routine.length}`)}
      {kv('Still open', stillOpen)}
      {kv('Late', late, late ? 'var(--rose-t)' : null)}
      {kv('Day score', osDay ? `${Math.round(osDay.score)} of 100` : dayScore != null ? `${dayScore}% (estimate)` : '-')}
      <div className="lbl">What I did</div>
      {finished.length === 0 && <p style={{ color: 'var(--muted)', fontSize: 13 }}>Nothing finished yet today.</p>}
      {finished.map((i) => <p key={i.id} style={{ fontSize: 14, marginBottom: 6 }}><b>{i.title}</b>{i.finishNote ? ` · ${i.finishNote}` : ''}</p>)}
      <input className="fld" value={note} maxLength={300} placeholder="Add a note for your team (optional)" aria-label="Note for your team" style={{ marginTop: 10 }} onChange={(e) => setNote(e.target.value)} />
      <p className="note">{shared ? `Shared at ${fmtTimeIST(shared.shared_at)}. ` : ''}Opens WhatsApp with this report filled in. {evening ? '' : 'Sharing opens at 7 PM. '}It does not change your pay.</p>
    </OfficeSheet>
  )
}
