-- Phase 904: Telecaller training template with the 10 how-to videos (YouTube, Unlisted).
-- Hindi link in material_url, Gujarati in material_url_gu (Phase 900 / 903).
-- Idempotent: makes the template only if no active telecaller template exists,
-- adds each step only if that step_order is not already on the template.

BEGIN;

INSERT INTO onboarding_templates (role, name, kind, is_active, created_by)
SELECT 'telecaller', 'Telecaller training', 'joining', true,
       (SELECT id FROM users WHERE role = 'admin' ORDER BY created_at LIMIT 1)
WHERE NOT EXISTS (
  SELECT 1 FROM onboarding_templates WHERE role = 'telecaller' AND is_active
);

INSERT INTO onboarding_steps (template_id, step_order, title, owner, material_type, material_url, material_url_gu)
SELECT t.id, v.n, v.title, 'hire', 'link', 'https://youtu.be/' || v.hi, 'https://youtu.be/' || v.gu
FROM onboarding_templates t
CROSS JOIN (VALUES
  (1,  '01 - The app in 1 minute',          'AfbkDzrOjUA', 'rMctroCtSyI'),
  (2,  '02 - Start your day',               'JYj_eylr6FI', 'WImPm577Z10'),
  (3,  '03 - Today: who to call next',      'XFxh8gWWyt8', 'NWIW6BKVqDU'),
  (4,  '04 - After a call',                 'fuHJHoDviao', 'pnINngj51Ng'),
  (5,  '05 - WhatsApp',                     '9EIMJ7Y-ct4', 'iiwJGYyFUfs'),
  (6,  '06 - Follow-ups',                   'LU6Es-edNsw', 'd_Wmywih_g8'),
  (7,  '07 - Leads',                        'Q8mvBgVqWdY', 'biEJfIBQ1sc'),
  (8,  '08 - Make and send a quote',        '16QRyWmucVI', '1cljoWyP6BA'),
  (9,  '09 - Renewals, pay, calls, leave',  'mn5A3IaKD0A', '5ykIuVRbCnI'),
  (10, '10 - End your day',                 'F-3cpGzRKEU', '72N_y41wsIE')
) AS v(n, title, hi, gu)
WHERE t.role = 'telecaller' AND t.is_active
  AND NOT EXISTS (
    SELECT 1 FROM onboarding_steps s WHERE s.template_id = t.id AND s.step_order = v.n
  );

COMMIT;

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect 1 template, 10 steps, 10 with both links
SELECT t.name,
       count(s.id) AS steps,
       count(*) FILTER (WHERE s.material_url LIKE 'https://youtu.be/%' AND s.material_url_gu LIKE 'https://youtu.be/%') AS both_links
FROM onboarding_templates t
LEFT JOIN onboarding_steps s ON s.template_id = t.id
WHERE t.role = 'telecaller' AND t.is_active
GROUP BY t.name;
