-- Phase 918 - travel claims are decided by Accounts only (owner decision 17 Dec 2026: "Diya only").
-- HR keeps READ on daily_ta (daily_ta_hr_read, unchanged) and gets READ on ta_da_requests;
-- HR loses UPDATE on daily_ta and write on ta_da_requests. Admin / co_owner / accounts /
-- office_admin / sales-head RPC paths and the rep's own claim rows are untouched.
-- RE-RUN WARNING: supabase_hr_backoffice_grant.sql, supabase_phase604_rls_initplan_and_dup_index.sql
-- and supabase_phase667_hr_fixes.sql recreate the HR write policies. If any of them is re-run,
-- re-run this file after it.
BEGIN;
DROP POLICY IF EXISTS daily_ta_hr_update ON public.daily_ta;
DROP POLICY IF EXISTS ta_da_requests_hr_all ON public.ta_da_requests;
DROP POLICY IF EXISTS ta_da_requests_hr_read ON public.ta_da_requests;
CREATE POLICY ta_da_requests_hr_read ON public.ta_da_requests
  FOR SELECT USING ((SELECT get_my_role()) = 'hr');
COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY: expect hr_write_policies = 0, hr_read_policies = 2
SELECT count(*) FILTER (WHERE cmd <> 'SELECT') AS hr_write_policies,
       count(*) FILTER (WHERE cmd = 'SELECT')  AS hr_read_policies
FROM pg_policies
WHERE tablename IN ('daily_ta','ta_da_requests') AND policyname LIKE '%hr%';
