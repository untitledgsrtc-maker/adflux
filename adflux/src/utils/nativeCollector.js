// Phase 723 (tracking rebuild) — does this app shell have the native collector?
//
// Old APK (96019) and browsers: no -> the website keeps doing what it does today.
// New APK (0.97+): yes -> the native side owns location points and the call list;
// the website's own tracker / call scan / duration heal / internet-off logger stay off.
// The answer cannot change while the app is running, so it is asked once.
import { Capacitor, registerPlugin } from '@capacitor/core'
import { shouldRunWebTracker } from './nativeCollectorRule'

const Tracking = registerPlugin('UntitledTracking')
let cached = null   // Promise<boolean>

export function hasNativeCollector() {
  if (cached) return cached
  cached = (async () => {
    if (!Capacitor.isNativePlatform()) return false
    try {
      // Old shell: the method does not exist and this rejects -> false.
      // The 3 s race is a guard: if an old shell ever left the call unanswered,
      // the website's own tracker must still start (fleet-wide GPS depends on it).
      const TIMED_OUT = {}
      const info = await Promise.race([
        Tracking.getCollectorInfo(),
        new Promise((resolve) => setTimeout(() => resolve(TIMED_OUT), 3000)),
      ])
      if (info === TIMED_OUT) { cached = null; return false }   // no real answer: ask again next time
      return !shouldRunWebTracker(info)
    } catch (_) {
      return false
    }
  })()
  return cached
}
