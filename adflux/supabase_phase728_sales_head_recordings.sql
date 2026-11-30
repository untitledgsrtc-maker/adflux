-- Phase 728 - the sales head can also play call recordings (owner, 30-11-2026).
-- Replaces the Phase 720 read policy on the private call-recordings bucket.
-- He only ever gets a recording's path from a call row he can already see
-- (call_logs row rules are unchanged). Idempotent.
DROP POLICY IF EXISTS call_recordings_admin_read ON storage.objects;
CREATE POLICY call_recordings_admin_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'call-recordings'
         AND ((SELECT public.get_my_role()) IN ('admin','co_owner') OR (SELECT public.is_sales_head())));

-- VERIFY: the policy names the sales head.
SELECT (pg_get_expr(polqual, polrelid) LIKE '%is_sales_head%')::int AS sales_head_expect_1
  FROM pg_policy WHERE polname = 'call_recordings_admin_read';
