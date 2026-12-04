import { useEffect, useState } from 'react'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { MapPin, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { istTodayISO } from '../../utils/istDate'
import { slowTravelGaps } from '../../utils/trackLine'
import { requestBatteryUnrestricted } from '../../utils/nativeTracking'

// Phase 771 - some phones (Vivo, Oppo, Realme, Xiaomi) slow the app's location down while the
// person travels, so km and the route go missing. Shown on the phone when today's points look
// throttled (slowTravelGaps); lists that brand's settings. Hidden for the rest of the day by X.
const Tracking = registerPlugin('UntitledTracking')
const LATER_KEY = 'slow_tracking_prompt_later'

function read(k) { try { return localStorage.getItem(k) } catch { return null } }
function write(k, v) { try { localStorage.setItem(k, v) } catch { /* private mode */ } }

// Settings paths by brand (research report "Road route line for sparse GPS"; menus differ a little by version).
function stepsFor(brand) {
  const b = (brand || '').toLowerCase()
  if (b.includes('vivo') || b.includes('iqoo')) return [
    'Settings > Battery > Background power consumption management > Untitled: allow high background power use.',
    'Settings > Apps > Autostart: turn on Untitled.',
    'Open Recents, pull down on the Untitled card to lock it.',
  ]
  if (b.includes('oppo') || b.includes('realme') || b.includes('oneplus')) return [
    'Settings > Apps > Untitled > Battery usage: allow background activity and auto launch.',
    'Battery: choose Unrestricted / Don\'t optimise.',
    'Open Recents and lock the Untitled card.',
  ]
  if (b.includes('xiaomi') || b.includes('redmi') || b.includes('poco')) return [
    'Settings > Apps > Untitled: turn on Autostart.',
    'Battery saver: No restrictions.',
    'Open Recents, long-press the Untitled card and lock it.',
  ]
  if (b.includes('samsung')) return [
    'Settings > Battery > Background usage limits > Never sleeping apps: add Untitled.',
    'Settings > Apps > Untitled > Battery: Unrestricted.',
  ]
  return [
    'Settings > Apps > Untitled > Battery: Unrestricted / Don\'t optimise.',
    'Allow background activity and auto start if your phone has it.',
  ]
}

export default function SlowTrackingPrompt({ enabled }) {
  const [brand, setBrand] = useState(null)   // null = hidden

  useEffect(() => {
    if (!enabled || !Capacitor.isNativePlatform()) return
    let off = false
    async function check() {
      if (read(LATER_KEY) === istTodayISO()) return setBrand(null)
      try {
        const { data: u } = await supabase.auth.getUser()
        if (!u?.user) return
        const start = new Date(`${istTodayISO()}T00:00:00+05:30`).toISOString()
        const { data } = await supabase.from('gps_pings').select('captured_at, lat, lng, accuracy_m, motion')
          .eq('user_id', u.user.id).eq('source', 'native_v2').gte('captured_at', start)
          .order('captured_at', { ascending: false }).limit(800)
        const pts = (data || []).reverse().map(p => ({
          lat: Number(p.lat), lng: Number(p.lng), t: new Date(p.captured_at).getTime(), acc: p.accuracy_m, motion: p.motion,
        }))
        if (off || !slowTravelGaps(pts).throttled) return setBrand(null)
        const h = await Tracking.getHealth().catch(() => null)
        if (!off) setBrand(h?.brand || '')
      } catch { /* no data / old app: show nothing */ }
    }
    check()
    const onVis = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', onVis)
    return () => { off = true; document.removeEventListener('visibilitychange', onVis) }
  }, [enabled])

  if (brand === null) return null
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
        <span style={{ display: 'flex', paddingTop: 1 }}><MapPin size={18} strokeWidth={1.6} /></span>
        <span style={{ flex: 1 }}>
          <b>Your phone is slowing down your location while you travel.</b>
          <br />Your km and route may be missing. Fix these settings once:
          {stepsFor(brand).map((s, i) => <span key={i}><br />{i + 1}. {s}</span>)}
        </span>
        <button
          onClick={() => { write(LATER_KEY, istTodayISO()); setBrand(null) }}
          aria-label="Remind me tomorrow"
          style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'inherit', display: 'flex', padding: 12, margin: -10 }}
        >
          <X size={16} strokeWidth={1.6} />
        </button>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button onClick={() => requestBatteryUnrestricted()} style={{ ...btn, background: 'var(--v2-ink-0, #0f172a)', color: 'var(--v2-yellow, #FFE600)' }}>
          Battery: allow unrestricted
        </button>
      </div>
    </div>
  )
}
