// src/components/work/AppLockGate.jsx
//
// Phase 748 - whole-app lock for field sales. The server locks a person after GPS or
// internet has been off 3 times in a working day; this screen covers the app until an
// admin unlocks from Pending Approvals. The decision is made on the server, so closing
// and reopening the app does not remove it.

import { useEffect, useState } from 'react'
import { Lock, Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'

export default function AppLockGate({ enabled }) {
  const [lock, setLock] = useState(null)
  const [checking, setChecking] = useState(false)

  async function check() {
    try {
      const { data, error } = await supabase.rpc('my_app_lock')
      if (!error) setLock(data || null)   // on a failed check keep whatever is showing
    } catch { /* offline: keep whatever is showing */ }
  }

  useEffect(() => {
    if (!enabled) return
    check()
    const timer = setInterval(check, 60 * 1000)
    const onVis = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', onVis)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVis) }
  }, [enabled])

  if (!enabled || !lock) return null

  async function recheck() {
    if (checking) return
    setChecking(true)
    await check()
    setChecking(false)
  }

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 9000,
      background: 'var(--bg, #0f172a)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: 20, overflowY: 'auto',
    }}>
      <div
        role="alertdialog"
        aria-label="App locked"
        style={{
          maxWidth: 440, width: '100%',
          background: 'var(--surface, #1e293b)',
          border: '1px solid var(--border, #334155)',
          borderRadius: 14, padding: 20,
          fontFamily: 'var(--font-sans, system-ui)', color: 'var(--text, #f1f5f9)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--danger, #EF4444)' }}>
          <Lock size={22} strokeWidth={1.6} />
          <div style={{ fontSize: 18, fontWeight: 700, fontFamily: 'var(--font-display, inherit)' }}>App locked</div>
        </div>
        <p style={{ fontSize: 14, lineHeight: 1.5, margin: '14px 0 0' }}>
          GPS or internet was off {lock.off_count} times today.
        </p>
        {lock.detail && (
          <ul style={{ fontSize: 13, lineHeight: 1.6, margin: '8px 0 0', paddingLeft: 18, color: 'var(--text-muted, #94a3b8)' }}>
            {String(lock.detail).split(', ').map((d) => <li key={d}>{d}</li>)}
          </ul>
        )}
        <p style={{ fontSize: 14, lineHeight: 1.5, margin: '14px 0 0' }}>
          Your admin has been told. The app opens again when they unlock it. Keep GPS and internet on.
        </p>
        <button
          className="v2d-btn"
          onClick={recheck}
          disabled={checking}
          style={{ width: '100%', minHeight: 44, marginTop: 18, justifyContent: 'center' }}
        >
          {checking ? <Loader2 size={16} strokeWidth={1.6} style={{ animation: 'v2d-spin 700ms linear infinite' }} /> : null} Check again
        </button>
      </div>
    </div>
  )
}
