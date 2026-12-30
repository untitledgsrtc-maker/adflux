-- Phase 961 (30 Dec 2026): accounts (Diya) can VIEW leave (needed for pay) but can no longer
-- add, change, approve or delete anyone's leave. Owner decision 30 Dec 2026.
-- Replaces the Phase 182 FOR ALL policy. Her own leave request still works through
-- leaves_self_request / leaves_self_withdraw (unchanged). Idempotent.
BEGIN;
DROP POLICY IF EXISTS leaves_accounts_all ON public.leaves;
DROP POLICY IF EXISTS leaves_accounts_read ON public.leaves;
CREATE POLICY leaves_accounts_read ON public.leaves
  FOR SELECT USING ((SELECT public.get_my_role()) = 'accounts');
COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY: expect accounts_all = 0, accounts_read = 1 with cmd 'r'
SELECT polname, polcmd FROM pg_policy
 WHERE polrelid = 'public.leaves'::regclass AND polname LIKE 'leaves_accounts%';
