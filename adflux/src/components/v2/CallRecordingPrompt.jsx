import { useEffect, useState } from 'react'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { Mic, X } from 'lucide-react'
import { istTodayISO } from '../../utils/istDate'

// Phase 744 - reminder to switch on call recording in the phone's own Phone app.
// Native-only. Shows while the app finds no call recordings on this phone and hides
// by itself once it finds one. There is no Android shortcut straight into a dialer's
// recording setting, so the button opens the Phone app and the card lists the taps.
const Tracking = registerPlugin('UntitledTracking')
const LATER_KEY = 'call_rec_prompt_later'      // holds the IST date it was postponed on
const NONE_KEY = 'call_rec_prompt_no_option'   // this phone has no recording option

function read(k) { try { return localStorage.getItem(k) } catch { return null } }
function write(k, v) { try { localStorage.setItem(k, v) } catch { /* private mode */ } }

export default function CallRecordingPrompt({ enabled }) {
  const [state, setState] = useState(null)   // 'perm' | 'setting' | null

  useEffect(() => {
    if (!enabled || !Capacitor.isNativePlatform()) return
    let off = false
    async function check() {
      if (read(NONE_KEY) || read(LATER_KEY) === istTodayISO()) return setState(null)
      try {
        const h = await Tracking.getHealth()
        if (off) return
        if (h?.audio_read_perm === false) setState('perm')
        else setState(h?.recorder_files_found === 'yes' ? null : 'setting')
      } catch { /* old app without the health check: show nothing */ }
    }
    check()
    const onVis = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', onVis)
    return () => { off = true; document.removeEventListener('visibilitychange', onVis) }
  }, [enabled])

  if (!state) return null

  async function act() {
    if (state === 'perm') {
      try { await Tracking.requestActivityRecognition() } catch { /* ignore */ }
      setState('setting')   // re-checked properly the next time the app comes to the front
      return
    }
    try {
      const { AppLauncher } = await import('@capacitor/app-launcher')
      await AppLauncher.openUrl({ url: 'tel:' })
    } catch { /* the steps on the card still apply */ }
  }

  const btn = {
    border: 'none', cursor: 'pointer', minHeight: 44, padding: '8px 14px',
    borderRadius: 'var(--v2-r-sm, 10px)', fontSize: 13, fontWeight: 700,
  }
  return (
    <div role="status" style={{
      display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 14px', marginBottom: 12,
      background: 'var(--v2-yellow, #FFE600)', color: 'var(--v2-ink-0, #0f172a)',
      borderRadius: 'var(--v2-r, 14px)', fontSize: 13,
    }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        <span style={{ display: 'flex', paddingTop: 1 }}><Mic size={18} strokeWidth={1.6} /></span>
        {state === 'perm' ? (
          <span style={{ flex: 1 }}>
            <b>Allow Music and audio.</b>
            <br />The app needs it to pick up your call recordings.
          </span>
        ) : (
          <span style={{ flex: 1 }}>
            <b>Turn on call recording.</b>
            <br />1. Tap Open Phone app.
            <br />2. Tap the 3 dots, then Settings.
            <br />3. Tap Call recording and turn on Record all calls.
          </span>
        )}
        <button
          onClick={() => { write(LATER_KEY, istTodayISO()); setState(null) }}
          aria-label="Remind me tomorrow"
          style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'inherit', display: 'flex', padding: 12, margin: -10 }}
        >
          <X size={16} strokeWidth={1.6} />
        </button>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button onClick={act} style={{ ...btn, background: 'var(--v2-ink-0, #0f172a)', color: 'var(--v2-yellow, #FFE600)' }}>
          {state === 'perm' ? 'Allow' : 'Open Phone app'}
        </button>
        {state === 'setting' && (
          <button
            onClick={() => { write(NONE_KEY, '1'); setState(null) }}
            style={{ ...btn, background: 'transparent', color: 'inherit', textDecoration: 'underline', fontWeight: 600 }}
          >
            My phone has no such option
          </button>
        )}
      </div>
    </div>
  )
}
