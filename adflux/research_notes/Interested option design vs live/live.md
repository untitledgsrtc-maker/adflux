# "Interested" in the LIVE new telecaller pages (/tc/*)

Sources are repo files (paths relative to `Untitled/adflux/`) read on 10 Dec 2026, plus read-only SELECTs on the linked Supabase DB the same day. "Source" links are file:line.

## 1. Where does "Interested" appear, screen by screen?

### Takeaway
"Interested" appears in exactly five live places: the outcome box (main button + its sub-screen + the time sub-screen), the My Leads filter chip and row tag, the Today page reason tag, and the My Calls label map (a label that the new outcome box never actually produces). Follow-ups shows it only indirectly as follow-up note text; Quotes, Pay, Me, Leave, Renewals and WhatsApp have no "Interested" at all.

### Cited Findings
**Outcome box (`TcOutcomeSheet`, opened by Today + Follow-ups via `useTcCallChain`)**
- Modal title: "How did it go?" — [TcOutcomeSheet.jsx:110](src/components/tc/TcOutcomeSheet.jsx)
- Main screen, 3rd button (green, check icon, chevron): bold "Interested", sub-line "Choose the next step". Tapping only switches to the `int` sub-screen; nothing is saved yet — [TcOutcomeSheet.jsx:122-126](src/components/tc/TcOutcomeSheet.jsx)
- Other main-screen options for context: "Not answered" (sub-line "Try N of 5. We call again tomorrow."), "Not interested" ("Lead closes"), link "Busy, call me later" — [TcOutcomeSheet.jsx:114-129](src/components/tc/TcOutcomeSheet.jsx)
- Sub-screen heading: "Interested. What next?" with a "Back" button — [TcOutcomeSheet.jsx:132-134](src/components/tc/TcOutcomeSheet.jsx)
  - "Send a quote" / "Form opens with the lead filled in" → `save('positive', {date: nextDay, time:'', note:'Interested · check the quote'}, {quote:true})` — [:135-139](src/components/tc/TcOutcomeSheet.jsx)
  - "Send details on WhatsApp" / "Rate card and photos" → `save('positive', {date: nextDay, time:'', note:'Interested · sent details on WhatsApp'}, {whatsapp:true})` — [:140-143](src/components/tc/TcOutcomeSheet.jsx)
  - "Call back at a time" / "Pick when" → opens the time screen with `timesFor='int'` — [:144-148](src/components/tc/TcOutcomeSheet.jsx)
- Time screen when reached from Interested: heading "When to call back?" (vs "Busy. When to call?" from Busy); Back returns to the Interested screen; buttons "In 2 hours", "This evening" (only before 16:30, 5:00 PM), "Tomorrow"/weekday (11:00 AM), "Monday" (11:00 AM), plus "Or pick a time" + "Save call-back". All save outcome `'positive'` (not `'callback'`) when `timesFor==='int'` — [TcOutcomeSheet.jsx:38-41, 100, 151-166](src/components/tc/TcOutcomeSheet.jsx)
- `nextDay` = `snoozeDate(istTodayISO())` (next workday helper), so Quote/WhatsApp follow-ups have date = next workday, no time — [TcOutcomeSheet.jsx:88](src/components/tc/TcOutcomeSheet.jsx)

**My Leads (`/tc/leads`)**
- Filter chips in order: All, New, Interested, Follow-up, Quote sent, Nurture, Won, Lost; each shows a server count — [TcLeadsV2.jsx:19-28, 95-100](src/pages/v2/TcLeadsV2.jsx)
- Row tag text via `LABEL(l)`: Working+hot → "Interested", Working+not hot → "Follow-up", QuoteSent → "Quote sent", else stage name — [TcLeadsV2.jsx:29-30, 107-114](src/pages/v2/TcLeadsV2.jsx)
- A heat dot (red for hot) also shows before the name — [TcLeadsV2.jsx:113](src/pages/v2/TcLeadsV2.jsx); [tc-new.css:158-159](src/styles/tc-new.css)
- Tapping a row opens the OLD lead page `/leads/:id` — [TcLeadsV2.jsx:109-110](src/pages/v2/TcLeadsV2.jsx)

**Today (`/tc/today`)**
- Queue groups in order: call-backs (`cb`), new leads (`new`), interested (`int`), try again (`old`) — [TcTodayV2.jsx:31, 208](src/pages/v2/TcTodayV2.jsx)
- A non-callback lead with `heat==='hot'` (and not a fresh New lead) gets group `int` and reason tag text "Interested" — [TcTodayV2.jsx:226](src/pages/v2/TcTodayV2.jsx)
- Tag rendered as `<span className="tag t-int">Interested</span>` on the Next-call card; initials circle uses green tint — [TcTodayV2.jsx:33-37, 303-305](src/pages/v2/TcTodayV2.jsx)
- A skipped lead loses this: its reason becomes "Skipped today · call later" and group `old` — [TcTodayV2.jsx:231](src/pages/v2/TcTodayV2.jsx)

**My Calls (`/tc/calls`)**
- Label map includes `sales_ready: 'Interested'` and `connected: 'Connected'`, `callback_requested: 'Call back'` — [TcCallsV2.jsx:16-19](src/pages/v2/TcCallsV2.jsx)
- Row sub-line = duration + `OUTCOME[call_logs.outcome]` — [TcCallsV2.jsx:83](src/pages/v2/TcCallsV2.jsx)

**Follow-ups (`/tc/followups`)**
- No "Interested" string in code; but row sub-line shows the follow-up `note`, so a follow-up created from Interested shows "Interested · check the quote" or "Interested · sent details on WhatsApp" — [TcFollowUpsV2.jsx:75, 130](src/pages/v2/TcFollowUpsV2.jsx); notes from [TcOutcomeSheet.jsx:135, 140](src/components/tc/TcOutcomeSheet.jsx). Interested → "Call back at a time" has no note, so it falls back to "After call · Interested" — [tcSaveOutcome.js:84](src/utils/tcSaveOutcome.js)
- Follow-ups uses the same call chain / outcome box — [TcFollowUpsV2.jsx:57](src/pages/v2/TcFollowUpsV2.jsx)

**Quotes / Pay / Me / Leave / Renewals / WhatsApp**
- grep for "interest", "positive", "heat" in TcQuotesV2, TcPayV2, TcMeV2, TcLeaveV2, TcRenewalsV2, TcWhatsAppV2 returned nothing. (TcPayV2:90 matched "Working" only in the loading text "Working out your pay…".)

**Old lead page (context only)**
- LeadDetailV2 never shows the word "Interested" (case-insensitive grep: no match). It shows a stage chip + heat via `HeatPicker` (label "Hot"/"Warm"/"Cold"), which writes `leads.heat` directly — [LeadDetailV2.jsx:827, 1035-1045](src/pages/v2/LeadDetailV2.jsx)

### Inferences
- The outcome box is the only place a telecaller can *set* "Interested"; every other screen only *reads* it from `leads.stage`/`leads.heat`.

### Gaps
- Did not render the pages in a browser (read-only constraint, no clicks); on-screen text is from source.

## 2. What tapping does and what it writes

### Takeaway
Every Interested path saves `lead_activities.outcome='positive'`, flips `call_logs.outcome` to `'connected'`, closes old follow-ups and inserts one new follow-up; the database trigger (not the app) sets `heat='hot'`, and stage New→Working is done twice (trigger at tel-tap, app at save). Quote then opens `/quotes/new` prefilled; WhatsApp opens the WhatsApp prompt modal.

### Cited Findings
- Core write (awaited): updates the pending call activity to `outcome='positive'`, `notes='Call · Interested'`; inserts a new call activity if no pending id. Toast "Call outcome saved." — [tcSaveOutcome.js:23-41](src/utils/tcSaveOutcome.js)
- Background: `call_logs.outcome` → `'connected'` for positive (and negative) on her outgoing rows for this lead in the last 40 min — [tcSaveOutcome.js:50-59](src/utils/tcSaveOutcome.js)
- Background: if `lead.stage==='New'` → `stage='Working'`, `qualified_at` stamped if empty — [tcSaveOutcome.js:67-70](src/utils/tcSaveOutcome.js)
- Background: all open follow-ups on the lead closed (`is_done=true`) + alarms cancelled; new follow-up inserted (`assigned_to`=her, date, optional time, note) + phone alarm scheduled; open `lead_tasks` for (lead, her) closed — [tcSaveOutcome.js:77-100](src/utils/tcSaveOutcome.js)
- The app does NOT write `heat`. Live trigger `trg_lead_auto_heat_on_update AFTER UPDATE OF outcome ON lead_activities` runs `lead_auto_heat_from_outcome()`: positive → `heat='hot'` (negative → cold), skipped if stage Won/Lost or already hot — [db/functions/lead_auto_heat_from_outcome.sql:24-49](db/functions/lead_auto_heat_from_outcome.sql); trigger existence confirmed by live `pg_trigger` SELECT (10 Dec 2026).
- At tel-tap, the chain inserts a call activity with `outcome=null` — [useTcCallChain.jsx:68-76](src/hooks/useTcCallChain.jsx); live `trg_lead_activity_aftermath AFTER INSERT` flips a New lead to Working on any call activity — [db/functions/lead_activity_aftermath.sql (lines ~66-69 of the function)](db/functions/lead_activity_aftermath.sql)
- After save: "Send a quote" → `navigate('/quotes/new', {state:{prefill:{client_name, client_company, client_phone, client_email, client_address:'', client_notes, lead_id, segment (default 'PRIVATE')}}})` and returns (no reassign nudge, no WhatsApp) — [useTcCallChain.jsx:131-139](src/hooks/useTcCallChain.jsx)
- For non-quote outcomes other than negative, a reassign nudge check runs first; if it fires, the ReassignSuggestModal shows and the WhatsApp modal does not — [useTcCallChain.jsx:141-144](src/hooks/useTcCallChain.jsx)
- "Send details on WhatsApp" → if lead not `wa_opt_out`, re-reads stage and opens `WhatsAppPromptModal` 200 ms later — [useTcCallChain.jsx:145-149](src/hooks/useTcCallChain.jsx)
- "Call back at a time" → positive outcome + follow-up at the picked date/time; past times rejected with "Pick a future time — that time has already passed." — [TcOutcomeSheet.jsx:76-79, 156-164](src/components/tc/TcOutcomeSheet.jsx)

### Inferences
- Because the tel-tap insert already moved New→Working, the app's `lead.stage==='New'` check uses the stale in-memory lead; its effect is mainly stamping `qualified_at`.
- On "Send details on WhatsApp", if the reassign nudge fires, the WhatsApp box is silently skipped although the follow-up note still says "sent details on WhatsApp".
- Callback-from-Interested writes outcome `positive` → call_logs `connected`, whereas Busy writes `callback` → `callback_requested`. Same time screen, different data.

### Gaps
- Did not verify `lead_activity_aftermath` live body matches the canonical file (only the trigger wiring was checked).

## 3. How is an "Interested" lead defined? Same on Leads and Today?

### Takeaway
No, the two definitions differ. Leads = `stage='Working' AND heat='hot'`; Today = `heat==='hot'` for any stage in the Today pool (which excludes Won/Lost/QuoteSent/Negotiating/MeetingScheduled), so a hot Nurture lead is "Interested" on Today but "Nurture" on Leads. Scope also differs (Today: telecaller_id only; Leads: telecaller_id OR assigned_to).

### Cited Findings
- Leads chip + count: `q.eq('stage','Working').eq('heat','hot')`; "Follow-up" = Working and heat null or not hot — [TcLeadsV2.jsx:7, 22-23](src/pages/v2/TcLeadsV2.jsx). Counts are server head-counts with the same filters and the search term — [TcLeadsV2.jsx:57-63](src/pages/v2/TcLeadsV2.jsx)
- Leads scope: `telecaller_id.eq.me OR assigned_to.eq.me` — [TcLeadsV2.jsx:51](src/pages/v2/TcLeadsV2.jsx)
- Today pool: `telecaller_id = me`, `stage NOT IN (Won, Lost, QuoteSent, Negotiating, MeetingScheduled)`, oldest contact first, limit 80 — [TcTodayV2.jsx:30, 89-95](src/pages/v2/TcTodayV2.jsx)
- Today rule: `stage==='New' && !last_contact_at` → New; else `heat==='hot'` → "Interested"; leads with a due call-back go to the call-back group first regardless of heat — [TcTodayV2.jsx:212-227](src/pages/v2/TcTodayV2.jsx)
- Live counts for Rima (10 Dec 2026, read-only SELECT): Leads "Interested" filter = 21; "Follow-up" filter = 108; hot leads in Today pool = 23 (21 Working + 2 Nurture); hot leads at any stage = 286 (most outside both views); total leads in her Leads scope = 7,076.
- Rima's positive outcomes in last 30 days: 1 (lead now Working + hot).

### Inferences
- The 2 hot Nurture leads are the concrete mismatch today: tagged "Interested" on Today, tagged "Nurture" on Leads.
- A new lead never called yet but hot (e.g. imported hot) shows "New lead" on Today and "New" on Leads — consistent by accident.
- Today also caps at 80 rows, so not every hot lead reaches Today.

### Gaps
- Did not check whether any of the 21 Leads-"Interested" rows are `assigned_to`-only (outside Today's telecaller_id scope).

## 4. How do My Calls rows label a positive outcome?

### Takeaway
As "Connected", not "Interested". My Calls reads `call_logs.outcome`, and the outcome box writes `'connected'` for Interested; the `sales_ready → 'Interested'` mapping exists but nothing in the new flow writes `sales_ready`.

### Cited Findings
- Map: `connected: 'Connected'`, `sales_ready: 'Interested'`, `callback_requested: 'Call back'` — [TcCallsV2.jsx:16-19](src/pages/v2/TcCallsV2.jsx)
- Save writes `'connected'` for positive — [tcSaveOutcome.js:50-51](src/utils/tcSaveOutcome.js)
- `sales_ready` appears elsewhere only as `sales_ready_at` column references in the old TelecallerV2 / incentives tiles, not as a call_logs outcome write — grep of `src/` (TelecallerV2.jsx:18, 276, 281; TcWeeklyTiles.jsx:12)
- Rima's call_logs outcomes last 30 days (live SELECT): callback_requested 2,665; connected 690; no_answer 172; no `sales_ready` rows.
- Interested → "Call back at a time" also shows "Connected" (positive → connected), while Busy shows "Call back".
- Rows show "Missed · call them back" for missed calls, else duration + label, or "Incoming"/"Called" if no outcome — [TcCallsV2.jsx:81-83](src/pages/v2/TcCallsV2.jsx)

### Inferences
- The word "Interested" effectively never appears on My Calls for the new flow; the "Call · Interested" note lives on `lead_activities`, which My Calls does not read.

### Gaps
- Did not check whether any other telecaller ever had `sales_ready` call_logs rows.

## 5. Colour / class for Interested tags

### Takeaway
Green: class `t-int` (tint-success background, `--v2-green` text) everywhere; the outcome button uses `o-in` with the same green.

### Cited Findings
- `.tcn .t-int { background: var(--tint-success); color: var(--v2-green); }`; base `.tag` = 12px bold pill radius 999 — [tc-new.css:24, 27](src/styles/tc-new.css)
- Small row tag variant `.tag.sm` — [tc-new.css:160](src/styles/tc-new.css)
- Outcome button: `.o-in .oi` (icon square) tint-success/green; `.o-in` border `--tint-success-bd` fallback `--v2-green`. WhatsApp option `o-wa` shares the green — [tc-new.css:194-195](src/styles/tc-new.css)
- Leads: `TAG.Interested='t-int'`, initials `INI.Interested='t-int'`; NOTE `Won` and `Quote sent` initials also use `t-int` (Won tag is also `t-int`), so Interested and Won look the same colour — [TcLeadsV2.jsx:31-32](src/pages/v2/TcLeadsV2.jsx)
- Today: tag class `t-${g}` → `t-int`; initials inline style green tint — [TcTodayV2.jsx:33-37, 303](src/pages/v2/TcTodayV2.jsx)
- Hot heat dot is red (`.h-hot { background: var(--v2-rose) }`) — [tc-new.css:159](src/styles/tc-new.css)

### Inferences
- An "Interested" row on Leads shows a red heat dot next to a green "Interested" tag.

### Gaps
- None material.
