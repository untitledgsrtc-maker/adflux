# Telecaller redesign: build plan (agreed 9 Dec 2026)

Design: `telecaller_minimal.html` (this folder). Not built yet. Live app untouched until the owner says build.

## Owner decisions (9 Dec 2026)

1. **New outcome mapping** (3 buttons + 1 link):
   - Not answered -> NEW outcome `no_answer`. Lead heat unchanged. Counts toward the 5-tries rule.
   - Not interested -> Lost (`negative`, lead turns cold) - same as today.
   - Interested -> Good (`positive`, lead turns hot) - same as today.
   - "Busy, call me later" link -> Call later (`callback`) - same as today.
   - A `no_answer` call **still counts in her daily score** (same as today: any call with an outcome counts). Pay math unchanged.
2. **5-tries rule: YES** (owner changed 3 -> 5 on 10 Dec 2026). 5 `no_answer` outcomes on 5 different days -> lead rests 1 month and leaves her list. Needs one SQL file.
3. **Rima's offer multiplier: fix 0.2 -> 5** (target Rs 90,000). Data change on her `hr_offers` row; confirm with owner at the moment it is run.
4. **Testing: after all steps.** Build everything first, Rima tests once at the end.

## Owner rule (9 Dec 2026, overrides everything below)

- Build it **exactly like `telecaller_minimal.html`**: same pages, same buttons, same words, same look.
- **No existing function may change.** Every current page, the current outcome box, score, pay, follow-ups and push work exactly as now for every role.
- The owner does not need to decide build details. Claude decides, and asks only when something would change an existing function.

## Rules for the build

- Additive only (CLAUDE.md section 45): new pages at a new address, telecallers only. Old `/telecaller` page stays untouched until the switch.
- Call button reuses the frozen call chain unchanged (tel: -> 1.5s -> call log -> outcome box).
- `no_answer` is a NEW allowed value on `lead_activities.outcome` (additive, like `callback` in Phase 45.3). Must keep: auto-heat trigger skips it; score counts it; connect-rate does not count it as connected.
- **Separate outcome box for the new pages only.** `PostCallOutcomeModal` is NOT edited. The new box copies its save steps as-is (close old follow-up, spawn new one, close open task). sales-module-guardian compares the two before commit.
- No APK rebuild needed (live-update mode).

## Steps

| Step | What | Owner does |
|---|---|---|
| 1 | New Today page (new address, telecallers only) | - |
| 2 | Me pages: My Pay (offer + slips + score chart + leave), My Calls (Missed tab), Renewals, WhatsApp | - |
| 3 | Follow-ups, Leads, Quotes in the new look | - |
| 4 | 3-button outcome with the mapping above + `no_answer` value | Paste SQL |
| 5 | 5-tries rule (done 10 Dec 2026, no SQL: a 30-day rest follow-up + new Today page hides resting leads) | - |
| 6 | Rima's multiplier (done 10 Dec 2026, no change: pay profile already 5, new My Pay shows Rs 90,000; signed offer kept at 0.2 by owner choice) | - |
| 7 | Rima tests everything; numbers checked against old pages | Rima + owner test |
| 8 | Switch all telecallers; old pages kept 1 week, then removed | Say "switch" |

## Checks before the switch

- Same day, old vs new: calls, follow-ups, leads, quotes, pay all match.
- A call from the new page creates the same call record and outcome box.
- Rima's score for a test day is the same old vs new.
- Sales reps see no change.
- Pages open as fast as today on her phone.
