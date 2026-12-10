-- ============================================================================
-- supabase_phase816_devang_to_sales.sql  (10-12-2026, owner decision)
-- ============================================================================
-- Devang: Sales Head -> Sr. Sales Executive (role stays 'sales', team_role
-- 'sales_manager' -> 'sales'). His 6 reports (Mayur, Salpesh, Kirti, Rima,
-- Aayushi, Aarti) now report to Brijesh (admin).
-- Score: 1-10 Dec keeps the stored head score (team average, 69.9%); from
-- 11 Dec compute_daily_score uses his own meetings (sales rule). No recompute.
-- Pay: no incentive_override_pct on his profile, so no override is lost.
-- Side effect: with no active sales_manager left, users_auto_team_head no longer
-- auto-assigns a manager to new Private sales/telecaller hires.
-- Why by SQL: the Edit Member form never changes team_role unless role changes,
-- and HR's role box is locked by design (Phase 581).
-- ============================================================================
BEGIN;

UPDATE public.users
   SET manager_id = 'f912a6fa-a4be-495d-89ad-54f0bb5b3961'          -- Brijesh
 WHERE manager_id = '98c7c578-1426-4ab6-916d-e79a89bef9bd';         -- Devang

UPDATE public.users
   SET team_role = 'sales', designation = 'Sr. Sales Executive'
 WHERE id = '98c7c578-1426-4ab6-916d-e79a89bef9bd'
   AND team_role = 'sales_manager';

COMMIT;

-- VERIFY:
-- SELECT team_role, designation FROM users WHERE id='98c7c578-1426-4ab6-916d-e79a89bef9bd';  -- sales, Sr. Sales Executive
-- SELECT count(*) FROM users WHERE manager_id='98c7c578-1426-4ab6-916d-e79a89bef9bd';        -- 0
