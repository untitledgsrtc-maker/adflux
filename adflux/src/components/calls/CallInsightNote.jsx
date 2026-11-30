// Phase 726 — the AI note for a recorded call (admin / co_owner only).
// Shows the short summary with the rest folded away. When a recorded call of 30 s
// or more has no note yet, offers "Write AI note" (process-recording function).
// The note is a reading aid: it never changes the call, the lead or any score.
import { useState } from 'react'
import { Sparkles, Loader2, ChevronDown, ChevronUp, Headphones } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { toastError } from '../v2/Toast'

const OFFER = { yes: 'Offer explained clearly', partly: 'Offer partly explained', no: 'Offer not explained' }

export default function CallInsightNote({ callId, durationSeconds, note, onChanged }) {
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)

  async function write() {
    if (busy) return
    setBusy(true)
    const { data, error } = await supabase.functions.invoke('process-recording', { body: { call_id: callId } })
    setBusy(false)
    if (error || data?.ok === false) { toastError(error, 'Could not write the note. Try again in a minute.'); return }
    onChanged?.()
  }

  const wrap = { marginTop: 6, maxWidth: 360, fontSize: 13, color: 'var(--text)', whiteSpace: 'normal' }

  if (!note || note.status === 'failed') {
    if ((Number(durationSeconds) || 0) < 30) return null
    return (
      <div style={wrap}>
        {note?.status === 'failed' && (
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>No note yet: {note.error || 'it could not be written'}</div>
        )}
        <button type="button" onClick={write} disabled={busy}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 32, padding: '0 10px', borderRadius: 999,
                         border: '1px solid var(--border-strong)', background: 'transparent', color: 'var(--text)', fontSize: 12,
                         cursor: busy ? 'default' : 'pointer' }}>
          {busy ? <Loader2 size={14} strokeWidth={1.6} style={{ animation: 'spin 1s linear infinite' }} /> : <Sparkles size={14} strokeWidth={1.6} />}
          {busy ? 'Writing the note' : 'Write AI note'}
        </button>
      </div>
    )
  }

  if (note.status === 'processing') {
    return <div style={{ ...wrap, fontSize: 12, color: 'var(--text-muted)' }}>AI note is being written</div>
  }

  return (
    <div style={wrap}>
      {note.worth_listening && (
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginBottom: 4, padding: '2px 8px', borderRadius: 999,
                      fontSize: 12, fontWeight: 600, color: 'var(--warning)', border: '1px solid var(--warning)' }}>
          <Headphones size={14} strokeWidth={1.6} /> Worth listening
        </div>
      )}
      <div>{note.summary || 'No summary.'}</div>
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 4, padding: '6px 0', minHeight: 32,
                       background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 12, cursor: 'pointer' }}>
        {open ? <ChevronUp size={14} strokeWidth={1.6} /> : <ChevronDown size={14} strokeWidth={1.6} />}
        {open ? 'Less' : 'More'}
      </button>
      {open && (
        <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
          {note.client_said && <div><b>Client said:</b> {note.client_said}</div>}
          {note.objections?.length > 0 && <div><b>Objections:</b> {note.objections.join(', ')}</div>}
          {OFFER[note.offer_explained] && <div>{OFFER[note.offer_explained]}</div>}
          {note.next_step && <div><b>Next step:</b> {note.next_step}</div>}
          {note.coaching && <div><b>To improve:</b> {note.coaching}</div>}
          {note.transcript && (
            <details>
              <summary style={{ cursor: 'pointer', color: 'var(--text-muted)', fontSize: 12 }}>Transcript (machine-made, may have mistakes)</summary>
              <div style={{ marginTop: 4, fontSize: 12, color: 'var(--text-muted)', overflowWrap: 'anywhere' }}>{note.transcript}</div>
            </details>
          )}
        </div>
      )}
    </div>
  )
}
