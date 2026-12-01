-- Phase 752 - storage for the Android emulator check (see supabase/functions/smoke-capture).
-- Test data only: what the app under test sent, kept 2 days. No staff data. Idempotent.
CREATE TABLE IF NOT EXISTS public.smoke_captures (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run        text NOT NULL,
  kind       text NOT NULL,
  body       jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS smoke_captures_run_idx ON public.smoke_captures (run, created_at);
ALTER TABLE public.smoke_captures ENABLE ROW LEVEL SECURITY;   -- no policies: only the test endpoint (service role) uses it
REVOKE ALL ON public.smoke_captures FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';

-- VERIFY
SELECT has_table_privilege('authenticated', 'public.smoke_captures', 'SELECT')::int AS client_read_expect_0,
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.smoke_captures'::regclass)::int AS rls_expect_1;
