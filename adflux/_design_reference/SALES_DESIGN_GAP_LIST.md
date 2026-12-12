# Sales pages: design vs live, full difference list (12 Dec 2026)

Design: `_design_reference/sales_minimal.html`. Live: what trial rep Devang sees today.
Items marked **[DECIDE]** went against an earlier owner decision; all 5 are now answered (12 Dec 2026).

## Status (updated 12 Dec 2026)
- Batch 1 Top bar + Today: done, Phase 853 (commits 1d94e6fd, 74ada5dd). Still open in this part: items 3, 4 (old More menu / desktop menu), 14, 15 (evening summary place, Check out / Share preview sheets), parts of 13 and 17.
- Owner decisions: 10-min timer stays dropped; Maybe later / Nurture = 30 days for sales, telecallers stay 15 (SQL applied); WhatsApp after Not interested stays; sharing the day report no longer checks out (separate Check out button); Follow-ups extras removed.
- Batch 2 Follow-ups + Leads list + New lead form: done, Phase 854 (commits 231a3aa8, 9e90b3e5). Owner can change: name = company when Person is blank; GPS pin saved as lead location only for Walk-in / Field Meeting (<= 100 m); a number owned by another rep is still blocked (database refuses duplicates).
- Next: Batch 3 Lead page (items 39-49), then Batch 4 Quotes / payments (50-61), Batch 5 Me / Dashboard / Route / other (62-70). Log meeting sheet items 19-27 not started.

## 1. Every page: top bar and menu
1. Two top bars on every page (old app bar with hamburger + new page bar). Design: ONE bar - your photo on the left (opens Me), title, bell on the right.  **[DONE (Phase 853)]**
2. No photo button to open Me on the phone. Me only through the hamburger.  **[DONE (Phase 853)]**
3. Tapping the avatar opens the old "More" menu (Follow-ups, Quotes, Clients, Score, Log out). Not in design.
4. Desktop side menu has WhatsApp, Dashboard, Me extra. Design: 4 tabs + photo.

## 2. Today
Missing:
5. "New lead · N min ago - Call within 5 min" card (with timer bar, Skip for now, "Next: meeting" strip).  **[DONE (Phase 853)]**
6. Late call-back card: no "Skip for now", no buying-chance ring; line under name should be the note.  **[DONE (Phase 853)]**
7. Next meeting card: no ring, no place line (pin), Move should be a text link "Move this meeting" under 2 buttons (Directions, Call), not a 3rd button.  **[DONE (Phase 853)]**
8. "N more in your list >" link.  **[DONE (Phase 853)]**
9. Directions opens a sheet (place, km, minutes, map, "Open in Google Maps"). Live jumps straight to Google.  **[DONE (Phase 853)]**
10. Move meeting sheet: day chips Today/Tomorrow/Monday + time chips, Save, and "Cancel meeting" link. Live: one date-time box.  **[DONE (Phase 853)]**
11. Cancel meeting sheet ("Cancel this meeting? It stays in the lead's history").  **[DONE (Phase 853)]**
12. Loading = grey blocks under the bar; error = "Couldn't load your meetings..." + Retry; offline bar "No internet. Changes will save when you're back online."  **[DONE (Phase 853)]**
13. Start day button "Turning on location..." + toast "Day started at 9:42 AM. Location is on."  **[PARTLY: "Turning on location..." done; start toast not checked]**
14. Evening: day summary inside Today under Log meeting, yellow buttons dimmed. Live: side column / bottom of page.
15. "Check out now?" confirm sheet; "Share your day" preview sheet before WhatsApp.
Extra in live:
16. "Today's meetings" list, "Calls to make" list (30 rows), "Open the old Work page" link, route map panel, "No meetings booked for today" text.  **[DONE (Phase 853)]**
Wording:
17. Start tag "Friday · N meetings booked"; late tag "Call-back was due · 9 Dec"; error text; pending-outcome line shows time; evening banner "Your day summary is ready. Share it before you leave."; summary labels "Follow-ups done", "Km", "Check out, end day".  **[PARTLY: start tag done; other wording not checked]**
18. **[DECIDE]** Design "I'm here" starts a 10-minute timer bar (Cancel / Save meeting). You dropped the 10-min rule on 12 Dec. Keep it dropped?  **[DECIDED: keep dropped (no change)]**

## 3. Log meeting / I'm here sheet
19. Search rows: show ring + "Stage · phone"; booked rows "time · place"; under 10 digits "Keep typing the 10-digit number."; button "New client · 98795 44120".
20. Header shows the ring, not a square initials box.
21. "This lead already had 3 meetings this month" warning BEFORE choosing the result (live warns after save).
22. Interested -> "Send details on WhatsApp" option missing (order: Quote, Presentation, WhatsApp, Book).
23. After save: "Send on WhatsApp?" sheet (Company WhatsApp Best / My WhatsApp / Skip). Live: toast only.
24. Save toast "Meeting saved (2 of 5). Interested. 11:00 meeting ticked off."
25. Note sheet: Speak + Save note side by side.
26. Next meeting: place box pre-filled; no extra time box; Back instead of grab handle/X.
27. Extra in live: "Save without a next step", "Saving..." line, Refresh location line.
28. **[DECIDE]** Maybe later: design "We visit again in 30 days". Live books 15 days (your earlier rule). Which?  **[DECIDED: 30 days for sales (telecallers stay 15), live Phase 854]**

## 4. Follow-ups
29. Booked meetings are missing from the Today tab. Design row: "Meeting · place" with a Directions pin button; tapping opens I'm here / Directions / Move this meeting / Call.  **[DONE (Phase 854)]**
30. Sheet shows "note · time" under the name; no X button.  **[DONE (Phase 854)]**
31. Late rows first; ring 44 px; empty "Nothing here / No follow-ups in this list."  **[DONE (Phase 854)]**
32. Extra in live: source tag (IndiaMart), "Nurture · after hot leads" tag, "Overdue ·" prefix, "Move 10 days" for payments. **[DECIDE]** Remove these (they came from earlier phases)?  **[DECIDED: remove, done Phase 854]**

## 5. Leads list + New lead form
33. Filters: All · Meeting today · New · Working · Quote sent · Nurture · Won · Lost (live has Interested / Follow-up instead of Meeting today / Working).  **[DONE (Phase 854)]**
34. Row tags "Meeting today", "Working"; right side shows "Today".  **[DONE (Phase 854)]**
35. Chart: pill "Best day N" below chart, hint "Tap a day to see its number.", tap does NOT filter the list, no y-axis numbers, no "See the numbers" table, always "X% more/less" (the 3500% bug: needs a cap either way).  **[DONE (Phase 854)]**
36. Extra in live: day-filter bar, "Show more" button, template-pick bar.  **[DONE (Phase 854)]**
37. New lead form missing: business card Scan / Upload, "Pin captured · ±12 m", instant duplicate box while typing ("already in your pipeline as X" + Open lead), Segment chips, Heat chips, Notes, "More details" (designation, email, website, industry, value), "Field Meeting" source, Cancel + "Save & add another".  **[DONE (Phase 854)]**
38. Wording: "Source *", Person + Mobile optional, city "Type to search", toast "{Company} saved as a new lead."  **[DONE (Phase 854)]**

## 6. Lead page
39. Meeting card "Meeting today, 11:00 · place" and green "Today's meeting done"; follow-up card says "Meeting ..." for meeting bookings.
40. Note line tap -> Note sheet (pencil icon, Speak, Save note) that updates the lead note.
41. More menu order: Log a meeting now (missing), Add a note, Book a meeting, Set a follow-up, Show presentation, Send email, Scan visiting card, Upload a file, Do not call (On/Off), No WhatsApp (On/Off), Delete lead. Live: switches sit on the page; email/scan/upload/edit open the OLD lead page; follow-up + note open the OLD popup.
42. Book a meeting: day chips + time chips + Place (same as meeting sheet). Live: date + time boxes.
43. Set a follow-up: "Busy. When to call?" sheet (In 2 hours / This evening / Tomorrow / Monday).
44. WhatsApp button: bottom sheet with 3 template chips + preview + "Send on WhatsApp". Live: old centre popup.
45. Email sheet, Scan card sheet, Upload toast, Delete sheet ("Delete this lead? Quotes made for it stay." + Keep it), presentation inside the page.
46. Company WhatsApp option ("Best") is hidden for sales reps today.
47. Toasts: "Not answered saved. We call again tomorrow.", "Follow-up booked: ...", "Interested saved.", "+ Your 11:00 meeting stays booked."
48. Extra in live: Edit details sheet, Industry/Created rows, stage-change rows in history, reassign popup, goes back to Today after WhatsApp (design stays on the lead).
49. **[DECIDE]** Design: no WhatsApp after "Not interested". Live sends one (your 10 Dec rule). Which?  **[DECIDED: keep the WhatsApp after Not interested (no change)]**

## 7. Quotes list, quote page, quote form
50. Filters All / Draft / Sent / Talking / Won / Lost (live: All / Sent / Won / Lost). "To collect" in full rupees; row chip "Partial, ₹X due".
51. New quote first asks "Quote for which client?" (lead list + "New client, not in my leads").
52. EDIT and RENEW open the OLD quote wizard. Design: the new one-screen form ("Edit quote").
53. Draft: one yellow "Send on WhatsApp" (sends AND marks Sent) + "Send by email instead". Live: WhatsApp tile + separate "Mark as sent".
54. Action row PDF / Edit / Copy (Copy missing). PDF preview sheet with Download.
55. Sent: "Send again" + "Email"; link "Client is discussing the price".
56. "What happened" timeline; Lost panel with reason; Won wording "Reminders set for day 7, 15 and 30".
57. "Client and campaign" fold (Company, Phone, Email + Add, City, Duration, New/Renewal, Prepared by); city rows "List ₹X · offered ₹Y".
58. Payments: progress bar, "Fully paid" line, design payment rows, new "Add payment" sheet (UPI/NEFT/RTGS/Cheque/Cash chips, "Up to ₹X left", client proof link, "Send to admin"), delete sheet, new "Mark won" sheet. Live uses the OLD payment and won popups.
59. Live photos panel "Live photos · from the field team" with send-on-WhatsApp; "If this quote wins · estimate" panel; amber "Waiting for admin approval" box; "Price not approved" + Edit.
60. Form: defaults 3 months + lead's city, Renewal pre-picked for Won leads, "How long · slide for more" one sliding row, "3 · Send", toast "Quote UA-2026-1012 saved as draft.", keep-one-city guard.
61. Extra in live: "What is in it" panel, "Total incl. GST" row, mark-lost on won quotes, "Showing the latest 200".

## 8. Me, Dashboard, Route, other pages
62. Me order: WhatsApp, Renewals, My Work, My Pay & Leave, My Calls, Today's route. Live adds Clients + My Offer (both OLD pages), no Today's route.
63. Today's route page (map, "N km so far", timeline, "₹3 a km") does not exist for sales.
64. Dashboard: no incentive card for sales, no "km today", no "Meetings today" tile, no "Today's route on the map" button, leaderboard 2-line rows.
65. Sign out confirm sheet ("Your day stays saved").
66. My Calls: call-back button on missed rows, footer "Faded rows ... do not count."
67. WhatsApp: template "Use" asks "Send to which client?"; chat header name then phone; "Sent"/"Read"; ring in chat title.
68. Notifications: "All caught up" empty text, "Clear all" link, time on each row.
69. My Pay: Total / "If open quotes close" swapped, "Monthly target", salary slips always shown, leave rows "Approved · type · reason · days", leave form = bottom sheet with Type chips first, "Send to HR".
70. Old pages still reachable: My Work (old staff page), Renewal quote (old wizard), notification links to /my-work, /messages, /pending-approvals, govt quote rows (/proposal).
71. **[DECIDE]** Sharing the day report checks you out automatically in live; design keeps Check out separate. Which?
