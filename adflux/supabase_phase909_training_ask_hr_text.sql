-- Phase 909 (17-12-2026): company-rules training step pointed staff to "the Roles page",
-- which only HR can open. Same line now says to ask HR. Text only; idempotent.
UPDATE public.onboarding_steps
   SET description = replace(description,
         '- Exact numbers for your role are on the Roles page. Ask HR if anything is not clear.',
         '- Ask HR for the exact numbers for your role, or if anything is not clear.')
 WHERE description LIKE '%Exact numbers for your role are on the Roles page%';

-- VERIFY: expect roles_page_left = 0, ask_hr_rows = 10
SELECT (SELECT count(*) FROM public.onboarding_steps WHERE description LIKE '%Roles page%') AS roles_page_left,
       (SELECT count(*) FROM public.onboarding_steps WHERE description LIKE '%Ask HR for the exact numbers%') AS ask_hr_rows;
