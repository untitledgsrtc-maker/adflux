-- supabase_phase903_hr_people_papers.sql (15-12-2026)
-- Owner picked "Blockers 1-4" on 15-12-2026 (HR walk-through as Riya).
-- Staff who joined before the app (no hr_offers row) had nowhere to keep Aadhaar, PAN, bank and
-- emergency contact. These columns hold them on hr_people. The person file shows hr_people first,
-- then the offer. RLS unchanged: hr_people_hr_all (admin / co_owner / hr) already covers new columns.
-- Card photos go to the existing hr-offer-pii bucket at staff-<user_id>/pan|aadhaar/<ts>.jpg
-- (its insert policy already allows HR for the pan / aadhaar folders).

BEGIN;

ALTER TABLE public.hr_people ADD COLUMN IF NOT EXISTS aadhaar_card_path       text;
ALTER TABLE public.hr_people ADD COLUMN IF NOT EXISTS pan_card_path           text;
ALTER TABLE public.hr_people ADD COLUMN IF NOT EXISTS bank_name               text;
ALTER TABLE public.hr_people ADD COLUMN IF NOT EXISTS bank_account_number     text;
ALTER TABLE public.hr_people ADD COLUMN IF NOT EXISTS bank_ifsc               text;
ALTER TABLE public.hr_people ADD COLUMN IF NOT EXISTS emergency_contact_name  text;
ALTER TABLE public.hr_people ADD COLUMN IF NOT EXISTS emergency_contact_rel   text;
ALTER TABLE public.hr_people ADD COLUMN IF NOT EXISTS emergency_contact_phone text;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect new_cols = 8, rls_on = true
SELECT
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'hr_people'
     AND column_name IN ('aadhaar_card_path','pan_card_path','bank_name','bank_account_number','bank_ifsc',
                         'emergency_contact_name','emergency_contact_rel','emergency_contact_phone')) AS new_cols,
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.hr_people'::regclass) AS rls_on;
