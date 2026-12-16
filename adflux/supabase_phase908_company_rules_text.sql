-- Phase 908: the text of the "Company rules: timings, leave, pay" training step.
-- Two versions: sales + telecalling, and office + operations. Rules copied from what the
-- app runs today (Roles page, head checklist 9:50 meeting, timer, leave cut ÷ 30).
-- HR can edit it later on Training steps by role. Idempotent: plain UPDATE.

UPDATE public.onboarding_steps s
   SET description = $t$YOUR DAY
- Come by 9:30 and tap Start day in the app when you arrive. After 11:30 it is a half day. No check-in by 8:30 PM is absent.
- 9:50 morning meeting with your head. Field sales: say the 3 meetings you will do today.
- Keep the phone set: location "Allow all the time", battery "Unrestricted", notifications on. Otherwise your km and reminders are lost.
- After 7 PM: tap "Share day report", send it to your team's WhatsApp group, then check out.
- Sunday is off. Saturday is a working day.

WHAT COUNTS
- Sales: only meetings done count. A meeting booked for later does not.
- Telecalling: only answered calls of 10 seconds or more count.
- Your target, score and incentive are on your Dashboard and My Pay.

LEAVE
- Ask for leave in the app, before the day. Not on WhatsApp.
- Today every approved leave day cuts salary ÷ 30, paid or unpaid.
- From April 2027: after 12 months of work, the first 6 leave days each April-March year are free.

PAY
- 70% fixed + 30% variable. Your score decides the variable part.

OTHER
- Probation is 6 months. Notice: 15 days in probation, 30 days after.
- Every Monday: team meeting, and a short one-on-one with HR.
- Exact numbers for your role are on the Roles page. Ask HR if anything is not clear.$t$
  FROM public.onboarding_templates t
 WHERE s.template_id = t.id AND t.kind = 'joining' AND t.is_active
   AND t.role IN ('sales', 'telecaller')
   AND s.title = 'Company rules: timings, leave, pay';

UPDATE public.onboarding_steps s
   SET description = $t$YOUR DAY
- Come by 10:15 and check in on the app when you arrive. After 12:00 it is a half day. No check-in all day is absent. (Pay cuts for this start with January 2027 pay.)
- Your work comes as tasks in My Work. Run the timer while you work. It stops by itself at 9:30 PM.
- Forgot to run the timer? Use "Add forgotten time" and pick AM or PM carefully. Your head approves it.
- End of day: share your day report from My Work to your team's WhatsApp group.
- Sunday is off. Saturday is a working day.

LEAVE
- Ask for leave in the app, before the day. Not on WhatsApp.
- Today every approved leave day cuts salary ÷ 30, paid or unpaid.
- From April 2027: after 12 months of work, the first 6 leave days each April-March year are free.

PAY
- 70% fixed + 30% variable. Your score decides the variable part. How your score is counted is in the next steps.

OTHER
- Probation is 6 months.
- Every Monday: team meeting, and a short one-on-one with HR.
- Exact numbers for your role are on the Roles page. Ask HR if anything is not clear.$t$
  FROM public.onboarding_templates t
 WHERE s.template_id = t.id AND t.kind = 'joining' AND t.is_active
   AND t.role NOT IN ('sales', 'telecaller')
   AND s.title = 'Company rules: timings, leave, pay';

-- VERIFY: 10 rows, every Company rules step has text over 600 characters.
-- SELECT t.role, length(s.description) FROM onboarding_steps s JOIN onboarding_templates t ON t.id = s.template_id
--  WHERE s.title = 'Company rules: timings, leave, pay' ORDER BY 1;
