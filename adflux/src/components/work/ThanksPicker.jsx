// Phase 941: "Say thanks" for a finished part - one emoji + one line, saved by work_thank_part (one per part).
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { toastSuccess } from '../v2/Toast'
import '../../styles/work-alert.css'

const EMOJI = ['🙏', '👏', '🎉', '❤️', '👍', '⭐']
const LINES = ['Thank you', 'Great work', 'Well done', 'Super fast', 'Client is happy']

export default function ThanksPicker({ partId, name, title, onClose, onSent }) {
  const [emoji, setEmoji] = useState('👏')
  const [line, setLine] = useState('Great work')
  const [own, setOwn] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const text = own.trim() || line
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [onClose])
  const send = async () => {
    if (busy) return
    if (text.length < 2) return setErr('Write a few letters.')
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('work_thank_part', { p_part: partId, p_emoji: emoji, p_line: text })
    setBusy(false)
    if (error) return setErr(error.message || 'Could not send.')
    toastSuccess(`Thanks sent to ${name}.`)
    onSent?.({ emoji, line: text })
    onClose()
  }
  return (
    <div className="wa-dim" onClick={(e) => { e.stopPropagation(); onClose() }}>
      <div className="wa-modal" role="dialog" aria-modal="true" aria-labelledby="wa-th" onClick={(e) => e.stopPropagation()}>
        <h2 id="wa-th">Thank {name}</h2>
        <div className="wa-sub">{title}</div>
        <div className="wa-emo">{EMOJI.map((e) => <button key={e} type="button" className={e === emoji ? 'on' : ''} aria-label={e} aria-pressed={e === emoji} onClick={() => setEmoji(e)}>{e}</button>)}</div>
        <div className="wa-lines">{LINES.map((l) => <button key={l} type="button" className={!own.trim() && l === line ? 'on' : ''} onClick={() => { setLine(l); setOwn('') }}>{l}</button>)}</div>
        <input className="wa-inp" maxLength={60} value={own} onChange={(e) => setOwn(e.target.value)} placeholder="Or write your own line" aria-label="Your own line" />
        <div className="wa-err" role="alert">{err}</div>
        <div className="wa-row">
          <button type="button" className="wa-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="wa-btn y" disabled={busy} onClick={send}>Send {emoji} {text}</button>
        </div>
      </div>
    </div>
  )
}
