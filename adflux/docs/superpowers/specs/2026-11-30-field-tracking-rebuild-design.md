# Field tracking rebuild: one GPS flow, one km number, call capture, geofences

Date: 30 Nov 2026. Owner approved the approach in conversation on this date.
Status: approved by owner in conversation, 30 Nov 2026 ("build"). Nothing built yet.

## Why

GPS km and call capture have been patched many times and keep breaking. On
30 Nov 2026 a rep who sat in one ~190 x 220 m area all day was credited
~4.8 km; on 27 Nov the same rep was approved 57 km while staying inside a
2.2 km area. Calls are sometimes never fetched. The owner's instruction:
cancel the current GPS setup, build one clean flow, no more patches. A new
APK and a one-time reinstall on every phone are accepted. All field phones
are Android; there are no iPhones.

Root cause, confirmed in code and data:

- Two collectors write `gps_pings`: the web tracker (`src/utils/backgroundGps.js`,
  about every 20 s, dies with the WebView) and the native service
  (`LocationTrackingService.java`, every 2 min, GPS_PROVIDER + NETWORK_PROVIDER
  mixed). Both label rows `source='interval'`. No speed, provider or motion
  state is stored.
- Two km calculators: `db/functions/compute_daily_ta.sql` (money) and
  `src/utils/gpsDistance.js` (map, day summary, WhatsApp summary). Both sum
  every segment >= 10 m, so position jitter becomes distance.
- Calls are read by JS only while the app is foregrounded (5-min poll, 200-row
  cap, newest first) with four add-on layers: tel-tap audit row, `callTimer.js`,
  `callResumeSync.js`, `CallStateReceiver` pending queue. In 16-30 Nov rows
  never patched with a duration: 54, 45 and 42 for the three heaviest callers.
- Check-in location is optional (`work_sessions.check_in_gps_lat/lng` often
  null). `users.city` is wrong or empty for several reps.

## Goals

1. One collector (native Android) and one km calculator (server). Every screen
   and the TA amount read the same stored km.
2. A person who does not travel is credited under 0.5 km. A known road trip is
   within about 5% of road distance.
3. Every call in the phone's call log reaches `call_logs` within 15 minutes,
   with the app closed.
4. Office geofence at check-in for the Vadodara office team.
5. City geofence for sales: record which city, mark outstation days.
6. All parked APK items ship in the same build.
7. The app reports its own health per phone, so a silent failure shows on the
   admin page the same day.

## Non-goals

- iOS. Browser-only background tracking (browser users get only the one-off
  stamps at check-in, check-out and log-meeting).
- Road-snapping or paid maps APIs.
- Recalculating any past day. Paid and approved TA is never touched.
- Changing TA rates, the 200 km daily cap, DA/hotel rules, approval screens.
- Client-location geofencing for meetings (owner asked for city and office only).
- New invoice, P&L or any unrelated module.

## Anti-goals

- Leaving the old collector or old calculator in the codebase "switched off".
  They are deleted in the release that switches over.
- A second km formula anywhere in the client.
- Blocking a sales rep from working because of a city boundary.
- Shipping to the whole team before the two test phones pass the acceptance checks.

## Constraints

- The APK is a Capacitor shell loading `https://app.untitledad.in` live. Web
  code reaches phones on next open; native code needs the new APK.
- Old signing key is lost. New APK cannot install over 96019; every phone
  uninstalls and reinstalls once. Create a real release keystore, store it in
  two places chosen with the owner, record the location in CLAUDE.md.
- The build folder is under iCloud and has "X 2" duplicate files. Build from a
  clean clone outside iCloud with `npm ci`; delete `res/xml/config 3.xml`.
- Sales module is frozen (CLAUDE.md sections 28, 29, 31). `WorkV2.jsx`,
  `V2AppShell.jsx`, `PostCallOutcomeModal.jsx`, `MeetingsMapPanel.jsx`,
  `public/sw.js` and the `compute_daily_ta` trigger on `gps_pings` are frozen
  contracts. This rebuild changes them by explicit owner approval; every such
  commit still needs a sales-module-guardian review, and the tel -> 1.5 s ->
  outcome modal chain must keep working exactly as now.
- Meeting counter contract (CLAUDE.md section 33) is not touched.
- SQL is idempotent, ends with a VERIFY block and `NOTIFY pgrst`. Function
  bodies live in `db/functions/` as the single canonical copy.
- Roles: admin, co_owner, sales, agency, telecaller, plus the ops and office
  roles already in use. No `owner` role.
- IST for every "day" boundary.

## Approaches considered

A. Keep both collectors, add a stationary filter on the server. Smallest, no
   reinstall. Rejected by the owner: it is another patch on bad input and
   leaves two collectors and two calculators.

B. Native collector + server calculator, old paths deleted (chosen). The phone
   records clean, labelled points whether or not the app is open; the server
   owns the single km rule. Costs one reinstall.

C. Compute distance on the phone and upload only a daily km total. Simplest
   server, but the number cannot be audited or recomputed and a phone bug
   becomes a pay bug with no evidence. Rejected.

## Design

### 1. Native location collector

Replaces `LocationTrackingService`'s LocationManager use and all of
`backgroundGps.js`.

- Google Play Services FusedLocationProvider, high accuracy, in the existing
  foreground service. Runs from check-in to check-out for every role that is
  tracked today plus operation executives.
- Activity Recognition transitions (still / walking / on bicycle / in vehicle)
  stored with each point. Sampling: about every 15 s while moving, about every
  5 min while still (builder may tune; the server rule must not depend on the
  interval).
- Each point carries: captured time, lat, lng, accuracy, speed, bearing,
  provider (gps / fused / network), motion state, mock-location flag, battery
  percent, and a collector version.
- Points are written to a local on-device queue first and uploaded in batches
  to `ingest-gps` with their real capture time. Upload is idempotent (client
  point id). The queue survives app kill and reboot.
- The service restarts on boot (if the person is checked in), when Location is
  switched back on, and after the OS kills it.
- `gps_pings` gains nullable columns for the new fields; old rows keep nulls.
  `source` becomes `native_v2` for these rows.

### 2. Single km calculator

- One SQL function owns daily km. A day's points are cleaned (accuracy <= 50 m,
  not mock, not provider=network, speed gate 120 km/h) and distance is counted
  only across stretches where the person is moving: motion state vehicle or
  bicycle, or sustained satellite speed above walking pace (author's call:
  about 8 km/h over 3 consecutive points, as a safety net for phones where
  activity recognition is late). Walking and still stretches add nothing.
  A stretch must leave a 100 m radius to start counting, so jitter cannot
  open a stretch.
- Rule selection is per user per day, not one global date: a day that has
  `native_v2` points is computed by the new rule from those points only; a
  day without them keeps the old rule. So a test phone, an early reinstall
  and a late reinstall are all paid correctly, and no past day is recomputed.
  When the web app sees the new APK shell version it does not start the web
  tracker, so a user never has both collectors running. Once every tracked
  user is on the new APK the old rule and the web tracker are deleted.
- Gap inside a moving stretch (phone killed or no signal, points resume
  further on): the straight line across the gap counts when the gap is 30
  minutes or less, the implied speed is 120 km/h or less and the person was
  moving on both sides. Longer gaps are not counted and are flagged on the
  admin "why this km" view so admin can add km by hand through the existing
  claim flow. (Author's proposal, awaiting owner confirmation.)
- `daily_ta.km_traveled` stays the one stored number. The live 200 km daily cap (Phase 178.1), rates and
  approval flow are unchanged. Recompute keeps the live mechanism: mark the
  (user, IST day) in `ta_dirty`, cron recomputes every 10 minutes (Phase 663).
- The map page, day summary, WhatsApp summary, TA panels and dashboards read
  km from the server. `src/utils/gpsDistance.js` and every client-side
  distance sum are deleted. The map still draws the route from points; it
  draws moving stretches as the route and shows stops as dots.
- A read-only "why this km" view for admin: per day, the moving stretches with
  start time, end time and km, so a disputed day can be explained.

### 3. Call capture

Replaces the JS scan in `callHistoryIngest.js`, `callResumeSync.js`,
`callTimer.js` duration logic and the pending-queue drain.

- A native worker reads the Android call log and uploads directly to a server
  endpoint, with the app closed. Triggers: call end (existing
  `CallStateReceiver`), a 15-minute periodic job, boot, app open.
- The phone keeps a cursor (last uploaded call-log id and date). No row cap;
  it pages until caught up. First run after install looks back 7 days.
- The server endpoint does what `ingestOne` does today, once, in one place:
  dedupe, match to the rep's tel-tap row (same number within 60 s, else nearest
  unpatched tap within 5 min), fill real talk seconds for outgoing calls, map
  rejected to missed, skip voicemail and blocked, treat ring time on missed
  calls as 0, match a lead by phone, and write the `lead_activities` row for
  incoming and missed calls. These rules are carried over unchanged from the
  current code and its comments.
- The tel-tap audit row and the outcome modal chain stay as they are. The modal
  no longer depends on JS reading the call log.
- Same scope of calls as today (all call-log rows; lead match where a number
  matches). Recordings: see section 8.
- If `READ_CALL_LOG` is denied or revoked the phone reports it in the health
  record (section 6).

### 4. Office geofence at check-in

- New master table of sites: name, lat, lng, radius metres, active. Seed one
  row for the Vadodara office from the telecallers' check-in cluster
  (about 22.3132, 73.1641), radius 150 m; admin can edit it in Master.
- Each user has an optional "check-in site". Set for the Vadodara telecallers
  and office staff. Not set for field sales and ops.
- For users with a site: check-in needs a fresh location fix (accuracy <= 100 m,
  not mock). Inside the radius: check-in proceeds as today. Outside or no fix:
  check-in is refused with a plain message and a "send reason to admin" form.
  Admin approves or rejects from the existing approvals area. While the
  request is waiting the person can work; the day shows "check-in waiting for
  approval". Approve = normal check-in at the requested time. Reject = the
  day is marked "checked in outside office" for admin to act on; work done
  stays. (Author's proposal, awaiting owner confirmation.)
- Sited users must check in from the Android app; a desktop browser cannot
  give a reliable position. Today only the three telecallers check in through
  `work_sessions` on the APK. HR, accounts, office admin and staff roles have
  no APK and no `work_sessions` check-ins (they use the Work module clock-in),
  so whether they are in scope is an owner question.
- Enforced on the server (RPC or trigger), not only in the screen.
- Check-in location becomes compulsory for every native-app user; without a
  site it is only recorded, never blocked.

### 5. City geofence for sales

- City master: name, centre lat/lng, radius km (author's call: circle per city,
  default 15 km, editable; polygons are not needed for this purpose).
- `users.city` is corrected first from where each rep actually checks in; the
  owner confirms the list before it is saved.
- For each day the server derives the visited cities with first-in and
  last-out times from the cleaned points, and stores them per day.
- A day with meaningful time (author's call: 30 minutes or more) outside the
  home city is marked Outstation. Shown as a chip on the admin GPS page and on
  the TA claim row. No blocking, no push to the rep.
- `daily_ta.primary_city` and `city_category` keep working as now; the builder
  checks how they are derived today and keeps one derivation.

### 6. Phone health

- On every app open and once a day from the native side, the phone reports:
  app version, location permission level, battery optimisation state, GPS
  on/off, call-log permission, notification permission, exact-alarm
  permission, last point captured, last point uploaded, queue length, last
  call uploaded, phone brand and Android version.
- Admin GPS page shows one row per person with a plain status and what to fix.
- An old app version, or no native collector, shows a full-screen "update the
  app" notice with the download link once the cut-over date has passed.

### 7. Parked items in the same APK

- Exact-alarm permission so follow-up alarms fire on time.
- Force-stop event kept until the web listener attaches, with a sane threshold.
- Real-logo icon and splash (already committed, 96020).
- GPS restart when Location is switched back on (covered by section 1).
- Silent status read (covered by section 6).
- The internet-off logger in `netGapTracker.js` is replaced by the native
  queue's own record of offline periods.

### 8. Call recordings: listen, transcript, AI comment

Owner decision 30 Nov 2026: build now, no per-phone pre-test. Android does not
let an app record call audio, so this uses the phone's own built-in call
recorder (switched on once per phone by the user).

- Native: the call worker (section 3) also looks for the recording file of each
  uploaded call in the known recorder folders (Vivo, Samsung, Xiaomi, Oppo,
  Realme and generic `Recordings/Call*` paths; builder compiles the list),
  matched by call time and number. Needs the audio-read permission.
- Only recordings whose number matches a lead or client are uploaded
  (author's call: keeps personal calls out). Upload on Wi-Fi or mobile data,
  queued like points, to a private storage bucket; path stored in the existing
  `call_logs.recording_url`.
- Phones whose dialer keeps recordings private (Google Phone app: Lenovo tab,
  Motorola, some Redmi/Realme/Oppo) will upload nothing. The app cannot fix
  that. The health record (section 6) reports per phone "recorder files found:
  yes / no / recorder off", so the owner sees on day one which phones work.
- Admin: play button on the call rows (call log page and lead call history).
  Access: admin and co_owner only (co_owner within the existing govt scope),
  through signed URLs. Reps do not get playback (author's call).
- Server, after upload, for calls of 30 s or more: transcript (same speech
  service the voice-note feature uses, Gujarati/Hindi/English), then an AI
  note: what the client said, objections, whether the offer was explained,
  suggested next step, and a "worth listening" flag. Stored with the call and
  shown under the play button. Never writes lead stage, outcome, activities or
  score (frozen contracts; section 33 meeting counter untouched).
- Retention: audio deleted after 90 days (author's call); transcript and AI
  note kept.
- A one-line notice that work calls are recorded is shown in the app's first
  run and on the profile page.
- Order: recording upload and the play button ship with the new APK; transcript
  and AI note are server-side and follow right after, with no new install.

## Removed once every tracked user is on the new APK

`src/utils/backgroundGps.js` and its watchdog, the web-tracker start/stop in
`V2AppShell`/`nativeTracking.js`, `src/utils/gpsDistance.js` and all client
distance sums, the JS call-log scan and duration-heal layers, the old
LocationManager code, the old km body in `compute_daily_ta`, `netGapTracker.js`.

## Rollout

Owner decision 30 Nov 2026: no old-vs-new km comparison period. Build the new
flow and apply it directly.

1. Server pieces that do not need the app: new columns, site and city masters,
   corrected home cities, the new km function (not yet wired to `daily_ta`).
2. Clean build environment and new release keystore.
3. New APK on two test phones (one Samsung, one Vivo/Oppo/Xiaomi) for 2-3 days
   as a working check only: a stationary day reads near 0 km, a known trip
   reads close to road distance, every call arrives. For these two users the
   new rule already writes their `daily_ta`.
4. Everyone reinstalls on one agreed day. That day is the cut-over date: the
   new rule writes `daily_ta` for everyone from then, old code is deleted in
   the same release, old app versions get the update notice.
5. One week later: report on coverage, km and calls.

## Acceptance

- Stationary day: under 0.5 km. Known trip: within about 5% of road distance.
- Coverage above 90% of the shift for every phone whose settings are correct;
  every other phone is named on the health page with the reason.
- For two phones over one full day, every call-log entry is in `call_logs`
  within 15 minutes, with correct direction and talk seconds.
- Check-in outside the office radius is refused on the server for a sited user.
- An out-of-city day shows Outstation.
- Map km, day-summary km and TA km are the same number for any day after
  cut-over.
- No `gps_pings` row after cut-over has a source other than the native
  collector or a one-off stamp.

## Left to the builder

Table and column names, the native queue's storage, batch sizes and sampling
intervals, WorkManager vs foreground-service details, UI layout of the health rows and the outstation chip
(following the existing admin GPS page and design tokens), how the release
keystore is backed up (confirm the two places with the owner), and the
commit/phase split.

## Also in scope (owner, 30 Nov 2026)

- 5,771 open follow-ups owned by inactive users: reassign or bulk-close; the
  owner picks which before it is run.
- Two active users with no push device (Gandhinagar account, Jagrut): set up
  on the reinstall day.
- Delete push registrations of inactive users.
- During the two-phone check, also verify last week's web fixes on a real
  phone: in-app downloads, brochure attachment, single follow-up reminder.

## Open with the owner

- Cut-over date = the team reinstall day (owner picks the day).
- Confirmation of each rep's home city.
- The exact list of people who get the office check-in site.
