# HR interview story + Second round Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The candidate file's "Story so far" shows every interview step, and Interview result gets a "Second round" choice.

**Architecture:** New table `hr_candidate_events`, written right after each candidate save (a failed event write is shown as a toast, never undoes the save). Hiring loads the events with the calls and passes them on each row; the story turns them into lines with one pure function.

**Tech Stack:** React 18 + Supabase (RLS), node:test for the pure function.

**Spec:** `docs/superpowers/specs/2026-12-17-hr-interview-story-design.md`

## Global Constraints

- Additive only: no change to calls, offers, Hiring order, or any non-HR page (CLAUDE.md section 45).
- SQL idempotent, ends with `-- VERIFY`, `NOTIFY pgrst, 'reload schema'`. RLS = same as `hr_candidate_calls` (admin, co_owner, hr).
- No back-fill. Dates in the story are absolute IST ("Sat 19 Dec, 3:00 PM"), never "Today/Tomorrow" (a story is read later).
- Lucide icons, tokens only, no emoji. Live check in Riya's login is view only.

## Review Focus

- Event insert fails (RLS, network): the candidate save stays, HR sees a toast "Saved, but the story line was not added." (Task 3 handles; checked by reading the code path).
- Not selected already has its own story line from `rejected_at`: no second "not selected" event is written (my call, avoids a double line).
- Change time to the same time as before: still writes a "moved" line (harmless; not worth a check).
- Event with no time (selected, no_show without new time): text has no time part (Task 2 test).
- Old candidates with no events: story shows exactly what it showed before (Task 3: `r.events || []`).

---

### Task 1: Table `hr_candidate_events` (live)

**Files:** Create `supabase_phase916_hr_candidate_events.sql`

- [ ] Columns: `id uuid pk default gen_random_uuid()`, `candidate_id uuid not null references hr_candidates(id) on delete cascade`, `kind text not null check (kind in ('booked','moved','second_round','no_show','selected'))`, `at_time timestamptz`, `note text`, `created_by uuid references users(id)`, `created_at timestamptz not null default now()`. Index on `candidate_id`.
- [ ] RLS on; policy `hr_candidate_events_hr_all` FOR ALL with the same USING/CHECK as `hr_candidate_calls_hr_all`.
- [ ] VERIFY: table exists, 1 policy, rls on. Run in a rolled-back block as Riya first (insert works; a sales user is refused), then run live.
- [ ] Commit `Phase 916: hr_candidate_events table`.

### Task 2: `eventText(e)` in `src/utils/hrRules.js`

**Interfaces:** Produces `eventText({ kind, at_time, note }) -> string`.

- [ ] Test (append to `src/utils/hrRules.test.mjs`):
```js
test('eventText_lines', () => {
  assert.equal(eventText({ kind: 'booked', at_time: '2026-12-19T09:30:00Z' }), 'Interview booked · Sat 19 Dec, 3:00 PM')
  assert.equal(eventText({ kind: 'moved', at_time: '2026-12-21T05:30:00Z' }), 'Interview moved to Mon 21 Dec, 11:00 AM')
  assert.equal(eventText({ kind: 'second_round', at_time: '2026-12-21T05:30:00Z' }), 'Second round · Mon 21 Dec, 11:00 AM')
  assert.equal(eventText({ kind: 'no_show', at_time: '2026-12-21T05:30:00Z' }), 'Did not come · new time Mon 21 Dec, 11:00 AM')
  assert.equal(eventText({ kind: 'no_show' }), 'Did not come')
  assert.equal(eventText({ kind: 'selected' }), 'Selected')
})
```
- [ ] Run `node --test src/utils/hrRules.test.mjs` -> fails; implement (IST, `weekday short, day, month short, h:mm AM/PM`); run -> passes.

### Task 3: Writes, Second round chip, story

**Files:** `src/pages/h/CandidateSheets.jsx`, `src/pages/h/HiringV2.jsx`

- [ ] `CandidateSheets.jsx`: `async function logEvent(candidateId, kind, at_time = null)` inserts into `hr_candidate_events` with `created_by`; on error `toastError(error, 'Saved, but the story line was not added.')` and does not throw.
- [ ] CallSheet: after the save of "Coming for interview" / "Telephonic interview" -> `logEvent(id, 'booked', when.iso)`.
- [ ] InterviewSheet: chips become `['Selected', 'Second round', 'Not selected', 'Did not come']`; Second round shows WhenPick, saves `stage 'interview', next_at`, notes get a "Second round" line if not already there; events: fixing+move -> `moved`, fixing (shortlisted) -> `booked`, Second round -> `second_round`, Did not come -> `no_show` with new time, Selected -> `selected`. Toast "Second round · <time>".
- [ ] Story: add `...(r.events || []).map(e => [e.created_at, eventText(e)])`.
- [ ] `HiringV2.jsx` loadAll: read `hr_candidate_events` (`candidate_id, kind, at_time, created_at`, limit 5000) -> `eventsBy`; row gets `events`.
- [ ] esbuild + brand check + tests; commit `Phase 916: Second round + interview steps in the candidate story`; push; Vercel success.
- [ ] Live check as Riya (view only): Interview result shows 4 choices; Mihir's file story unchanged (no events yet); no console errors.
