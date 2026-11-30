# Field Tracking Rebuild, Plan 2 of 4: Android App

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new signed APK whose native side collects clean labelled location points, uploads the phone's call list and call recordings, and reports its own health, all with the app closed, talking to the server built in Plan 1.

**Architecture:** Java only (matches the existing `android/app/src/main/java/in/untitledad/app/`). A foreground service owns a FusedLocation subscription and writes every point to a local SQLite queue; a single `Uploader` drains queues to the Plan 1 endpoints. WorkManager runs the call sync, recording upload and retry jobs. Pure logic (batch building, cursor maths, recording matching, sampling choice) lives in plain classes with JUnit tests so it is verified in CI; Android-bound classes stay thin. The APK is built and signed on GitHub Actions because this Mac has no JDK or Android SDK.

**Tech Stack:** Java 21 (Capacitor requires it), Android Gradle Plugin 8.13, compileSdk 36, minSdk 24, Capacitor Android, `com.google.android.gms:play-services-location:21.3.0`, `androidx.work:work-runtime:2.9.1`, JUnit 4, GitHub Actions, Supabase Edge Functions.

**Spec:** `docs/superpowers/specs/2026-11-30-field-tracking-rebuild-design.md` (sections 1, 3, 6, 7, 8). Server contract: `docs/superpowers/plans/2026-11-30-field-tracking-rebuild-1-server.md` and CLAUDE.md section "703-711".

## Global Constraints

- Server contracts are fixed (Plan 1). GPS: `POST {SUPABASE_URL}/functions/v1/ingest-gps` body `{token, v:2, ver, points:[{id,t,lat,lng,acc,speed,bearing,provider,motion,mock,batt}], health?}` (max 500 points; `t` ISO-8601 UTC; `provider` in gps|fused|network; `motion` in still|walking|bicycle|vehicle|unknown) -> `{ok, accepted, dup, rejected, stop?}`. Calls: `POST .../ingest-calls` body `{token, calls:[{number,type,date_ms,duration_s,device_call_id}]}` (max 500; `type` in outgoing|incoming|missed|rejected|voicemail|blocked) -> `{ok, inserted, patched, duplicate, skipped, failed}`; `ok:false` means resend.
- Auth for every native upload = the device FCM token already stored by `TrackingPlugin.setTrackingContext` in SharedPreferences file `untitled_tracking` (keys `ingest_url`, `ingest_token`). Never send a user id.
- `COLLECTOR_VER = 1`. versionCode `97000`, versionName `0.97.0`.
- Every existing `@PluginMethod` on `UntitledTracking`, `CallLogReader` and `ShareDirect` keeps its name and reply shape: the live website calls them and must keep working on the new shell unchanged.
- The old app's signing key is lost. New release keystore: PKCS12, created once, never committed. Copy 1 = GitHub Actions secrets. Copy 2 = `~/Library/Mobile Documents/com~apple~CloudDocs/Documents/Untitled-Keys/` with the password file beside it. Never print the password.
- `android/app/google-services.json` is git-ignored: CI gets it from a secret.
- A foreground service must call `startForeground` within 5 s of start (owner crash 31-05-2026); keep the promote-first order.
- Nothing native may throw to the user: every upload, worker and receiver catches `Throwable`, logs, and retries later.
- Sampling: moving (vehicle, bicycle, or speed >= 2.2 m/s) every 15 s; walking every 30 s; still every 300 s. Upload when 20 points are queued or 2 minutes passed, whichever first; immediately on check-out.
- Queue limits: points kept at most 14 days (the server rejects older); a call that fails 5 uploads in a row is skipped and logged in health.
- Recordings: upload only when the server says the call is linked to a lead or client; files over 25 MB skipped; Wi-Fi or mobile data both allowed.
- No emoji, no hardcoded company text in notifications beyond the existing "Untitled OS" title.
- Frozen web files touched in the last task (`V2AppShell.jsx`, `nativeTracking.js`) need a `sales-module-guardian` PASS.
- Owner-only steps are batched at the end of Task 1 and Task 12; nothing else needs the owner.

## Review Focus

1. Phone restarts mid-shift: tracking and the workers must resume without the app being opened (boot receiver + "checked in" flag) and must not start for someone who is checked out.
2. Location permission downgraded to "while using" or revoked while the service runs: the service must stop cleanly and health must say so, not crash-loop.
3. Activity recognition permission denied: collection continues with `motion:"unknown"` (server speed fallback pays), never blocks tracking.
4. No network for hours: points and calls queue on disk, survive process death, upload in order when back, and never exceed the 500 cap per request.
5. Dual-SIM / unknown-number / private-number call rows: an empty number is sent as-is and skipped by the server without stalling the cursor.

---

### Task 1: Build pipeline and signing key

**Files:**
- Create: `android/keystore.properties.example`
- Modify: `android/app/build.gradle` (signingConfigs + release buildType + new dependencies + versionCode/Name)
- Create: `android/github-workflow/android-apk.yml` (the recipe; GitHub reads workflows only from `Untitled/.github/workflows/`, which needs the `workflow` scope to push)
- Create: `scripts/make-release-keystore.sh`
- Modify: `scripts/release-apk.sh` only if it hard-fails on the old certificate hash (update the expected hash)

**Interfaces:**
- Produces: GitHub secrets `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`untitled-os`), `GOOGLE_SERVICES_JSON_B64`. Workflow `android-apk` (manual `workflow_dispatch` + on push touching `adflux/android/**`) that runs `npm ci`, `npx cap sync android`, `./gradlew testReleaseUnitTest assembleRelease`, and uploads `app-release.apk` as an artifact named `untitled-os-apk`. Signing reads `android/keystore.properties` (written by CI from secrets) with keys `storeFile, storePassword, keyAlias, keyPassword`.

- [ ] **Step 1:** `scripts/make-release-keystore.sh`: with `openssl`, create an RSA 2048 key and a self-signed certificate valid 10950 days (`CN=Untitled OS, O=Untitled Advertising, C=IN`), export as PKCS12 `untitled-os-release.p12` with a random 32-character password into the Untitled-Keys folder (refuse to overwrite an existing file), write the password to `untitled-os-release.password.txt` beside it (chmod 600), write `README.txt` saying what the two files are and that losing them forces another reinstall. Print only the certificate SHA-256.
- [ ] **Step 2:** Run it. Then `gh secret set` the four secrets from the files (values never echoed). Verify with `gh secret list` (names only).
- [ ] **Step 3:** `build.gradle`: load `keystore.properties` if present; `signingConfigs.release` from it; `buildTypes.release.signingConfig` set only when the file exists (local debug builds still work). Add the two dependencies. Set versionCode/Name.
- [ ] **Step 4:** Write the workflow recipe: JDK 17 (temurin), Node 24, working directory `adflux`, decode secrets to `android/app/google-services.json` and the keystore, delete any `* 2.*` / `* 3.*` duplicate files under `android/` and `node_modules/@capacitor*/android` before building, cache Gradle.
- [ ] **Step 5 (owner):** the workflow file must be added once. Run `gh auth refresh -h github.com -s workflow` (the owner approves in the browser), then copy the recipe to `Untitled/.github/workflows/android-apk.yml`, commit, push. If the owner prefers, paste it through the GitHub website instead.
- [ ] **Step 6:** Trigger the workflow on the unchanged native code. Expected: green run, artifact present, `apksigner verify --print-certs` in the log shows the new SHA-256. This proves the pipeline before any new code lands.
- [ ] **Step 7:** Commit `Phase 713: Android build on GitHub with a new release key`.

### Task 2: Local point queue

**Files:**
- Create: `android/app/src/main/java/in/untitledad/app/track/PointStore.java`
- Create: `android/app/src/main/java/in/untitledad/app/track/TrackPoint.java`
- Create: `android/app/src/main/java/in/untitledad/app/track/BatchBuilder.java` (pure)
- Test: `android/app/src/test/java/in/untitledad/app/track/BatchBuilderTest.java`

**Interfaces:**
- `TrackPoint { String id; long tMs; double lat, lng; Float acc, speed, bearing; String provider, motion; Boolean mock; Integer batt; }`
- `PointStore(Context)`: `void insert(TrackPoint)`, `List<TrackPoint> oldestUnsent(int limit)`, `void markSent(List<String> ids)`, `int pendingCount()`, `void pruneOlderThan(long cutoffMs)`, `Long lastPointAtMs()`. SQLite file `track.db`, table `points`, index on `(sent, t_ms)`.
- `BatchBuilder.toJson(String token, int collectorVer, List<TrackPoint> pts, JSONObject healthOrNull) -> String`; `BatchBuilder.iso(long ms) -> String` (UTC, `yyyy-MM-dd'T'HH:mm:ss.SSS'Z'`); `BatchBuilder.MAX = 500`.

- [ ] **Step 1: Failing tests:** `iso_is_utc_millis` (`iso(1764568740000L)` equals `"2025-12-01T05:59:00.000Z"`); `json_has_v2_and_fields` (parse result: `v==2`, `ver==1`, `points[0]` has keys `id,t,lat,lng,acc,speed,bearing,provider,motion,mock,batt`); `nulls_are_omitted` (a point with null speed has no `speed` key); `caps_at_500` (501 points -> `IllegalArgumentException`); `health_attached_only_when_given`.
- [ ] **Step 2:** Run in CI (`./gradlew testReleaseUnitTest`); expected FAIL: class not found.
- [ ] **Step 3:** Implement the three classes. `org.json` is available in unit tests through `testImplementation 'org.json:json:20240303'`.
- [ ] **Step 4:** CI green. **Step 5:** Commit `Phase 714: on-phone queue for location points`.

### Task 3: Motion state

**Files:**
- Create: `.../track/MotionState.java` (pure + prefs wrapper)
- Create: `.../track/ActivityTransitionReceiver.java`
- Modify: `AndroidManifest.xml` (`ACTIVITY_RECOGNITION`, receiver)
- Test: `.../track/MotionStateTest.java`

**Interfaces:**
- `MotionState.fromActivityType(int detectedActivityType) -> String` (IN_VEHICLE->`vehicle`, ON_BICYCLE->`bicycle`, WALKING/RUNNING/ON_FOOT->`walking`, STILL->`still`, else `unknown`).
- `MotionState.intervalMs(String motion, Float speedMps) -> long` (15000 for vehicle/bicycle or speed >= 2.2; 30000 walking; 300000 still; 30000 unknown).
- `MotionState.current(Context) -> String`, `MotionState.save(Context, String)` (prefs key `motion_now`, default `unknown`).
- `ActivityTransitions.register(Context)` / `unregister(Context)`: requests ENTER transitions for the five types with a mutable-flag-correct `PendingIntent`; no-op (and `save("unknown")`) when the permission is missing.

- [ ] **Step 1: Failing tests:** mapping for each type; `interval_fast_speed_overrides_still_label` (`intervalMs("still", 5f) == 15000`); `interval_unknown_is_30s`; `null_speed_ok`.
- [ ] **Steps 2-4:** fail, implement, pass in CI. **Step 5:** Commit `Phase 715: still / walking / vehicle detection`.

### Task 4: The collector service

**Files:**
- Rewrite: `.../LocationTrackingService.java` (keep class name, channel id `untitled_tracking_fg`, notification id 7301, promote-first order)
- Create: `.../track/PointMapper.java` (pure: `android.location.Location` fields passed in as primitives)
- Test: `.../track/PointMapperTest.java`

**Interfaces:**
- `PointMapper.provider(String androidProvider) -> String` (`gps`->`gps`, `fused`->`fused`, `network`->`network`, else `fused`).
- `PointMapper.build(String id, long tMs, double lat, double lng, boolean hasAcc, float acc, boolean hasSpeed, float speed, boolean hasBearing, float bearing, String provider, String motion, boolean mock, int battPct) -> TrackPoint` (battPct < 0 -> null).
- Service behaviour: on start, `FusedLocationProviderClient.requestLocationUpdates` with `PRIORITY_HIGH_ACCURACY`, interval from `MotionState.intervalMs`, min update distance 0; on every location: map (mock = `isMock()` on API 31+, else `isFromMockProvider()`), `PointStore.insert`, re-request with the new interval when the wanted interval changed, call `Uploader.maybeUpload(context)`. Registers a provider-enabled receiver (`LocationManager.PROVIDERS_CHANGED_ACTION`) that re-requests updates when Location comes back on. On permission loss: `stopSelf()` after recording it in health. `onDestroy` removes updates. Returns `START_STICKY`. Sets prefs `tracking_on=true/false`.

- [ ] **Step 1: Failing tests** for `PointMapper` (provider mapping; `hasSpeed=false` -> null speed; negative battery -> null; mock flag carried).
- [ ] **Steps 2-4:** fail, implement mapper then service, CI green (`assembleRelease` compiles the service).
- [ ] **Step 5:** Commit `Phase 716: location collector on Google's combined location service`.

### Task 5: Uploader and stop signal

**Files:**
- Create: `.../track/Uploader.java`, `.../track/HttpPost.java`, `.../track/UploadDecision.java` (pure), `.../track/UploadWorker.java`
- Test: `.../track/UploadDecisionTest.java`

**Interfaces:**
- `UploadDecision.shouldUpload(int pending, long lastUploadMs, long nowMs, boolean force) -> boolean` (true when `force`, or pending >= 20, or pending > 0 and `nowMs - lastUploadMs >= 120000`).
- `UploadDecision.parse(String responseBody) -> Result { boolean ok; boolean stop; int accepted, dup, rejected; }` (malformed or null body -> `ok=false`).
- `HttpPost.json(String url, String body) -> Response { int code; String body; }` (15 s timeouts, never throws: code -1 on failure).
- `Uploader.maybeUpload(Context)` / `Uploader.uploadNow(Context)`: single-flight (static lock); loops batches of up to 500 oldest unsent; on `ok` marks all sent ids (accepted, dup and rejected alike: the server has ruled on them); on `!ok` stops and schedules `UploadWorker` with exponential backoff and a CONNECTED network constraint; on `stop` stops the service after the batch; prunes points older than 14 days; stores `last_upload_ms`.

- [ ] **Step 1: Failing tests:** the three `shouldUpload` rules plus `nothing_pending_never_uploads`; `parse_ok_with_stop`; `parse_error_body_is_not_ok`; `parse_null_is_not_ok`.
- [ ] **Steps 2-4.** **Step 5:** Commit `Phase 717: queued upload with retry and the check-out stop signal`.

### Task 6: Start, stop and restart rules

**Files:**
- Modify: `.../TrackingPlugin.java` (`startTracking`, `stopTracking`, `setTrackingContext` keep signatures; add `getCollectorInfo`, `requestActivityRecognition`, `flushNow`)
- Create: `.../track/BootReceiver.java`
- Modify: `AndroidManifest.xml` (`RECEIVE_BOOT_COMPLETED`, receiver for `BOOT_COMPLETED` and `MY_PACKAGE_REPLACED`)

**Interfaces:**
- `getCollectorInfo()` -> `{ collectorVer: 1, trackingOn: boolean, pending: number, lastPointAt: number|null, lastUploadAt: number|null }` (the website uses `collectorVer` to switch its own tracker off).
- `requestActivityRecognition()` -> `{ granted: boolean }`. `flushNow()` -> `{ ok: boolean }` (calls `Uploader.uploadNow`).
- `startTracking` also registers activity transitions and schedules the periodic workers (Tasks 7, 8); `stopTracking` flushes first, then stops the service and unregisters transitions.
- `BootReceiver`: if prefs `tracking_on` is true and location permission is still "always", start the foreground service; always (re)schedule the periodic workers. Android 14+: starting a location foreground service from boot needs background-location permission; when it is missing, do not start and record `needs_fix` in health.

- [ ] **Step 1:** No pure logic to unit-test here; the check is a compile in CI plus the phone checklist in Task 12 (`restart_resumes_tracking`, `checked_out_does_not_resume`).
- [ ] **Step 2:** Implement. **Step 3:** CI green. **Step 4:** Commit `Phase 718: tracking survives restart and reports its collector version`.

### Task 7: Call list sync

**Files:**
- Create: `.../calls/CallCursor.java` (pure), `.../calls/CallRow.java`, `.../calls/CallReader.java`, `.../calls/CallSyncWorker.java`
- Modify: `.../CallStateReceiver.java` (on IDLE, enqueue `CallSyncWorker` one-time with a 5 s delay; existing pending-queue code stays until Plan 3 removes its reader)
- Test: `.../calls/CallCursorTest.java`

**Interfaces:**
- `CallRow { long id; String number; int androidType; long dateMs; long durationS; }`; `CallRow.type() -> String` (1 incoming, 2 outgoing, 3 missed, 4 voicemail, 5 rejected, 6 blocked, else `unknown`); `CallRow.deviceCallId() -> String` = `id + "-" + dateMs`.
- `CallCursor.firstRunSinceMs(long nowMs) -> long` (now minus 7 days). `CallCursor.next(long lastDateMs, List<CallRow> uploaded) -> long` (max date). `CallCursor.shouldSkip(int failCount) -> boolean` (true at 5).
- `CallReader.since(Context, long dateMs, int limit) -> List<CallRow>` ordered by DATE ascending (so paging forward never loses rows); empty list when `READ_CALL_LOG` is not granted.
- `CallSyncWorker`: loop pages of 200 from the cursor; POST; on `ok` advance cursor and continue while a full page came back; on `!ok` increment a fail counter for that page and retry with backoff, and after 5 failures advance past the page and record `calls_skipped` in health; unique work name `call-sync` (KEEP for one-time, UPDATE for the 15-minute periodic).

- [ ] **Step 1: Failing tests:** type mapping for 1-6 and 99; `device_call_id_has_date`; `first_run_is_7_days`; `next_is_max_date`; `skip_at_five`.
- [ ] **Steps 2-4.** **Step 5:** Commit `Phase 719: phone call list uploaded with the app closed`.

### Task 8: Call recordings

**Files:**
- Create: `supabase/functions/ingest-recording/index.ts`, `supabase_phase720_call_recordings.sql`, `db/tests/call_recordings.test.sql`
- Create: `.../calls/RecordingMatcher.java` (pure), `.../calls/RecordingFinder.java`, `.../calls/RecordingUploadWorker.java`
- Modify: `AndroidManifest.xml` (`READ_MEDIA_AUDIO`; `READ_EXTERNAL_STORAGE` already declared to SDK 32)
- Test: `.../calls/RecordingMatcherTest.java`

**Interfaces:**
- SQL: private bucket `call-recordings`; `call_recording_target(p_user_id uuid, p_device_call_id text, p_date_ms bigint) RETURNS TABLE(call_id uuid, wanted boolean)` (wanted = the call exists for that user, has `lead_id` or `client_id`, duration >= 5 s, and no recording yet); `attach_call_recording(p_user_id uuid, p_call_id uuid, p_path text) RETURNS void` (sets `call_logs.recording_url` to the storage path only for that user's call); both service-role only. Storage read policy: admin and co_owner only.
- Edge `ingest-recording`: `POST {token, device_call_id, date_ms, ext}` -> `{ok, wanted:false}` or `{ok, wanted:true, upload_url, path}` (signed upload URL, path `"{user_id}/{yyyy-mm}/{call_id}.{ext}"`); `POST {token, done:true, call_id, path}` -> attaches. Deployed `--no-verify-jwt`.
- `RecordingMatcher.pick(List<Candidate> files, long callStartMs, long durationS, String numberLast10) -> Candidate|null`: a file whose last-modified time is within 120 s after call end, or whose name contains the number's last 10 digits and whose modified time is within 10 minutes; nearest wins; null when none.
- `RecordingFinder.candidates(Context) -> List<Candidate>`: MediaStore audio query limited to the last 24 h whose relative path contains one of `Recordings/Call`, `Call Recordings`, `Record/Call`, `MIUI/sound_recorder/call_rec`, `Music/Recordings/Call Recordings`, `CallRecordings`, `PhoneRecord`; returns empty and sets health `recorder_files_found` (`yes` when any candidate exists in 7 days, `no` otherwise, `unknown` without permission).
- `RecordingUploadWorker` (unmetered not required, CONNECTED required): for each call uploaded in the last 24 h with duration >= 5 s and not yet handled, ask the edge function; when wanted, PUT the file to `upload_url`, then post `done`. Tracks handled `device_call_id`s in prefs (cap 500).

- [ ] **Step 1: Failing tests:** SQL (`wanted_only_for_lead_calls`, `not_wanted_twice`, `attach_only_own_call`, rolled back) and Java (`picks_by_time`, `picks_by_number_in_name`, `nearest_wins`, `none_when_too_far`, `ignores_file_before_call_started`).
- [ ] **Steps 2-4** (SQL applied + edge deployed + CI green). **Step 5:** Commit `Phase 720: call recordings picked up from the phone's own recorder`.

### Task 9: Phone health report

**Files:**
- Create: `.../track/HealthReporter.java`, `.../track/HealthJson.java` (pure)
- Modify: `Uploader.java` (attach health to the first batch after app open and at most every 6 h; when there are no points, send an empty-points batch once a day so a silent phone still reports)
- Modify: `TrackingPlugin.java` (`getHealth()` returns the same JSON to the website)
- Test: `.../track/HealthJsonTest.java`

**Interfaces:**
- `HealthJson.build(Map<String,Object> values) -> JSONObject` with exactly the Plan 1 `record_device_health` keys: `device_id, app_version_code, collector_ver, brand, model, android_ver, location_perm, battery_unrestricted, gps_on, call_log_perm, audio_read_perm, notif_perm, exact_alarm_perm, last_point_at, last_upload_at, queue_len, last_call_upload_at, recorder_files_found`; `location_perm` computed by `HealthJson.locationPerm(boolean fine, boolean background) -> String` (`always` / `while_using` / `denied`).
- `device_id` = a random UUID created once and kept in prefs.

- [ ] **Step 1: Failing tests:** `location_perm_three_states`; `timestamps_are_iso_or_absent`; `all_keys_present_for_full_input`; `unknown_values_are_dropped`.
- [ ] **Steps 2-4.** **Step 5:** Commit `Phase 721: the app reports its own settings`.

### Task 10: Parked native items

**Files:**
- Modify: `AndroidManifest.xml` (`SCHEDULE_EXACT_ALARM`, `USE_EXACT_ALARM`)
- Modify: `TrackingPlugin.java` (force-stop: keep the last detected stop in prefs and expose `getLastForceStop()` -> `{ at: number|null, gapMs: number|null }`, cleared by `ackForceStop()`; threshold 20 minutes during a checked-in session instead of 5 minutes always)
- Delete: `android/app/src/main/res/xml/config 3.xml` and any other `* 2.*` / `* 3.*` duplicates under `android/app/src`
- Confirm present: launcher icon and splash from commit 96020

- [ ] **Step 1:** Implement. **Step 2:** CI green. **Step 3:** Commit `Phase 722: exact alarms, force-stop record, icon and splash in the new build`.

### Task 11: Website recognises the new shell

**Files:**
- Modify: `src/utils/nativeTracking.js` (read `getCollectorInfo`; export `hasNativeCollector()`)
- Modify: `src/utils/backgroundGps.js` start path, `src/utils/callHistoryIngest.js` start path, `src/utils/callResumeSync.js`, `src/utils/netGapTracker.js` (each returns early when `hasNativeCollector()`)
- Modify: `src/components/v2/V2AppShell.jsx` only if the start calls live there (frozen: guardian)
- Test: `src/utils/nativeCollector.test.mjs` (node test of a pure helper `shouldRunWebTracker(info)`)

**Interfaces:**
- `shouldRunWebTracker(info) -> boolean`: false when `info?.collectorVer >= 1`, true otherwise (including when the plugin method is missing on the old shell).

- [ ] **Step 1: Failing test:** `old_shell_runs_web_tracker`, `new_shell_does_not`, `missing_method_runs_web_tracker`.
- [ ] **Steps 2-4.** Verify on the live site with the OLD app that pings still arrive (read-only count of `source='interval'` rows in the last 10 minutes).
- [ ] **Step 5:** Guardian PASS. **Step 6:** Commit `Phase 723: website leaves tracking and calls to the new app when it is installed`.

### Task 12: Two-phone check

- [ ] **Step 1:** CI build of the final APK; download the artifact; publish it at the existing APK download location used by `scripts/release-apk.sh` under a separate "test" name (not the fleet link).
- [ ] **Step 2 (owner):** install on the two test phones (uninstall the old app first), log in, allow every permission, set battery to Unrestricted.
- [ ] **Step 3:** Read-only checks after one working day, saved to `_reports/test_phone_day1.md`: `device_health_status` rows are `ok`; `gps_pings` for both users are `source='native_v2'` with motion and speed filled; a day spent in one place reads under 0.5 km; one known trip is within 5% of the road distance; `restart_resumes_tracking`; `checked_out_does_not_resume`; every entry in the phone's call list (owner sends a screenshot of each phone's call list) is in `call_logs` within 15 minutes with the right direction and seconds; `recorder_files_found` per phone; last week's web fixes on a real phone (in-app download, brochure attachment, single follow-up reminder).
- [ ] **Step 4:** Append the CLAUDE.md section for Phases 713-723 and report to the owner in plain language, including which phones can and cannot supply recordings.
