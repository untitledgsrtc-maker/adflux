// src/components/work/OffsiteCheckinPrompt.jsx
//
// Phase 725 — shown when the office check-in fence (Phase 707) refuses a check-in.
// Two ways forward, in this order:
//   1. "Check my location again" - takes a fresh, exact location and retries. The
//      first check-in uses a quick, rough location that can be a few hundred metres off.
//   2. "Send reason to admin" - files an off-site request; the check-in then goes
//      through marked "waiting for approval" and the person can keep working.
// Only people who have an office check-in site ever see this.

import { useState } from 'react'
import { MapPin, Loader2, Send } from 'lucide-react'
import Modal from '../v2/primitives/Modal'
import { supabase } from '../../lib/supabase'
import { fenceErrorKind, fenceErrorText } from '../../utils/checkinFence'

function exactLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) { resolve(null); return }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy) }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    )
  })
}

export default function OffsiteCheckinPrompt({ message, onRetry, onClose }) {
  const [busy, setBusy] = useState('')      // '' | 'locate' | 'send'
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const kind = fenceErrorKind(message)
  if (!kind) return null

  async function checkAgain() {
    if (busy) return
    setBusy('locate'); setErr('')
    const gps = await exactLocation()
    setBusy('')
    if (!gps) { setErr('Could not get your location. Turn Location on, step near a window, and try again.'); return }
    onRetry(gps)
  }

  async function sendReason() {
    if (busy) return
    if (reason.trim().length < 3) { setErr('Please write why you are checking in away from the office.'); return }
    setBusy('send'); setErr('')
    const gps = await exactLocation()
    const { error } = await supabase.rpc('request_offsite_checkin', {
      p_reason: reason.trim(), p_lat: gps?.lat ?? null, p_lng: gps?.lng ?? null, p_accuracy_m: gps?.accuracy ?? null,
    })
    setBusy('')
    if (error) { setErr('Could not send: ' + error.message); return }
    onRetry(gps)        // the request is on file, so this check-in now goes through as "waiting"
  }

  return (
    <Modal open onClose={onClose} title={kind === 'outside' ? 'You are not at the office' : 'Location needed'} size="sm" closeOnBackdrop={false}>
      <p style={{ margin: '0 0 14px', fontSize: 14, color: 'var(--text)' }}>{fenceErrorText(message)}</p>

      <button type="button" className="v2d-btn" onClick={checkAgain} disabled={!!busy}
              style={{ width: '100%', minHeight: 44, justifyContent: 'center' }}>
        {busy === 'locate'
          ? <Loader2 size={16} strokeWidth={1.6} style={{ animation: 'spin 1s linear infinite' }} />
          : <MapPin size={16} strokeWidth={1.6} />}
        {busy === 'locate' ? 'Finding your exact location' : 'Check my location again'}
      </button>

      <div style={{ margin: '18px 0 6px', fontSize: 12, color: 'var(--text-muted)' }}>
        Working away from the office today? Tell admin why. You can keep working while it is checked.
      </div>
      <label htmlFor="offsite-reason" style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text)', marginBottom: 4 }}>Reason</label>
      <textarea id="offsite-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={300}
                style={{ width: '100%', boxSizing: 'border-box', padding: 10, borderRadius: 10, fontSize: 14,
                         border: '1px solid var(--border-strong)', background: 'var(--surface-2)', color: 'var(--text)' }} />
      {err && <div role="alert" style={{ marginTop: 8, fontSize: 13, color: 'var(--danger)' }}>{err}</div>}
      <button type="button" className="v2d-btn" onClick={sendReason} disabled={!!busy}
              style={{ width: '100%', minHeight: 44, marginTop: 10, justifyContent: 'center' }}>
        {busy === 'send'
          ? <Loader2 size={16} strokeWidth={1.6} style={{ animation: 'spin 1s linear infinite' }} />
          : <Send size={16} strokeWidth={1.6} />}
        Send reason to admin and check in
      </button>
    </Modal>
  )
}
