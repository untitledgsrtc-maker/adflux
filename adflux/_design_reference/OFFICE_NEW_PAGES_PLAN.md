# New office Work pages: build plan (Safika only)

13 Dec 2026. Design: `office_simple.html`. Trial person: Safika (Graphic Designer, role `staff`, team_role `designer`). Same path as the sales trial (Devang, `salesTrial.js`) and the telecaller move (Rima).

## Why Safika fits

- The sample's person (Priya Shah) is a Graphic Designer: same job.
- She uses every part of the page. Last 30 days: 186 jobs given to her, 74 jobs she made, 302 timer runs on 19 days, 15 "added later" entries, 15 jobs open now.
- She is not a head, so she does not need the Team tab. Team (heads only) is a separate later step.

## How

- New pages are built next to the old ones. `/my-work`, `/work-profile` and `/team-work` are not changed, so every other office person keeps working as today.
- A new `src/utils/officeTrial.js` holds Safika's id, the same as `salesTrial.js`. Only she lands on the new pages and sees the new menu.
- Reuse what the old page already saves: start/pause/stop timer, add forgotten time (with the AM/PM check), job moves, comments, postpone, send back, new job, repeating duties. Same database writes, so hours, on-time score and pay come out the same.
- The Windows app (screenshots, idle check) keeps running unchanged.
- No SQL in batches 1-4.

## Batches (each tested on screen as Safika, then pushed)

| # | What Safika gets | Notes |
|---|---|---|
| 1 | Today: Rima-style top bar, "Working on" box with timer, "What are you doing?", job lists (urgent, today, later in one fold, 6 + "Show N more"), "Is this your job?" when a typed name matches, "Still working?" banner (Start again / ask for the minutes), "New job from ..." message | Biggest change. Timer writes as today. |
| 2 | Job card: comments, due day and time chips, "Do it later" + why, send back, give to, urgent on/off, quote tag + "Open quote" (jobs made from a won quote), "Ask someone" (new job for me / daily duty / ask someone, quarterly, stop after N times) | Uses the existing saves. |
| 3 | My hours: week bars, add forgotten time, entries waiting for approval, Day report + share (clock-out time, "at work vs on a job") | Day target stays 8h until you decide (below). |
| 4 | Me: photo, reports to, month calendar, links to Salary slips, My Offer, leave | |
| 5 | Switch all office staff (you say when) | Change the id list to "everyone with role staff". |

## Owner decisions (13 Dec 2026)

1. **Lunch 1-2 PM does not count.** Batch 1 asks her to pause at lunch ("Pause now" / "I am working"). The pay rule itself is unchanged: a timer left running through lunch still counts in live pay until the server rule is changed (separate step, needs a clear yes).
2. **Day target: full points at 8 hours**, same as live. Nothing changes.
3. **Long pause over lunch: ask in batch 1.** A gap between two timer runs that covers lunch and is 15+ minutes longer asks "What about the other hour?". "I was working" sends the minutes through the existing forgotten-time approval.
4. **Who approves:** the current flow (HR approves when she has no head). No change.

## Done means

- Safika runs a full day on the new pages: start a job, pause, switch, add forgotten time, ask someone, share the Day report.
- Her hours, on-time score and approvals match what the old page would have saved (checked in the database after each test).
- Nobody else sees any change.
- No test jobs or time entries left behind.
