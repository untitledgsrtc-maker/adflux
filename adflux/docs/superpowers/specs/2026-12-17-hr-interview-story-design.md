# HR hiring: Second round + interview in "Story so far" (short design)

Date: 17 Dec 2026. For: Riya (HR), /h/hiring candidate file.

## Why
The owner's check of Riya's pages (17 Dec) found the candidate file's "Story so far" skips the interview:
when it was booked, moved, or how it went. Whoever reads the file later must see what happened without asking.
The approved design checklist (HS3) also lists a "second round" choice in Interview result.

## Goals
1. Interview result gets a 4th choice, **Second round**: pick a new day and time, the person stays at Interview.
2. "Story so far" shows every interview event: booked, time changed, second round, did not come, selected, not selected.

## Non-goals
- No change to calls, offers, or the Hiring list order.
- No back-fill: candidates before go-live show only what the app already knows.

## Approaches
- **A. Show only the current booking** from `hr_candidates.next_at`. No database change; moved times are lost.
- **B. Keep a record of each interview event** in a new table, written at each save. Full story; needs one SQL file. **Chosen (recommended); waiting for the owner's yes.**

## Design (B)
- New table `hr_candidate_events (id, candidate_id, kind, at_time, note, created_by, created_at)`.
  kind: `booked | moved | second_round | no_show | selected | not_selected`. RLS same as `hr_candidate_calls`
  (HR, admin, co_owner). Idempotent SQL file `supabase_phase916_hr_candidate_events.sql` with a VERIFY block.
- Writes (after the candidate row saves, so a failed event write never blocks the real save):
  CallSheet "Coming for interview" -> booked; InterviewSheet Fix/Change time -> booked/moved;
  Interview result -> second_round / no_show / selected / not_selected.
- Story so far reads these rows next to calls and the offer, sorted by time:
  "Interview booked · Sat 19 Dec, 3:00 PM", "Interview moved to ...", "Second round · ...", "Did not come", "Selected".
- Second round chip: `stage` stays `interview`, `next_at` = new time, notes get "Second round".

## Check
- Unit test for the event-to-text function.
- Live check in Riya's login on app.untitledad.in (view only): open a candidate file, see the story lines.
  Saving a real result is done by Riya, not by Claude.
