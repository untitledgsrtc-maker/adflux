-- Phase 924 (18-12-2026): new role "Tele Sales Executive", works like Telecaller (owner yes).
-- Copies the Telecaller designation row: telecaller login + team, incentive 30%, 50 calls a day, travel off.
INSERT INTO public.designations (name, auth_role, team_role, default_monthly_salary, has_incentive, default_variable_pct,
  default_min_calls, default_min_quotes, default_min_followups, display_order, is_active, notes,
  default_allow_ta, default_allow_da, default_allow_hotel, default_allow_other)
SELECT 'Tele Sales Executive', auth_role, team_role, 0, has_incentive, default_variable_pct,
  default_min_calls, default_min_quotes, default_min_followups, 95, true, 'Phase 924: sells by phone; same rules as Telecaller.',
  default_allow_ta, default_allow_da, default_allow_hotel, default_allow_other
FROM public.designations WHERE name = 'Telecaller'
  AND NOT EXISTS (SELECT 1 FROM public.designations WHERE name = 'Tele Sales Executive');

-- VERIFY: expect 1 row, telecaller / telecaller / 50 / true
SELECT name, auth_role, team_role, default_min_calls, has_incentive, default_allow_ta FROM public.designations WHERE name = 'Tele Sales Executive';
