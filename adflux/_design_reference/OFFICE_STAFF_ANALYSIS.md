# Office staff: how they really work (13 Dec 2026)

Read-only study of the live Work pages and the last 30 days of live data. Nothing changed in the app.

## Who uses Work

- 18 people: Graphic Designers 4, Video Editors 2, HR 1, Accounts 1, Office Admin 1, Operation 2, plus some sales and telecallers.
- 1 person is marked "head". A head is not a role: there is no menu item for Team Work, only a "Team view" button on My Work.
- Each role lands somewhere different: staff on My Work, HR on HR Home, Accounts on People, Office Admin on Office, Operation on Ops. My Work is missing from some phone menus.

## What the numbers say (last 30 days)

| Fact | Number | What it means for design |
|---|---|---|
| Tasks made | 1,498 | About 50 a day across the team |
| Made automatically (daily duties) | 826 (55%) | Most work is a daily routine checklist, not projects |
| Work time per task | 9 min (median) | Tasks are small. Starting, stopping and ticking must be one tap |
| Timer runs per person per day | 14 | People switch jobs often. Switching must be instant |
| Timer runs under 5 minutes | 33% | Many jobs are tick-and-go |
| Finished the same day | 85% | "Today" is the screen that matters |
| Task due time set | 33% | Most tasks only have a day |
| Postponed | 0 times | Not used (drag-only, and missing on phones) |
| Steps used | 38 in total | Barely used |
| "Parts" per task | 1.04 | Not used; one task = one person in practice |
| Given to yourself | 1 in 3 | People log their own work as they go |
| Auto-stopped timers | 471 | Timers left running are common |
| Forgotten time added later | 189 (6%) | Needs to stay easy, with the head's OK |
| Busy hours | 10 AM to 7 PM, peak 10-11 AM | |

## Problems in the current pages

1. Four different "scores" with different weights. Pay uses one (tasks from others 20 + hours 50 + in by 10:15 30); the profile shows another (40/30/30, on time at 9:55).
2. "Salary slips" opens the sales performance page; the slip is at the bottom.
3. "Leave request" and "My Offer" open the same page.
4. Postpone only by dragging, so phones cannot postpone.
5. Buttons and chips 32-34 px (under 44 px).
6. Heads have no menu entry; overdue work needs 5 clicks per task.
7. "Ask for work" vs "New task" for the same thing.
8. Typing what you are doing quietly creates a task card.
9. The leave message says "admin will approve" but HR or the office approves.

## What the new design must do

1. Open on **Today**: one list, routine duties as a checklist, given work with due time, own work.
2. **One tap** to start, switch or finish. Ticking a routine duty finishes it without a timer.
3. The running job always visible at the top, with Pause and Done.
4. **One score**, the pay score, shown live with its 3 parts.
5. Board kept as a second view (To do, Doing, Done today). No Postponed column; "Later" is a button.
6. Postpone, reopen and send back as buttons, 44 px.
7. Salary slip, leave and hours on one "Me" page, office words only.
8. Heads get a menu item and can act on many late tasks at once.

## Live flow check (13 Dec 2026, read only: code + last 30 days of data)

Checked in data and NOT a problem: no timer runs twice; no request waits more than 2 days; the 46 "overlapping" time entries are idle claims whose time is held back from the timer, so nothing is counted twice.

| # | What breaks | Proof | Effect |
|---|---|---|---|
| 1 | Timer stops itself when the PC is idle (Windows agent), most at lunch | 407 stops in 30 days, 8 people, 148 of them at 1 PM; 196 restarted within 15 min, 210 followed by time added later | People restart all day and send time for the head to approve |
| 2 | Reopen keeps the old due date, so the job counts late in pay; 2-day limit is only in the app, not the server | 63 reopens in 30 days | Pay score can drop; an old month can change |
| 3 | Forgotten time for an earlier day is not shown on My Work | page loads today only (MyWorkV2) | Person cannot see if it was approved or declined |
| 4 | Profile "on time" = 9:55 and counts added time; pay = 10:15 and timer only | WorkProfileV2 vs work_office_score | Profile and pay disagree |
| 5 | A head can approve their own forgotten time and anyone's, not only their team | work_decide_time | 0 cases so far |
| 6 | Double tap on Start can make two task cards | latch never set in createCardAndStart | 1 case in 30 days |
| 7 | Hours from check-in shown when no timer, but pay counts only timer hours | MyWorkV2 attSecs vs work_office_score | HR 1 day in Dec |
| 8 | "Bring back" from Later keeps the old due date (late at once) | work_move_part | Postpone used once in 30 days |
| 9 | Failed forgotten-time send clears what was typed | MyWorkV2 manual form | Retyping |
| 10 | Evening "month so far" includes today; pay stops at yesterday; day estimate is a different formula | MyWorkV2 vs monthly_score | Numbers differ |
| 11 | Stale open work: 8 jobs past due, 3 over a week old (GSTR-3B due 21 Oct; 1 job with a person who has left) | work_task_parts | Late list never clears |
| 12 | Known: Salary slips opens sales performance; no Team Work menu for staff/accounts heads; postpone only by drag (not on phone); typing what you do creates a task | V2AppShell, WorkBoard, MyWorkV2 | Confusion |
