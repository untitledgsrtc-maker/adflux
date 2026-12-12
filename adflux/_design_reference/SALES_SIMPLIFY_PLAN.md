# Sales app: how to make it simple

11 Dec 2026. Based on (1) what the 5 private sales reps actually did in the last 30 days (119 working days), and (2) a tap-by-tap walk of every sales flow in the live code. Nothing has been changed in the live app.

## What a sales rep's day really is

| Work | Per rep per day | What it means |
|---|---|---|
| Calls (10 s or more) | about 40 | The main job |
| Follow-ups due | about 20 | Mostly calls; 76% are made by the system, not the rep |
| Meetings | 3 to 4 | Salpesh: mostly new walk-ins. Kirti: mostly old clients. |
| Presentations | about 1.4 | Really used |
| WhatsApp messages | under 1 | Rarely used from the app |
| Quotes | about 0.5 | LED, GSRTC and Auto all used |

Never used in 30 days: morning plan (0 of 119 days), card scan (0), photo (0), voice note (0), self check-out (0; the system closed 113 days at 8 PM).

---

## Flow 1 · Start of day

**Today:** swipe to check in -> late reason popup (if late) -> "Send Good morning on WhatsApp" popup -> Today page. The morning plan form exists but never shows for sales (0 uses).

**Problem:** two popups before work starts. Two separate late-reason systems.

**Simpler:**
- Swipe to check in. If late, one line "Why late?" with 4 chips, can skip.
- Drop the Good-morning popup for sales (or make it a small card, not a block).
- Remove the unused morning plan from the sales screen.

Taps: 3-6 -> 1-2.

## Flow 2 · Call -> save what they said (40 times a day)

**Today:** Call -> phone -> back to app -> box: Good / Call later / Nurture / Lost (must pick) -> next step (Follow up tomorrow is pre-picked) -> Save -> WhatsApp popup (Send / Skip), sometimes a "reassign" popup instead.

**Problems:**
- There is no "Not answered". Most calls are not answered or a no, so the rep has to pick something wrong or Skip. 13% of calls are skipped and then come back as a "calls need an outcome" card.
- A WhatsApp popup after every single save.
- From the Leads list, Call opens no box at all.
- "Schedule a meeting" does three different things on three pages.

**Simpler (same as Rima's approved telecaller box):**
- Not answered / Not interested / Interested / Busy, call later / Maybe later.
- Not answered and Not interested save in one tap. No next-step question.
- WhatsApp only offered after Interested or Not answered, never as a popup after every call.
- Same box from every Call button, including the Leads list.
- "Book a meeting" always opens the same day/time/place picker.

Taps: 4-8 -> 2 for most calls.

## Flow 3 · Follow-ups (20 a day)

**Today:** a separate tab with 9 sections (Hot, Overdue, Today, Tomorrow, This week + 4 Nurture sections). Not shown on Today for sales. Done is blocked by "Call them first". 677 open, 293 late, 88 more than 30 days late.

**Problems:**
- The rep's work list is in a different tab from Today.
- 76% are system-made ("30-day check-in", "auto follow-up after quote"), which buries the rep's own promises.
- Done is mostly useless: saving a call result already closes the follow-up.

**Simpler:**
- Follow-ups live on Today as one list: late first, then by time.
- System check-ins folded into one row ("12 check-ins").
- Row has one button: Call. Snooze moves to the next working day. No Done button needed for call follow-ups (the call result closes it). Payment rows keep "Paid" and "+10 days".
- One-time clean-up of follow-ups more than 30 days late (owner decision: close them or move them to Nurture).

## Flow 4 · Log a meeting (3-4 a day)

**Today, three different ways, three different rules:**

| Way | Outcome words | Location check | Follow-up date |
|---|---|---|---|
| Log meeting on Today (new client form) | Good / Maybe / Lost (forced) | 100 m only if company picked from Google | none |
| Meeting button on the lead page | Positive / Neutral / Negative + note required | 100 m only if lead has a pin | optional |
| I'm here | none | none | none |

Also:
- There is no way to log a meeting with an existing client from Today. Log meeting always makes a new lead. If the number already exists, the form only offers "Open existing" (or a dead end if it belongs to another rep).
- The new-client form shows Source, Segment, Heat but ignores them in meeting mode.
- "Start presentation?" popup after every save.
- 6 required fields, 12-15 taps.

**Simpler, one meeting flow:**
1. Log meeting -> type the mobile number first.
2. Number found -> that lead. Not found -> 3 fields: Company, Person, City (mobile already typed).
3. How did it go? Interested / Meet again / Maybe later / Not interested (same words everywhere).
4. Interested -> Send quote / Present now / Book next meeting.
- I'm here stays for planned visits: it saves by itself after 10 minutes and then asks the same question.
- One location rule for all three ways.
- Presentation is a choice inside step 4, not a popup.

Taps: 12-15 -> 5-6.

## Flow 5 · Lead page

**Today:** up to 3 banners, hero, Convert to quote, 4-button grid, More with 6 items, I'm here, then 9 cards. About 13 buttons.

**Simpler:** name + buying chance + stage. Four buttons: Call, WhatsApp, Meeting, Quote. Then the history. Everything else (Note, Email, Presentation, Follow-up, DNC, Delete, Reassign, Ownership, Milestones) under More.

## Flow 6 · Quote (about 0.5 a day)

**Today:** 4 tiles -> client (prefilled from lead) -> cities with 5 fields each -> review -> send -> WhatsApp. 9 taps minimum, 20-35 usual.

**Simpler:** start from the lead (client already filled). Remember the rep's last media type and open it directly. Keep the rest; quotes are rare and need the detail.

## Flow 7 · End of day

**Today:** 4 ways (Share report, Check out, Submit evening report, voice evening report). A database rule blocks check-out until an "evening report" is submitted, and the evening report form never shows. **Result: no rep can check out; only the 8 PM system closes the day.** Confirmed live (rule `work_sessions_evening_gate` is on; 0 self check-outs in 30 days).

**Simpler:** one card after 7 PM: today's numbers + "Share to group" + "Check out". Sharing counts as the evening report. Remove the hidden evening form and the voice evening page from the sales flow.

## Flow 8 · Popups and gates during the day

GPS setup, slow tracking, call recording, "why was GPS off" (cannot skip), app lock after 3 GPS-off events, tour overlay, incentive card on every page.

**Simpler:** keep the GPS-off reason and app lock (they protect TA money). Show the one-time setup prompts once, then never. Move the incentive card to Me.

## Flow 9 · Pay, leave, claims

Spread across My Offer, My Performance, drawer, avatar menu (4 menus in total).

**Simpler:** one "Me" page: My pay and incentive, Leave, TA/DA claims, Offer letter, Log out. Bottom menu: Today, Leads, Quotes, Me.

---

## Summary: what to cut, keep, fix

**Cut from the sales screens (unused or duplicate):** morning plan form, Good-morning popup, hidden evening report form, voice evening page, LogMeetingModal (never opens), 3 outcome word sets -> 1, Follow-ups tab (moves to Today), incentive card on every page, 3 extra menus.

**Keep (used):** calls with outcome, follow-ups, I'm here, presentation, quotes, GPS-off reason + app lock, evening share.

**Bugs found while checking (live app, separate from the redesign):**
1. Check-out is blocked by the evening-report rule. Reps cannot end their own day.
2. Call from the Leads list opens no outcome box.
3. "Schedule a meeting" behaves differently on 3 pages.
4. New-client meeting form ignores the Source/Segment/Heat the rep picks.
5. Duplicate number owned by another rep = dead end in the meeting form.

**Order of work (each step ships alone, nothing breaks the next):**
1. Fix bug 1 (check-out) - small, high value.
2. New call box with Not answered (biggest daily saving: 40 calls x 2-6 taps).
3. Follow-ups on Today + fold system check-ins.
4. One meeting flow (number first).
5. Lead page trim + Me page + 4-tab menu.
