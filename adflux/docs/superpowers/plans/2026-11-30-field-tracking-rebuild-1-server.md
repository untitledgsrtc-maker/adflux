# Field Tracking Rebuild, Plan 1 of 4: Server Foundation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put every server piece in place (schema, the single km rule, batch upload, office and city fences, call ingest, phone health) so the new Android app has something correct to talk to, without changing anything for phones still on the old app.

**Architecture:** New data arrives as `gps_pings.source='native_v2'` with extra labelled columns. `compute_daily_ta` picks the rule per user per day: a day with `native_v2` points uses the new pure function `km_v2_from_points`; any other day runs the existing loop unchanged. Fences and call ingest are enforced in Postgres (triggers / SECURITY DEFINER functions); edge functions only authenticate the device token and pass rows through.

**Tech Stack:** Postgres (Supabase), plpgsql, Supabase Edge Functions (Deno/TypeScript), `npx supabase db query --linked`, Node 24 `node --test` for pure TS helpers.

**Spec:** `docs/superpowers/specs/2026-11-30-field-tracking-rebuild-design.md`

**Plans that follow (written when each stage starts):** 2 = Android APK (collector, call worker, recordings pickup, health, parked items, new keystore). 3 = web switch-over (delete web tracker and client km, read server km, fence and health UI, play button). 4 = transcript + AI note.

## Global Constraints

- §45: nothing in this plan may change behaviour or add latency for a phone on APK 96019. Every new column is nullable; every new branch is reached only by `native_v2` rows or sited users.
- `compute_daily_ta` is a frozen money function (§28). Change only by the canonical file `db/functions/compute_daily_ta.sql`; run `sales-module-guardian` before commit. Daily cap stays `LEAST(km, 200)`. Recompute stays `ta_dirty` + cron `recompute-ta-dirty`.
- No past day is recomputed. Do not run any backfill.
- SQL files: `supabase_phase{N}_{purpose}.sql`, idempotent, end with `-- VERIFY:` and `NOTIFY pgrst, 'reload schema';`. Function bodies that are canonical live in `db/functions/`.
- IST for every day boundary: `(d::timestamp AT TIME ZONE 'Asia/Kolkata')`.
- Role checks use `IF r IS NULL OR r NOT IN (...)` (3-valued-logic foot-gun, §41). No `owner` role.
- Roles that may approve an off-site check-in: `admin`, `co_owner`.
- Thresholds (spec): accuracy <= 50 m; speed gate 120 km/h; stretch must leave 100 m; speed fallback 8 km/h over 3 consecutive points; gap counted only if <= 30 min; office radius 150 m; check-in fix accuracy <= 100 m; outstation = 30 min or more outside home city.
- Apply SQL with `npx supabase db query --linked -f <file> --yes` (needs sandbox off). Read-only checks use `--read-only`.
- Commit pattern `Phase {N}: summary`. No staff names or amounts in commit messages. No emoji.
- Tests never mock the database. SQL self-tests run inside `BEGIN; ... ROLLBACK;` against the real project.

## Review Focus

1. Phone clock wrong or point dated in the future: such a point must not open a stretch or create km (Task 2 test `future_point_ignored`, Task 4 rejects `t` more than 10 min ahead).
2. Same batch uploaded twice after a timeout: no duplicate rows, no double km (Task 4 test `replay_is_noop`).
3. A day with both old `interval` points and `native_v2` points (reinstall at noon): km must come from `native_v2` points only for that day, and the old morning is not added on top (Task 3 test `mixed_day_uses_v2_only`). Flag this in the report to the owner: the morning before reinstall is not paid by GPS on reinstall day.
4. A ride that crosses midnight IST: each day gets only its own segments; the segment spanning midnight goes to the day of its end point (Task 2 test `midnight_split`).
5. Sited user with location switched off at check-in: refused with a clear error code, never silently allowed (Task 5 test `no_fix_refused`).

---

### Task 1: Schema for labelled points

**Files:**
- Create: `supabase_phase703_tracking_v2_schema.sql`

**Interfaces:**
- Produces: `gps_pings` columns `speed_mps numeric`, `bearing_deg numeric`, `provider text`, `motion text`, `is_mock boolean`, `battery_pct int`, `client_id uuid`, `collector_ver int` (all nullable). `gps_pings_source_check` allows `'native_v2'`. Unique partial index `gps_pings_user_client_uidx (user_id, client_id) WHERE client_id IS NOT NULL`. CHECK `motion IN ('still','walking','bicycle','vehicle','unknown')`, CHECK `provider IN ('gps','fused','network')`.

- [ ] **Step 1: Write the file.** `ADD COLUMN IF NOT EXISTS` for each column; drop and re-create `gps_pings_source_check` with the five values `checkin, interval, checkout, manual, native_v2`; add the two CHECKs as `NOT VALID` then `VALIDATE` (old rows are NULL so they pass); create the index `IF NOT EXISTS`. VERIFY block selects the 8 column names and the constraint definition.
- [ ] **Step 2: Lint.** Run `bash scripts/check-sql-schema.sh supabase_phase703_tracking_v2_schema.sql`. Expected: no warnings.
- [ ] **Step 3: Apply and verify.** Run the file; VERIFY returns 8 rows and a constraint text containing `native_v2`.
- [ ] **Step 4: Prove the old path is untouched.** `--read-only`: `select count(*) from gps_pings where captured_at > now() - interval '10 minutes' and source='interval'` is > 0 during working hours (old phones still inserting).
- [ ] **Step 5: Commit** `Phase 703: labelled GPS point columns for the native collector`.

### Task 2: The single km rule (pure function)

**Files:**
- Create: `db/functions/km_v2_from_points.sql` (canonical body + stretches function)
- Create: `db/tests/km_v2_from_points.test.sql`

**Interfaces:**
- Produces: `public.km_v2_stretches(p_points jsonb) RETURNS TABLE(start_at timestamptz, end_at timestamptz, km numeric, kind text)` where `kind` is `'moving'` or `'gap_not_counted'`; `public.km_v2_from_points(p_points jsonb) RETURNS numeric` = sum of `km` where `kind='moving'`, rounded to 2 dp. Both `IMMUTABLE`, no table access.
- Point shape (jsonb array, any order): `{"t": timestamptz text, "lat": num, "lng": num, "acc": int|null, "speed": num|null (m/s), "provider": text|null, "motion": text|null, "mock": bool|null}`.

Algorithm (this is the money rule; implement exactly):

```
clean = points ordered by t, keeping p only if
          (acc is null or acc <= 50) and mock is not true
          and provider is distinct from 'network'
          and t <= max_allowed_t            -- caller passes only the day's points; see future rule below
        then drop p if haversine(last_kept, p) / dt > 120 km/h
fast(p)   = speed*3.6 >= 8
moving(p) = motion in ('vehicle','bicycle')
            or p is inside a run of >= 3 consecutive clean points that are all fast
walk clean pairs (a, b):
  if not (moving(a) and moving(b)):           close current run; continue
  if b.t - a.t > 30 min:                      emit gap_not_counted(a.t, b.t, haversine(a,b)); close run; continue
  if no run open: open run, anchor = a, pending = 0
  pending += haversine(a, b)
  if run not yet confirmed and haversine(anchor, b) > 0.100 km: confirm run
  if run confirmed: add pending to the run's km; pending = 0
closing a run that was never confirmed discards its pending km
each confirmed run emits one 'moving' row (first a.t, last b.t, km)
future rule: a point whose t is later than the latest t among points that have acc and provider present by more than 10 minutes is dropped
```

- [ ] **Step 1: Write the failing tests** in `db/tests/km_v2_from_points.test.sql` as one `DO $$ ... $$` block that builds each fixture with `generate_series` and `RAISE EXCEPTION 'name: got %'` on failure. Fixtures (base 22.3000, 73.1600; 0.001 deg lat = 0.1112 km):
  - `stationary_jitter`: 200 points, 20 s apart, motion `still`, lat/lng alternating +-0.0003 deg -> result `= 0`.
  - `vehicle_jitter_inside_100m`: same 200 points but motion `vehicle` -> `= 0` (run never leaves 100 m).
  - `straight_drive`: 11 points, 15 s apart, lat + 0.001 each, motion `vehicle` -> `BETWEEN 1.10 AND 1.12`.
  - `walking_not_counted`: 40 points, 15 s apart, lat + 0.0002 each, motion `walking`, speed 1.4 -> `= 0`.
  - `speed_fallback`: 6 points, 15 s apart, lat + 0.001 each, motion null, speed 10 -> `BETWEEN 0.50 AND 0.57`.
  - `two_fast_points_only`: 2 points speed 10, motion null -> `= 0`.
  - `gap_20min_counted`: drive 5 points, then next point 20 min later and 0.1 deg lat further, motion `vehicle`, then 5 more -> total `BETWEEN 11.9 AND 12.2`.
  - `gap_40min_not_counted`: same with 40 min -> total `BETWEEN 0.80 AND 0.95` and `km_v2_stretches` has exactly one row with `kind='gap_not_counted'`.
  - `network_point_ignored`: `stationary_jitter` plus one point 0.02 deg away with provider `network`, acc 20 -> `= 0`.
  - `mock_ignored`: `straight_drive` with every point `mock=true` -> `= 0`.
  - `teleport_dropped`: `straight_drive` plus one point 0.5 deg away 15 s after point 5 -> `BETWEEN 1.10 AND 1.12`.
  - `future_point_ignored`: `straight_drive` plus one point dated +3 days, 1 deg away, motion `vehicle` -> `BETWEEN 1.10 AND 1.12`.
  - `midnight_split`: 20-point drive straddling `2026-12-01 00:00 IST`; calling the function with only the points of each IST day and summing gives within 0.12 km of the whole-drive result (the one straddling segment is lost by design; assert the two-day sum `>=` whole minus 0.12).
  - `empty_and_single`: `'[]'` and a one-point array -> `= 0`.
- [ ] **Step 2: Run to see it fail.** `npx supabase db query --linked --read-only -f db/tests/km_v2_from_points.test.sql`. Expected: error `function public.km_v2_from_points(jsonb) does not exist`.
- [ ] **Step 3: Implement** both functions in `db/functions/km_v2_from_points.sql` using the existing `public.haversine_km(lat1, lng1, lat2, lng2)`. `SET search_path TO 'public','pg_temp'`. `REVOKE ALL ... FROM PUBLIC, anon`; `GRANT EXECUTE` to `authenticated, service_role`. File ends with a VERIFY that calls the function on the `straight_drive` literal.
- [ ] **Step 4: Apply, then run the tests.** Expected: the DO block completes with no exception.
- [ ] **Step 5: Commit** `Phase 704: single km rule for labelled points, with fixtures`.

### Task 3: Wire the rule into daily TA (per user per day)

**Files:**
- Modify: `db/functions/compute_daily_ta.sql` (the ping loop at the block starting `FOR v_ping IN` and the city `SELECT ... detect_city` just after the cap)
- Create: `db/tests/compute_daily_ta_v2.test.sql`

**Interfaces:**
- Consumes: `km_v2_from_points(jsonb)`.
- Produces: `public.day_points_v2(p_user_id uuid, p_date date) RETURNS jsonb` (the day's `native_v2` rows in the Task 2 point shape; `'[]'` when none). `compute_daily_ta` signature and every output column unchanged.

- [ ] **Step 1: Write the failing test.** In `BEGIN; ... ROLLBACK;`: pick `v_user := (select id from users where role='sales' and is_active limit 1)` and a far-future date `2031-01-06`. Insert the `straight_drive` fixture as `gps_pings` rows with `source='native_v2'`, and 300 jittering rows with `source='interval'` on the same day; `set local role service_role`; call `compute_daily_ta(v_user, '2031-01-06')`. Assert `daily_ta.km_traveled BETWEEN 1.10 AND 1.12` (test name `mixed_day_uses_v2_only`). Second date `2031-01-07` with only the 300 `interval` rows: assert `km_traveled > 0` and equal to the value the pre-change function gives (capture it by calling before applying the change; hard-code that number in the test) (`old_day_unchanged`). Third: v2 day whose fixture sums above 200 -> `km_traveled = 200` (`cap_kept`).
- [ ] **Step 2: Run to see `mixed_day_uses_v2_only` fail** (old loop sums the jitter).
- [ ] **Step 3: Implement.** Add `day_points_v2`. In `compute_daily_ta`: `v_pts := day_points_v2(p_user_id, p_date)`; `IF jsonb_array_length(v_pts) > 0 THEN v_total_km := km_v2_from_points(v_pts); v_ping_count := jsonb_array_length(v_pts); ELSE <existing loop, byte-identical> END IF;`. The primary-city query gains `AND (jsonb_array_length(v_pts) = 0 OR gp.source = 'native_v2')`. Nothing else in the function moves. Update the file's header comment and its bottom VERIFY to assert the body contains both `km_v2_from_points` and `LEAST(v_total_km, 200)`.
- [ ] **Step 4: Apply; run the tests.** Expected: no exception; transaction rolled back (`select count(*) from daily_ta where ta_date >= '2031-01-01'` returns 0).
- [ ] **Step 5: Guardian.** Run `sales-module-guardian` on `db/functions/compute_daily_ta.sql`. Expected: PASS.
- [ ] **Step 6: Live sanity.** `--read-only`: yesterday's `daily_ta.km_traveled` for 3 reps equals the value before this task (recorded in Step 1's output), proving no old-day drift.
- [ ] **Step 7: Commit** `Phase 705: daily TA uses the new km rule on days with native points`.

### Task 4: Batch upload endpoint

**Files:**
- Create: `supabase/functions/ingest-gps/batch.ts` (pure validation/mapping)
- Create: `supabase/functions/ingest-gps/batch.test.ts`
- Modify: `supabase/functions/ingest-gps/index.ts` (add the batch branch before the existing single-point path)

**Interfaces:**
- Request (new): `POST { token: string, v: 2, points: Point[], health?: object }`, `Point = { id: uuid, t: ISO string, lat, lng, acc?, speed?, bearing?, provider?, motion?, mock?, batt? }`, at most 500 points.
- Response: `{ ok: true, accepted: number, dup: number, rejected: number }`. Existing single-point request and response are unchanged.
- Produces: `export function mapBatch(points: unknown, nowMs: number, collectorVer: number): { rows: Row[], rejected: number }` where `Row` has the `gps_pings` column names from Task 1 plus `source: 'native_v2'`.

- [ ] **Step 1: Write the failing tests** (`node --test supabase/functions/ingest-gps/batch.test.ts`):
  - `maps_fields`: one full point -> row with `captured_at`, `accuracy_m`, `speed_mps`, `bearing_deg`, `provider`, `motion`, `is_mock`, `battery_pct`, `client_id`, `collector_ver`, `source === 'native_v2'`.
  - `rejects_bad`: lat 91, lng 181, non-finite, missing id, `t` unparsable -> `rejected === 5`, `rows.length === 0`.
  - `rejects_future`: `t = now + 11 min` rejected; `now + 9 min` kept.
  - `rejects_stale`: `t` older than 14 days rejected.
  - `unknown_enum_becomes_null`: `provider: 'wifi'`, `motion: 'running'` -> both `null` (row kept).
  - `caps_500`: 501 points -> throws `too_many_points`.
- [ ] **Step 2: Run; expect failure** (`mapBatch` not defined).
- [ ] **Step 3: Implement `mapBatch`,** then the branch in `index.ts`: same token -> user lookup as today; `upsert(rows, { onConflict: 'user_id,client_id', ignoreDuplicates: true })` and count `dup = rows.length - inserted`. Catch the `(user_id, captured_at)` unique violation per row as a dup, not an error. If `health` is present call `rpc('record_device_health', ...)` (Task 8) inside try/catch so a health failure never fails the upload. The existing inactive-user refusal applies to the batch branch too.
- [ ] **Step 4: Run tests; expect pass.**
- [ ] **Step 5: Deploy and replay test.** `npx supabase functions deploy ingest-gps`. Create `scripts/test-ingest-gps-batch.sh` that posts the same 3-point body twice using a token read from env `TEST_FCM_TOKEN` (never printed), with `t` values on `2031-01-06`. Expected: first `accepted:3`, second `accepted:0, dup:3` (`replay_is_noop`). Then delete those rows by `client_id`.
- [ ] **Step 6: Old path check.** Single-point body still returns `{ ok: true }`.
- [ ] **Step 7: Commit** `Phase 706: batch upload for the native collector`.

### Task 5: Office fence at check-in

**Files:**
- Create: `supabase_phase707_checkin_sites.sql`
- Create: `db/tests/checkin_fence.test.sql`

**Interfaces:**
- Produces: table `checkin_sites(id uuid pk, name text unique, lat numeric, lng numeric, radius_m int default 150, is_active bool default true, display_order int, created_at)`; `users.checkin_site_id uuid null references checkin_sites`; table `offsite_checkin_requests(id, user_id, work_date date, reason text not null, lat numeric, lng numeric, accuracy_m int, status text check in ('pending','approved','rejected') default 'pending', decided_by uuid, decided_at timestamptz, created_at, unique(user_id, work_date))`; `work_sessions.check_in_site_status text` check in (`'inside','pending','approved','rejected'`).
- `request_offsite_checkin(p_reason text, p_lat numeric, p_lng numeric, p_accuracy_m int) RETURNS uuid` (caller = `auth.uid()`, IST today).
- `decide_offsite_checkin(p_request_id uuid, p_approve boolean) RETURNS void` (admin, co_owner).
- Trigger `trg_ws_checkin_fence` BEFORE INSERT OR UPDATE OF `check_in_at` ON `work_sessions`. Errors: `P0001` with message prefix `CHECKIN_NO_FIX` or `CHECKIN_OUTSIDE_SITE` (the web app matches on the prefix in Plan 3).
- RLS: sites readable by authenticated, writable by admin/co_owner; requests: self insert/read, admin/co_owner all.
- Seed: one site `Vadodara Office`, 22.3132, 73.1641, 150 m. No user is assigned a site in this task (assignment happens in Plan 3 on the reinstall day, so no telecaller is blocked while still on the old app).

Trigger rule: fire only when `NEW.check_in_at IS NOT NULL` and (INSERT or `OLD.check_in_at IS NULL`). If the user's `checkin_site_id` is null: return NEW untouched. Otherwise: missing `check_in_gps_lat/lng` -> raise `CHECKIN_NO_FIX`; distance <= radius -> status `inside`; else if a `pending` or `approved` request exists for (user, `NEW.work_date`) -> status = that request's status; else raise `CHECKIN_OUTSIDE_SITE`. `decide_offsite_checkin` updates the request and the matching `work_sessions.check_in_site_status`.

- [ ] **Step 1: Write the failing tests** (`BEGIN ... ROLLBACK`, a telecaller picked by role, dates in 2031): `unsited_user_unaffected` (insert with null GPS succeeds, status null); after `UPDATE users SET checkin_site_id`: `inside_ok` (22.3133, 73.1642 -> `inside`); `outside_refused` (22.3300, 73.1641 -> exception text starts `CHECKIN_OUTSIDE_SITE`); `no_fix_refused` (null lat -> `CHECKIN_NO_FIX`); `pending_allows` (insert request row, then the same outside check-in succeeds with status `pending`); `approve_flows` / `reject_flows` (status becomes `approved` / `rejected`; the session row and its `check_in_at` are unchanged); `edge_149m_inside_151m_outside`; `checkout_update_not_checked` (updating `check_out_at` on an existing outside session raises nothing).
- [ ] **Step 2: Run; expect failure** (relation `checkin_sites` does not exist).
- [ ] **Step 3: Write and apply the SQL file.** Lint with `check-sql-schema.sh`.
- [ ] **Step 4: Run tests; expect pass.** Then `--read-only`: `select count(*) from users where checkin_site_id is not null` = 0.
- [ ] **Step 5: Guardian** on the SQL file (it adds a trigger on `work_sessions`, written by frozen `WorkV2`/`TelecallerV2`). Expected: PASS, with the note that the trigger is a no-op for every user today.
- [ ] **Step 6: Commit** `Phase 707: office check-in sites and off-site requests (no user assigned yet)`.

### Task 6: City visits and outstation mark

**Files:**
- Create: `supabase_phase708_city_visits.sql`
- Create: `db/tests/city_visits.test.sql`

**Interfaces:**
- Produces: `users.home_city_id uuid null references city_da_ceilings(id)`; table `daily_city_visits(user_id, visit_date date, city_name text, first_in timestamptz, last_out timestamptz, minutes int, primary key(user_id, visit_date, city_name))`; `daily_ta.is_outstation boolean null`, `daily_ta.outstation_minutes int null`.
- `compute_city_visits(p_user_id uuid, p_date date) RETURNS void`: from the day's `native_v2` points that pass the clean rule, assign each point a city with `detect_city(lat, lng)` (nearest active city whose radius contains it; else `'Outside listed cities'`), sum minutes as time between consecutive points in the same city (cap each step at 10 min), upsert the rows, then set `daily_ta.outstation_minutes` = minutes not in the home city and `is_outstation = (outstation_minutes >= 30)`. No-op (leaves NULLs) when the user has no `home_city_id` or the day has no `native_v2` points.
- Called at the end of `recompute-ta-dirty`'s per-row loop after `compute_daily_ta` (edit the cron's SQL function, not `compute_daily_ta`).
- RLS on `daily_city_visits`: self read; admin/co_owner all; manager chain read mirrors `daily_ta`.

- [ ] **Step 1: Write failing tests:** `home_day_not_outstation` (all points at the home city centre -> `is_outstation=false`, one visit row); `away_29min_false`, `away_31min_true`; `two_cities` (two visit rows, minutes within 2 of expected); `no_home_city_leaves_null`; `old_app_day_leaves_null` (only `interval` points).
- [ ] **Step 2: Run; expect failure.**
- [ ] **Step 3: Write and apply the SQL.** Do not set any `home_city_id` here.
- [ ] **Step 4: Run tests; expect pass.**
- [ ] **Step 5: Produce the home-city proposal for the owner** (read-only query, saved to `_reports/home_city_proposal.md`): for each active sales user, the city where most of the last 30 days' check-ins fall, next to the current `users.city`. This list goes to the owner for confirmation; it is applied in Plan 3.
- [ ] **Step 6: Commit** `Phase 708: daily city visits and outstation mark`.

### Task 7: Call ingest on the server

**Files:**
- Create: `db/functions/ingest_device_call.sql`
- Create: `db/tests/ingest_device_call.test.sql`
- Create: `supabase/functions/ingest-calls/index.ts`
- Read first: `src/utils/callHistoryIngest.js` (function `ingestOne` and the constants at the top), `src/utils/callResumeSync.js` header.

**Interfaces:**
- `ingest_device_call(p_user_id uuid, p_call jsonb) RETURNS text` returning one of `'inserted' | 'patched_tap' | 'duplicate' | 'skipped'`. `p_call = { number, type: outgoing|incoming|missed|rejected|voicemail|blocked, date_ms: bigint, duration_s: int, device_call_id?: text }`. SECURITY DEFINER, executable by `service_role` only.
- Edge function: `POST { token, calls: Call[] }` (max 500) -> `{ ok, inserted, patched, duplicate, skipped }`. Same token -> user lookup and inactive-user refusal as `ingest-gps`.
- `call_logs.device_call_id text null` + unique partial index `(user_id, device_call_id) WHERE device_call_id IS NOT NULL`.

Rules, carried over unchanged from `ingestOne` (read its comments for the reasons): skip `voicemail` and `blocked`; `rejected` becomes `missed`; phone normalised the same way as `cleanPhone` (last 10 digits); duplicate if a `call_logs` row exists for the same user, phone and `call_at` within 60 s; for an outgoing call with no exact match, patch the rep's nearest tel-tap row that still has null/0 duration within +/- 300 s (set `duration_seconds`, do not change `outcome`); missed and rejected calls store duration 0 (ring time is not talk time); lead match = most recent open lead for that phone assigned to the user (same lookup order as the JS); incoming and missed calls also insert the `lead_activities` row the JS inserts today, with the same `activity_type` and notes text; outgoing rows never insert an activity. The function must not write `outcome` on an existing row, lead stage, follow-ups or counters directly (existing triggers do their work).

- [ ] **Step 1: Write failing tests** (`BEGIN ... ROLLBACK`, 2031 timestamps, one rep with one seeded lead): `outgoing_new_inserts`; `outgoing_patches_tap` (seed a tap row 40 s earlier with null duration -> result `patched_tap`, one row total, `duration_seconds = 95`, `outcome` unchanged); `tap_different_number_within_5min_patched`; `exact_dup_is_duplicate`; `same_device_call_id_twice_is_duplicate`; `missed_duration_zero` (input duration 23 -> stored 0, one `lead_activities` row); `rejected_becomes_missed`; `voicemail_skipped`; `unknown_number_no_lead` (row inserted with `lead_id` null, no activity); `already_good_duration_not_overwritten` (tap row has 60 -> stays 60).
- [ ] **Step 2: Run; expect failure.**
- [ ] **Step 3: Implement the function,** apply, run tests; expect pass.
- [ ] **Step 4: Parity check against live data (read-only).** For yesterday, for the two heaviest callers: every `call_logs` row written by the JS scan would be classified `duplicate` by the new function's matching predicate (run the predicate as a SELECT, not the function). Expected: 100%. Any miss is a rule mismatch to fix before continuing.
- [ ] **Step 5: Edge function + deploy.** Test script `scripts/test-ingest-calls.sh` posts 2 calls twice with `TEST_FCM_TOKEN`; expected second response `duplicate: 2`. Clean up by `device_call_id`.
- [ ] **Step 6: Guardian** (writes `call_logs` and `lead_activities`, §28/§33). Expected: PASS.
- [ ] **Step 7: Commit** `Phase 709: server-side call ingest for the native call worker`.

### Task 8: Phone health record and housekeeping

**Files:**
- Create: `supabase_phase710_device_health.sql`
- Create: `db/tests/device_health.test.sql`

**Interfaces:**
- Table `device_health(user_id uuid, device_id text, reported_at timestamptz, app_version_code int, collector_ver int, brand text, model text, android_ver text, location_perm text check in ('always','while_using','denied'), battery_unrestricted bool, gps_on bool, call_log_perm bool, audio_read_perm bool, notif_perm bool, exact_alarm_perm bool, last_point_at timestamptz, last_upload_at timestamptz, queue_len int, last_call_upload_at timestamptz, recorder_files_found text check in ('yes','no','recorder_off','unknown'), primary key(user_id, device_id))`.
- `record_device_health(p_user_id uuid, p_health jsonb) RETURNS void` (service_role only; upsert; unknown keys ignored).
- View `device_health_status` (admin/co_owner): one row per active tracked user with `status text` (`ok | needs_fix | no_app | old_app`) and `fix_text text` built in this order: no row -> `no_app`; `collector_ver` null -> `old_app`; location not `always` -> "Set Location to Allow all the time"; battery not unrestricted -> "Set Battery to Unrestricted"; `gps_on=false` -> "Turn Location on"; `call_log_perm=false` -> "Allow Call logs"; `last_upload_at` older than 30 min while checked in -> "App is not sending data".
- Housekeeping in the same file: delete `push_subscriptions` rows whose user is inactive (VERIFY returns 0 remaining).

- [ ] **Step 1: Write failing tests:** `upsert_replaces`; `unknown_keys_ignored`; `bad_enum_rejected_cleanly` (function stores NULL for an invalid enum instead of raising); `status_order` (a row failing two checks shows the first fix text); `no_row_is_no_app`.
- [ ] **Step 2: Run; expect failure. Step 3: Implement, apply, run; expect pass.**
- [ ] **Step 4: Read-only report for the owner** saved to `_reports/inactive_followups.md`: count of open follow-ups per inactive owner (expected total about 5,771), so the owner can choose reassign or bulk-close. Do not change those rows.
- [ ] **Step 5: Commit** `Phase 710: phone health record; remove push registrations of inactive users`.

### Task 9: Close-out

- [ ] **Step 1:** Run all four `db/tests/*.test.sql` files again; all pass.
- [ ] **Step 2:** `git status` clean; `git push origin untitled-os`; confirm with `git log origin/untitled-os -1`.
- [ ] **Step 3:** Append a dated section to `CLAUDE.md` (next free number): what Phase 703-710 added, that `native_v2` is the switch, that no user has a site or home city yet, where the tests live, and that Plans 2-4 follow.
- [ ] **Step 4:** Report to the owner in plain language: what is live on the server, that no phone behaves differently yet, the two reports awaiting a decision (home cities, inactive follow-ups), and the Review Focus item 3 trade-off on reinstall day.
