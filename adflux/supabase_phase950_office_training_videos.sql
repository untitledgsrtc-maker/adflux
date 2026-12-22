-- Phase 950: office training gets the 6 office how-to videos (YouTube, Unlisted).
-- Three checklists: Graphic Designer, Video Editor, Office team. Their joiners get a 'staff' login, which opens
-- the new /o pages shown in the videos. HR, Accounts, Office Admin and Office Boy are left out on purpose.
-- Added after each checklist's own steps; Hindi link in material_url, Gujarati in material_url_gu (same as Phase 928).
-- Idempotent: a step is added only if that checklist does not already have that Hindi link.

BEGIN;

INSERT INTO onboarding_steps (template_id, step_order, title, owner, material_type, material_url, material_url_gu)
SELECT t.id, m.last_step + v.n, v.title, 'hire', 'link',
       'https://youtu.be/' || v.hi, 'https://youtu.be/' || v.gu
FROM onboarding_templates t
CROSS JOIN LATERAL (
  SELECT COALESCE(max(s.step_order), 0) AS last_step FROM onboarding_steps s
  WHERE s.template_id = t.id AND s.title NOT LIKE 'Video __ - %'
) m
CROSS JOIN (VALUES
  (1, 'Video 01 - The app in 1 minute',          'r6jTOGJkYdM', 'dLqxwHlUm-E'),
  (2, 'Video 02 - Start, pause, finish a job',   '-Rf7f27gpH4', 'Zc6VftL7jJ8'),
  (3, 'Video 03 - Lunch and Still working?',     'UtFf9sPlFDw', 'GyUfPq0C6CQ'),
  (4, 'Video 04 - Ask someone, job details',     '1ltvAFLO70g', 'J00m6DfsNJI'),
  (5, 'Video 05 - My hours and forgotten time',  '0Il2xjOuaS8', 'bpEPGUj5O28'),
  (6, 'Video 06 - End your day and Me',          '1OfNYhfYnnU', '4iWiKJlzp3c')
) AS v(n, title, hi, gu)
WHERE t.role IN ('designer', 'video_editor', 'staff') AND t.kind = 'joining' AND t.is_active
  AND NOT EXISTS (
    SELECT 1 FROM onboarding_steps s
    WHERE s.template_id = t.id AND s.material_url = 'https://youtu.be/' || v.hi
  );

COMMIT;

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect 3 rows (designer, staff, video_editor), each videos = 6, both_links = 6; own_steps 6 / 4 / 6
SELECT t.role,
  count(*) FILTER (WHERE s.title LIKE 'Video __ - %') AS videos,
  count(*) FILTER (WHERE s.material_url LIKE 'https://youtu.be/%' AND s.material_url_gu LIKE 'https://youtu.be/%') AS both_links,
  count(*) FILTER (WHERE s.title NOT LIKE 'Video __ - %') AS own_steps
FROM onboarding_templates t JOIN onboarding_steps s ON s.template_id = t.id
WHERE t.role IN ('designer', 'video_editor', 'staff') AND t.kind = 'joining'
GROUP BY t.role ORDER BY t.role;
