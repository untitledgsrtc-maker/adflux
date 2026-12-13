
## 511.3 · Leads chart last date label no longer overlaps (26-10-2026)

LeadsCollectedChart: the always-shown last label now hides the previous stepped label when they would touch (25 Oct / 26 Oct overlapped ~5 px at 320-375 px).

## 512 · Tiny text sweep, remaining pages (26-10-2026)

454 inline fontSize 9/10/11 -> 12 across 99 jsx files (Master, Finance, Cockpit, Dashboards, Ops, Campaigns, TaPayouts, etc). PDFs untouched. Guardian PASS on frozen sales files; SalesDashboardDesktop won&paid column minWidth 100 + letter-spacing .04em for the larger label.

## 513 · Hero cards, admin batch 1 (26-10-2026)

V2Hero added to PendingApprovalsV2 (pending amount), CallLogsV2 (calls in range), ClientsV2 (won total). Skipped on purpose: pages that already carry their own hero/KPI block (Finance, Dashboard) and embedded People tabs. Rule: one hero per screen, only where the headline number is already loaded.

## 513.1 · Clients stat boxes wrap on phone (26-10-2026)

ClientsV2 stat strip: repeat(3,1fr) -> auto-fit minmax(min(150px,100%),1fr); the third box was cut off at 375 px.

## 514 · Staff can reopen their own finished work task (26-10-2026)

supabase_phase514_work_reopen_own.sql: work_move_part now lets the assignee move finished -> in_process (reopen clears finish time, cost, seconds; logged as 'reopened'). Back to 'assigned' stays head-only. WorkBoard.jsx gets a Reopen button on the person's own finished cards (phone has no drag). Owner must paste the SQL in Supabase; until then the button shows the old 'only the head' error.

## 515 · Team Work: Overdue only filter (26-10-2026)

TeamWorkV2 Tasks board gets an 'Overdue only (N)' toggle beside the person/client filters: shows open, non-postponed tasks past due date. Pure frontend, no SQL.

## 515.1 · Overdue tile in Team Work hero is tappable (26-10-2026)

HeroSegs entries accept optional [label, value, sub, onClick, active]; the Overdue tile toggles the same onlyLate filter as the button. Frontend only.

## 516 · Session wrap-up, 26-10-2026 (UI/UX audit + Work module)

State after this session (all pushed to `untitled-os`, last commit `a4b8506f` + this note):

- **Phase 514 SQL is APPLIED live** (run via `supabase db query --linked -f ...`, VERIFY returned `reopen_own_allowed = true`). The 514 note above that says "owner must paste the SQL" is now stale. Staff can reopen their OWN finished work task (finished -> in_process); back to 'assigned' stays head-only. Reopen button shows only on a finished card whose assignee is the logged-in user (Team Work as admin: own tasks only).
- **Phase 515 / 515.1**: Team Work Tasks board has an "Overdue only (N)" button and the hero Overdue tile is tappable (same `onlyLate` toggle). Verified live. View-only state, not saved.
- **Phase 509-513.1** (UI audit fixes): 12 px minimum text (CSS + 454 inline spots in 99 jsx files; PDFs deliberately untouched), Finance/Ops-head phone layout, 44 px tap targets, Leads head wrap + chart label thinning, hero cards on Pending Approvals / Call Logs / Clients, Clients stat strip auto-fit. Sales/TC "My Work" nav label + 10 work_members (Phase 510).
- **Phone-width testing method**: load static same-origin `/email/gsrtc-led.html`, replace body with 375 px iframes, unregister service workers + clear caches first (Chrome window can't go below ~606 px).
- **Corrections**: `/lead-dashboard` is NOT broken, just slow (downloads all ~11.8k leads in 1000-row chunks, 10-20 s). Fix only if the page is actually used.
- **Still open**: heroes on most other pages (only where a headline number already exists), real sales/telecaller phone check (Dhara), leaderboard captions at 360 px, tab-row swipe check, leftover hardcoded navy hex + radius scale (skipped on purpose).
- **Reviewed and skipped**: `Downloads/MAP2_20_agents` (20 n8n workflows from Kaamchor AI). Not a fit (Sheets-based, small-shop use cases, duplicates built-in features). Only idea worth keeping: Invoice Chaser as a Phase 2 feature built inside the app's payments data, with owner confirmation before any outward message.
- **Gotchas**: git push and `supabase db query` from the sandbox need `dangerouslyDisableSandbox`; the auto-mode classifier can block live DB writes until the user repeats an explicit go. Vercel deploy takes ~90 s; check the chunk hash change before judging a live result.

## 517 · My Work hours: app card now matches the shared report (26-10-2026)

MyWorkV2 `doneSecs` did not subtract `break_seconds` for finished sessions, while `runSecs`, the WhatsApp share text and the server reports (Phase 382) did. Result: in-app 'Hours today' ran longer than the shared Day Summary (Safika: 7h 50m vs 7h 33m = 17m away time). Fixed doneSecs. Frontend only; hours do not change pay.

## 518 · Day score in the Work evening report (26-10-2026)

MyWorkV2 EveningCard + WhatsApp Day Summary show 'Day score: X% (N of M finished on time)'. Counts tasks finished TODAY that have a due date; on time = finished before the due day, or on the due day at/before due_time (mirrors work_ontime_stats, so the two cannot disagree). No due date = not counted. Display only, never touches pay (pay rule stays monthly_score -> work_ontime_stats). Frontend only.

## 519 · Add-forgotten-time asks AM or PM (26-10-2026)

Root cause of wrong Clock-in (Piyush 02:10 am, 26 Oct): 'Add forgotten time' uses type=time; people typed meeting times (2:10 PM / 6:30 PM) without PM, head approved, and the 02:10 entry became the day's first clock-in. Found 8 such 'added_later' rows in 30 days (4 on 26 Oct: Rana, Piyush, Khushbu, Akshar at ~02:10; 4 on 22 Oct at ~06:15-06:30). MyWorkV2 submit now asks 'Is this AM or PM?' when start is 01:00-06:59 (Change to PM shifts start/end +12 h; Keep AM sends as typed). Existing bad rows are NOT auto-fixed (history, owner decision). Frontend only.

## 520 · Early-time guard for forgotten time (26-10-2026)

Three layers so 'PM typed as AM' cannot recur: (1) app asks AM/PM for starts before 7 AM (Phase 519); (2) `supabase_phase520_work_manual_time_early_guard.sql` makes work_add_manual_time REFUSE a start before 07:00 IST unless `p_early_ok=true` (sent only when the person taps Keep AM); old 5-arg function dropped so it cannot bypass; (3) Team Work approval card shows a red 'Starts at ... check it was not meant as PM' line. Frontend sends p_early_ok only when true, so the app works before and after the SQL. SQL STATUS: written, NOT yet applied (classifier blocked the live write; owner to approve or paste). Existing 8 bad rows untouched, awaiting owner choice.

## 521 · Code-review fixes for Phases 514-520 (26-10-2026)

SQL 520 wrapped in BEGIN/COMMIT (+ header note that p_early_ok is an accident guard, head approval stays the real control; STILL NOT APPLIED live). AM/PM box: dismissing no longer means AM (explicit 'Yes, it is AM' second step; entries that run past noon skip the question). Non-head reopen limited to 48 h after finish (WorkBoard button + MyWorkV2.onMove). Team Work Overdue tile/button count comes from the filtered board items. Day score labelled 'estimate' and uses hourCycle h23. Approval early-start warning uses new workUtils.istHourOf (h23). `.wk-hseg[role=button]:focus-visible` ring. Removed the truncated duplicate 513.1 fragment.

## 522 · Clock-in ignores early hand-added entries (26-10-2026)

MyWorkV2 `firstIn` and the shared Day Summary 'Clock in' skip `source='added_later'` entries that start before 07:00 IST (a PM typed as AM). Hours are unchanged. The 8 existing bad rows (22 and 26 Oct: Rana, Piyush, Khushbu, Akshar) are NOT edited: 6 of 8 would overlap time those people already have if shifted +12 h (double count), so a data fix is held for an owner choice (shift the 2 clean ones, decline or leave the 6).

## 800 · Monday meeting page + department hero colours (07-12-2026)

`/hr/monday` (HR + admin, nav in ADMIN_NAV + HR_NAV): Thank-yous tab (one thanks can tag several people or whole teams; most-thanked bars This month / All time; not thanked in 28 days) and One-on-ones tab (per person per date: no issue / issue + solution, open/resolved, remarks; unique per user+date). SQL `supabase_phase800_monday_meeting.sql` APPLIED live (3 tables, RLS: thank-yous readable by all logged-in, written by hr+admin; one_on_ones hr+admin only, co_owner sees an empty tab on purpose). Brand guideline section 14 now has bright department hero colours (Sales purple-pink, HR rose, etc.); the live app heroes are still teal until moved screen by screen. Commit `f8e75678`.

## 802 · Per-person TA/DA switch now controls the money (08-12-2026)

users.allow_ta / allow_da / allow_hotel / allow_other (set on the offer, carried on convert) were ignored by `compute_daily_ta`, so anyone with GPS got bike TA (Gulshan + Ankit, ops, rejected by hand monthly). Now: OFF = Rs 0 for that part (km still recorded). Canonical `db/functions/compute_daily_ta.sql` APPLIED live (tripwire `tada_switch_802`); test `db/tests/tada_switch.test.sql`. `supabase_phase802_tada_switch.sql` APPLIED: Jani + Devang switched ON (owner: their OFF was a setup mistake), Operation Execution designation default OFF, guard trigger (only admin/co_owner/hr may change the 4 switches; reps cannot self-enable), RPC `set_user_ta_da` (HR cannot change admin/co_owner rows). UI: TA/DA card on `/people/:userId` (admin + HR), clearer "TA/DA allowed" box on Send Offer. Offer letter (sales + ops) drops the TA/DA promise + chart page when TA and DA are both off; `fetch_offer_by_token` appends allow_ta/allow_da (44 names) so the candidate-signed copy matches. Old pending TA rows (Gulshan, Ankit, Jayna, Brijesh) were NOT recomputed; reject them as before.

## 803 · People page audit fixes (08-12-2026)

One "waiting for approval" rule (`src/utils/peopleWaiting.js` `countPeopleWaiting`): a leave request (range saved together = 1) + a claim + one person's pending travel days. Used by the People hero, Approvals tab badge, Waiting list, Monthly pay note and the sidebar People badge (was 15 / 8 / 3). Team tab: sales by `quotes.won_at` (filled on all 109 won quotes; was updated_at, which re-counted edited old wins); score total and People header both = sales + telecaller averaged per person; office staff show "Work score" instead of a blank dash; row menu no longer hidden under the next row. Reporting lines: every head + admin + any current manager listed (telecallers report to Devang, Jagrut to Brijesh; the old same-role filter showed them "unassigned"), and a change now asks to confirm. Leave form: Pay has no default (must pick Paid or Unpaid), role names readable. Monthly pay: no Pay button when nothing is due and nothing paid; "scroll sideways" hint on narrow screens. Incentive "Proposed" renamed "If all open quotes win" (forecast, any date). TA city count no longer shows a fixed 21. Not code: Mayur's uploaded photo is almost fully black (re-upload); ALL-CAPS names, a user named "Gandhinagar", designation mismatches are data to edit. Greeting cut-off is in the protected app shell, left alone. Frontend only, no SQL.

## 803.1 · People page deeper audit fixes (08-12-2026)

Monthly pay: toolbar styled while loading, filters wrap on phone, role filter lists only roles present, "waiting" note shown only for the current/last month. Claims tab and Pay tile skip rejected travel days (Mayur showed 1,066 vs 346 because rejected days were summed). "Check days" opens the Travel list filtered to that person (`?user=`; `?sub=travel` alias works). Rep profile "waiting for approval" now = pending claims + pending travel days. Team tab: Edit Member popup portalled to body (was off-centre inside a container-query parent), Escape closes it, sticky popup header (global `.md-h`), "Not in" count ignores the filter, admin Today cell blank. Left-company list shows readable role. Profitability rows fit a phone. Incentive what-if: same slider colour, end labels no longer collide, formula shows flat bonus and total separately. Frontend only, no SQL. Still owner data calls: "Gandhinagar" login, Mayur city -> Veraval, Oct/Nov salaries not recorded in the app.

## 803.2 · Monday meeting page audit fixes (08-12-2026)

MondayMeetingV2: one-on-one cards start with NEITHER "No issue" nor "Has an issue" picked (was "No issue" shown pre-selected but unsaved); Save asks to pick first. Both tabs default the meeting date to the latest Monday (today if Monday). Agency partners (Hamesh Modi, Poonama Bhavnani, outside commission agents) left out of the page; HR no longer gets a one-on-one card for herself; team label "HR team". Stronger selected-button look, date box matches other fields, single focus outline on "Thanks to", leave-page warning when one-on-ones are typed but not saved. Kept on purpose: rose hero (HR department colour, brand section 14), Gandhinagar login (owner: keep). Frontend only, no SQL.

## 805 · One bottom menu on the phone Home page (09-12-2026)

v2.css: at 441-860 px the Home page's own bottom bar (.v2-nav, 440 px cap) left the app-shell phone menu (.v2d-mnav) showing on both sides, so telecallers (Rima) and sales/agency saw two menus on /dashboard. The bar is now full width up to 860 px (items stay 440 px centred), so it covers the shell menu as it already did on normal phones. CSS only; no change at 440 px and below or above 860 px. Guardian PASS. Not changed: on a phone a telecaller's Home page shows the sales menu (Home/Quotes/Create Quote/Perf/Offer), not her own.

## 805.1 · Telecaller Home page shows her own phone menu (09-12-2026)

Owner call: SalesDashboard (phone Home) no longer draws its sales bottom menu when `profile.team_role === 'telecaller'` (the same test V2AppShell uses for MOBILE_NAV_TELECALLER), so a telecaller on /dashboard sees Today / Follow-ups / Leads / Quotes. Sales + agency unchanged; Renuka (sales_manager) goes to the admin dashboard, unaffected. Telecaller loses only the Create Quote button on Home (new quote still from Quotes); Perf + Offer stay in her side menu. Guardian: PASS after switching the test from role to team_role.

## 805.2 · Rima audit fixes: Last quote line + one follow-up count (09-12-2026)

TelecallerV2 "Last quote" lookup selected `quotes.ref_number` (not a column) -> 400 on every lead, line never showed; dropped it. Home "Follow-ups due" (SalesDashboard phone + SalesDashboardDesktop) now uses the Today-tile rule (TelecallerV2 Truth 2): open follow_ups due today + 7 days overdue, IST, one per lead (was raw rows, UTC date, no lower bound: Rima 31 vs Today 21). Desktop gets its own count query (its follow-up list is limit 6, action list unchanged). Guardian: P1 on the first desktop try (filtered the limit-6 list), fixed. NOT fixed, owner call: Rima's signed hr_offers row has incentive_sales_multiplier 0.2 (pay profile = 5), so My Offer shows target Rs 3,600 instead of Rs 90,000; code is right, data needs a decision.

## 807 · Lead owner sees all reps' calls + presentations; outcome reload fix (10-12-2026)

`get_lead_history_extras(lead)` (SQL `supabase_phase807_lead_history_extras.sql`, APPLIED live): read-only, answers only for the lead's current owner (telecaller_id / assigned_to) or admin/co_owner; returns every rep's calls (>=10 s) and presentations. call_logs / presentation_sessions RLS NOT widened (her counts, connect rate and score stay her own). TcLeadV2 uses it, falls back to own rows. 807.1: telecaller pages reload a second time once the outcome's background writes finish (Not interested showed the old stage until refresh). Full test run on a test lead (all 5 outcomes, quote prefill, DNC, no-WhatsApp) on the Android emulator; test lead deleted, Rima's counters self-healed (calls 214, score 100%).

## 808 · Weekly "picked up" counts real calls only (10-12-2026)

Owner OK (ends the section 68 hold): `tc_weekly_stats` (canonical `adflux/db/functions/tc_weekly_stats.sql`, APPLIED live) now counts a call only if >= 10 s, not missed, on a lead, the same rule as TC Dashboard. Before, the 0-second tel-tap audit rows were in the total: Rima 150/861 = 17% on My Pay vs 48% on Dashboard; now 100/210 = 48% on My Pay, My Performance and Dashboard. Display only (no pay function reads it); quotes + qualified counts unchanged.

## 809 · Telecaller desktop menu 12 -> 6; My Leave merged into My Pay (10-12-2026)

V2AppShell `TC_DESK_NAV` (every telecaller, every page): Today, Follow-ups, Leads, Quotes, Dashboard, Me; old TELECALLER_NAV now unused, TC_NEW_PATH removed. Clients + My Offer off the menu (pages still open by link). My Pay shows leave history (last 50) under Request leave; Me lists "My Pay & Leave", My Leave entry gone (/tc/leave route kept). Guardian: no frozen contract broken. Checked live on the emulator (phone Me page + 1280 px menu).

## 810 · Buying chance ring on every TC Leads row (10-12-2026)

TcLeadsV2: each row shows the Buying chance ring (replaces initials circle; unexplained heat dot removed) + a one-line meaning above the list. Facts come from new read-only `get_leads_chance_facts(uuid[])` (SQL `adflux/supabase_phase810_leads_chance_facts.sql`, APPLIED live; owner/admin gated, max 200 ids, ~110 ms per page of 50); the score itself stays in `utils/buyingChance.js` so list and lead page cannot disagree. Checked: 12 of 12 list scores equal the lead page on Rima's leads (APK + 1280 px). Display only, never feeds pay.

## 811 · Today page cards say what they mean (10-12-2026)

TcTodayV2: a never-called New lead's automatic first-call follow-up read "Promised 7:38 PM call-back" once older than 30 min; now "New lead, not called yet · <age>", auto-scheduled note hidden. CoachActions: title uses the real count ("Your 2 actions", was always 3); tip shows "Based on your last 28 days, as of <date>" (tip facts are 28-day, refreshed weekly, so they differ from month tiles). DaySummaryCard (shared with sales): "Collected · month" renamed "Won · month" (it is won quotes; Cash in = payments), conversion labelled "by value" (also in the WhatsApp text); GPS uptime / GPS off / KM hidden for telecallers (no location tracked; WhatsApp text already hid them). Guardian PASS. Checked live in the APK as Rima.

## 812 · Buying chance ring on the Today next-call card (10-12-2026)

TcTodayV2 next-call card: initials circle replaced by the Buying chance ring (owner: "where is ring"). Shared `src/utils/leadChances.js` (`fetchLeadChances`, `BAND_COLOR`) now used by Today + Leads list; hooks sit above the loading early-return. Rule going forward: wherever a single lead is the subject of a card (list row, next-call card), show the ring, not initials. Not added: Follow-ups rows (they lead with the due time; owner call), WhatsApp / outcome sheets.

## 813 · Buying chance ring on Follow-ups rows (10-12-2026)

TcFollowUpsV2: 36 px ring (`.bc-ring.xs`) between the due time and the name; scores fetched per open tab, 200 ids per lookup, re-fetched on every reload (Today card too, keyed on its data, not the 30 s clock) so a call just made counts. 813.1: quote follow-ups saved without `lead_id` score via `quotes.lead_id` (KUSH KADADARA case); stage is unknown for those, so a Lost quote-lead would not drop to 0 (edge, accepted). Checked live: 162 of 162 Tomorrow rows scored, no sideways scroll at 412 px. Pre-existing data gap, not fixed: some quote follow-ups have no lead_id, so their Call button dials directly instead of opening the outcome chain.

## 814 · Quote follow-ups get their lead filled in (10-12-2026)

`adflux/supabase_phase814_followup_fill_lead.sql` (APPLIED live): BEFORE INSERT `trg_followup_z_fill_lead` fills `follow_ups.lead_id` from `quotes.lead_id` when missing (every creator: auto_create_followup's "Auto follow-up after quote sent", useFollowUps.createFollowUp, future ones); one-time backfill of 122 open rows (114 auto, 8 rep-typed, 12 reps). Their Call button now opens the outcome chain and a saved outcome closes them. EXCLUDED on purpose: 'Payment collection%' rows (49 open) stay lead-less: with a lead_id, followup_block_on_lost_lead would close them at birth (lead is Won) and any call outcome on the lead would close them; they stay direct-dial until paid. Trigger named "z" so it fires after the block-on-lost/won rule, keeping that rule's behaviour unchanged. Tested in a rolled-back block.

## 816 · Devang moved from Sales Head to Sr. Sales Executive (10-12-2026)

Owner decision, done by SQL (`adflux/supabase_phase816_devang_to_sales.sql`, APPLIED live): Devang team_role sales_manager -> sales, designation Sr. Sales Executive (role was already 'sales'). His 6 reports (Mayur, Salpesh, Kirti, Rima, Aayushi, Aarti) now report to Brijesh. Score: 1-10 Dec keep the stored head score (team average); from 11 Dec his own meetings (no recompute). No incentive_override_pct on his profile, so no override lost. Side effects: there is now NO active sales_manager, so users_auto_team_head stops giving new Private sales/telecaller hires a manager, and the manager dashboard / head checklist / team-head views have no user. Why HR couldn't: the Edit Member form only changes team_role when role changes, and HR's role box is locked (Phase 581) - a head-to-member change has no button for anyone.

## 817 · Sales Head is one switch (10-12-2026)

Owner: "make all rules for sales head so a future hire needs no time". Sales Head = `users.team_role='sales_manager'`; menu, landing, score (team average, compute_daily_score), pay override (incentive_override_pct x team revenue), team views and new-hire auto-manager all key off that one value. New RPC `set_sales_head(user, on)` (`adflux/supabase_phase817_set_sales_head.sql`, APPLIED live; admin/co_owner/hr; sales role only): ON = team_role + title 'Sales Head' + every active non-Government sales/telecaller reporting to nobody or an admin moves under them; OFF = title 'Sr. Sales Executive' + their team to the first admin. Score switch applies to future days only. Button "Make / Remove Sales Head" on `/people/:id` (sales people only). Still manual for a new head: set incentive_override_pct on their incentive profile if they get a team override. Tested on/off in rolled-back blocks; telecaller caller refused.

## 818 · "Phone offline" alert counts real work (11-12-2026)

Admin + Vishal got "Heads up: Vankar phone offline" every 30 min from 3 PM on 10 Dec while Aarti made 148 calls. tick_attendance block 7c took the first non-null of (push_subscriptions.last_seen_at, last gps_ping); Aarti has NO push registration and telecallers have no GPS, so always NULL -> offline. `adflux/supabase_phase818_offline_alert_counts_work.sql` (APPLIED live, rest of the function byte-for-byte): last seen = GREATEST of push last_seen, GPS ping, own call_logs.call_at, own lead_activities.created_at (indexed, ~0.3 ms). Rule unchanged: 3 h with no sign of life while checked in = alert. Still open (device, not code): Aarti's phone is not registered for notifications at all - 162 pushes queued to her in 7 days, 0 delivered, so she gets no follow-up reminders until she opens the app on her phone and allows notifications.

## 827 · Telecaller quote list + quote page (12-12-2026)

Batch 6 part 1. TcQuotesV2 (/tc/quotes): search (client / quote number), Buying chance ring per row (won = 100, lost = 0 on this list only; open quotes use the shared score), "Paid" / "₹X due" line on won quotes; private rows open the new TcQuoteV2 (/tc/quote/:id), govt rows still /proposal/:id. TcQuoteV2 reuses QuoteDetail's saves (useQuotes / usePayments, Phase 360 price lock, WonPaymentModal, PaymentModal / PaymentHistory, shareQuoteViaWhatsApp, same PDF path, draft delete, view_only); copies of QuoteDetail handlers, keep identical until switch day. Mark lost asks one of 5 reasons, saved as a lead_activities 'note' (quotes has no reason column; leads.lost_reason still gets the 34Z.50 'NoNeed' default). TcLeadV2 history quote rows + TcTodayV2 Re-record open the new page. QuoteDetail unchanged; New quote still opens the old wizard. Not built: Copy quote, email, "What happened" timeline, the one-screen quote form (part 2). Commits e94cfac6, 18f3dcc3. Checked on the emulator as Rima, view only (no save tapped).

## 828 · Telecaller full test-run fixes (12-12-2026)

New lead on My leads opens TcLeadFormSheet (design form: company, person, mobile, city, source; LeadFormV2 save rules: phone dedup with "Open it", segment from segment_access, owner = self, ref latch) and lands on /tc/lead/:id. TcSheet bottom sheet (same props as Modal) replaces the centred Modal on TC Follow-ups / Dashboard / Lead / Quote; shared Modal untouched. Snooze 1 hour + "In 2 hours" stay inside 10:00-19:30 IST, Sunday off (was 3:50 AM). Lead header uses the Buying chance band; My leads hides the chart while searching; WhatsApp box after Not interested shows ring 0. Commit 6911a0be. Full scenario run on the emulator with 3 test leads (all deleted after).

## 829 · Deploy can no longer leave a broken file in the phone's offline copy (12-12-2026)

vercel.json SPA rewrite answered a missing /assets/*.js with index.html (200); a precache install during a deploy saved that HTML under 3 hashed icon chunks and never re-fetched them, so /tc/today crashed ("reading 'default'"). Rewrite now excludes assets/ (404); sw.js activate deletes precached .js/.css entries whose content-type is HTML (workbox then loads from network). Guardian PASS. Verified on the emulator: 3 bad entries -> 0, Today loads. Commit d9b532c2.

## 830 · One-screen telecaller quote form (12-12-2026)

`/tc/quote/new` (TcQuoteFormV2, design `qform`): Who (lead details, Edit sheet) / What (LED cities with duration chips + Other days, per-city sheet for screens/price/ad length/ads a day, bulk price sheet; or Other media lines from the media_types master) / Save (GST switch, note, totals). Saves a draft through `useQuotes.createQuote` (server quote number, lead -> QuoteSent, client sync, Phase 360 approval trigger); rows mirror WizardShell / CreateQuoteOtherMediaV2. TC New quote buttons open it for private leads; government leads and sales reps keep the old wizards. Whole-number check on screens / ad length / ads a day / quantity (integer columns). Tested on the emulator with a test lead: LED 2 cities, 3 months and 45 days priced right, lead -> Quote Sent, then quote + lead deleted; PDF from the new page checked (UA-2026-1012: lines, GST, total in words right), test data deleted. Commit f9c771be. OPEN, owner OK needed: `supabase_phase830_other_media_allowed.sql` (NOT applied) adds 'OTHER_MEDIA' to quotes_media_type_check; until then every Other media save (old wizard too) fails with 23514; owner chose to leave it (12-12-2026), form shows "Other media quotes cannot be saved yet" instead of the raw error. Below-600 checked (UA-2026-1015: needs-approval tag, "Save and ask for approval", waiting banner, WhatsApp/PDF locked; test quote + lead + approval row deleted). Stray tel-tap rows on Vipul + principal Lion school kuk (2 lead_activities + 2 call_logs) deleted on owner OK; Rima call counter matched real rows.

## 831 · Final Rima check + quote follow-up label (12-12-2026)

Read-only check of Rima (on approved leave 12 + 14 Dec, not checked in): 11 /tc pages load with no errors on the emulator; Dashboard numbers match the DB (144 callbacks due, 1 real call today, counter 4 = 1 real + 1 missed + 2 tel-tap rows with no lead from test runs). No test leads left. Her 2 quotes today (UA-2026-1014 milan dave, UA-2026-1016) are real QR-board leads. Fix (commit f5042daa, TcTodayV2 display only): app-booked quote follow-ups (quote_chase + 'Auto follow-up after quote sent') said "Promised 9:34 AM call-back"; now "Quote follow-up · 9:34 AM". Checked live. Noted, not changed: one sent quote books 3 open follow-ups (5-min check + next-day quote_chase + old auto_create_followup 3 days later); lists show one per lead so counts are right. Nurture leads get a new 30-day check-in after each "Not answered" (frozen followup_after_done respawn, by design). Emulator note: started with `-dns-server 8.8.8.8,1.1.1.1` (DNS broke after the Mac changed network).

## 832 · All telecallers on the new /tc pages (12-12-2026)

Owner switched Aayushi + Aarti (Rima already). Every `team_role='telecaller'` now: lands on /tc/today (RootRedirect), /dashboard + /telecaller redirect to /tc/today (App.jsx `TcRedirect`), desktop menu TC_DESK_NAV + phone menu MOBILE_NAV_TC_NEW (V2AppShell; old TELECALLER_NAV / MOBILE_NAV_TELECALLER deleted), notification + quote lead links open /tc/lead. All Rima-id checks removed. sales_manager unaffected (checked first). Guardian PASS. Commit 9fc2277a; checked live on the emulator. Old TelecallerV2 page and the old telecaller training tour are now unreachable for telecallers (tour pill only showed on /telecaller). Rima's offer multiplier 0.2: owner said leave it (12 Dec). Still open: pay counting rule (answered >=10 s vs every outcome call).

## 833 · Telecaller score counts answered calls only (12-12-2026)

Owner decision: pay/score counts only answered calls = call_logs rows >= 10 s, not missed, tied to a lead (same rule as the TC Today / Dashboard "calls today"), replacing "outcome set OR >= 10 s" (§65/§67). `adflux/db/functions/compute_daily_score.sql` call branch rewritten (tripwire `has_833_answered_calls`); new `adflux/db/functions/call_log_rescore.sql`: AFTER INSERT / UPDATE OF duration_seconds, direction, lead_id on call_logs re-scores the telecaller for that IST day (skips non-telecallers and sub-10 s inserts; errors swallowed so a call log save never fails). BOTH APPLIED live 12 Dec, tested first in rolled-back blocks (0 s tap row: no change; same row updated to 40 s: +2%). Today re-scored: Aayushi 100 -> 58, Aarti 100 -> 58, Rima 0 -> 2 (on leave). 1-11 Dec NOT re-scored (owner call). Impact over 1-12 Dec if re-scored: Aayushi avg 92 -> 50, Aarti 81 -> 58, Rima 83 -> 74 (old rule counted 1172 / 545 / 1875 calls vs 304 / 157 / 509 answered). TcPayV2 explainer says "answered calls (10 sec or more)".
Update 12-12-2026: owner chose "Re-score December" -> 1-11 Dec re-scored live for the 3 active telecallers. Averages over those days: Aayushi 90.9 -> 49.1 (11 days), Rima 90.9 -> 80.5 (11), Aarti 67.0 -> 57.5 (4 scored days). Nothing before 1 Dec touched.

## 834 · Final telecaller test on the live version (12-12-2026)

Owner asked for a last full run after Phases 832-833. Emulator as Rima, test lead ZZ Claude Test Final (9123400777): New lead sheet -> lead page; Call -> Not answered (call-back Mon 14 Dec, Sunday skipped) -> Busy (In 2 hours 6:43 PM, replaced the Monday one) -> Interested (outcome left open across an app restart; Today page re-opened it) -> Send a quote -> /tc/quote/new prefilled -> 1 month Vadodara, 15 screens x 2,000 = 30,000 + GST 35,400 -> UA-2026-1018 saved, lead QuoteSent + hot, follow-up push arrived, quote on My quotes, lead shown once on Follow-ups. Score stayed 2% (no answered call, new Phase 833 rule). Then all test rows deleted (lead, quote, quote_cities, 14 follow_ups, 3 activities, 1 call_log, stage log, lead score, client); Rima's counters back to calls 5 / new_leads 3, score 2. Noted: 3 call taps on one lead made 1 call_logs row (updated per outcome), as before. Not checked: real phones of Aayushi / Aarti.

## 835 (telecaller) · Design check of all 14 /tc pages (12-12-2026)

Owner asked for a design check. All 14 /tc routes measured on the emulator at phone width and inside a 1280 px frame (sideways overflow, text under 12 px, tap targets under 40 px, error text) + screenshots, plus check-jsx-brand on 21 files: all clean except 3. Fixed (commits 16ffbdbb, 6a6f452d, live-verified): quote form Edit button + follow-up Mark done / Reschedule icons now 44 px (.tcn-scoped CSS in tc-new.css; shared FollowUpList elsewhere unchanged); My Leave heading "Past leave" -> "Your leave" (list includes upcoming days); quote page showed "Follow-ups" twice (outer heading removed). Deleted 2 leftover test tel-tap rows (9000011122 / 9000011133, no lead) from Rima's My Calls. Left as designed: Today uses one column on wide screens; Leads chip row scrolls sideways. Note: another session also used "Phase 835" (143f2803, People Team tab).

## 836 · Telecallers sent from old Follow-ups / Leads / lead pages to the new ones (12-12-2026)

Read-only check after the switch: Aayushi 38 calls + Aarti 11 saved through the new outcome sheet, but Aayushi saved 1 call from the old /follow-ups at 4:59 PM (a reminder / notification link still opens the old page: push_followup_due_reminders, NotificationPanel last resort, etc. use '/follow-ups'). App.jsx `TcRedirect` now takes a `to` (supports ':id'); /follow-ups, /leads, /leads/:id send team_role telecaller to /tc/followups, /tc/leads, /tc/lead/:id. TcLeadV2's full-page actions (email, card scan, files, edit) navigate with state.full and skip the redirect. Other roles unchanged, /leads/new untouched. Guardian: no P0; its P1 (those 4 actions dead-ended) fixed before push. Commit d7e6ff5c, checked live as Rima (all 3 redirect; full-page link stays).

## 837 · Owner sign-off on the telecaller module (12-12-2026)

Owner: "im happy with tc module" (12 Dec 2026, after Phases 832-836). Remaining, not blockers: Monday 14 Dec read-only check of Aayushi + Aarti calls (new pages only) and Aarti allowing notifications (0 push devices on 12 Dec). Other media quotes stay off by owner choice.

## 853 · Sales Today matches sales_minimal.html (12-12-2026)

Owner: "i want this exactly" (sales_minimal.html) + "check each and every page". Full page-by-page gap list (~250 items, 5 owner decisions) saved in `adflux/_design_reference/SALES_DESIGN_GAP_LIST.md`; built in 5 batches. Batch 1 (commits 1d94e6fd, 74ada5dd): sales trial reps get ONE top bar on /s and /tc (V2AppShell `onTc` now also true for isSalesNew; TcBar shows photo + bell for them). SalesTodayV2 rebuilt to the design: new-lead "Call within 5 min" card, late call-back + Skip for now (this phone, today only), next-meeting card (ring, place, I'm here, Directions sheet, Call, "Move this meeting" day/time chips, "Cancel meeting" sheet = closes the follow_up + a 'note' history row), "N more in your list", offline bar, skeleton, design error text, dimmed buttons after 7 PM. Removed: Today's meetings list, Calls to make list, "Open the old Work page" link, route map panel. Guardian FLAG (2 P1) fixed before push. Tested on the emulator as Devang with a test lead (move to Monday 3 PM, cancel); test data deleted, counters calls 16 / meetings 0 / new_leads 0, score 0. Emulator tip: the WebView keeps the old version in its offline copy; unregister the service worker through the app's devtools socket (adb forward to a port other than 9333, which is the Mac's Chrome). Waiting on owner: the 5 [DECIDE] items in the gap list (10-min timer, 15 vs 30 days, WhatsApp after Not interested, share auto-checkout, Follow-ups extras). Next: batch 2 Follow-ups + Leads + new lead form.

## 854 · Sales Follow-ups, Leads list, new lead form to design + owner decisions (12-12-2026)

Owner decisions: 10-min I'm here timer stays dropped; WhatsApp after Not interested stays; sharing the day report no longer checks the sales rep out (DaySummaryCard `autoCheckOutOnShare`, default true for other callers, SalesTodayV2 passes false); Follow-ups extras removed for sales (source tag, "Nurture · after hot leads", "Overdue ·", Move 10 days); Nurture check-in = 30 days for everyone except telecallers (15, owner OK). One rule everywhere: `spawn_nurture_followup` (`adflux/supabase_phase854_nurture_30_sales.sql`, APPLIED live), /tc sheets and PostCallOutcomeModal labels all use team_role telecaller = 15, else 30. Batch 2 (sales trial only, `isSalesNew`): Follow-ups meeting rows (pin button, sheet I'm here / Directions / Move / Call; Move/Cancel/Directions now shared in `components/sales/MeetingSheets.jsx`, Today uses it too); Leads filters All / Meeting today / New / Working / Quote sent / Nurture / Won / Lost, chart pill + tap shows number (no filter), plain count when previous period < 5, whole list, rows show Today / Yesterday / date; new lead form (card Scan/Upload, GPS pin saved as lead location only for Walk-in / Field Meeting at <= 100 m with geocode_source 'rep_gps', live duplicate box, segment + heat chips, notes, more details, Field Meeting source, Save & add another; person + mobile optional, name = person else company). Guardian FLAG (label vs telecaller days, chart wording un-gated, client/SQL day mismatch) all fixed before push. Commits 231a3aa8, 9e90b3e5. Tested on the emulator as Devang with a test lead (form save, duplicate box, pin, meeting row + sheet, Move to Monday, Meeting today filter); test lead + 2 follow-ups deleted, counters calls 16 / meetings 0 / new_leads 0, score 0. Next: batch 3, Lead page.

## 855 · Sales Lead page to design, batch 3 (12-12-2026)

TcLeadV2 (/tc/lead/:id), sales trial only (`isSalesNew`); telecallers unchanged (checked live as Rima: same More menu, switches on page, Industry/Created rows). Sales get: "Meeting today, 11:00 · place" / green "Today's meeting done" (read-only check of today's meeting rows minus the section 33 prefixes) / "Meeting <due>" card for meeting bookings; note line opens a Note sheet (VoiceInput, updates leads.notes + a 'note' history row); More menu in design order (Log a meeting now = MeetingSheet, Add a note, Book a meeting, Set a follow-up, presentation, email, scan, upload, Do not call / No WhatsApp On/Off, Delete sheet); Book a meeting = day/time chips + Place (same 2 writes as before); Set a follow-up = "Busy. When to call?" chips (TcOutcomeSheet `timeOptions` now exported) saving the same 'note' + next_action_date/time row as the old LogActivityModal follow-up (trigger books it; no phone alarm, as before); Send email sheet (copy of LeadDetailV2 brochure email); WhatsAppSendModal new `sheet` prop (bottom sheet, template chips; default off, old callers unchanged); history hides stage-change rows; details show Source, hide Industry/Created. Not done: scan card + upload still open the full lead page; Company WhatsApp ("Best") needs the parked campaign number (section 46); call-outcome toast wording is shared with telecallers, left as is. Guardian PASS (3 minor flags; colour fallback fixed). Commit 7658247d, deployed. NOT tested as Devang: the emulator was signed in as Rima; a sales test needs Devang signed in.

## 856 · Sales quotes list + quote page to design, batch 4 (12-12-2026)

TcQuotesV2 / TcQuoteV2 / TcQuoteFormV2, sales trial only (`isSalesNew`); telecallers unchanged. List: All/Draft/Sent/Talking/Won/Lost, To collect in full rupees, "Partial, ₹X due" on won quotes with some payment, New quote opens "Quote for which client?" (own open leads + New client). Quote page: draft "Send on WhatsApp" = existing shareQuoteViaWhatsApp then status sent; "Send by email instead" / Email = existing SendEmailModal (Resend, PDF link) and marks a draft sent on send; Sent/Talking: Mark lost/won, "Client is discussing the price", Send again + Email; Copy opens /tc/quote/new with state.copyFrom (form copies that quote's lines once); Lost panel shows the reason from the saveLost note; payment bar; "Client and campaign" fold (list vs offered price per city); no "Total incl. GST" row and no mark-lost on won for sales. Not done: Edit/Renew still open the OLD wizard (new form has no edit mode), new Add payment / Mark won sheets (old popups kept), PDF preview sheet, "What happened" timeline, form defaults (3 months, lead city, renewal for won leads, "3 · Send"). Guardian FLAG (lost-reason race, send latch, double sheet title, copy-once) all fixed before push. Commit 690e6d55, deployed. Not tested on screen: no Devang sign-in available (owner away from the Mac; Chrome not to be used per owner).

## 857 · Sales Me, Today's route, sign-out, My Calls, batch 5 (12-12-2026)

Sales trial only (`isSalesNew`); telecallers + other reps unchanged. Me gets "Today's route" (after My Calls; Clients + My Offer kept below, still old pages). New read-only `/s/route` (SalesRouteV2, behind SalesNewOnly): "N km so far" from daily_ta, Day started from work_sessions, done meetings from lead_activities minus the section 33 prefixes, "₹3 a km" note; list only, no map. Sign out asks "Sign out? Your day stays saved." (TcSheet). My Calls: call-back button on missed rows (known lead opens the lead page so the call runs the normal chain; unknown number = plain dial, not logged) + "Faded rows" footer. Not done: Dashboard (incentive card, km, Meetings today tile, route button), WhatsApp template "Send to which client?", Notifications "All caught up" / "Clear all", My Pay changes, old-page links (item 70). Guardian PASS. Commit 4a42fdc1. Not tested on screen as Devang.

## 858 · Sales Dashboard km + route, Notifications, My Pay, batch 5b (12-12-2026)

Sales trial only (`isSalesNew`). TcDashboardV2: "X km today" in the Meetings today card (daily_ta read, sales only), Today's route button (/s/route), leaderboard rows on 2 lines. NotificationPanel (shared, gated): empty text "All caught up / New meetings, follow-ups, payments and tasks show here.", button "Clear all" (same dismiss-all action). TcPayV2: "If open quotes close" above Total, "Monthly target". Not done: WhatsApp template "Send to which client?", leave form as bottom sheet with Type chips + "Send to HR", leave row wording, old-page links (item 70), dashboard Meetings today tile + incentive card tabs. Guardian PASS. Not tested on screen as Devang.

## 859 · Sales WhatsApp client picker, Meetings today tile, leave wording, batch 5c (12-12-2026)

Sales trial only (`isSalesNew`). TcWhatsAppV2: template "Use" opens "Send to which client?" sheet (own open leads with a phone, max 200, newest first) and opens /tc/lead/:id with state.tpl (same handoff as before). TcDashboardV2: "Meetings today" tile, tap opens /s/route. TcPayV2 leave rows: "Approved" tag, "Paid/Unpaid · type · 1 day" (one leaves row = one date). Not done (left on purpose): leave form as bottom sheet (shared RequestLeaveModal), incentive card Forecast/Pending/Earned tabs (shared ProposedIncentiveCard), chat header name/phone + Sent/Read, old-page links (My Work, Renew have no new page). Guardian PASS. Not tested on screen as Devang; full Devang test of batches 3-5 planned 13 Dec.

859.1 (12-12-2026): sales Dashboard now shows the same Forecast / Pending / Earned card (ProposedIncentiveCard variant "tcdash") as the telecaller dashboard; before, Devang saw no incentive card there (frame hides it on /tc since Phase 852). How Rima was done, for the rest: leave = same old RequestLeaveModal, Renew + My Work = old pages, chat = shared TcChat (name with phone above, raw status words). Commit d248282c.

## 860 · Telecaller pages match the design: tap sizes, red button, toast time (13-12-2026)

After the brand guideline was matched to telecaller_minimal.html (commits e97bf62e, 4a89624e: 27 fixes across chapters 7-23). tc-new.css (.tcn only): sheet Back, day/time chips, duplicate-lead button 36-40 -> 44 px; .cta.danger (Delete lead, Mark lost, Cancel meeting) red outline on light red (design), was solid red. Toast.jsx (shared, every role): default time success/info 5 -> 3 s, warning 6 s (push-setup and 3-meetings notes need reading time), error 8 s unchanged. Menu highlight kept yellow (guideline + app), design file shows white. Not changed: .mic 32 px in note boxes. Guardian FLAG (warnings at 3 s) fixed before push. Commit a50a8966. Not checked on a phone screen.

## 870 · Page loads fetch the newest version first (13-12-2026)

Chrome showed a blank app: the service worker served an old saved index.html whose entry file (index-LzeT41oR.js) Vercel no longer had (404), until the new SW finished installing ~335 files. Every deploy opened that window (about 40 deploys on 13 Dec), on web and in the APK (live-update loads the same site). public/sw.js navigation handler is now network first (5 s cap), saved index.html only when offline, slow or server error; redirects pass through; denylist, push, install/activate unchanged. Guardian PASS. Tested on a local build (stale copy planted -> fresh page online; server stopped -> saved copy). Commit 56652d23, live in ~60 s. Devices still on the old SW get the fix once the new SW installs (one more reload).

## 880 · HR new pages foundation (13-12-2026)

Design `adflux/_design_reference/hr_simple.html` (approved 13 Dec), checklist `HR_DESIGN_CHECKLIST.md` (82 items), plan `adflux/docs/superpowers/plans/2026-12-13-hr-module.md` (Phases 880-888). Six stub pages `/h/hiring /h/approvals /h/monday /h/people /h/roles /h/me` in HrFrame; admin/co_owner only by link until Riya's check (`src/utils/hrTrial.js`, HR_NEW_IDS empty; add Riya 0401b11f... on her check day). Shell: HR_NEW_NAV + own top bar only on /h/ (guardian PASS). `hr-new.css` = sample CSS scoped `.hrn`, loads only on /h/. SQL `supabase_phase880_hr_people_fields.sql` APPLIED live 13 Dec (VERIFY ok, 25 joined dates from offers; test `db/tests/hr_people_fields.test.sql` passed): `hr_people` (joined/left/probation, HR-only; kept off `users` because staff can self-edit unpinned users columns and HR has no users write), `person_notes`, `hr_change_requests` (only admin/co_owner decide; locked once decided, no HR edit/delete), `hr_jobs`, `hr_candidates.referred_by`, `onboarding_templates.kind`, `hr_offers.status` + declined/no_show. Commit 0df8f55a.
