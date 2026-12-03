// src/utils/nativeTracking.js
//
// Phase 76.2 — JS shim for the UntitledTracking Capacitor plugin
// (android/app/src/main/java/in/untitledad/app/TrackingPlugin.java).
// Phase 76.2.2 — Tier A + B hardening (23 May 2026 evening):
//   - Cache user ID + auth-state-change listener (was fetching on
//     every event, dropped events on flaky network).
//   - Await Tracking.addListener so registration failures surface.
//   - Recover openGpsOffRowId / openNetOffRowId from Supabase on
//     init so page reload doesn't orphan open events.
//   - Offline queue (Capacitor Preferences) for events when
//     Supabase insert fails — drained on next online event.
//   - Verbose console logs replacing silent catch blocks.
//
// Events handled
//   gpsStateChanged   { enabled, atMs }  → upsert gps_off_events
//   networkStateChanged { online, atMs } → netGapTracker (Phase 531): confirmed gaps
//                                          written once, complete, to network_off_events
//   forceStopDetected { lastSeenMs, relaunchMs, gapMs }
//                                          → insert force_stop_events
//
// Web build: every call is a silent no-op. Capacitor.isNativePlatform()
// false on browser. init() early-returns.

import { Capacitor, registerPlugin } from '@capacitor/core'
import { supabase } from '../lib/supabase'
import { rearmBackgroundGps, stopBackgroundGps } from './backgroundGps'
import { createNetGapTracker } from './netGapTracker'
import { hasNativeCollector, nativeCollectorVer } from './nativeCollector'
import { istTodayISO } from './istDate'

const Tracking = registerPlugin('UntitledTracking')

const QUEUE_KEY = 'untitled_tracking_queue_v1'

let initialised = false
let heartbeatId = null
let cachedUserId = null
let openGpsOffRowId = null
let listenerHandles = []
let authSub = null
// Phase 102.H.1 (2026-05-29) — role gate for GPS event writes.
// Owner directive: gps_off_events must only be written for field
// sales (role='sales' AND team_role !== 'sales_manager'). TC,
// agency, sales_manager, admin, co_owner, HR, accounts, office_staff
// must NOT generate rows even when their phone Location toggles.
// cachedRole / cachedTeamRole are populated by V2AppShell calling
// setActiveProfile after the auth store resolves the user's profile.
// Until then, both stay null and isFieldSales() returns false, so
// transition events and the foreground probe both no-op.
let cachedRole = null
let cachedTeamRole = null
let foregroundProbeDone = false

function isFieldSales() {
  return cachedRole === 'sales' && cachedTeamRole !== 'sales_manager'
}
// Phase 758: whose LOCATION the app collects. The sales head (team_role sales_manager) was
// located by the old web tracker; once the old tracker stood aside for the app's own
// collector he would have had none. GPS-off logging and the app lock stay field sales only.
function isLocationTracked() {
  return cachedRole === 'sales' || cachedRole === 'operation_executive'
}

/**
 * Phase 102.H.1 — populate role + team_role for the gate. Called
 * by V2AppShell once the auth store has the profile. Safe to call
 * repeatedly; only the latest values matter.
 */
export function setActiveProfile({ role, teamRole } = {}) {
  cachedRole = role || null
  cachedTeamRole = teamRole || null
  // Phase 102.H.1 instrumentation — console.warn so logcat shows
  // this fire (Vite strips console.debug in production).
  console.warn('[probe] setActiveProfile role=' + cachedRole + ' teamRole=' + cachedTeamRole)
  // Phase 103.D.3 Step 2/3 — start the native background location
  // service for FIELD SALES only (TC / agency / admin / sales_manager
  // excluded per spec), once the role is known (init runs before the
  // role resolves, so this — not init — is the start trigger).
  // Permission + ingest-context are checked inside start. Old GPS path
  // keeps running as the live backup (both write; the 100m min-segment
  // filter keeps km accurate).
  // Phase 660 - operation executives are GPS-tracked for TA (Phase 230) but never got
  // the native service (1-3% shift coverage). Service only: GPS-off / net-off event
  // rows stay field-sales (those tables' RLS doesn't admit them).
  if (isLocationTracked()) {
    syncLocationService().catch(() => {})
  }
  // Phase 724 - new app shell only (no-op on the old app and in browsers). EVERY role
  // needs the upload key handed to the app: the call list is uploaded natively for
  // telecallers too, who are not location-tracked. The key can arrive a little after
  // login (push registration), so it is handed over again after 20 s. The two optional
  // permission prompts (motion detection, recorder audio files) are asked here once.
  hasNativeCollector().then((yes) => {
    if (!yes || !cachedRole) return
    Tracking.requestActivityRecognition?.().catch(() => {})
    keepNativeCollectorAlive()
  }).catch(() => {})
}

// Phase 734 - first real phones (1 Dec 2026): people allow Location / Call logs AFTER the
// app has opened, and the one start attempt at open had already been refused, so the
// native collector never started and its settings report stayed out of date. So: every
// 30 s for the first 10 minutes, and every time the app comes back to the front, hand the
// device key over again (also asks the app for a fresh settings report), start the
// location service for tracked roles if it is not running yet, and send what is queued.
// Stops repeating once the app reports that tracking is on.
let keepAliveTimer = null
let keepAliveWired = false
async function nativeCollectorTick() {
  try {
    await setNativeTrackingContext()
    if (isLocationTracked()) {
      const info = await Tracking.getCollectorInfo?.()
      if (await dayEnded()) {
        if (info?.trackingOn) await stopNativeLocationTracking()
        if (keepAliveTimer) { clearInterval(keepAliveTimer); keepAliveTimer = null }
      } else if (!info?.trackingOn) await startNativeLocationTracking()
      else {
        // Phase 739 (1 Dec 2026, seen on real phones): the website's own tracker was still
        // running beside the app's (it had started before the app answered "I collect
        // location myself"). Two collectors on one phone drain the battery and fill the map
        // with old-style points. Once the app's tracking is confirmed on, stop the web one.
        await stopBackgroundGps().catch(() => {})
        if (keepAliveTimer) { clearInterval(keepAliveTimer); keepAliveTimer = null }
      }
    }
    await Tracking.flushNow?.()
  } catch (e) {
    console.warn('[tracking] collector tick failed:', e?.message || e)
  }
}
function keepNativeCollectorAlive() {
  nativeCollectorTick()
  if (!keepAliveTimer) {
    let ticks = 0
    keepAliveTimer = setInterval(() => {
      if (++ticks >= 20) { clearInterval(keepAliveTimer); keepAliveTimer = null }
      nativeCollectorTick()
    }, 30000)
  }
  if (!keepAliveWired) {
    keepAliveWired = true
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') nativeCollectorTick()
    })
  }
}

/**
 * Phase 103.D.2 (2026-05-31) — pure, read-only probe of the device's
 * REAL Location switch state. Unlike runForegroundProbe (which WRITES a
 * gps_off_events row + is role-gated + latched once per session), this
 * just asks the native TrackingPlugin.isGpsOn()
 * (LocationManager.isLocationEnabled) and returns the answer. No write,
 * no role gate, no latch — safe to call on any poll.
 *
 * Why it exists: the rep's GPS pill used the web geolocation permission
 * state, which stays 'granted' even after the user switches Location
 * OFF in system settings → pill showed GPS ON while Location was OFF
 * (owner screenshot 2026-05-31, Samsung, Location toggle off + app pill
 * green). Only the native LocationManager check distinguishes
 * "permission granted" from "Location switch on". RepStatusPills polls
 * this so the pill reflects the actual switch.
 *
 * @returns {Promise<boolean|null>} true / false on the Android wrapper;
 *   null on web or if the plugin call is unavailable (caller then falls
 *   back to its own web source).
 */
export async function probeGpsState() {
  if (!Capacitor.isNativePlatform()) return null
  try {
    const res = await Tracking.isGpsOn?.()
    if (res && typeof res.enabled === 'boolean') return res.enabled
    return null
  } catch (e) {
    console.warn('[probe] probeGpsState failed:', e?.message || e)
    return null
  }
}

/**
 * Phase 103.D.3 — start / stop the native foreground LocationTracking
 * service. STEP 1 is LOG-ONLY (the service writes nothing to the
 * server yet — it just proves it survives app-close, visible in
 * logcat). No-op on web.
 */
// Phase 768: location belongs to the working day. Nothing used to switch the phone's location
// service off, so some phones collected all night. Before today's check-in it may run (a
// check-in is never missed); the server keeps only points inside check-in..check-out
// (ingest_points_v2). Once today's day is checked out, the service is switched off.
async function dayEnded() {
  if (!cachedUserId) return false
  try {
    const { data } = await supabase.from('work_sessions').select('check_out_at, auto_checked_out')
      .eq('user_id', cachedUserId).eq('work_date', istTodayISO()).maybeSingle()
    return !!(data?.check_out_at || data?.auto_checked_out)
  } catch { return false }
}
async function syncLocationService() {
  if (await dayEnded()) return stopNativeLocationTracking()
  return startNativeLocationTracking()
}

export async function startNativeLocationTracking() {
  if (!Capacitor.isNativePlatform()) return
  try {
    // Only start once location permission is granted. The native side
    // (TrackingPlugin) ALSO guards this, but skipping the call here
    // avoids even reaching native on cold start before the rep taps
    // Allow. Android 14+ crashes if a location foreground service is
    // started without permission (owner crash 2026-05-31).
    const { Geolocation } = await import('@capacitor/geolocation')
    const perm = await Geolocation.checkPermissions()
    if (perm?.location !== 'granted' && perm?.coarseLocation !== 'granted') {
      console.warn('[tracking] location not granted — skip native service start')
      return
    }
    // Phase 103.D.3 Step 2 — hand the service its write context (ingest
    // Edge URL + this device's FCM token) BEFORE starting, so it can
    // POST pings while the app is closed.
    await setNativeTrackingContext()
    await Tracking.startTracking?.()
    console.warn('[tracking] native location service start requested')
  } catch (e) {
    console.warn('[tracking] startTracking failed:', e?.message || e)
  }
}

// Phase 103.D.3 Step 2 — tell the native service where to POST + which
// device token to authenticate with. The token is THIS device's FCM
// token (push_subscriptions); the ingest-gps Edge maps it to user_id.
async function setNativeTrackingContext() {
  try {
    const base = import.meta.env.VITE_SUPABASE_URL
    if (!base) return
    const url = `${base}/functions/v1/ingest-gps`

    // Phase 741: the app's own upload key. Uploading must not depend on the
    // notification token (missing after a reinstall on several phones).
    let token = null
    try { const { data } = await supabase.rpc('my_device_key'); token = data || null } catch { /* */ }
    // No key (offline, signed out): keep whatever the phone already has. Sending
    // an empty one would wipe it and stop every upload.
    if (!token) return
    await Tracking.setTrackingContext?.({ url, token })
    console.warn('[tracking] ingest context set (haveToken=' + !!token + ')')
  } catch (e) {
    console.warn('[tracking] setTrackingContext failed:', e?.message || e)
  }
}

export async function stopNativeLocationTracking() {
  if (!Capacitor.isNativePlatform()) return
  try {
    await Tracking.stopTracking?.()
    console.warn('[tracking] native location service stop requested')
  } catch (e) {
    console.warn('[tracking] stopTracking failed:', e?.message || e)
  }
}

/**
 * Bootstrap once at app start. Idempotent — safe to call multiple
 * times. No-op on web.
 */
export async function initNativeTracking() {
  if (initialised) return
  if (!Capacitor.isNativePlatform()) {
    console.debug('[tracking] web build — init no-op')
    return
  }
  initialised = true
  console.debug('[tracking] init begin')

  // ─── Cache user ID + watch auth state ─────────────────────────
  try {
    const { data } = await supabase.auth.getUser()
    cachedUserId = data?.user?.id || null
  } catch (e) {
    console.warn('[tracking] initial auth fetch failed:', e?.message || e)
  }
  try {
    authSub = supabase.auth.onAuthStateChange((_event, session) => {
      cachedUserId = session?.user?.id || null
      console.debug('[tracking] auth state changed, userId=' + cachedUserId)
    })
  } catch (e) {
    console.warn('[tracking] auth subscribe failed:', e?.message || e)
  }

  // ─── Recover open event row IDs from Supabase ────────────────
  // Page reload would otherwise drop in-memory row IDs and leave
  // open events orphaned forever.
  if (cachedUserId) {
    try {
      const { data: openGps } = await supabase
        .from('gps_off_events')
        .select('id')
        .eq('user_id', cachedUserId)
        .is('toggled_on_at', null)
        .order('toggled_off_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (openGps?.id) {
        openGpsOffRowId = openGps.id
        console.debug('[tracking] recovered openGpsOffRowId=' + openGpsOffRowId)
      }
      // Phase 531 — no open network row is ever written now (see netGapTracker.js), so
      // there is nothing to recover; old open rows are left as history.
    } catch (e) {
      console.warn('[tracking] open row recovery failed:', e?.message || e)
    }
  }

  // ─── Drain any queued events from a previous offline session ──
  drainQueue().catch(e =>
    console.warn('[tracking] drain queue failed:', e?.message || e))

  // ─── 60-second JS heartbeat (Java mirrors via Activity.onResume) ──
  heartbeatId = setInterval(() => {
    Tracking.bumpHeartbeat?.()
      .catch(e => console.warn('[tracking] heartbeat failed:', e?.message || e))
  }, 60 * 1000)
  Tracking.bumpHeartbeat?.()
    .catch(e => console.warn('[tracking] heartbeat (initial) failed:', e?.message || e))

  // ─── Subscribe to native events (await so failures surface) ──
  try {
    listenerHandles.push(
      await Tracking.addListener('gpsStateChanged', handleGpsStateChanged)
    )
    console.debug('[tracking] gpsStateChanged listener registered')
  } catch (e) {
    console.error('[tracking] gpsStateChanged subscribe failed:', e?.message || e)
  }
  try {
    listenerHandles.push(
      await Tracking.addListener('networkStateChanged', handleNetworkStateChanged)
    )
    console.debug('[tracking] networkStateChanged listener registered')
  } catch (e) {
    console.error('[tracking] networkStateChanged subscribe failed:', e?.message || e)
  }
  try {
    listenerHandles.push(
      await Tracking.addListener('forceStopDetected', handleForceStopDetected)
    )
    console.debug('[tracking] forceStopDetected listener registered')
  } catch (e) {
    console.error('[tracking] forceStopDetected subscribe failed:', e?.message || e)
  }

  // Phase 103.D.3 Step 2 — the native location service is started from
  // setActiveProfile() (field-sales-gated), once V2AppShell provides the
  // role. NOT started here: init runs before the role/profile resolves.
  console.debug('[tracking] init complete')
}

// ─── Event handlers ────────────────────────────────────────────

async function handleGpsStateChanged({ enabled, atMs }) {
  console.debug('[tracking] gpsStateChanged enabled=' + enabled)
  // Phase 102.H.1 — role gate. TC / agency / sales_manager / admin
  // / HR are office work; their phone Location state is not tracked.
  if (!isFieldSales()) {
    console.debug('[tracking] gps transition ignored — not field sales')
    return
  }
  // Phase 748: from collector 3 the app records Location-off itself, in the background.
  const nativeRecords = (await nativeCollectorVer()) >= 3
  const userId = await safeUserId()
  if (!userId) {
    console.warn('[tracking] no userId — queueing gps event')
    await enqueue({ type: 'gps', enabled, atMs })
    return
  }
  if (!enabled) {
    if (nativeRecords) return
    const inserted = await insertGpsOff(userId, atMs)
    if (inserted?.id) openGpsOffRowId = inserted.id
  } else {
    // GPS came back ON.
    if (openGpsOffRowId) {
      await closeGpsOff(openGpsOffRowId, atMs)
      openGpsOffRowId = null
    }
    // Phase 103.D.1 — re-arm the background watcher. If GPS was OFF
    // when the watcher last (re)started, addWatcher errored and never
    // recovered → no movement pings → km under-counts. Now that GPS is
    // back, re-add the watcher so pings resume immediately. Debounced
    // inside backgroundGps against the 2-3x MODE_CHANGED multi-fire,
    // so the duplicate on-broadcasts collapse to one re-arm.
    rearmBackgroundGps(userId).catch((e) =>
      console.warn('[tracking] bg-gps re-arm failed:', e?.message || e))
  }
}

async function handleNetworkStateChanged({ online, atMs }) {
  console.debug('[tracking] networkStateChanged online=' + online)
  try {
    // Phase 746: from collector 2 the app records internet-off itself, in the background.
    // Older app shells keep this page-based version.
    if ((await nativeCollectorVer()) >= 2) return
    await netGapTracker.onNetworkState(!!online, atMs)
  } catch (e) {
    console.warn('[tracking] network gap tracker failed:', e?.message || e)
  }
}

async function handleForceStopDetected({ lastSeenMs, relaunchMs, gapMs }) {
  console.debug('[tracking] forceStopDetected gap=' + gapMs + 'ms')
  const userId = await safeUserId()
  if (!userId) {
    await enqueue({ type: 'force_stop', lastSeenMs, relaunchMs, gapMs })
    return
  }
  await insertForceStop(userId, lastSeenMs, relaunchMs, gapMs)
}

// ─── Supabase writers (return inserted row or null on error) ──

async function insertGpsOff(userId, atMs, source = 'native_receiver') {
  try {
    const { data, error } = await supabase
      .from('gps_off_events')
      .insert([{
        user_id: userId,
        toggled_off_at: new Date(atMs).toISOString(),
        source,
      }])
      .select()
      .single()
    if (error) {
      // Phase 103.A.1 (2026-05-31) — partial unique index
      // uniq_open_gps_off_per_user rejects a 2nd open row per user.
      // Android fires MODE_CHANGED 2-3x per single Location toggle
      // (gps provider + network provider + OEM extras), so the first
      // insert wins and the rest hit 23505. That's NOT an error — GPS
      // is already flagged off. Swallow it + DO NOT enqueue (enqueue
      // would replay the duplicate). The 102.L.1 ping trigger closes
      // whichever open row exists.
      if (error.code === '23505') {
        console.debug('[tracking] gps_off dup ignored (already open)')
        return null
      }
      console.warn('[tracking] gps_off insert error:', error.message)
      await enqueue({ type: 'gps', enabled: false, atMs })
      return null
    }
    return data
  } catch (e) {
    console.warn('[tracking] gps_off insert threw:', e?.message || e)
    await enqueue({ type: 'gps', enabled: false, atMs })
    return null
  }
}

async function closeGpsOff(rowId, atMs) {
  try {
    const { error } = await supabase
      .from('gps_off_events')
      .update({ toggled_on_at: new Date(atMs).toISOString() })
      .eq('id', rowId)
    if (error) {
      console.warn('[tracking] gps_off close error:', error.message)
      await enqueue({ type: 'gps_close', rowId, atMs })
    }
  } catch (e) {
    console.warn('[tracking] gps_off close threw:', e?.message || e)
    await enqueue({ type: 'gps_close', rowId, atMs })
  }
}

// Phase 531 — one COMPLETE row per confirmed outage (written after it ends).
async function insertNetGap(userId, lostMs, regainedMs) {
  try {
    const { error } = await supabase
      .from('network_off_events')
      .insert([{
        user_id: userId,
        lost_at: new Date(lostMs).toISOString(),
        regained_at: new Date(regainedMs).toISOString(),
      }])
    if (error) {
      console.warn('[tracking] net_gap insert error:', error.message)
      await enqueue({ type: 'net_gap', lostMs, regainedMs })
      return false
    }
    return true
  } catch (e) {
    console.warn('[tracking] net_gap insert threw:', e?.message || e)
    await enqueue({ type: 'net_gap', lostMs, regainedMs })
    return false
  }
}

// Reachability probe: can this app reach the backend right now? Any HTTP answer
// counts as reachable; only a network failure / timeout counts as offline.
async function backendReachable() {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), 5000)
  try {
    await fetch(`${import.meta.env.VITE_SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY || '' },
      cache: 'no-store',
      signal: ctrl.signal,
    })
    return true
  } catch {
    return false
  } finally {
    clearTimeout(t)
  }
}

const netGapTracker = createNetGapTracker({
  probe: backendReachable,
  record: async (lostMs, regainedMs) => {
    const userId = await safeUserId()
    if (!userId) { await enqueue({ type: 'net_gap', lostMs, regainedMs }); return }
    // Phase 660 - a doze-throttled probe failure is not proof of offline. If any GPS
    // ping from this phone REACHED the server inside the gap (created_at), the phone
    // was online: drop it. 9 of 14 recorded gaps had live pings inside them.
    try {
      const { count, error } = await supabase.from('gps_pings')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .gte('created_at', new Date(lostMs).toISOString())
        .lte('created_at', new Date(regainedMs - 60000).toISOString())   // queued pings flush right at reconnect
      if (!error && count > 0) return
    } catch { /* check failed: record as before */ }
    await insertNetGap(userId, lostMs, regainedMs)
  },
})

async function insertForceStop(userId, lastSeenMs, relaunchMs, gapMs) {
  try {
    const relaunch = new Date(relaunchMs)
    let duringWorkHours = false
    try {
      const istHour = parseInt(
        relaunch.toLocaleString('en-GB', {
          timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false,
        }),
        10,
      )
      duringWorkHours = Number.isFinite(istHour) && istHour >= 10 && istHour < 19
    } catch {
      // Locale / Intl missing → leave as false (defensive).
    }
    const { error } = await supabase
      .from('force_stop_events')
      .insert([{
        user_id: userId,
        last_seen_at: new Date(lastSeenMs).toISOString(),
        relaunched_at: relaunch.toISOString(),
        gap_seconds: Math.round(gapMs / 1000),
        during_work_hours: duringWorkHours,
      }])
    if (error) {
      console.warn('[tracking] force_stop insert error:', error.message)
      await enqueue({ type: 'force_stop', lastSeenMs, relaunchMs, gapMs })
    }
  } catch (e) {
    console.warn('[tracking] force_stop insert threw:', e?.message || e)
    await enqueue({ type: 'force_stop', lastSeenMs, relaunchMs, gapMs })
  }
}

// ─── Offline queue (Capacitor Preferences) ─────────────────────
// Events failed to write → stash in Preferences. Drain on next
// init or successful event.

async function enqueue(entry) {
  try {
    const { Preferences } = await import('@capacitor/preferences')
    const cur = await Preferences.get({ key: QUEUE_KEY })
    let queue = []
    if (cur.value) {
      try { queue = JSON.parse(cur.value) } catch { queue = [] }
    }
    queue.push({ ...entry, qAt: Date.now() })
    // Cap at 500 entries — drop oldest if over.
    if (queue.length > 500) queue = queue.slice(-500)
    await Preferences.set({ key: QUEUE_KEY, value: JSON.stringify(queue) })
    console.debug('[tracking] enqueued event, queue length=' + queue.length)
  } catch (e) {
    console.warn('[tracking] enqueue failed:', e?.message || e)
  }
}

async function drainQueue() {
  try {
    const { Preferences } = await import('@capacitor/preferences')
    const cur = await Preferences.get({ key: QUEUE_KEY })
    if (!cur.value) return
    let queue = []
    try { queue = JSON.parse(cur.value) } catch { return }
    if (!queue.length) return
    console.debug('[tracking] draining queue, length=' + queue.length)
    const userId = await safeUserId()
    if (!userId) {
      console.warn('[tracking] cannot drain — no userId')
      return
    }
    const remaining = []
    for (const e of queue) {
      let ok = false
      try {
        if (e.type === 'gps' && !e.enabled) {
          const r = await insertGpsOff(userId, e.atMs)
          ok = !!r
        } else if (e.type === 'gps_close') {
          await closeGpsOff(e.rowId, e.atMs); ok = true
        } else if (e.type === 'net_gap') {
          ok = await insertNetGap(userId, e.lostMs, e.regainedMs)
        } else if (e.type === 'network' || e.type === 'net_close') {
          ok = true   // Phase 531 — legacy open-row entries are dropped (they produced false gaps)
        } else if (e.type === 'force_stop') {
          await insertForceStop(userId, e.lastSeenMs, e.relaunchMs, e.gapMs); ok = true
        }
      } catch (err) {
        console.warn('[tracking] drain entry failed:', err?.message || err)
      }
      if (!ok) remaining.push(e)
    }
    await Preferences.set({ key: QUEUE_KEY, value: JSON.stringify(remaining) })
    console.debug('[tracking] drain complete, remaining=' + remaining.length)
  } catch (e) {
    console.warn('[tracking] drain failed:', e?.message || e)
  }
}

async function safeUserId() {
  if (cachedUserId) return cachedUserId
  try {
    const { data } = await supabase.auth.getUser()
    cachedUserId = data?.user?.id || null
  } catch {
    cachedUserId = null
  }
  return cachedUserId
}

/**
 * Phase 102.H.1 (2026-05-29) — foreground probe of current GPS state.
 *
 * The MODE_CHANGED_ACTION broadcast (TrackingPlugin.java:102) only
 * fires when the user toggles Location AFTER the receiver is
 * registered. If the phone Location was already OFF when the app
 * launched, no broadcast = no event = admin's TeamDashboardV2 GPS
 * pill stays falsely green.
 *
 * This probe asks the existing isGpsOn() plugin method
 * (TrackingPlugin.java:262) for the current state. If OFF, inserts
 * a row with source='foreground_probe' (Phase 76.1 schema enum
 * value designed for this case). Idempotent via openGpsOffRowId
 * recovery + foregroundProbeDone latch.
 *
 * Role-gated: only field sales (role='sales' AND team_role !==
 * 'sales_manager'). Call after V2AppShell has populated profile via
 * setActiveProfile().
 *
 * Web build: Capacitor.isNativePlatform() is false → no-op.
 */
export async function runForegroundProbe() {
  // Phase 102.H.1 instrumentation (2026-05-29 night) — Vite production
  // strips console.debug; use console.warn so logcat shows each
  // branch decision. Will revert to debug in Phase 102.H.1.1 once
  // probe is verified end-to-end on a real rep phone.
  if (!Capacitor.isNativePlatform()) {
    console.warn('[probe] skip — not native platform')
    return
  }
  if (foregroundProbeDone) {
    console.warn('[probe] skip — already done this session')
    return
  }
  if (!isFieldSales()) {
    console.warn('[probe] skip — not field sales (cachedRole=' + cachedRole + ' cachedTeamRole=' + cachedTeamRole + ')')
    return
  }
  if (!initialised) {
    console.warn('[probe] skip — init not complete')
    return
  }

  if (openGpsOffRowId) {
    console.warn('[probe] skip — open row already tracked id=' + openGpsOffRowId)
    foregroundProbeDone = true
    return
  }

  let enabled = true
  try {
    const res = await Tracking.isGpsOn?.()
    if (res && typeof res.enabled === 'boolean') enabled = res.enabled
    console.warn('[probe] isGpsOn returned enabled=' + enabled)
  } catch (e) {
    console.warn('[probe] isGpsOn() failed:', e?.message || e)
    return
  }
  if (enabled) {
    console.warn('[probe] gps already on, no row needed')
    foregroundProbeDone = true
    return
  }

  const userId = await safeUserId()
  if (!userId) {
    console.warn('[probe] no userId; queueing')
    await enqueue({ type: 'gps', enabled: false, atMs: Date.now() })
    return
  }
  console.warn('[probe] gps off + sales rep + userId=' + userId + ' — inserting row')
  const inserted = await insertGpsOff(userId, Date.now(), 'foreground_probe')
  if (inserted?.id) {
    openGpsOffRowId = inserted.id
    foregroundProbeDone = true
    console.warn('[probe] insert success id=' + inserted.id)
  } else {
    console.warn('[probe] insert FAILED — see [tracking] gps_off insert error above')
  }
}

export async function teardownNativeTracking() {
  if (heartbeatId) {
    clearInterval(heartbeatId)
    heartbeatId = null
  }
  for (const h of listenerHandles) {
    try { await h?.remove?.() } catch { /* */ }
  }
  listenerHandles = []
  try { authSub?.data?.subscription?.unsubscribe?.() } catch { /* */ }
  authSub = null
  initialised = false
  // Phase 102.H.1 — reset gate so a fresh login re-probes.
  // Also clear cachedUserId / openGpsOffRowId / openNetOffRowId so a
  // user-swap on the same device cannot accidentally close another
  // user's row via stale module state (guardian P2).
  cachedRole = null
  cachedTeamRole = null
  foregroundProbeDone = false
  cachedUserId = null
  openGpsOffRowId = null
  netGapTracker.reset()
}

// ─── Phase 180 — GPS-capture onboarding deep-links (§73 #1) ─────────────
// Thin guarded wrappers around the native UntitledTracking methods that
// deep-link the rep to the two phone settings that close the dark-window km
// undercount: Location = "Allow all the time" + Battery = Unrestricted.
// Android can't set these silently — these just OPEN the right screen/dialog.
// Web build + an APK older than 96014 (method absent) → silent no-op.

export async function requestBatteryUnrestricted() {
  if (!Capacitor.isNativePlatform()) return null
  try { return await Tracking.requestBatteryUnrestricted?.() } catch { return null }
}

export async function openLocationSettings() {
  if (!Capacitor.isNativePlatform()) return null
  try { return await Tracking.openLocationSettings?.() } catch { return null }
}

export async function canInstallPackages() {
  if (!Capacitor.isNativePlatform()) return { value: true }
  try { return await Tracking.canInstallPackages?.() } catch { return { value: true } }
}
