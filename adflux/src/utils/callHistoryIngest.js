// src/utils/callHistoryIngest.js
//
// Phase 56l — periodic scan of Android system CallLog → ingest into
// our call_logs + lead_activities so per-lead and per-rep history
// includes INBOUND + MISSED calls (not just outgoing tel-tap rows).
//
// Owner directive (19 May 2026): "when person call back but we not
// received it should be missed call" + "per lead log and per
// representative log".
//
// Flow:
//   1. Every 5 min on app foreground, scan last 30 min of Android
//      CallLog via the CallLogReader plugin's scanRecentCalls method
//      (Phase 56l Java extension).
//   2. Plugin returns array of { number, type, date, durationSeconds }
//      where type ∈ outgoing | incoming | missed | voicemail |
//      rejected | blocked.
//   3. For each row:
//      a. Skip voicemail / blocked (not actionable).
//      b. Convert rejected → missed.
//      c. Check Supabase for a recent call_logs row matching
//         (user_id, client_phone, call_at within 60 sec) — if present,
//         skip (already captured via tel-tap audit).
//      d. Try to match a lead by phone (cleanPhone normalisation).
//      e. INSERT call_logs row with direction, duration, lead_id.
//      f. For inbound + missed only (outbound rows have a paired
//         lead_activities from PostCallOutcomeModal), INSERT
//         lead_activities so the lead timeline shows the inbound /
//         missed entry.
//
// Persisted state:
//   Use Capacitor Preferences to store `last-call-scan-ms` per user.
//   Next scan picks up from that timestamp.
//
// Web build: no-op (Capacitor.isNativePlatform() short-circuit).

import { Capacitor, registerPlugin } from '@capacitor/core'
import { Preferences } from '@capacitor/preferences'
import { supabase } from '../lib/supabase'
import { nativeCanUpload } from './nativeCollector'

const CallLogReader = registerPlugin('CallLogReader')
// Phase 228 Part A — the native tracking plugin also exposes drainPendingCalls,
// the real-time incoming-call queue filled LIVE by CallStateReceiver (ring/
// answer/hangup), OEM-independent (§92). registerPlugin is a name proxy — safe
// to register the same plugin here and in nativeTracking.js.
const Tracking = registerPlugin('UntitledTracking')

const STORE_KEY = (userId) => `last-call-scan-ms-${userId}`
// Phase 68.3 (21 May 2026) — widen first-scan window to 7 days. The
// 30-min default meant a fresh APK install missed every call older
// than half an hour. 7 days = matches typical rep call history visible
// in /calls page (default date range).
const DEFAULT_LOOKBACK_MS = 7 * 24 * 60 * 60_000  // 7 days on first scan
const POLL_INTERVAL_MS    = 5  * 60_000   // re-scan every 5 min while foregrounded
const DEDUPE_WINDOW_SEC   = 60            // exact-phone match window (the clean case)
// Phase 167 — ROOT FIX window. When the exact-phone match misses, an outgoing
// device call is matched to the rep's nearest UNPATCHED tel-tap-audit row
// within +/- this window — by TIME, not number. The app stamps the tap row at
// the tap moment; the device call log stamps a minute+ later AND may carry a
// different stored number of the same lead (kirti Vimal Oil: app ...121,
// device ...122). Matching by "the rep's fresh tap at ~this moment" is
// invariant to number/lead/minute drift, so no app-initiated call can ever
// insert a second row again. 5 min covers tap-vs-device-log timestamp skew.
const TAP_MATCH_WINDOW_SEC = 300

// Phase 102.B (2026-05-29) — outcomes where Android `duration` is ring
// time, not talk time. OEMs (Vivo / OPPO / Realme) commonly return
// 5-40s on MISSED type even though the call was never answered.
// Writing that as duration_seconds makes the row look "connected" on
// LeadCallHistory and inflates WorkV2 qualified-calls count.
const NO_TALK_OUTCOMES = ['missed', 'no_answer', 'busy', 'wrong_number', 'rejected']

// Phase 102.B helper. Zero-floors duration for outcomes where Android's
// raw value cannot represent talk time. Single source of truth for
// every ingest write path in this file.
function safeDuration(durationSeconds, outcome) {
  if (NO_TALK_OUTCOMES.includes(outcome)) return 0
  return Number(durationSeconds) || 0
}

// Phase 184 — pre-fetch this user's leads ONCE per scan so ingestOne resolves
// the lead-by-phone match in memory instead of 2-4 round-trips PER call record
// (the N+1 on the 5-min poller + the 7-day first scan). The call_logs dupe +
// tel-tap matching (§170/§173) is DELIBERATELY left as per-record DB queries —
// untouched. EXACT reproduction of the old lookups: keyed by the RAW lead.phone
// (the old `.eq('phone', cleaned)` compared the stored phone to the cleaned
// 10-digit string verbatim). B10 (5 Oct 2026) supersedes this: the key is now the last
// 10 digits of the stored phone on purpose (see the comment in the loop).
// Two separate .eq() queries (never .or() with an interpolated id — Phase 56l
// guardian P1). Chunked (§66) so a rep with >1000 leads isn't capped. Each
// bucket is created_at-desc, so [0] == the old `.order(created_at desc).limit(1)`.
// Returns { [last10Digits]: { tc: [...desc], as: [...desc] } }.
async function buildLeadPhoneMap(userId) {
  const map = {}
  async function load(col, bucket) {
    let from = 0
    for (;;) {
      const { data, error } = await supabase
        .from('leads')
        .select('id, phone, created_at')
        .eq(col, userId)
        .not('phone', 'is', null)
        .order('created_at', { ascending: false })
        .range(from, from + 999)
      if (error || !data) break
      for (const r of data) {
        // B10 (owner 2026-10-05, FORWARD-ONLY): key by the LAST 10
        // DIGITS - the exact form ingestOne looks up (cleanPhone(raw.number)).
        // Keyed on the raw string, a lead stored as "91xxxxxxxxxx" / "+91 ..." /
        // with spaces never matched, so ~271 calls in 14 days lost their lead_id.
        // Past calls are NOT relinked; only calls ingested from now on.
        const k = cleanPhone(r.phone)
        if (!k) continue
        if (!map[k]) map[k] = { tc: [], as: [] }
        map[k][bucket].push(r)   // pages stay created_at-desc → [0] = most recent
      }
      if (data.length < 1000) break
      from += 1000
      if (from >= 20000) break   // safety backstop
    }
  }
  await load('telecaller_id', 'tc')
  await load('assigned_to', 'as')
  return map
}

// Phase 228 Part A — drain the native real-time incoming-call queue and map each
// entry to ingestOne's raw shape. CallStateReceiver (manifest PHONE_STATE
// receiver) records every incoming call the moment it happens — answered vs
// missed + a duration IT computes from ring/answer/hangup — INDEPENDENT of how
// the OEM logs it afterward (§92 — stop trusting per-brand call-log TYPE
// integers; that broke on every new phone). drainPendingCalls returns + clears
// the queue. Each row then flows through the SAME ingestOne dedup as the
// device-log scan, so a real-time row + a later call-log-scan row for the same
// physical call MERGE (§220 exact-call_at + direction-aware window) — no double.
// No-op on web, or on an old APK without the plugin/method (drain throws → []).
async function pullRealtimeCalls() {
  if (!Capacitor.isNativePlatform()) return []
  let calls = []
  try {
    const res = await Tracking.drainPendingCalls()
    calls = Array.isArray(res?.calls) ? res.calls : []
  } catch {
    return []  // plugin/method absent on an older APK shell
  }
  return calls
    .map((c) => ({
      number:          (c?.number || '').toString(),
      // direction is already resolved LIVE by the receiver; map to ingestOne's
      // type vocabulary. ingestOne classifies incoming→incoming, missed→missed.
      type:            c?.direction === 'missed' ? 'missed' : 'incoming',
      date:            Number(c?.atMs),
      durationSeconds: Number(c?.durationSeconds) || 0,
    }))
    // oldest-first so the dedup sees a stable order (matches the device scan)
    .sort((a, b) => a.date - b.date)
}

let activeUserId = null
let pollTimer    = null
let visListener  = null
// Phase 102.B — in-memory mutex. setInterval(POLL_INTERVAL_MS) and
// visibilitychange can fire near-simultaneously when the rep
// backgrounds + foregrounds the app. Without this flag, two runScan
// invocations race past the dedupe SELECT (rows uncommitted between
// the lookup and the INSERT) and both insert — owner screenshot
// 2026-05-29 shows identical 12:36 / 12:04 rows.
let scanInFlight = false

/**
 * Start periodic scanning. Native-only. Idempotent.
 * Run once on app shell mount + repeat every 5 min while foregrounded.
 */
export async function startCallHistoryPoller(userId) {
  if (!Capacitor.isNativePlatform()) return
  if (!userId) return
  const seq = ++startSeq
  if (await nativeCanUpload(userId)) return   // Phase 723/734: the new app uploads calls itself, once it has its device key
  if (seq !== startSeq) return             // stopped (sign-out) while we were asking
  if (activeUserId === userId && pollTimer) return

  activeUserId = userId

  // First scan happens immediately on mount.
  runScan(userId).catch((e) =>
    console.warn('[call-history] initial scan failed:', e?.message || e)
  )

  // Repeat every POLL_INTERVAL_MS.
  if (pollTimer) clearInterval(pollTimer)
  pollTimer = setInterval(() => {
    if (activeUserId) {
      runScan(activeUserId).catch(() => { /* swallowed */ })
    }
  }, POLL_INTERVAL_MS)

  // Also run on visibility-change → tab/app return = fresh scan.
  if (!visListener) {
    visListener = () => {
      if (document.visibilityState === 'visible' && activeUserId) {
        runScan(activeUserId).catch(() => {})
      }
    }
    document.addEventListener('visibilitychange', visListener)
  }
}

/**
 * Stop the poller (sign-out cleanup).
 */
let startSeq = 0   // Phase 723: bumped by every start and stop

export function stopCallHistoryPoller() {
  startSeq++
  activeUserId = null
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  if (visListener) {
    document.removeEventListener('visibilitychange', visListener)
    visListener = null
  }
}

/**
 * Phase 68.3 — force a full ingest pass with explicit lookback.
 * Used by the PushDebug "Scan call log now" button to ingest the
 * last N days in one shot (default 7 days). Bypasses the
 * last-scan-ms checkpoint so historical calls land.
 * Returns { found, inserted, skipped, errors }.
 */
export async function forceIngestRecentCalls(userId, lookbackMs = 7 * 24 * 60 * 60_000) {
  if (!Capacitor.isNativePlatform()) {
    return { found: 0, inserted: 0, skipped: 0, errors: ['web build — no native call log'] }
  }
  if (!userId) return { found: 0, inserted: 0, skipped: 0, errors: ['no user'] }

  const sinceMs = Date.now() - lookbackMs
  let calls = []
  try {
    const res = await CallLogReader.scanRecentCalls({
      sinceTimestamp: sinceMs,
      limit: 500,
    })
    calls = Array.isArray(res?.calls) ? res.calls : []
  } catch (e) {
    return { found: 0, inserted: 0, skipped: 0, errors: [e?.message || String(e)] }
  }

  // Snapshot count of call_logs for this user BEFORE we ingest, so we
  // can report inserted vs skipped accurately.
  const beforeRes = await supabase
    .from('call_logs')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
  const before = beforeRes?.count || 0

  // Process oldest-first so dedupe sees stable order.
  calls.sort((a, b) => Number(a.date) - Number(b.date))
  const leadMap = await buildLeadPhoneMap(userId)   // Phase 184 — pre-fetch once
  const errors = []

  // Phase 228 Part A — also drain the native real-time incoming-call queue on a
  // manual scan (same OEM-independent capture as the poller). Ingested first so
  // its authoritative direction/duration wins any dedup against the device read.
  const realtime = await pullRealtimeCalls()
  for (const rc of realtime) {
    try {
      await ingestOne(userId, rc, leadMap)
    } catch (e) {
      errors.push(`${rc?.number || '?'}: ${e?.message || String(e)}`)
    }
  }

  for (const c of calls) {
    try {
      await ingestOne(userId, c, leadMap)
    } catch (e) {
      errors.push(`${c?.number || '?'}: ${e?.message || String(e)}`)
    }
  }

  // Refresh poll checkpoint so the periodic scan doesn't re-process.
  await updateScanTimestamp(userId, Date.now())

  const afterRes = await supabase
    .from('call_logs')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
  const after = afterRes?.count || 0

  return {
    found: calls.length,
    inserted: Math.max(0, after - before),
    skipped: calls.length - Math.max(0, after - before),
    errors,
  }
}

/**
 * One scan pass. Reads last-scan timestamp from Preferences, queries
 * the plugin for everything since then, processes each row.
 *
 * Phase 102.B — guarded by `scanInFlight` mutex. Concurrent invocations
 * (setInterval + visibilitychange firing in the same tick) bail
 * immediately so the next-row dedupe SELECT can't race ahead of an
 * in-flight INSERT.
 */
async function runScan(userId) {
  if (scanInFlight) return
  scanInFlight = true
  try {
    // Resolve lookback start.
    let sinceMs
    try {
      const { value } = await Preferences.get({ key: STORE_KEY(userId) })
      sinceMs = value ? Number(value) : (Date.now() - DEFAULT_LOOKBACK_MS)
      if (!Number.isFinite(sinceMs)) sinceMs = Date.now() - DEFAULT_LOOKBACK_MS
    } catch {
      sinceMs = Date.now() - DEFAULT_LOOKBACK_MS
    }

    let calls = []
    try {
      const res = await CallLogReader.scanRecentCalls({
        sinceTimestamp: sinceMs,
        limit: 200,
      })
      calls = Array.isArray(res?.calls) ? res.calls : []
    } catch (e) {
      // Permission denied → swallow. NativeOnboarding handled the prompt.
      console.warn('[call-history] scan failed:', e?.message || e)
      return
    }

    // Phase 228 Part A — drain the native real-time incoming-call queue
    // (CallStateReceiver). Pulled here (not gated on the device-scan count) so a
    // live-captured incoming still ingests even when the device log read nothing.
    const realtime = await pullRealtimeCalls()

    if (calls.length === 0 && realtime.length === 0) {
      await updateScanTimestamp(userId, Date.now())
      return
    }

    // Process oldest-first so dedupe checks see a stable order.
    calls.sort((a, b) => Number(a.date) - Number(b.date))

    // Phase 184 — pre-fetch the lead→phone map ONCE (was 2-4 lead queries per
    // record). The dupe/tap call_logs matching inside ingestOne is unchanged.
    const leadMap = await buildLeadPhoneMap(userId)

    // Real-time rows first: their direction + duration are authoritative (§92),
    // so if the same call is also read from the device log with a 0 duration,
    // the device pass folds into (and can't downgrade) the real-time row.
    for (const rc of realtime) {
      try {
        await ingestOne(userId, rc, leadMap)
      } catch (e) {
        console.warn('[call-history] realtime ingest failed for', rc?.number, e?.message || e)
      }
    }

    for (const c of calls) {
      try {
        await ingestOne(userId, c, leadMap)
      } catch (e) {
        console.warn('[call-history] ingest failed for', c?.number, e?.message || e)
      }
    }

    await updateScanTimestamp(userId, Date.now())
  } finally {
    scanInFlight = false
  }
}

async function ingestOne(userId, raw, leadMap = {}) {
  const number          = (raw?.number || '').toString()
  const type            = (raw?.type   || 'unknown').toString()
  const dateMs          = Number(raw?.date)
  const durationSeconds = Number(raw?.durationSeconds) || 0
  if (!number || !Number.isFinite(dateMs)) return

  // Normalise type → call_logs.direction enum.
  let direction
  if (type === 'outgoing')                              direction = 'outgoing'
  // Phase 220 — an Android INCOMING(1) call is an incoming call, full stop.
  // The old `incoming + 0s → missed` reclassification misfiled every answered
  // inbound call whose duration the scan read as 0 (unreliable device-duration
  // read, same root as the outgoing 0s issue) → the "INCOMING always 0" symptom
  // (Jayna: 7 days, 0 incoming, every inbound piled into 'missed'). Android
  // already types a genuinely-unanswered ring as MISSED(3), not INCOMING(1),
  // so trusting the TYPE is correct. Duration accuracy is a separate native
  // issue; the direction bucket must not depend on it.
  else if (type === 'incoming')                         direction = 'incoming'
  else if (type === 'missed' || type === 'rejected')    direction = 'missed'
  else return  // voicemail / blocked / unknown → skip

  const callAtIso = new Date(dateMs).toISOString()
  const cleaned   = cleanPhone(number)

  // Phase 220 — same-physical-call guard for INBOUND rows. The device call_at
  // is exact + deterministic, so a row at the SAME (user, phone, call_at) is
  // THIS call already captured — even if a PRE-fix scan filed it under a
  // different inbound direction (an answered incoming misread as 0s → 'missed').
  // The direction-aware window dedup below filters by the NEW direction and
  // would MISS the old 'missed' row → a manual re-scan ("Scan call log now",
  // 7-day lookback, bypasses the poller checkpoint) would insert a duplicate
  // (guardian P1). Two genuinely-different calls always have a different call_at,
  // so this can never merge them; outgoing is excluded so §173 is untouched.
  if (direction !== 'outgoing') {
    const { data: samePhysical } = await supabase
      .from('call_logs')
      .select('id, direction')
      .eq('user_id', userId)
      .eq('client_phone', cleaned)
      .eq('call_at', callAtIso)
      .not('direction', 'eq', 'outgoing')   // never touch an outgoing / tap row (§173)
      .limit(1)
      .maybeSingle()
    if (samePhysical) {
      // Heal a pre-fix 'missed' row that is really an answered incoming.
      if (samePhysical.direction === 'missed' && direction === 'incoming') {
        await supabase.from('call_logs')
          .update({ direction: 'incoming', outcome: 'connected' })
          .eq('id', samePhysical.id)
      }
      return   // already captured — never a duplicate insert
    }
  }

  // Dedupe: existing call_logs row within DEDUPE_WINDOW_SEC of this
  // timestamp + same phone + same user = already captured (the tel-tap
  // audit row for outgoing, or a prior scan pass for inbound).
  // Phase 102.B — also fetch `outcome` so the duration backfill below
  // can suppress ring-time on missed / no_answer rows.
  const dupeLower = new Date(dateMs - DEDUPE_WINDOW_SEC * 1000).toISOString()
  const dupeUpper = new Date(dateMs + DEDUPE_WINDOW_SEC * 1000).toISOString()

  // PRIMARY — exact phone within 60s (precise; the clean common case).
  // Phase 173 — DIRECTION-AWARE (the canonical contract, identical to the
  // call_logs_dedupe trigger): an INCOMING call must NEVER dedup against an
  // outgoing/tap row, and vice-versa — that cross-direction merge was the
  // 7874260770 mislabel. An outgoing also matches the direction-null tap
  // placeholder; incoming/missed match only their own direction.
  let dupeQ = supabase
    .from('call_logs')
    .select('id, direction, duration_seconds, outcome')
    .eq('user_id', userId)
    .eq('client_phone', cleaned)
    .gte('call_at', dupeLower)
    .lte('call_at', dupeUpper)
  if (direction === 'outgoing') {
    dupeQ = dupeQ.or('direction.eq.outgoing,direction.is.null')
  } else {
    dupeQ = dupeQ.eq('direction', direction)
  }
  let { data: existing } = await dupeQ.limit(1).maybeSingle()

  // PHASE 167 — ROOT FIX (ends the duplicate-call whack-a-mole). The exact-
  // phone match above misses when the app saved a DIFFERENT stored number of
  // the same lead than the device dialed (kirti Vimal Oil: app ...121, device
  // ...122), or the minute drifted past 60s. For an OUTGOING call, fall back
  // to the rep's NEAREST unpatched tel-tap-audit row within +/- TAP_MATCH_
  // WINDOW_SEC, matched by TIME (the rep tapped Call ~when the device called),
  // NOT by number. We then PATCH that row → an app-initiated call can never
  // insert a 2nd row again, whatever the number/lead/minute. (A call dialed
  // OUTSIDE the app has no tap row → still inserts, correctly.)
  if (!existing && direction === 'outgoing') {
    // Resolve the DIALED number to a lead (same 2-query pattern as the insert
    // path below). If it resolves, pair ONLY with that lead's tap row — so a
    // direct dial to a DIFFERENT lead inside the window can't steal this call's
    // duration (guardian P1). If it does NOT resolve (the dialed number isn't
    // any lead's stored number — exactly the Vimal Oil ...122 case), fall back
    // to nearest-by-time among the rep's unpatched taps.
    // Phase 184 — resolve from the pre-fetched map (telecaller-first, else
    // assigned). Same result as the two old .eq('phone', cleaned) lookups.
    let fbLeadId = null
    if (cleaned) {
      const fm = leadMap[cleaned]
      fbLeadId = (fm && ((fm.tc[0] && fm.tc[0].id) || (fm.as[0] && fm.as[0].id))) || null
    }
    const wideLower = new Date(dateMs - TAP_MATCH_WINDOW_SEC * 1000).toISOString()
    const wideUpper = new Date(dateMs + TAP_MATCH_WINDOW_SEC * 1000).toISOString()
    let tapQ = supabase
      .from('call_logs')
      .select('id, direction, duration_seconds, outcome, call_at')
      .eq('user_id', userId)
      .ilike('notes', 'tel-tap audit%')                      // a fresh in-app tap row
      .or('duration_seconds.is.null,duration_seconds.eq.0')  // still awaiting its duration
      .gte('call_at', wideLower)
      .lte('call_at', wideUpper)
    if (fbLeadId) tapQ = tapQ.eq('lead_id', fbLeadId)        // same lead only, when the number resolves
    const { data: taps } = await tapQ.order('call_at', { ascending: false }).limit(8)
    if (taps && taps.length) {
      // Nearest tap in time wins — correctly pairs back-to-back taps to their
      // own device calls.
      existing = taps.reduce((best, r) => {
        const d = Math.abs(new Date(r.call_at).getTime() - dateMs)
        return (!best || d < best.__d) ? { ...r, __d: d } : best
      }, null)
    }
  }

  if (existing) {
    // Patch the matched in-app row's direction + duration; never double-write.
    const patch = {}
    if (existing.direction === 'outgoing' && direction !== 'outgoing') {
      // Unlikely (audit always outgoing) but defensive.
      patch.direction = direction
    } else if (existing.direction == null && direction) {
      patch.direction = direction   // tap rows carry no direction → fill it
    }
    // Phase 102.B — gate duration backfill on the EXISTING row's
    // outcome. If the audit row is still 'no_answer' (rep never saved
    // the modal or call genuinely didn't connect), Android's ring-time
    // would render as talk time. Suppress to 0.
    const dur = safeDuration(durationSeconds, existing.outcome)
    if ((existing.duration_seconds == null || existing.duration_seconds === 0)
        && dur > 0) {
      patch.duration_seconds = dur
    }
    if (Object.keys(patch).length > 0) {
      await supabase.from('call_logs').update(patch).eq('id', existing.id)
    }
    return
  }

  // Match the call to a lead by phone. Pick the most recent open lead
  // matching this phone for this user. Try telecaller_id first, fall
  // back to assigned_to. Two separate queries instead of `.or()` with
  // string interpolation (guardian P1, 19 May 2026) so no special
  // chars in userId can break PostgREST filter parsing.
  // Phase 184 — lead match from the pre-fetched map (telecaller-first, else
  // assigned, most-recent-by-created_at). Identical result to the two old
  // .order('created_at',desc).limit(1) queries; just no per-record round-trip.
  let leadId = null
  if (cleaned) {
    const fm = leadMap[cleaned]
    leadId = (fm && ((fm.tc[0] && fm.tc[0].id) || (fm.as[0] && fm.as[0].id))) || null
  }

  // Outcome label for human readers.
  const outcome   = direction === 'missed' ? 'no_answer'
                  : direction === 'incoming' ? 'connected'
                  : 'connected'
  const noteLabel = direction === 'missed'   ? `Missed inbound call from ${number}`
                  : direction === 'incoming' ? `Incoming call answered (${durationSeconds}s)`
                  : `Outgoing call (${durationSeconds}s)`

  // Insert the call_logs row.
  // Phase 102.B — safeDuration zero-floors ring-time on
  // missed/no_answer/busy/wrong_number/rejected outcomes.
  const { error: clErr } = await supabase.from('call_logs').insert([{
    user_id:          userId,
    lead_id:          leadId,
    client_phone:     cleaned,
    call_at:          callAtIso,
    duration_seconds: safeDuration(durationSeconds, outcome),
    outcome,
    direction,
    notes:            noteLabel + ' (Phase 56l scan)',
  }])
  if (clErr) {
    console.warn('[call-history] call_logs insert failed:', clErr.message)
    return
  }

  // Phase 56l guardian P1 (19 May 2026): do NOT write lead_activities
  // for inbound / missed scanned calls. The Phase 34Z.66
  // compute_daily_score trigger fires on every lead_activities INSERT
  // with activity_type='call' — a rep receiving 10 inbound customer
  // calls a day would silently inflate their daily score by 10×
  // without doing anything. Score must reflect REP ACTION, not
  // passive ringing of the phone.
  //
  // The per-lead call history (LeadCallHistory.jsx) already merges
  // call_logs + lead_activities so inbound + missed calls surface
  // from the call_logs side. The Activity Timeline (which only reads
  // lead_activities) stays a rep-action log — also correct.
}

async function updateScanTimestamp(userId, ms) {
  try {
    await Preferences.set({
      key:   STORE_KEY(userId),
      value: String(ms),
    })
  } catch (e) {
    console.warn('[call-history] preference write failed:', e?.message || e)
  }
}

/**
 * Loose phone normalisation — strips +91 / spaces / dashes / parens
 * so a lead.phone like "+91 98765 43210" matches an Android log
 * "9876543210". Keeps the trailing 10 digits.
 */
function cleanPhone(raw) {
  if (!raw) return ''
  const digits = String(raw).replace(/[^0-9]/g, '')
  if (digits.length >= 10) return digits.slice(-10)
  return digits
}
