-- Phase 882: HR Hiring call note needs a time for "Interview on" / "Call again at".
-- One nullable column on hr_candidates. Nothing existing reads or writes it (additive, section 45).
-- Used by /h/hiring: the "At a set time today" group, "Interview · Mon 15 Dec, 11 AM" lines.

BEGIN;

ALTER TABLE public.hr_candidates ADD COLUMN IF NOT EXISTS next_at timestamptz;

COMMENT ON COLUMN public.hr_candidates.next_at IS
  'Interview time (stage interview) or call-back time (stage applied). Set by the HR call note. Phase 882.';

COMMIT;

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect 1 row, data_type = timestamp with time zone, is_nullable = YES
-- SELECT column_name, data_type, is_nullable FROM information_schema.columns
--  WHERE table_schema='public' AND table_name='hr_candidates' AND column_name='next_at';
