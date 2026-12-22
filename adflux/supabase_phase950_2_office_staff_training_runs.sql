-- Phase 950.2: the 6 current office staff get their training list (owner OK, 22 Dec 2026), so they see the office videos in the app.
-- Same rule as create_onboarding_run (job list first, else login type); that RPC needs a signed-in admin, so it is written out here.
-- Idempotent: one run per person (user_id is unique), one progress row per step.

BEGIN;

INSERT INTO onboarding_runs (user_id, template_id, created_by)
SELECT u.id, t.id, 'f912a6fa-a4be-495d-89ad-54f0bb5b3961'::uuid
FROM users u
CROSS JOIN LATERAL (
  SELECT x.id FROM onboarding_templates x
  WHERE x.role IN (u.team_role, u.role) AND x.kind = 'joining' AND x.is_active
  ORDER BY (x.role = u.team_role) DESC, x.created_at DESC LIMIT 1
) t
WHERE u.id IN (
  'eacc2d08-7ec5-4c52-a813-a82c87ff3bd9',  -- Akshar
  'd1bebb9b-c2f5-4995-bb08-abc5d91eedc6',  -- Piyush
  '38d13e9e-1dbf-4a83-9263-c9be2fdb76cb',  -- Khushbu
  '912d6614-4e88-43ad-bcb2-901367881982',  -- Renuka
  'cb3ab8ec-d911-487a-a660-a9a1e1fa55ac',  -- Dikshita
  '541a127a-09f1-45b8-ad5c-e0bfb4fdc0af'   -- Safika
) AND u.is_active AND u.role = 'staff'
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO onboarding_progress (run_id, step_id)
SELECT r.id, s.id
FROM onboarding_runs r
JOIN users u ON u.id = r.user_id AND u.role = 'staff' AND u.is_active
JOIN onboarding_steps s ON s.template_id = r.template_id AND s.is_active
WHERE r.status = 'active'
ON CONFLICT (run_id, step_id) DO NOTHING;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect 6 rows, each status active, steps 12, videos 6, done 0 (done grows as they tick)
SELECT u.name, t.name AS list, r.status, count(p.id) AS steps,
  count(*) FILTER (WHERE s.title LIKE 'Video __ - %' AND s.material_url IS NOT NULL AND s.material_url_gu IS NOT NULL) AS videos,
  count(*) FILTER (WHERE p.status = 'done') AS done,
  count(*) FILTER (WHERE s.owner <> 'hire') AS office_ticks
FROM onboarding_runs r JOIN users u ON u.id = r.user_id JOIN onboarding_templates t ON t.id = r.template_id
JOIN onboarding_progress p ON p.run_id = r.id JOIN onboarding_steps s ON s.id = p.step_id
WHERE u.role = 'staff' GROUP BY 1, 2, 3 ORDER BY 1;
