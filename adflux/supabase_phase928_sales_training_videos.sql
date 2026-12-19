-- Phase 928: Sales executive training gets the 10 sales how-to videos (YouTube, Unlisted).
-- Added as new steps 11-20 after the 12 HR steps; Hindi link in material_url, Gujarati in material_url_gu
-- (same as Phase 904 for telecallers). trg_onboarding_step_seed_runs copies them into ACTIVE runs only,
-- so the 7 finished runs stay complete.
-- Idempotent: a step is added only if the template does not already have that Hindi link.

BEGIN;

INSERT INTO onboarding_steps (template_id, step_order, title, owner, material_type, material_url, material_url_gu)
SELECT 'dfea0e76-3fab-4e7b-adb9-e678ec7b8cda'::uuid, v.n, v.title, 'hire', 'link',
       'https://youtu.be/' || v.hi, 'https://youtu.be/' || v.gu
FROM (VALUES
  (11, 'Video 01 - The app in 1 minute',         'PUwYS6O4KFA', 'OGg39zy07mU'),
  (12, 'Video 02 - Start your day',              'iag2LUQCc3A', 'uybl9yZZGj4'),
  (13, 'Video 03 - Today: what to do next',      'A7MsSkTLtTo', 'HjRLjBwom2E'),
  (14, 'Video 04 - The meeting',                 'iw6m7mqH_C4', 'c5GL2gTNy_o'),
  (15, 'Video 05 - After a call',                'ftFRRB4zQCA', 'LcoV0_na2yI'),
  (16, 'Video 06 - Follow-ups',                  'CfznA-HZgoI', 'xb5ILhsKWpM'),
  (17, 'Video 07 - Leads and a new lead',        'E0iY9TNgORQ', 'tIdIThxGSKw'),
  (18, 'Video 08 - Make and send a quote',       'Kik1_PaNCcY', 'U3eN-eH0uJg'),
  (19, 'Video 09 - Route, pay, calls, leave',    'XUFNKv7VjUc', 'DDwlTD77tHc'),
  (20, 'Video 10 - End your day',                'ZRUzSnNzWAs', 'D_BLgtvJzGU')
) AS v(n, title, hi, gu)
WHERE EXISTS (SELECT 1 FROM onboarding_templates t WHERE t.id = 'dfea0e76-3fab-4e7b-adb9-e678ec7b8cda')
  AND NOT EXISTS (
    SELECT 1 FROM onboarding_steps s
    WHERE s.template_id = 'dfea0e76-3fab-4e7b-adb9-e678ec7b8cda'
      AND s.material_url = 'https://youtu.be/' || v.hi
  );

COMMIT;

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect videos = 10, both_links = 10, finished_runs = 7 (still complete)
SELECT
  (SELECT count(*) FROM onboarding_steps WHERE template_id = 'dfea0e76-3fab-4e7b-adb9-e678ec7b8cda' AND title LIKE 'Video __ - %') AS videos,
  (SELECT count(*) FROM onboarding_steps WHERE template_id = 'dfea0e76-3fab-4e7b-adb9-e678ec7b8cda'
     AND material_url LIKE 'https://youtu.be/%' AND material_url_gu LIKE 'https://youtu.be/%') AS both_links,
  (SELECT count(*) FROM onboarding_runs WHERE template_id = 'dfea0e76-3fab-4e7b-adb9-e678ec7b8cda' AND status = 'complete') AS finished_runs;
