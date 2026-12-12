# New sales pages: build plan

12 Dec 2026. Design: `sales_minimal.html`. Trial rep: Devang. Same path as the telecaller move (Rima, Phases 8xx-832).

## How

- Build the new pages next to the old ones. The old sales pages (`/work`, `/leads/:id`, `/follow-ups`, frozen since May) are not changed, so the other 4 reps keep working as today.
- Reuse the new telecaller pages wherever the screen is the same (lead list, lead page, quotes, quote form, pay, leave, WhatsApp, calls). Each gets a "sales" mode that adds the field parts. One page per screen, so a bug is fixed once for both teams.
- New for sales only: check-in swipe, GPS banner, today's meetings with "I'm here", log a meeting / walk-in, route map, evening report.
- Only Devang sees the new pages until you say "switch all".

## Batches (each one tested on the emulator as Devang, then pushed)

| # | What Devang gets | Notes |
|---|---|---|
| 1 | Today: check in, next meeting, I'm here, follow-ups due, calls to make; the call result box (Not answered / Not interested / Interested / Busy / Maybe later) | Biggest change. Same box Rima uses. |
| 2 | Log meeting / walk-in, meeting result, book or move a meeting | Uses the existing meeting save, so score and TA count as today. |
| 3 | Leads, lead page, quotes, quote page, quote form | Mostly the telecaller pages in sales mode. Government leads keep the old Auto Hood / GSRTC wizards. |
| 4 | Dashboard, route map, notifications, My Pay, Leave, Me, evening report | |
| 5 | Switch all 5 reps (owner says when) | Same as Phase 832. |

## Pay rules: owner decisions (12 Dec 2026)

1. "I'm here" 10-minute rule: REMOVED. A meeting counts when it is saved, as today.
2. A lead's 4th+ meeting in a month does not count toward the target: YES. ALREADY LIVE since Phase 633 (19 Nov 2026): trigger trg_lead_activity_meeting_month_limit stamps 'Over monthly limit (3 meetings) ·' and the counter, recount, score and GpsTrackV2 all skip it (checked live 12 Dec, 4 rows stamped 25-30 Nov). Nothing to build; the new pages must show the same "saved, not counted" message LogMeetingModal shows.

## Done means

- Devang can run a full day on the new pages: check in, call with one-tap results, I'm here + save a meeting, send a quote, evening report.
- His meetings, calls, score, TA and km match what the old pages would have saved (checked in the database after each test).
- Other reps see no change.
- All test leads and quotes deleted after each test.
