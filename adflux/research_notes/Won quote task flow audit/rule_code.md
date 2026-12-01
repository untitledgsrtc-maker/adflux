# Won quote -> automatic work tasks: rule code audit (code and rule logic only)

Scope: read-only review of the SQL files and the React pages in `Untitled/adflux`. No database statement was run, so "live" behaviour is inferred from the files. All paths are relative to `/Users/apple/Library/Mobile Documents/com~apple~CloudDocs/Documents/untitled-os2/Untitled/adflux/`. The folder is not a git repository in this sandbox, so `git log -S` history could not be checked.

Findings are ranked by business impact inside each question; an overall ranking is at the end of the first question.

## 1. Which file holds the CURRENT definition of each function / trigger?

### Takeaway
Nothing after Phase 431 redefines any of these functions; none of them has a canonical copy in `db/functions/`. The govt rule's current body is in the 423b file (byte-identical in logic to 422), the runner's current body is in the 431 file.

### Cited Findings
- `work_make_campaign_tasks` (private LED) - only definition: `supabase_phase367_campaign_task_rule.sql:48-112`.
- `tg_quote_campaign_tasks` + triggers `trg_quote_campaign_tasks_won` / `_dates`: `supabase_phase367_campaign_task_rule.sql:114-130`.
- `work_make_govt_tasks` - defined in `supabase_phase422_govt_campaign_tasks.sql:104-163`, redefined (latest) in `supabase_phase423b_running_vendor_followups.sql:3-62`. The two bodies are the same; 423b only changed a comment at line 39.
- `work__govt_task`: `supabase_phase422_govt_campaign_tasks.sql:64-86` (only definition). `work__govt_tpl`: `supabase_phase422_govt_campaign_tasks.sql:88-101` (only definition).
- `tg_quote_govt_tasks` + triggers `trg_quote_govt_tasks_won` / `_dates`: `supabase_phase422_govt_campaign_tasks.sql:165-180`.
- `work_run_recurring` - defined in 365 (`supabase_phase365_work_timeclock.sql:785`), 422 (`:24`), 426 (`supabase_phase426_hr_tasks.sql:27`), latest = `supabase_phase431_holiday_next_day.sql:5-46`.
- A third won-quote rule exists that the brief did not list: `work_make_private_invoice_task` + trigger `trg_quote_private_invoice` ("Raise tax invoice" for Diya on every won PRIVATE quote, any media type), `supabase_phase425_diya_more_tasks.sql:30-58`. It reuses `work__govt_task` with kind `tax_invoice` (`:48`).
- Delete guard: trigger is named `quotes_block_delete`, function `quotes_no_delete_after_draft`; latest body `supabase_phase612_quote_delete_admin_only.sql:10-42` (trigger created in `supabase_phase74_quote_delete_rules.sql:72-74`).
- Link columns and unique keys: `work_tasks.source_quote_id ... ON DELETE SET NULL`, `work_templates.source_quote_id ... ON DELETE SET NULL` (`supabase_phase367_campaign_task_rule.sql:25-27`); unique `work_tasks_quote_kind_uk (source_quote_id, source_kind) WHERE source_quote_id IS NOT NULL` and `work_templates_quote_uk (source_quote_id) WHERE ... IS NOT NULL` (`:28-29`); `work_templates.govt_quote_id ... ON DELETE SET NULL` and unique `work_templates_govt_uk (govt_quote_id, govt_kind) WHERE govt_quote_id IS NOT NULL` (`supabase_phase422_govt_campaign_tasks.sql:19-21`); `work_tasks_template_day_uk (template_id, due_date)` (`supabase_phase365_work_timeclock.sql:67-68`).
- No file under `src/` references `source_quote_id`, `govt_quote_id`, `source_kind` or `work_rule_settings` (grep of `src/` returned only `is_auto` hits in `src/pages/v2/MyWorkV2.jsx:78,198` and `src/pages/v2/TeamWorkV2.jsx:95,172,195`). So the app has no screen for the rule and no cleanup code of its own.

### Inferences
- Overall ranking of the defects proved below (highest business impact first):
  1. Deleting a won quote leaves its open tasks behind and the replacement quote makes a second full set, including a second "Prepare invoice" / "Raise tax invoice" task (double-invoicing risk) - question 2.
  2. Deleting a won quote leaves its repeating templates switched on, so vendor follow-ups (3 a day) and Monday reports keep being created for a quote that no longer exists - question 2.
  3. A government quote marked Won after its campaign end date gets NO invoice and NO hard-copy task, silently (missed invoicing) - question 3.
  4. An Auto Hood quote marked Won on or after the campaign start date gets zero vendor follow-ups; a GSRTC quote marked Won after the start date gets no start-date report - question 3.
  5. If the assignee in `work_rule_settings` is inactive or missing, the whole rule does nothing and says nothing, and there is no catch-up later - question 7.
  6. Setting a won quote back to another status leaves everything running - question 2.
  7. Campaign date edits: several wrong outcomes (shortened private campaign keeps weekly reports; start date pulled earlier keeps vendor follow-ups; hand-set due dates overwritten; finished tasks never re-made) - question 6.
  8. "Report making" has no due date and can never be flagged overdue - question 5.
- Every rule function ends in `EXCEPTION WHEN OTHERS THEN NULL` (367:109-111, 423b:60-62, 425:49). Any error inside rolls back ALL tasks for that quote and leaves no trace. This is why none of these failures would ever have shown an error to anyone.

### Gaps
- Whether the live database functions match these files was not checked (other researcher covers live data). Section 422/423b of CLAUDE.md says both files were APPLIED.
- Git history (`git log -S"work_make_govt_tasks"`) not available: the working folder is not a git repository in this environment.

## 2. What happens to tasks and repeating templates when a won quote is deleted, set back from Won, or re-created?

### Takeaway
Nothing cleans up. The foreign keys only blank the link, so open tasks and active repeating templates survive the delete as orphans, and a replacement quote (new id) builds a complete second set. The private LED rule and the private tax-invoice rule have exactly the same problem.

### Cited Findings
- All three link columns are `ON DELETE SET NULL` (`supabase_phase367_campaign_task_rule.sql:25,27`; `supabase_phase422_govt_campaign_tasks.sql:19`). On quote delete the task row stays with its old title (which still contains the old quote number, e.g. "Prepare invoice - <client> (UA/AUTO/2026-27/0282)"), its status and its assignee; only `source_quote_id` becomes NULL.
- There is no trigger on quote DELETE that touches `work_tasks` or `work_templates`. The only DELETE triggers on `quotes` are the guard (`supabase_phase74_quote_delete_rules.sql:72-74`) and the delete log (`supabase_phase611_quote_delete_log.sql:43-46`). Grep of all `supabase_phase*.sql` for `source_quote_id|govt_quote_id` outside 367/422/423/423b/425/448 found nothing.
- The unique keys are PARTIAL (`WHERE source_quote_id IS NOT NULL` / `WHERE govt_quote_id IS NOT NULL`, 367:28-29, 422:21). Once the link is NULL the orphan rows are outside the index, so nothing can ever match them to a new quote.
- The replacement quote has a new `id`, so `work__govt_task` inserts fresh rows for every kind (`supabase_phase422_govt_campaign_tasks.sql:75-77`): the unique key is per quote id, never per client or per campaign. Scenario matching the live example: 0282 (Auto Hood) deleted on 1 Dec with 3 open tasks -> those 3 stay open; 0289 marked Won -> design, qty, vendor, report, invoice, hardcopy created again -> two open "Prepare invoice" tasks for the same department (one says 0282, one says 0289).
- Orphan templates keep firing: the runner selects on `is_active`, `start_date`, `end_date`, `last_run_date` only (`supabase_phase431_holiday_next_day.sql:16-18`); it never looks at `govt_quote_id` / `source_quote_id`. After the quote is deleted the three "Vendor work follow-up" templates keep creating 3 tasks every working day until their `end_date` (the old campaign start date), and "Play report to the client" (GSRTC) / "Share log report" (private LED) keep creating a task every Monday until the old campaign end date.
- Won -> another status: both rule triggers have `WHEN (NEW.status = 'won' ...)` (367:124-130; 422:174-180) and the functions return at once when `q.status <> 'won'` (367:55; 423b:10). So moving a quote from Won to Lost / Negotiating does nothing: open tasks stay open, templates stay active and keep firing.
- Won -> other -> Won again: `p_on_won` is true again (422:168). `work__govt_task` hits the existing row, and its `ELSIF p_due IS NOT NULL` branch re-dates the still-open design / qty / vendor tasks to today+1/+2/+3 (422:81-84), so an overdue first-step task silently becomes "not late" again; the "New government campaign" push is sent again (423b:34). Finished tasks are not re-made.
- Private LED (`work_make_campaign_tasks`) - same deletion defects: `approve_video` and `end_report` tasks orphaned (367:73-75, 86-88), the weekly "Share log report" template keeps firing (367:104-107), and a re-created quote makes a second set. Private tax invoice (`tax_invoice`, 425:48) is also duplicated on delete + re-create: two "Raise tax invoice" tasks for Diya.
- Who can delete a won quote (`supabase_phase612_quote_delete_admin_only.sql:23-39`): Won WITH payment rows - blocked for everyone; Won without payments - admin only from the app; co_owner and reps are refused; any SQL / service-role delete (no signed-in user, `auth.uid() IS NULL`) passes. Every successful delete is copied to `quote_delete_log` with `deleted_by` (`supabase_phase611_quote_delete_log.sql:26-36`), so who deleted 0282 is recorded there. App delete call sites: `src/hooks/useQuotes.js:290`, `src/pages/QuoteDetail.jsx:643`, `src/pages/v2/QuotesV2.jsx:164`.

### Inferences
- The payment guard is the only thing standing between "delete and re-create" and a duplicate invoice task: a won govt quote normally has no payment row at the start, so an admin can delete it freely and the rule then duplicates everything.
- The two "Prepare invoice" tasks are distinguishable only by the quote number in the title; if both are finished, the same campaign is invoiced twice. The same applies to "Submit invoice hard copy".
- Smallest fix direction (not built): one BEFORE DELETE trigger on `quotes` (and the same code on Won -> not Won) that switches off the quote's templates and closes or deletes its unfinished rule tasks. No new tables needed.

### Gaps
- Whether orphan tasks from 0282 were already cleaned by hand, and how many other orphans exist (`source_kind IS NOT NULL AND source_quote_id IS NULL`), is live data - not checked here.
- No guard was found that blocks Won -> another status in the SQL files grepped; whether the UI offers that change for every role was not traced.

## 3. Quotes marked Won on or after the campaign start date (or after the end date): what is skipped?

### Takeaway
The rule never creates anything whose date is already past, and the repeating runner has already run for the day by the time a quote is marked Won. Together these mean: Won on/after the start date = zero vendor follow-ups; Won after the start date = no start-date report; Won after the end date = no invoice and no hard-copy task. Nothing warns anyone.

### Cited Findings
- Vendor follow-up templates are built only `IF q.campaign_start_date IS NOT NULL AND q.campaign_start_date >= v_today` (`supabase_phase423b_running_vendor_followups.sql:39`). Won AFTER the start date: the block is skipped, no template is created at all.
- Won ON the start date: templates are created with `start_date = today` and `end_date = campaign_start_date = today` (423b:40-43). The runner runs once a day at 07:00 IST (`supabase_phase365_work_timeclock.sql:853`, cron `30 1 * * *` UTC); a quote marked Won during office hours is after that run, and the next morning `end_date >= v_today` is false (`supabase_phase431_holiday_next_day.sql:17`), so the templates never fire. Result: zero follow-ups. This matches the reported 0289 / 0287 outcome.
- Won the day BEFORE the start date: no follow-up on the Won day (created after 07:00), exactly one day of follow-ups on the start date. If the start date is a Sunday or holiday the runner returns 0 (`supabase_phase431_holiday_next_day.sql:15`) and daily templates are not caught up (file header line 2: "daily tasks still just skip the day"), so again zero.
- `work__govt_task` refuses to create a task whose due date is before today: "never create an overdue task out of thin air" (`supabase_phase422_govt_campaign_tasks.sql:68-74`). Consequences for a quote marked Won late:
  - GSRTC "Start-date report" (due = start date, 423b:46-48): not created if Won after the start date.
  - GSRTC "End-date report" (due = end date, 423b:52): not created if Won after the end date.
  - "Prepare invoice" (end +1) and "Submit invoice hard copy" (end +2) (423b:56-59): not created if Won 2 / 3 or more days after the end date. Example: campaign ended 20 Nov, paperwork marked Won 1 Dec -> no invoice task, no hard-copy task, no message.
- The first-step tasks do not look at campaign dates at all: design (+1), qty (+2), vendor (+3), report (no date) are always created at Won (423b:27-33), even when the campaign has already started or finished. So a late-won quote gets "Work assigned to vendor" but no follow-ups and no invoice.
- Government quotes can be marked Won with NO campaign dates: the "dates required" guard applies only to `segment = 'PRIVATE' AND media_type = 'LED_OTHER'` (`supabase_phase367_campaign_task_rule.sql:35-39`). Without dates the rule creates only the first-step tasks; vendor follow-ups, reports, invoice and hard copy all need a date (423b:39, 46, 49, 56) and appear only if somebody later fills the dates (the dates trigger, 422:177-180). The admin Won path does send the dates from the Won form (`src/pages/v2/GovtProposalDetailV2.jsx:706-712`) but nothing in the database insists on them.
- Private LED differs: the end-date report is inserted with whatever end date the quote has, even a past one (`supabase_phase367_campaign_task_rule.sql:84-88`, no past-date check), so a late-won private quote gets an instantly overdue end report; the weekly template is created only if the end date is today or later (367:102).

### Inferences
- The code comment at 423b:39 says running campaigns are "added by hand" (Phase 423b did that once for the 2 campaigns running on 19 Oct). There is no ongoing step that does this for later quotes, so every Auto Hood quote won on/after its start date since 19 Oct has no follow-ups unless someone made them by hand.
- The business rule text says follow-ups run "until the campaign start date"; it gives no behaviour for "already started". If the owner expects follow-ups for a running campaign (as 423b did, until the END date), the rule does not do it.
- The missing invoice task for late-won government quotes is the costliest of these: government paperwork is often entered after the campaign.

### Gaps
- How many live won government quotes have no `invoice` task is live data - not checked.
- Whether 0289 / 0287 were won on or after their start dates could not be confirmed from code; the code path above is the only one that yields zero follow-ups without an error (the other is an inactive assignee, question 7, which would also have removed every other task).

## 4. The repeating-task runner (`work_run_recurring`)

### Takeaway
It runs once a day at 07:00 IST, does nothing on Sundays and holidays, never catches up daily templates, cannot create duplicates on a re-run, never switches a template off, and never checks that the quote still exists or that the assignee is still active.

### Cited Findings
- Schedule: `cron.schedule('work-recurring', '30 1 * * *', ...)` = 07:00 IST every day (`supabase_phase365_work_timeclock.sql:853`). No later file reschedules it (grep of `cron.schedule` across all phase files).
- Off days: `IF public.is_off_day(v_today) THEN RETURN 0` (`supabase_phase431_holiday_next_day.sql:15`); `is_off_day` = Sunday or an active row in `holidays` (`supabase_phase12_m1_m7_foundation.sql:91-101`). Saturday is a working day.
- Catch-up: weekly templates fire on the next working day if their weekday was an off day (431:21); monthly / quarterly / yearly also catch up (431:22-24); DAILY templates simply skip (431:20 and header line 2). Vendor follow-ups are daily, so a Sunday/holiday is lost.
- Weekly catch-up edge: the task is created only while `end_date >= v_today` (431:17). If the campaign's last Monday is a holiday and the end date is that Monday, the catch-up day is after the end date and the last report is never created.
- Template created after the day's run: it is not fired until 07:00 the next working day; nothing in `work__govt_tpl` (422:88-101) or `work_make_campaign_tasks` (367:104-107) creates the first task immediately. CLAUDE.md section 423b states the same: "First tasks appear at 7 AM on the next working day".
- Duplicates on a re-run: not possible. `last_run_date < v_today` filter (431:18), `UPDATE ... SET last_run_date = v_today` (431:39) and the unique index `(template_id, due_date)` with `ON CONFLICT DO NOTHING` (431:29-32; `supabase_phase365_work_timeclock.sql:67-68`).
- `is_active` after `end_date`: the runner never sets `is_active = false`. A finished campaign's templates stay `is_active = true` forever and are merely filtered by `end_date`. Only `work__govt_tpl` switches a template off, and only when it is called again with an end date in the past (422:93-95). The private rule never switches its template off at all (367:102-108).
- Assignee: the runner inserts the part for `t.assignee_id` without checking `users.is_active` (431:34). The template's assignee is fixed when the template is first created; the `ON CONFLICT ... DO UPDATE` in both rules updates only `start_date`, `end_date`, `is_active` (422:99-100; 367:106-107). Changing `work_rule_settings` does not move existing templates.
- A quote edit can re-open a template: `DO UPDATE SET ... is_active = true` (422:100; 367:107). If a head manually switched a rule template off, any later campaign-date edit on that quote switches it back on.

### Inferences
- Any count of "active templates" (for example the VERIFY line at 367:208) overstates what is really running, because ended templates stay active.
- If the govt assignee leaves and is deactivated, her existing vendor/play-report templates keep creating tasks for a person who cannot sign in (Phase 428 blocks sign-in for inactive users per CLAUDE.md section 428).

### Gaps
- Whether the cron job is present and succeeding in the live database (`cron.job`, `cron.job_run_details`) was not checked.
- `work_templates.assignee_id` is `ON DELETE CASCADE` (`supabase_phase365_work_timeclock.sql:40`), so deleting (not deactivating) a user removes the templates; whether users are ever hard-deleted is unknown.

## 5. Tasks with no due date ("Report making")

### Takeaway
"Report making" (Auto Hood only) is created with a NULL due date and can never be flagged late anywhere in the code; it also never counts in on-time statistics.

### Cited Findings
- Created with `p_due = NULL` (`supabase_phase423b_running_vendor_followups.sql:32`); the comment says "long task: no due date".
- The app's late test is `if (!due || status === 'finished') return { cls: '', label: ... 'No due date' }` (`src/utils/workUtils.js:37-45`): no due date = never "bad"/late.
- On-time statistics only look at parts whose `due_date` is inside the month and `< today` (`db/functions/work_ontime_stats.sql:28-34`); a NULL due date never matches, so the task is in neither the numerator nor the denominator.
- Campaign date edits never give it a date: it is created only inside `IF p_on_won` (423b:27-33), and `work__govt_task` skips the update branch when `p_due IS NULL` (`supabase_phase422_govt_campaign_tasks.sql:81`).
- It is always shown on the person's own board: `showNow = (i) => !i.due || ...` (`src/pages/v2/MyWorkV2.jsx:198`). The weekly load figure counts it as open work (`db/functions/work_insights.sql:63`, `p.due_date IS NULL OR ...`).
- Phase 415 made a due date compulsory for hand-made tasks only (`supabase_phase415_work_due_required.sql:2`); rule-made tasks bypass that check because they insert directly.

### Inferences
- A "Report making" task can stay open for months after the campaign ended without appearing in any overdue count. After a quote delete (question 2) it is one of the tasks most likely to sit open forever, because nothing dates it.
- Simplest fix direction: give it the campaign end date as its due date in the same place the invoice task gets end +1.

### Gaps
- Whether the Team Work board (`src/pages/v2/TeamWorkV2.jsx:172-195`) shows a no-due-date system task by default was not fully traced (the `inRange` function was read only in part) - unknown.

## 6. Campaign date edits after Won

### Takeaway
Open dated tasks follow the new dates whoever now holds them, and finished tasks are left alone - that part works. Four things do not: a shortened private campaign keeps its weekly report, an Auto Hood start date pulled earlier keeps vendor follow-ups running, hand-set due dates are overwritten, and an extended campaign never gets a new report / invoice if the old one was already finished.

### Cited Findings
- Works: the update is by quote + kind and `p.status <> 'finished'`, with no assignee filter (`supabase_phase422_govt_campaign_tasks.sql:82-84`; private 367:94-97). So a part reassigned to Safika (design) or Diya (invoice / hard copy) keeps its new owner and gets the new date. Reassign itself only changes `assignee_id` (`supabase_phase367_campaign_task_rule.sql:148`).
- Works: finished tasks and finished parts are never moved (same lines).
- Only campaign-dated kinds move: start_report, end_report, invoice, hardcopy and the templates. design / qty / vendor are inside `IF p_on_won` (423b:27-33) and are not touched by a date edit.
- Defect - private LED campaign shortened to a past date: the template branch runs only `IF q.campaign_end_date >= v_today` (`supabase_phase367_campaign_task_rule.sql:102`); when the new end date is in the past the template is neither updated nor switched off, so "Share log report" keeps being created every Monday until the OLD end date. (The govt helper handles this case correctly, 422:93-95.)
- Defect - Auto Hood start date pulled earlier than today: the vendor block is skipped (423b:39), so the three templates keep their old `end_date` and follow-ups continue until the OLD start date although the campaign is already running.
- Defect - end date cleared (set to NULL): every dated block is skipped (423b:49, 56; 367:84, 102); tasks and templates keep the old dates.
- Defect - hand-set dates overwritten: any edit of either campaign date re-runs the rule and sets `due_date` on every open part of the dated kinds (422:82-84). If Diya or a head moved "Prepare invoice" to another day, the next campaign-date edit (even of the START date only) puts it back to end +1.
- Defect - date moved into the past: an existing open task is re-dated to the past date and becomes late at once (422:68-73); intended, but it means an edit can create instant overdue items.
- Defect - campaign extended after the task was finished: the unique key (quote, kind) plus "never touch finished" means no new end-date report, invoice or hard-copy task is made for the extension (422:75-85). Example: GSRTC campaign 1-15 Nov, invoice task finished 16 Nov, end date edited to 30 Nov -> no second invoice task; only the weekly play-report template is extended.
- Defect - hand-added 423b templates: CLAUDE.md section 423b says "a later date edit never switches these hand-added ones off". True only while the start date stays in the past. If the start date of such a quote is edited to today or later, the rule's `ON CONFLICT DO UPDATE` rewrites their `end_date` to the campaign START date (423b:39-43; 422:99-100).
- Double run: when status and dates are saved in one statement (admin Won path, `src/pages/v2/GovtProposalDetailV2.jsx:706-712`), both the `_won` and `_dates` triggers fire and both pass `p_on_won = true` (422:168, 174-180), so the rule runs twice and the "New government campaign" push is sent twice with the same tag (423b:34). No duplicate tasks (unique key).

### Inferences
- The "postponed" state (Phase 395) is not considered by the re-dating update; it filters only on `status <> 'finished'`, so a postponed part's `due_date` is also rewritten. Effect on the postponement itself is unknown (postpone columns were not read).

### Gaps
- How `postponed_until` interacts with a rewritten `due_date` - not traced.

## 7. The assignee setting

### Takeaway
One person per rule, stored in `work_rule_settings`; if that person is inactive, deleted or the row is missing, the rule returns without creating anything and without telling anyone, and nothing re-runs it later. There is no screen to change the setting.

### Cited Findings
- Keys: `campaign_tasks_assignee` (private LED, seeded as Safika, `supabase_phase367_campaign_task_rule.sql:19-23`), `govt_tasks_assignee` (seeded as Dixita Gohel, `supabase_phase422_govt_campaign_tasks.sql:13-16`), `private_invoice_assignee` (Diya, `supabase_phase425_diya_more_tasks.sql:26-28`).
- Silent no-op: `SELECT s.user_id INTO v_to ... JOIN users u ON u.id = s.user_id AND u.is_active ...; IF v_to IS NULL THEN RETURN` (423b:12-14; 367:56-58; 425:37-38). No log row, no push to admin.
- The seed itself can silently insert nothing: it matches one exact e-mail + role + active (422:15) or name `ILIKE 'safika%'` + role staff (367:21) or name = 'Diya' + role accounts (425:27). If the person's role or name changes before a re-run, or the row is missing, the key does not exist and the rule is dead.
- `work_rule_settings.user_id` is `ON DELETE SET NULL` (367:16): deleting the user leaves the key with NULL, same silent no-op.
- No catch-up: after the setting is repaired, quotes won in the gap never get their Won-moment tasks (design, qty, vendor, report, approve video, tax invoice), because those are created only on the status change (423b:27; 367:71; 425:57-58). Dated tasks appear only if someone later edits the campaign dates.
- Changing the person is SQL only (CLAUDE.md section 355 and 422: `UPDATE work_rule_settings SET user_id = ...`); the table has RLS on and no policies (367:18) and no `src/` file reads it. Existing open tasks and existing templates stay with the previous person (templates: see question 4).
- Reality differs from the rule: invoice and hard-copy tasks are created for the govt assignee (423b:57-58) though in practice they are handed to Diya, and design is handed to Safika. The rule has no per-kind assignee, so each quote needs manual reassignment.
- `v_creator` = first active admin (423b:15). If none is found the inserts continue with NULL creator (columns are nullable: `supabase_phase365_work_timeclock.sql:57, 111`); not a failure.

### Inferences
- A deactivated assignee is the single most damaging silent failure: every government quote won from that day creates zero tasks, with no error anywhere. A one-line alert (push to admin when `v_to IS NULL`) would expose it.

### Gaps
- Whether Phase 428 (deactivating a person) reassigns or warns about `work_rule_settings` - the 428 SQL file does not reference the table (grep), so presumably not; not fully read.

## 8. Task kinds per media type, unique keys and ON CONFLICT behaviour

### Takeaway
The unique keys do stop duplicates for the SAME quote id; they do nothing across quotes for the same client. Several kinds are missing by design or by omission.

### Cited Findings
- AUTO_HOOD (423b:27-44, 56-59): tasks `design` (+1), `qty` (+2), `vendor` (+3), `report` (no date), `invoice` (end +1), `hardcopy` (end +2); templates `vendor_1` 11:00, `vendor_2` 15:00, `vendor_3` 18:00 (daily, Won day to start date). No start-date task, no end-date task, no weekly report.
- GSRTC_LED (423b:28, 46-59): tasks `design` (+1), `start_report` (start date), `end_report` (end date), `invoice` (end +1), `hardcopy` (end +2); template `play_report` (weekly, Monday, start to end). No qty / vendor / report-making.
- PRIVATE + LED_OTHER (367:71-108): task `approve_video` (Won day), task `end_report` (end date), one weekly Monday template (no kind column; key is the quote id alone). Plus `tax_invoice` for Diya, due Won day +1 (425:48).
- PRIVATE other media (hoarding, mall, cinema, digital, other): only `tax_invoice` (425:36 checks segment only). No campaign tasks at all.
- GOVERNMENT other media types: nothing (423b:10). Government quotes get no "Raise tax invoice" task for Diya (425:36 is PRIVATE only).
- A quote INSERTED already as `won` gets nothing: all rule triggers are `AFTER UPDATE` (367:124, 127; 422:174, 177; 425:57). App Won paths all use UPDATE (`src/hooks/usePayments.js:67`, `src/pages/v2/PendingApprovalsV2.jsx:131`, `src/pages/QuoteDetail.jsx:278`, `src/pages/v2/GovtProposalDetailV2.jsx:709`).
- Changing `segment` or `media_type` after Won does not fire any rule trigger (they watch `status` and the two date columns only), so old tasks stay and the new type's tasks are not made.
- `ON CONFLICT DO NOTHING` without a target on `work_tasks` (422:77; 367:75, 88): relies on `work_tasks_quote_kind_uk`. Same quote id + kind -> no second row; then open rows are re-dated (422:81-84).
- Templates: `ON CONFLICT (govt_quote_id, govt_kind) ... DO UPDATE SET start_date, end_date, is_active = true` (422:99-100) and `ON CONFLICT (source_quote_id) ... DO UPDATE` (367:106-107). Title, assignee, project and time are NOT refreshed - if the client name or quote number changes, old titles stay.
- Project matching is by client name text (`lower(btrim(name)) = lower(v_client)`, 423b:18): a spelling change in the client name on the replacement quote puts the new tasks under a different client project from the orphaned ones, making the duplicate harder to spot.

### Inferences
- The same `source_kind` names are shared across rules (`end_report` in private LED and GSRTC; `work__govt_task` reused for `tax_invoice`), which is safe today because the key includes the quote id, but any cleanup query by kind alone will hit several rules (the UNDO note at 422:193-194 has this weakness).

### Gaps
- None beyond the live-data checks listed above.
