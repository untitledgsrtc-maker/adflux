# HR design checklist — every screen and popup in hr_simple.html

Source: `hr_simple.html` (approved 13 Dec 2026), read screen by screen and popup by popup on 13 Dec 2026.
Each item has an ID. The build plan (`docs/superpowers/plans/2026-12-13-hr-module.md`) names the IDs each step must match.
A step is done only when every one of its IDs matches the sample side by side, at 1280 px and at 375 px.

Status tags:
- **[data]**: the live app already has the data or save. Reuse it.
- **[new]**: needs the new database fields (Phase 871).
- **[calls]**: needs automatic call capture (Recruit call recording, its own plan). Until then the item shows what the app has today (calls Riya saves by hand), and the "Calls you make from your phone show here by themselves" line is hidden.
- **[ai]**: needs reading a resume or an Excel file. The build ships the button and fills only what can be read (Excel columns). Resume reading is a later step.
- **[fix]**: the sample breaks a live rule. Build the live rule (noted on the item).

## Every screen (frame)

- F1 Side menu: logo, 6 items (Hiring, Approvals, Monday meeting, People, Roles, Me) with count badges (Hiring = your turn, Approvals = waiting, People = needs you). Bottom: Riya photo, name, rose dot, "HR · people and hiring".
- F2 Phone: same 6 items as a bottom bar. Short labels ("Monday").
- F3 Top bar: photo, page title + one line under it, bell with count. On Hiring the title is "HR CONSOLE" + "Good afternoon, Riya" (time of day).
- F4 Bell opens **Messages**: list of events with time ("Owner approved Kavya Desai's offer. Send the link.", "Owner sent back …", "… accepted the offer. Make the login."), Close. [data: from hr_offers status changes]
- F5 One rose hero per page, one yellow button per screen.
- F6 Sheets: title, X, body, footer buttons. On phone: bottom sheet. Toast after every save.

## Hiring (H)

- H1 Hero "DO THIS FIRST · WAITING N DAYS": oldest your-turn candidate, name · role, status line, today's fixed-time list ("Fixed time today: 3 PM Yash · 4 PM Pooja"), "1 of N", main button (by step) + "See <name>".
- H2 Tiles: Calls today (N, "3 picked up · 17 min") [calls], To call, Interviews, Offers out, Joined in <month>.
- H3 Tabs with counts: Open, Joining, Not selected, Open jobs.
- H4 Open tab, group "AT A SET TIME TODAY · in time order": interview or call-again rows with the time; button Interview result / Call.
- H5 Open tab, group "YOUR TURN · oldest on top": row = initial, name, role, status line, sub line (calls or offer pay + join date), one button by step: Call · Send link · Fix offer · Make login.
- H6 Open tab, group "WAITING ON SOMEONE ELSE · nothing to do now": Offer is with the owner (button Owner's screen) · Offer link sent, waiting (button Offer link).
- H7 Each row's call line: "N call · last Fri 11 Dec, 12:05 PM · 6 min" or "· not picked up". [calls: today, hand-saved calls only]
- H8 Joining tab, group "NEW PEOPLE": "Joined 8 Dec · training 3 of 10 · your jobs 7 of 13", button Joining list. Link "Training steps by role".
- H9 Not selected tab: rejected and dropped candidates with the reason.
- H10 Open jobs tab: job, city, "Need 2 · 4 in the list · 1 joined", "Posted on Work India · 9 days ago" or "Not posted yet", button Edit post / Post job, "Add a job". Note "A job closes by itself when enough people have joined. The owner sees this list." [new: hr_jobs]
- H11 Footer note "Calls you make from your phone show here by themselves …" [calls]
- H12 Top button "Add candidate".

### Hiring popups
- HS1 **Candidate file**: name; "role · phone · came from"; status; Your notes (box); Story so far (dated events); More: Resume, Edit details, Not selected; buttons Save notes, Call.
- HS2 **Call result** (after Call): what they said, next step (interview date/time, call again time, not interested). [data: hr_candidate_calls]
- HS3 **Interview result**: next step chips (offer, second round, not selected).
- HS4 **Add candidate**: Name, Phone, Role, Came from, Referred by, "Where is this person now?"; links "Add many at once", "Upload resume · it fills the form" [ai]; Cancel, Add. Duplicate warning.
- HS5 **Add many**: "Upload Excel, or many resumes together" [ai for resumes], "Or paste the list", Role when the line has none, Came from, Where are they now; preview with duplicates and errors; Cancel, Add all.
- HS6 **Not selected**: Why? (chips), What happened (optional); Cancel, Not selected.
- HS7 **Offer / Fix offer**: Role, Fixed salary each month, Joining date, Email for the offer letter (+ travel allowed switches from the live offer form, reports to every head); Cancel, Send to owner.
- HS8 **Owner's screen** (view of what the owner sees): fixed salary he can change, note for HR, Send back to HR / Approve. In the build this is a read-only preview for Riya; the real buttons stay on the owner's side. [data]
- HS9 **Offer link**: copy / WhatsApp / email the link; "Candidate's phone" preview of the offer form (Fill, Accept offer) = existing OfferForm page. [data]
- HS10 **Cancel offer**: reason, "Keep the offer" / Cancel offer.
- HS11 **Make login**: the papers the candidate filled, temporary password (editable), Message text, send by WhatsApp / email / copy, "Later". [data]
- HS12 **Joining list**: HR's 13 joining jobs with dates, training steps with who does each, late ones in rose, "See the new person's screen" (= "<name>'s phone · My training", Back). [data: onboarding tables]
- HS13 **Training steps by role**: role picker, "<role> · N steps", each step (title, who, video/PDF, test pass 70%), Add a step, Close. [data: HROnboardTemplatesV2]
- HS14 Candidate said "I do not want this job" / "Did not join". [new: hr_offers status]

## Approvals (A)

- A1 Title "Approvals", "N waiting · oldest first", top button "Add leave".
- A2 Hero "OLDEST · WAITING 2 DAYS": item text, "1 of N", Approve, Reject.
- A3 Tabs: All, Leave, Forgotten time (counts).
- A4 Note: "Finished work tasks are approved by each team head in Team Work, not here. Travel claims go to Diya in Accounts. You can see them in each person's file."
- A5 Leave row: name, "Leave", dates · days · type · "reason", pay line ("6 paid days left · no pay cut" / "Not yet 9 months, no paid days · cuts ₹1,731 from pay"), warning ("She already has 2 leave days this month."), "waiting 6 hours", Approve, Reject. [fix: pay line shows the LIVE rule until the 12-paid-days rule is switched on]
- A6 Forgotten time row: "Time added later", "2:10 to 4:00 · Reel edit for CMS", red "Starts at 2:10. Check it was not meant as PM.", Approve, Reject. [data: work_decide_time]
- A7 "DONE TODAY": what was approved/rejected today, with Undo (today only). Empty text "What you approve or reject shows here. You can undo it today."
- A8 "DECEMBER SO FAR": Leave days approved, Forgotten time approved, Rejected.
- A9 Rules note (travel ₹3 a km, hotel limits, paid leave). [fix: show live rule values]

### Approvals popups
- AS1 **Reject**: Why? (chips by type), Note (optional); Cancel, Reject.
- AS2 **Add leave for someone**: Who, Which day (Today / Yesterday / pick), How long (full / half), Type (incl. Bereavement), Reason; "Same leave for many people"; Cancel, Save leave.
- AS3 **Bill** and **Travel days** views: in the build these are view-only inside the person file (no Approve/Reject for Riya; Diya approves). [fix]

## Monday meeting (M)

- M1 Title "Monday meeting", "Monday, 14 December · thank-yous and one-on-ones".
- M2 Tabs: Thank-you (count), One-on-one ("4 of 13").
- M3 Add a thank-you: Who is thanking (chips of everyone), Thanks to (teams + people, many), For what; Add thank-you. Note "One thank-you can name many people. A team counts once."
- M4 Most thanked (month) bars.
- M5 This meeting: list "Dhara thanked Rahul · "Stayed late …"".
- M6 Not thanked in 4 weeks (names; tap fills the form). "Only you see this list."
- M7 One-on-one list: each person, "No issue" one tap, "Has an issue" opens MS1.
- MS1 **One-on-one · name**: the issue, What we will do, Is it solved?; "No issue after all", Save. [data: one_on_ones]

## People (P)

- P1 Title "People", "13 people working · one file for each person"; buttons "Team Work · view only", "Team Evening · view only".
- P2 Hero "NEEDS YOU · 1 OF 9": person · role, reason, "1 of 9", main button + Open file.
- P3 Tiles: Working, Not in yet (names), On leave today (names), Papers missing, On probation, Left this year.
- P4 Tabs: Working, Today (N not in), Left.
- P5 "NEEDS YOU" list, each with one action: joining jobs late → Joining list; training test not passed → Joining list; talk to the owner note → Open file; birthday tomorrow → Wish on WhatsApp; probation ends in N days → Decide; papers missing → Ask on WhatsApp; no profile photo → Add photo.
- P6 "EVERYONE · tap a name to open the file": "Reports to Brijesh · joined 12 Aug 2026", "Leave 5 days this year · no paid days yet · all papers in", Open file.
- P7 Today tab: who is not in, who is late (sales 9:30, office per live rule).
- P8 Left tab: who left, when, why.

### People popups
- PS1 **Person file**: name, "role · reports to". Sections in order: Details (Photo + Change, Joined + probation, Salary, Phone, Emergency contact, Sales Head row with Make / Remove for sales only), Travel money (4 rows On/Off + Turn on/off, note "Off means ₹0 for that part. Km is still recorded."), Papers (See), Leave · this year, Attendance · <month>, Monday meeting, Notes and talks ("only you and the owner see these", Add a note), Letters. Footer: Person is leaving, Change pay or role. Leaving list when leaving has started.
- PS2 **Change pay or role**: Role, Salary each month, Reports to (every head + admin), From; note "A salary or role change goes to the owner first. The letter is ready after he says yes."; Cancel, Send to owner. [new: hr_change_requests]
- PS3 **Make / Remove Sales Head** confirm (text from the sample). [data: set_sales_head]
- PS4 **Add a note**: What was said, mark "for the owner"; Cancel, Save note. [new: person_notes]
- PS5 **Probation**: Decision (Confirm / Extend / Let go); Later, Save. [new]
- PS6 **Person is leaving**: Why, last day; Cancel, Start leaving list. [new]
- PS7 **Leaving list**: the 9 leaving jobs, Experience letter, Done. [new]
- PS8 **Photo**: change photo. [new: users.photo_path]
- PS9 Riya's own file (from Me): same layout, no notes, no letters, no travel / Sales Head / pay buttons, note "Your pay, role and leave are set by the owner. Ask him if something is wrong."

## Roles (R)

- R1 Title "Roles and rules", "6 role groups · the rules the app uses for score and pay".
- R2 Hero "ALL RULES SETTLED · 0 open questions", "The owner decided the last 6 on 13 Dec 2026."
- R3 "DECIDED BY THE OWNER · 13 Dec 2026" (6 rows). [fix: each row also says "not switched on yet" until its own yes]
- R4 "FOR EVERYONE" rules (salary, new joiner, probation, paid leave, training, days off).
- R5 One card per role group (Sales executive, Sales Head, Telecaller, Operations, Office team, Agency): daily target, what counts, score, pay, incentive, travel, attendance, leave, notice, "N working now". [fix: live values]
- R6 Link to Training steps by role (HS13).

## Me (E)

- E1 Title "Me", "Riya · HR".
- E2 Hero "WORK SCORE · DECEMBER": "85 of 100", "85 or more = full variable pay". [data: her score]
- E3 "MY HIRING TODAY · counted for you": Calls to candidates, Talk time [calls], Candidates added, Interviews · offers · joined; Share evening report (WhatsApp). Note "The numbers come from the Hiring page. Nothing to type."
- E4 "MY ONE-ON-ONE WITH THE OWNER · last 7 Dec": Talk to the owner about (notes marked for the owner), Hiring this week, Open issues; Save today's talk. [new: notes flag; one_on_ones]
- E5 "MY WORK AND TIMER": Open My work (existing /my-work).
- E6 "MY LEAVE": Ask for leave ("The owner approves your leave."). [data: existing leave request]
- E7 "MY PROFILE": Open profile (PS9), Sign out (asks first).
