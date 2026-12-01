# Won quote -> automatic work tasks: live database audit (1 Dec 2026)

Method: read-only SELECTs against the linked Supabase project `untitled-os` (ref kompjctmisnitjpbjalh, labelled "production" by the CLI) via `npx supabase db query --linked`. The command had to run outside the command sandbox (the sandbox blocked registry.npmjs.org; outside it, `$TMPDIR` differs, so the SQL files live in the session scratchpad). No writes of any kind. All times IST. "Today" = 1 Dec 2026.
Source tags below, e.g. [DB c1], refer to the query files in `/private/tmp/claude-501/-Users-apple-Library-Mobile-Documents-com-apple-CloudDocs-Documents-untitled-os2/5f27c8ab-bda4-4b8f-8539-7eccdbc6154e/scratchpad/wq/<name>.sql` (scratchpad, may be cleared). The phase SQL files and CLAUDE.md were NOT read; the rules were taken from the live function bodies instead.

Ranked problem list (business impact first) - detail in the sections below:
1. DOUBLE INVOICE RISK: deleted UA/AUTO/2026-27/0282 left an open "Prepare invoice" (Diya, due 27 Dec) + open "Submit hard copy" (Diya, due 28 Dec) + in-process "Report making" (Dixita); its replacement UA/AUTO/2026-27/0289 has its own open invoice (Diya, due 2 Jan 2027), hard copy (Diya, 3 Jan), report (Dixita). Same campaign, two sets.
2. MISSING INVOICE TASK: UA/GSRTC/2026-27/0185 has no invoice task; its hard-copy task was marked finished in 2 seconds on 21 Nov.
3. PRIVATE INVOICE NOT RAISED: UA-2026-0729 (won 27 Oct) tax-invoice task still open; Diya moved its due date from 28 Oct to 1 Dec.
4. LATE INVOICES: 9 of 17 private tax invoices late (up to 27 days); both finished govt invoices late on original due date (14 and 20 days).
5. MISSED VENDOR FOLLOW-UP: 0287 and 0289 (and deleted 0282) got vendor follow-up templates that produced ZERO tasks; 0277 got no templates at all.
6. END REPORT CLOSED EARLY on campaigns still running: UA-2026-0619 (92 days early), UA-2026-0836 (30), UA-2026-0911 (15); govt 0185 (18).
7. END REPORT STUCK: UA-2026-0582 handed to sales rep Jani, open 26 days past due.
8. MISSED CLIENT REPORTS: 0309 no start-date report task; 0185 last weekly play report never generated (Diwali break).
9. DELETED TEST QUOTE STILL MAKING WORK: UA-2026-0903 weekly log-report template keeps firing until 24 Dec.
10. Housekeeping: no quote template is ever switched off (46 active past end date); "Design approved with Safika" lands on Dixita first.

## 1. What the rules actually do (from the live function bodies)

### Takeaway
There are three rules, not two: private campaign (Safika), private tax invoice (Diya), government campaign (Dixita). All three assignees are active. Several "missing" tasks are by design: the rules never create a task whose due date is already past, and vendor follow-up only exists if the campaign start date is today or later.

### Cited Findings
- Private LED rule `work_make_campaign_tasks` (PRIVATE + LED_OTHER only): `approve_video` (only at the moment of Won, due same day), `end_report` "End-date report and remove campaign" (due campaign end), and a weekly Monday template "Share log report" from max(start, today) to campaign end. Assignee key `campaign_tasks_assignee`. [DB q3]
- Private invoice rule `work_make_private_invoice_task` (any PRIVATE quote on Won): `tax_invoice` "Raise tax invoice", due won-day + 1, assignee key `private_invoice_assignee`. [DB b1]
- Govt rule `work_make_govt_tasks` (GOVERNMENT + AUTO_HOOD / GSRTC_LED): at Won: `design` (due +1 day); AUTO only: `qty` (+2), `vendor` (+3), `report` (no due date). AUTO: 3 daily templates `vendor_1/2/3` (11:00, 15:00, 18:00) from max(today, won date) to campaign START date, only if start date >= today. GSRTC: `start_report` (due start date), weekly Monday `play_report` template to end date, `end_report` (due end date). Both: `invoice` (end + 1), `hardcopy` (end + 2). [DB q3]
- Helper `work__govt_task`: if the due date is already past it creates nothing ("never create an overdue task out of thin air"). So a GSRTC quote won after its start date gets no start report task. [DB b1]
- Triggers on `quotes`: `trg_quote_campaign_tasks_won`, `trg_quote_govt_tasks_won`, `trg_quote_private_invoice` fire on status -> won; `..._dates` triggers re-run on campaign date changes. All enabled. Every function swallows all errors (`EXCEPTION WHEN OTHERS THEN NULL`), so a failure leaves no trace. [DB a1, q3, b1]
- Uniqueness: one task per (source_quote_id, source_kind); one template per (govt_quote_id, govt_kind); one log template per source_quote_id; one task per (template_id, due_date). [DB b3]
- Foreign keys from tasks/templates to quotes are ON DELETE SET NULL: deleting a quote orphans its tasks and templates, it does not remove them. [DB b3]
- Recurring job `work-recurring` runs once a day at cron `30 1 * * *` UTC = 07:00 IST, skips Sundays and holidays (`is_off_day`), fires templates where is_active and start_date <= today <= end_date. It never sets is_active = false. [DB d1]
- Rule assignees: `campaign_tasks_assignee` = SAFIKA ZULFIKARALI BANSIWALA (staff / designer, active); `govt_tasks_assignee` = DIXITA UMEDBHAI GOHEL (office_admin, active); `private_invoice_assignee` = Diya (accounts, active). [DB a3]
- First rows: private end_report 14 Oct 18:06, approve_video 15 Oct 16:30, govt tasks 19 Oct 17:51-18:12, tax_invoice 21 Oct 09:37. [DB a4]

### Inferences
- Because the recurring job runs only at 07:00, any template whose window is a single day equal to the day the quote was won can never fire (see section 5).

### Gaps
- Phase 422/423 SQL files and CLAUDE.md sections 355/422/423 were not read; go-live dates are inferred from first task rows.

## 2. Every won quote since 1 Oct 2026: task kinds, missing kinds, holders

### Takeaway
41 quotes were won since 1 Oct (6 AUTO_HOOD, 4 GSRTC_LED, 31 private LED) and none is without tasks; no quote has left `won`. The real gaps are one missing govt invoice task (0185), vendor follow-up templates that never fired (0287, 0289) or never existed (0277), and one missing start report (0309).

### Cited Findings
- Counts won since 1 Oct: GOVERNMENT/AUTO_HOOD 6, GOVERNMENT/GSRTC_LED 4, PRIVATE/LED_OTHER 31; quotes with zero linked tasks: 0 in each group. Quotes with won_at set but status not won: 0. Open tasks on a quote that is no longer won: 0. [DB e5]

Government (format kind: status, holder, task due, finished date) [DB c1]:

| Quote | Type | Won (IST) | Start / End | Tasks present | Templates | Missing / wrong |
|---|---|---|---|---|---|---|
| UA/AUTO/2026-27/0152 (won 25 Sep, backfilled 19 Oct) | AUTO | 25 Sep 17:11 | 1 Oct / 1 Nov | design, qty, vendor finished 22 Oct (Dixita); report finished 27 Oct (Dixita); invoice finished 16 Nov (Diya, due 2 Nov); hardcopy finished 4 Nov (Diya, due 3 Nov) | vendor x3, 19 Oct -> 1 Nov, 11 tasks each | Hard copy marked done 12 days BEFORE the invoice was marked done |
| UA/AUTO/2026-27/0171 | AUTO | 6 Oct 15:36 | 3 Oct / 3 Nov | design, qty finished 22 Oct; vendor finished 31 Oct (due 19 Oct); report finished 23 Oct (RANA); invoice finished 24 Nov (Diya, due 4 Nov); hardcopy finished 21 Nov (Diya, due 5 Nov) | vendor x3, 19 Oct -> 3 Nov, 13 tasks each | Hard copy done 3 days before invoice done; invoice 20 days late |
| UA/GSRTC/2026-27/0185 | GSRTC | 8 Oct 19:53 | 12 Oct / 12 Nov | design finished 22 Oct (Dixita); end_report finished 25 Oct (Renuka, due 12 Nov); hardcopy finished 21 Nov (Diya, due 14 Nov) | play_report 19 Oct -> 12 Nov, 2 tasks | NO invoice task. No start_report (start already past on 19 Oct, by design). Last play report never generated |
| UA/AUTO/2026-27/0262 | AUTO | 26 Oct 18:13 | 30 Oct / 30 Nov | design, qty, vendor finished 27 Oct; report finished 30 Oct (Dixita); invoice OPEN (Diya, due 1 Dec = today); hardcopy OPEN (Diya, due 2 Dec) | vendor x3, 26 -> 30 Oct, 4 tasks each | none; invoice due today |
| UA/GSRTC/2026-27/0307 | GSRTC | 20 Nov 16:23 | 20 Nov / 20 Dec | design finished 21 Nov (Safika); start_report finished 21 Nov (Safika, due 20 Nov); end_report open (Safika, 20 Dec); invoice open (Diya, 21 Dec); hardcopy open (Diya, 22 Dec) | play_report 20 Nov -> 20 Dec, 2 tasks | complete |
| UA/GSRTC/2026-27/0309 | GSRTC | 20 Nov 17:04 | 15 Nov / 15 Dec | design finished 21 Nov (Dixita); end_report open (Safika, 15 Dec); invoice open (Diya, 16 Dec); hardcopy open (Diya, 17 Dec) | play_report 20 Nov -> 15 Dec, 2 tasks | NO start_report (won 5 days after campaign start; rule skips past dates) |
| UA/AUTO/2026-27/0277 | AUTO | 20 Nov 17:16 | 10 Nov / 10 Dec | design, qty, vendor finished 21 Nov; report finished 24 Nov (Dixita); invoice open (Diya, 11 Dec); hardcopy open (Diya, 12 Dec) | NONE | NO vendor follow-up templates (won 10 days after campaign start; by design) |
| UA/AUTO/2026-27/0280 | AUTO | 24 Nov 16:26 | 30 Nov / 30 Dec | design finished 24 Nov (Safika); qty, vendor finished 24 Nov (Dixita); report finished 27 Nov; invoice open (Diya, 31 Dec); hardcopy open (Diya, 1 Jan 2027) | vendor x3, 24 -> 30 Nov, 5 tasks each | complete |
| UA/GSRTC/2026-27/0313 | GSRTC | 26 Nov 16:28 | 1 Dec / 1 Jan 2027 | design finished 1 Dec (Safika, due 27 Nov); start_report finished 1 Dec (Safika); end_report open (Safika, 1 Jan); invoice open (Diya, 2 Jan); hardcopy open (Diya, 3 Jan) | play_report 1 Dec -> 1 Jan, 0 tasks yet (first Monday 7 Dec) | complete; design 4 days late |
| UA/AUTO/2026-27/0287 | AUTO | 28 Nov 12:32 | 28 Nov / 28 Dec | design finished 28 Nov (Safika); qty, vendor finished 30 Nov (Dixita); report IN PROCESS (Dixita, no due date); invoice open (Diya, 29 Dec); hardcopy open (Diya, 30 Dec) | vendor x3, 28 Nov -> 28 Nov, ZERO tasks | Vendor follow-up never fired |
| UA/AUTO/2026-27/0289 (replacement for deleted 0282) | AUTO | 1 Dec 15:56 | 1 Dec / 1 Jan 2027 | design OPEN (Safika, due 2 Dec); qty, vendor finished 1 Dec (Dixita); report IN PROCESS (Dixita); invoice open (Diya, 2 Jan); hardcopy open (Diya, 3 Jan) | vendor x3, 1 Dec -> 1 Dec, ZERO tasks | Vendor follow-up never fired; duplicates the orphaned 0282 set |

Private LED won 1-14 Oct (before the rule; backfilled 14 Oct with end_report + log template only; no approve_video / tax_invoice expected) [DB c2]:
- UA-2026-0295, 0586, 0595, 0604, 0574, 0631, 0637, 0641, 0643, 0608, 0609: end_report finished by Safika; log template ran as expected.
- UA-2026-0582 (Bhavnagar Motor Driving School, rep Jani Ajaykumar, end 3 Nov): end_report still OPEN, held by Jani.
- UA-2026-0630 (Veraval Mercantile Co-op Bank, end 7 Dec): end_report open (Safika), on track.

Private LED won from 15 Oct (expected approve_video + end_report + log template; tax_invoice from 21 Oct) [DB c2]:

| Quote | Client | Won | End | approve_video | end_report | tax_invoice (Diya) | Note |
|---|---|---|---|---|---|---|---|
| UA-2026-0602 | Rahul Motors | 15 Oct | 15 Apr 2027 | done 15 Oct | open | none (rule not live yet) | ok |
| UA-2026-0619 | LK academy | 21 Oct | 21 Jan 2027 | done 21 Oct | FINISHED 21 Oct (92 days early) | done 22 Oct | end report closed early |
| UA-2026-0560 | Trimurthy Piles & Fistula Clinic | 21 Oct | 21 Oct 2027 | done 22 Oct | open | done 23 Oct | ok |
| UA-2026-0650 | l00Kwell | 23 Oct | 23 Nov | done 24 Oct | done 27 Nov (4 late) | done 20 Nov (27 late) | late invoice |
| UA-2026-0729 | ailce college of nursing tatam botad | 27 Oct | 27 Dec | done 27 Oct | open | OPEN, task due 28 Oct, moved to 1 Dec | invoice not raised |
| UA-2026-0580 | GOKUL OIL | 27 Oct | 27 Apr 2027 | done 27 Oct | open | done 16 Nov (19 late) | late invoice |
| UA-2026-0659 | C Somabhai Tea | 27 Oct | 27 Nov | done 28 Oct | done 27 Nov | done 16 Nov (19 late) | late invoice |
| UA-2026-0764 | ig memorial hospital | 29 Oct | 29 Nov | done 30 Oct | done 30 Nov | done 17 Nov (18 late) | late invoice |
| UA-2026-0772 | SHIV ORTHOPAEDIC HOSPITAL | 31 Oct | 30 Nov | done 31 Oct | done 28 Nov | done 31 Oct | ok |
| UA-2026-0672 | Sarvjivahjtavah Shree Swaminarayan Guruk... | 31 Oct | 16 Nov | done 1 Nov | done 16 Nov | done 1 Nov | ok |
| UA-2026-0780 | KJMH LIFECARE PVT.LTD | 4 Nov | 8 Dec | done 5 Nov | open | done 17 Nov (12 late) | late invoice |
| UA-2026-0786 | Bhindi jewellers | 13 Nov | 13 Dec | done 16 Nov | open | done 17 Nov (3 late) | ok |
| UA-2026-0836 | Tilana Hospital & ICU | 19 Nov | 19 Dec | done 19 Nov | FINISHED 19 Nov (30 days early) | done 21 Nov | end report closed early |
| UA-2026-0809 | Srikar masala | 20 Nov | 20 Dec | done 20 Nov | open | done 21 Nov | ok |
| UA-2026-0911 | Saya Colour Fragrance Pvt Ltd | 26 Nov | 11 Dec | done 26 Nov | FINISHED 26 Nov (15 days early) | done 27 Nov | end report closed early |
| UA-2026-0912 | Leelavati education | 26 Nov | 26 Dec | done 26 Nov | open | done 26 Nov | ok |
| UA-2026-0481 | Nachiket Children and Dental Hospital | 27 Nov | 1 Mar 2027 | done 28 Nov | open | done 30 Nov | ok |
| UA-2026-0921 | l00Kwell | 27 Nov | 27 Dec | done 28 Nov | open | done 28 Nov | ok |

- All approve_video and open end_report tasks above are held by SAFIKA; all tax_invoice tasks by Diya. Every one of these 18 quotes has its weekly log-report template. [DB c2]
- UA/GSRTC/2026-27/0185: the log shows `created` rows at 19 Oct 17:51 for end_report and hardcopy and 18:09 for design, and none for an invoice. Task-log rows are deleted with their task (FK ON DELETE CASCADE), so a deleted task leaves no trace. [DB d4, f4]
- 0185 hard copy: reassigned by Dixita to Diya on 21 Nov 11:45, started and finished by Diya at 12:22 with 2 seconds logged. [DB d4]
- 0185 end_report: reassigned by Dixita on 22 Oct (5 reassign rows within the same minute, to Renuka and one other user), worked by Renuka 22-25 Oct, finished 25 Oct 15:24 with 50,011 seconds logged; campaign end was 12 Nov. [DB d4]

### Inferences
- 0185 invoice: the same function call created the hard-copy task (due 14 Nov) one statement after the invoice insert, and the other two backfilled quotes got their invoice at 17:51. So the invoice task was most likely created and later hard-deleted by someone, not skipped by the rule. Not provable from data.
- Hard copy finished before invoice finished on 0152 and 0171, and a 2-second hard copy on 0185, suggest these two tasks are ticked as paperwork rather than tracking the real event.
- End reports finished on the day of Won (0619, 0836, 0911) look like mis-taps or "clearing the list". Because the task is finished, the date-change trigger will not re-open or move it, so nothing will remind anyone at the real campaign end.

### Gaps
- Whether an invoice was actually raised for UA/GSRTC/2026-27/0185: unknown (invoices are issued from another app).
- Whether the "other user" in the 0185 end-report reassign (id cb3ab8ec...) is RANA: not resolved by name.
- Whether 0619/0836/0911 early finishes were deliberate: unknown.

## 3. Orphans (quote deleted) and duplicate open tasks

### Takeaway
Three deleted quotes left 11 orphan tasks and 5 orphan templates. Two matter: deleted UA/AUTO/2026-27/0282 now duplicates the live 0289 campaign (two open invoice tasks, two hard-copy tasks, two in-process reports), and deleted test quote UA-2026-0903 still generates a weekly task for Safika.

### Cited Findings
- UA/AUTO/2026-27/0282 (client ગુજરાત ગ્રામ શ્રમયોગી કલ્યાણ બોર્ડ, Rs 3,89,400, won 26 Nov 12:26, start 26 Nov, end 26 Dec) was deleted by Brijesh on 1 Dec 2026 15:59:24, three minutes after 0289 was marked won (15:56:12). [DB b4, c1]
- 0282 orphan tasks: design finished 30 Nov (Safika); qty finished 26 Nov (Dixita); vendor finished 30 Nov (Dixita); OPEN: "Report making" in_process (Dixita, no due date, 5 days old), "Prepare invoice" assigned (Diya, due 27 Dec), "Submit invoice hard copy" assigned (Diya, due 28 Dec). [DB d2]
- 0282 orphan templates: vendor_1/2/3, window 26 Nov -> 26 Nov, still is_active, 0 tasks generated. [DB d2]
- Live replacement UA/AUTO/2026-27/0289 (client "Gujarat Rural Workers Welfare Board", rep Hamesh Modi, start 1 Dec, end 1 Jan 2027) has OPEN: invoice (Diya, due 2 Jan 2027), hardcopy (Diya, due 3 Jan 2027), report in_process (Dixita), design (Safika, due 2 Dec). So Diya holds two open "Prepare invoice" tasks and two open hard-copy tasks for one campaign; Dixita holds two "Report making" tasks. [DB d3]
- The two quotes use different client spellings (Gujarati vs English), so the tasks sit under two different Work projects and do not appear side by side. [DB d3, q3]
- UA-2026-0903 (client "untitled", PRIVATE LED, Rs 67,260, won 24 Nov 16:52, end 24 Dec) deleted by Brijesh 26 Nov 15:29. Orphans: approve_video finished 25 Nov (Safika); tax_invoice marked finished by Diya 26 Nov 18:32, three hours AFTER the quote was deleted; end_report OPEN (Safika, due 24 Dec); log-report template still active to 24 Dec and it generated a task on 30 Nov (finished by Safika). [DB b4, d2, d3]
- UA-2026-0433 (Radiant Bride House): approve_video and end_report both finished (Safika), log template ran 5 times to 17 Nov. No delete-log row. [DB d2]
- `quote_delete_log` holds 6 rows, ids 4-9, earliest 19 Nov 2026. Only two are won quotes: UA-2026-0903 and UA/AUTO/2026-27/0282, both deleted by Brijesh. The other four were drafts: UA-2026-0840 (Devang, 19 Nov), UA/GSRTC/2026-27/0310 (Brijesh, 21 Nov), UA/GSRTC/2026-27/0317 (Rima, 27 Nov), UA/GSRTC/2026-27/0322 (Rima, 30 Nov). [DB b4, f4]
- No two auto tasks share the same title and due date; no template produced two tasks on one day. [DB e5]

### Inferences
- The brief said "3 open tasks left" for 0282: confirmed (report, invoice, hardcopy), plus 3 dead templates.
- 0903 looks like a test quote; a tax invoice ticked "done" for it after deletion is worth a check in the invoicing app.
- 0433 was deleted before the delete log existed (log starts 19 Nov), so who and when is unknown.

### Gaps
- Who deleted UA-2026-0433 and when: unknown.
- Whether a real tax invoice was raised for UA-2026-0903: unknown.

## 4. Won quotes with no tasks; quotes that left Won

### Takeaway
None in either category.

### Cited Findings
- 0 of 41 quotes won since 1 Oct lack tasks; 0 quotes have won_at set with a status other than won; 0 open tasks belong to a non-won quote. [DB e5]
- Only three segment/media combinations have ever been won: GOVERNMENT/AUTO_HOOD (13), GOVERNMENT/GSRTC_LED (7), PRIVATE/LED_OTHER (85). No won quote of any other media type exists, so no Other Media / hoarding quote has tested the rules. [DB a5]

### Gaps
- A private non-LED won quote would get only a tax_invoice task (by the function body); never exercised in live data.

## 5. Repeating templates: generated vs expected

### Takeaway
68 quote-linked templates exist and none has ever been switched off; 46 are still is_active after their end date (harmless to the job, but clutter). Generation matches working days except for single-day vendor templates that can never fire and one play report lost to the Diwali break.

### Cited Findings
- Expected count = working days (Mon-Sat, minus holidays 20 Oct and 9-12 Nov) from the first 07:00 run after creation to end date. [DB e4, e5]

| Quote | Kind | Window | Created | Expected | Generated | Finished late |
|---|---|---|---|---|---|---|
| UA/AUTO/2026-27/0152 | vendor x3 | 19 Oct -> 1 Nov | 19 Oct 18:12 | 10 each | 11 each | 2 each |
| UA/AUTO/2026-27/0171 | vendor x3 | 19 Oct -> 3 Nov | 19 Oct 18:12 | 12 each | 13 each | 3 each |
| UA/AUTO/2026-27/0262 | vendor x3 | 26 -> 30 Oct | 26 Oct 18:13 | 4 each | 4 each | 0 |
| UA/AUTO/2026-27/0280 | vendor x3 | 24 -> 30 Nov | 24 Nov 16:26 | 5 each | 5 each | 1 each |
| UA/AUTO/2026-27/0282 (deleted) | vendor x3 | 26 -> 26 Nov | 26 Nov 12:26 | 0 | 0 | - |
| UA/AUTO/2026-27/0287 | vendor x3 | 28 -> 28 Nov | 28 Nov 12:32 | 0 | 0 | - |
| UA/AUTO/2026-27/0289 | vendor x3 | 1 -> 1 Dec | 1 Dec 15:56 | 0 | 0 | - |
| UA/AUTO/2026-27/0277 | vendor | no template | - | - | - | - |
| UA/GSRTC/2026-27/0185 | play_report | 19 Oct -> 12 Nov | 19 Oct 17:51 | 3 | 2 (last run 2 Nov) | 2 |
| UA/GSRTC/2026-27/0307 | play_report | 20 Nov -> 20 Dec | 20 Nov 16:23 | 2 | 2 | 0 |
| UA/GSRTC/2026-27/0309 | play_report | 20 Nov -> 15 Dec | 20 Nov 17:04 | 2 | 2 | 0 |
| UA/GSRTC/2026-27/0313 | play_report | 1 Dec -> 1 Jan | 26 Nov 16:28 | 0 | 0 | - |

- 0152 and 0171 templates end on the campaign END date, not the start date, and were created at 18:12 on 19 Oct (after the rule's 17:51-18:09 rows). [DB e4]
- Every private "Share log report" template generated exactly the expected number of tasks; 132 such tasks exist, all finished by Safika. [DB e4, e2]
- Templates with zero generated tasks: the 9 single-day vendor templates above (0282, 0287, 0289), play_report 0313 (not due yet), and private log templates whose window had no Monday (UA-2026-0427, 0429, 0443) or has not reached one (UA-2026-0481). [DB c1, c2, e4]
- 46 quote templates are is_active with end_date before 1 Dec; 68 total, 0 inactive. [DB e5]
- No day has duplicate tasks from one template (also blocked by the unique index). [DB e5, b3]

### Inferences
- Single-day vendor templates: the quote was marked won on the campaign start date, after the 07:00 run, so start = end = today and the job never sees them. In practice vendor follow-up reminders only work when a quote is won at least a day before its start date. Three of the six AUTO quotes won since the rule went live got zero follow-up tasks (0277, 0287, 0289); only 0262 and 0280 worked as designed.
- 0152/0171 show 1 more task than "expected" because 20 Oct counts as a holiday today but a task was generated that day (holiday probably added afterwards) - no real fault. Their end-date window matches a manual add for already-running campaigns.
- 0185: the Monday 9 Nov play report fell in the 9-12 Nov holiday block and the template ended 12 Nov, so the final week's client play report was never tasked.

### Gaps
- Whether vendor follow-up was done informally for 0277/0287/0289: unknown.
- Whether the 20 Oct holiday row was added later: unknown.

## 6. Reassignment pattern

### Takeaway
Dixita receives every government task and hands on almost all the non-AUTO-operations ones herself: every invoice and hard copy to Diya, half the designs and all GSRTC reports to Safika. The rule's default assignee is wrong for these kinds.

### Cited Findings
- Reassign events on auto-created tasks (by -> to, events / distinct tasks) [DB e1]:
  - invoice: Dixita -> Diya 11 / 11 (every invoice task that exists)
  - hardcopy: Dixita -> Diya 12 / 12 (every hard-copy task)
  - design: Dixita -> Safika 6 / 6 (of 12 design tasks; the other 6 Dixita finished herself)
  - start_report: Dixita -> Safika 2 / 2 (all)
  - play_report (template tasks): Dixita -> Safika 4 / 4; Dixita -> Diya 2 events / 1 task; Diya -> Safika 1; Dixita -> Dixita 1
  - end_report: Dixita -> Safika 3 / 3; Dixita -> Renuka 3 events / 1 task; Dixita -> RANA 2 events / 1 task; Safika -> Jani 1 (UA-2026-0582)
  - report: Dixita -> RANA 1; Dixita -> "Dixita" 1
  - tax_invoice: Diya -> Mayur 1
  - qty, vendor, vendor follow-ups, approve_video, log reports: never reassigned.
- Other events on auto tasks: due_changed 19, postponed 6, returned 6, reopened 2, moved 2. [DB f4]
- Current holders of open govt tasks: all 9 open invoices and 9 open hard copies = Diya; open GSRTC end reports = Safika; open "Report making" = Dixita. [DB c1, e2]

### Inferences
- Simple fix candidates the data supports: route invoice + hardcopy to the accounts assignee, design + GSRTC start/play/end reports to Safika, keep qty / vendor / report / vendor follow-up with Dixita.
- The design task is titled "Design approved with Safika" but is assigned to Dixita; in practice half go to Safika as the doer.

### Gaps
- Two "to" users shown as "Dixita" / "DIXITA" may be a second account or a self-reassign; not resolved.
- Which tax_invoice went Diya -> Mayur: not identified.

## 7. Timeliness

### Takeaway
Operational tasks are mostly on time; money tasks are not. More than half of private tax invoices and both finished govt invoices were late against the original due date, and Safika batch-closed 8 end reports on 16 Nov, 4-7 days late with 0 seconds logged.

### Cited Findings
- Finished on/before vs after due date, by kind and holder (measured on the holder's current due date, which may have been moved) [DB e2]:

| Kind | Holder | Finished | On time | Late | Avg days late | Max | Open |
|---|---|---|---|---|---|---|---|
| approve_video | Safika | 20 | 12 | 8 | 1.3 | 3 | 0 |
| end_report | Safika | 29 | 18 | 11 | 3.6 | 7 | 16 |
| end_report | Renuka | 1 | 1 | 0 | - | - | 0 |
| end_report | Jani | 0 | - | - | - | - | 1 (overdue) |
| tax_invoice | Diya | 17 | 8 | 9 | 9.7 | 21 | 1 |
| invoice | Diya | 2 | 1 | 1 | 12 | 12 | 9 |
| hardcopy | Diya | 3 | 1 | 2 | 4 | 7 | 9 |
| design | Dixita | 6 | 3 | 3 | 3 | 3 | 0 |
| design | Safika | 5 | 5 | 0 | - | - | 1 |
| qty | Dixita | 8 | 6 | 2 | 3 | 3 | 0 |
| vendor | Dixita | 8 | 5 | 3 | 5.3 | 12 | 0 |
| report (no due date) | Dixita / RANA | 4 / 1 | n/a | n/a | - | - | 3 / 0 |
| start_report | Safika | 2 | 1 | 1 | 1 | 1 | 0 |
| vendor_1 / _2 / _3 follow-ups | Dixita | 33 each | 27 each | 6 each | 2.2 | 4 | 0 |
| play_report | Safika / Dixita | 5 / 1 | 4 / 0 | 1 / 1 | 5 / 1 | 5 | 0 |
| log report (weekly) | Safika | 132 | 117 | 15 | 3 | 3 | 0 |

- Against the ORIGINAL task due date, late invoices are worse [DB f3]: tax_invoice UA-2026-0650 27 days, 0659 19, 0580 19, 0764 18, 0780 12; govt invoice 0171 20 days, 0152 14 days; hardcopy 0171 16 days, 0185 7 days.
- Several money tasks were closed with almost no time logged: invoice 0171 15 s, invoice 0152 29 s, hardcopy 0185 2 s, tax_invoice 0650 3 s, 0764 6 s, 0780 4 s. [DB f3]
- End reports closed on 16 Nov with 0 seconds logged: UA-2026-0574, 0637 (7 days late), 0631 (6), 0608, 0609, 0641, 0643 (4); also 0506 9 days late. [DB f3]
- Open and past due today: only UA-2026-0582 end_report (Bhavnagar Motor Driving School). Campaign ended 3 Nov; on 3 Nov 11:06 Safika changed the due date to 5 Nov and reassigned it to Jani (sales rep); still "assigned", 26 days past the moved date, 28 past campaign end. [DB e3, f1, f2]
- UA-2026-0729 tax_invoice: created 27 Oct 15:43, original due 28 Oct; on 31 Oct 19:05 Diya changed the due date to 1 Nov and then to 1 Dec. Still open; it shows as due today, not overdue. [DB f1, f2]
- Due today / tomorrow: 0262 invoice (Diya, 1 Dec), 0262 hardcopy (2 Dec), 0289 design (Safika, 2 Dec). [DB c1]
- Open with no due date for 3+ days: "Report making" for deleted 0282 (Dixita, in_process, 5 days) and for 0287 (Dixita, in_process, 3 days). The 0289 report is also open with no due date (created today). [DB e3, c1]

### Inferences
- Moving a due date hides lateness: by current due dates only 1 auto task is overdue, by original dates 2 are (0582, 0729).
- Near-zero seconds on invoice / hard-copy tasks means the task is ticked after the fact; the finish date is when someone tidied the list, not necessarily when the invoice went out. Lateness figures for money tasks are therefore upper bounds on real delay - or the delay is real. Cannot tell from this data.
- "Report making" has no due date by design, so it can never show as overdue; the orphaned 0282 one will sit forever unless closed by hand.

### Gaps
- Real invoice dates (other app) were not available, so true billing delay is unknown.
- Why UA-2026-0729's invoice was pushed a month: unknown.

## 8. Rule assignee status and deleted won quotes

### Takeaway
All rule assignees are active accounts, so no rule is silently switched off. Two won quotes were deleted, both by Brijesh, and both left live tasks behind because nothing cleans up on delete.

### Cited Findings
- `govt_tasks_assignee` = DIXITA UMEDBHAI GOHEL, role office_admin, is_active true. `campaign_tasks_assignee` = SAFIKA ZULFIKARALI BANSIWALA, role staff, active. `private_invoice_assignee` = Diya, role accounts, active. [DB a3]
- If an assignee were inactive the rule returns without creating anything and without any error or log. [DB q3, b1]
- Won quotes in `quote_delete_log`: UA-2026-0903 (deleted by Brijesh, 26 Nov 2026 15:29:57) and UA/AUTO/2026-27/0282 (deleted by Brijesh, 1 Dec 2026 15:59:24). [DB b4]
- A `quotes_block_delete` trigger (`quotes_no_delete_after_draft`) exists, yet both won quotes were deleted. [DB a1, b4]

### Inferences
- An admin path bypasses the delete block; that path does not close or remove the quote's Work tasks and templates.

### Gaps
- The body of `quotes_no_delete_after_draft` was not read, so the exact admin exception is unconfirmed.
