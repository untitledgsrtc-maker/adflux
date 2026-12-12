# Sales flow audit (11 Dec 2026) - before the sales redesign

Read-only. No code changed. Live data = last 30 days, active field sales (Salpesh, Kirti, Mayur, Devang, Gandhinagar).

## Home screen (/work) today
- Up to 15 blocks on one screen + 5 separate GPS warnings + up to 3 one-time prompts.
- Same numbers shown 2-3 times (hero, evening card, day-done counters). Two Check out buttons. "Log meeting" and "Log lead" open the same form.
- No list of "who to meet / call next" for sales (that panel is hidden for sales).
- Morning plan "planned meetings": 222 plan days, 0 with a planned meeting -> unused.
- Dead code: LogMeetingModal mounted on /work but never opened.

## Taps
- Meeting with a new client: ~7 taps, 3 typed fields, 1 page + 2 pop-ups (presentation? -> outcome).
- Meeting on an existing lead: search + open lead + Meeting + note + save (~6 taps). Double-tap can save twice (no latch, LogActivityModal).
- Existing phone typed on "Log meeting" is blocked; rep must go the long way.
- Call + outcome: ~4 taps + dialer, then a WhatsApp pop-up.

## Scheduled meetings (the main flow problem)
- "Scheduled" = a follow-up reminder + a "Meeting scheduled" note. Doing the meeting is a separate row. Nothing links them.
- Doing the meeting never closes the reminder (5 of 8 open meeting reminders are overdue now).
- Any call outcome on the lead closes the meeting reminder (e.g. a confirm-call the day before).
- Done on Follow-ups needs a phone call today, not a meeting.
- No place field; no time = no reminder push on the day.
- 29 meetings scheduled in 30 days; only 11 later had a done meeting logged.
- Telecaller-booked meetings stay with the telecaller; no hand-over to a field rep.
- "Next action" on another log can re-date a meeting reminder and rename it (drops out of the Meetings filter).
- "I'm here" -> "Save meeting now" saves a row that never counts: 6 of 62 in 30 days had no real meeting beside them = 6 meetings lost from counts/score.
- Morning-plan "Done" tap bumps the meeting counter directly (can double count), unused in practice.

## Counting
- Meeting counter, score, evening report and GPS page all follow the same exclusion rules (section 33). Scheduled rows never count. Kept as is.

## Owner decisions (11 Dec 2026)
1. Logging a meeting on a lead ticks off that lead's open scheduled meeting automatically.
2. A call on the lead KEEPS the scheduled meeting (today any outcome closes it).
3. A telecaller who books a meeting picks the field rep when booking; the reminder goes to that rep.
4. "I'm here -> Save meeting now" with nothing else logged COUNTS as a meeting if the rep stayed 10+ minutes. (Touches the section 33 counting contract in all three places: counter, delete-heal, GPS page; and score.)
Order: design sample first, reusing the telecaller (/tc) design; rules built with the pages.
