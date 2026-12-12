# Rima test list: new telecaller pages (step 7, 10 Dec 2026)

Do a normal working day on the new pages. Everything she does is real work
(real calls, real outcomes), saved the same way as on the old page.

Start here on the phone: **app.untitledad.in/tc/today**
(her side menu still opens the old pages until the switch, step 8)

## Message to send Rima (copy-paste)

Rima, please use the new telecaller pages today. Open this link on your phone:
app.untitledad.in/tc/today

Please check these and tell me anything that looks wrong or is hard to use:

1. Today page: the top lead shows. Tap Call now. After the call, the box
   "How did it go?" opens.
2. In that box try each one on real calls:
   - Not answered: it says "Try 1 of 5" (or 2, 3...). The lead comes back tomorrow.
   - Not interested: the lead is closed.
   - Interested -> Send a quote: the quote form opens with the client filled in.
   - Interested -> WhatsApp: WhatsApp opens.
   - Busy, call me later: pick a time. It shows in Follow-ups.
3. Skip for now: the lead moves to the end of today's list.
4. Follow-ups page: Today / Tomorrow / This week. Tap a row: Call, Snooze 1 hour
   (it moves 1 hour later) and Mark done work.
5. Leads page: search a name or a phone number, the counts look right.
   New lead still opens the old form (that changes at the switch).
6. Quotes page: your quotes show, tap one to open it.
7. Me -> My Pay: pay, target Rs 90,000, salary slips download.
8. Me -> My Calls, My Leave: each opens and shows your data.
9. Me -> Renewals: tap Call on a client. After the call the "How did it go?" box opens.
10. Me -> WhatsApp: chats show the last message and a number for new messages.
    Templates -> Use -> pick a lead: WhatsApp opens with that message ready.
11. Dashboard (from Today): tap each box, a short list opens. Callbacks due
    should be the same number as Follow-ups -> Today.
12. Is anything slower than the old page?

Send me a screenshot of anything wrong.

## What Claude already checked (read-only, 10 Dec 2026, 1 AM)

| Check | Old page | New page | Result |
|---|---|---|---|
| All 10 new pages open on her login | - | today, followups, leads, quotes, pay, me, leave, calls, renewals, whatsapp | OK |
| Calls today | 0 / 50 | 0 of 50 | Same |
| Quotes | 538 all, 14 sent, 23 won, 501 lost, Rs 2,70,124 to collect, 3% | 538, 14, 23, 501, Rs 2.70 L, 3% | Same |
| Leads | 7,076 (her leads, both owner columns) | 7,076; Working 129 = Interested 21 + Follow-up 108 | Same as database |
| Follow-ups | Old page: 2 today, 102 tomorrow | New page: 125 today (incl. 14 overdue), 3 tomorrow, 4 this week | New page matches the database. The old page uses UK date before 5:30 AM India time, so at 1 AM it still thinks today is 9 Dec. Re-check both after 5:30 AM. |
| Pay | (old My Offer shows Rs 3,600 target from the signed offer) | Rs 18,000 pay, Rs 90,000 target | Expected (step 6, owner kept the signed offer) |

## Fixed later on 10 Dec 2026 (Phase 806.14 to 806.16)

- Dashboard boxes open a short list; Callbacks due now matches Follow-ups Today (125).
- Snooze is 1 hour (as the design), late at night it moves to next workday 11 AM.
- Renewals Call goes through the app, so the outcome box opens.
- WhatsApp: real new-message count, last message on every chat, template Use works.
- Not checked live (they save data): Snooze and the Renewals Call. Her test day covers them.

## Still to check after her test day

- Her score for the test day: same rule on both pages (the score is worked out
  in the database from the saved calls, not by the page). Claude checks
  daily_performance for that day.
- A call from the new page makes the same call record as the old page.
- Rested leads (5 tries) do not show on Today.
- Sales reps see no change.
- Snooze 1 hour and Renewals Call worked on real leads.
