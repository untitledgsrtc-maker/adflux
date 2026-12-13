-- supabase_phase880_hr_people_fields.sql  (13-12-2026)
-- New HR pages (design hr_simple.html, plan docs/superpowers/plans/2026-12-13-hr-module.md Task 0).
-- Additive only: new tables + 2 widened checks + 1 new column. No change to users, no trigger on a hot table.
--   hr_people           HR-only facts per person: joined, left, probation (kept off users so staff
--                       cannot edit them on their own row and HR needs no write on users)
--   person_notes        notes and talks about a person; only hr / admin / co_owner read them
--   hr_change_requests  pay / role / manager change asked by HR; only admin / co_owner approve
--   hr_jobs             Open jobs tab
--   hr_candidates.referred_by, onboarding_templates.kind (joining | leaving),
--   hr_offers.status += declined, no_show
-- Profile photo reuses users.profile_image_url (exists, Phase 87.5).

BEGIN;

CREATE TABLE IF NOT EXISTS public.hr_people (
  user_id            uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  joined_on          date,
  left_on            date,
  left_reason        text,
  probation_until    date,
  probation_decision text CHECK (probation_decision IN ('confirmed','extended','let_go')),
  updated_by         uuid DEFAULT auth.uid() REFERENCES public.users(id),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.person_notes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind       text NOT NULL DEFAULT 'note' CHECK (kind IN ('note','talk')),
  body       text NOT NULL CHECK (length(trim(body)) > 0),
  for_owner  boolean NOT NULL DEFAULT false,
  created_by uuid DEFAULT auth.uid() REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS person_notes_user_idx ON public.person_notes (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.hr_change_requests (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  new_role       text,
  new_salary     numeric(12,2) CHECK (new_salary IS NULL OR new_salary >= 0),
  new_manager_id uuid REFERENCES public.users(id),
  from_date      date NOT NULL,
  note           text,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  asked_by       uuid DEFAULT auth.uid() REFERENCES public.users(id),
  decided_by     uuid REFERENCES public.users(id),
  decided_at     timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (new_role IS NOT NULL OR new_salary IS NOT NULL OR new_manager_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS hr_change_requests_user_idx ON public.hr_change_requests (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.hr_jobs (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title      text NOT NULL,
  city       text,
  need       int NOT NULL DEFAULT 1 CHECK (need > 0),
  posted_on  date,
  site       text,
  is_open    boolean NOT NULL DEFAULT true,
  created_by uuid DEFAULT auth.uid() REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.hr_candidates ADD COLUMN IF NOT EXISTS referred_by text;
ALTER TABLE public.onboarding_templates ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'joining';
ALTER TABLE public.onboarding_templates DROP CONSTRAINT IF EXISTS onboarding_templates_kind_check;
ALTER TABLE public.onboarding_templates ADD CONSTRAINT onboarding_templates_kind_check CHECK (kind IN ('joining','leaving'));

ALTER TABLE public.hr_offers DROP CONSTRAINT IF EXISTS hr_offers_status_check;
ALTER TABLE public.hr_offers ADD CONSTRAINT hr_offers_status_check CHECK (status = ANY (ARRAY[
  'draft','pending_approval','approved','sent','filled','accepted','converted_to_user','cancelled','declined','no_show']));

-- Only admin / co_owner decide a change request, and a decided request is locked for everyone else
-- (no editing the pay after approval, no flipping back, no delete). Stamps who decided and when.
CREATE OR REPLACE FUNCTION public.hr_change_request_decide_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE v text := public.get_my_role(); owner_ok boolean := v IS NOT NULL AND v IN ('admin','co_owner');
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'pending' AND NOT owner_ok THEN RAISE EXCEPTION 'A decided pay or role change cannot be deleted'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status <> 'pending' AND NOT owner_ok THEN
    RAISE EXCEPTION 'This pay or role change is already decided';
  END IF;
  IF NEW.status IN ('approved','rejected') AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
    IF NOT owner_ok THEN RAISE EXCEPTION 'Only the owner can approve or reject a pay or role change'; END IF;
    NEW.decided_by := auth.uid();
    NEW.decided_at := now();
  ELSIF TG_OP = 'INSERT' THEN
    NEW.decided_by := NULL; NEW.decided_at := NULL;
  ELSE
    NEW.decided_by := OLD.decided_by; NEW.decided_at := OLD.decided_at;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_hr_change_request_decide ON public.hr_change_requests;
CREATE TRIGGER trg_hr_change_request_decide BEFORE INSERT OR UPDATE OR DELETE ON public.hr_change_requests
  FOR EACH ROW EXECUTE FUNCTION public.hr_change_request_decide_guard();

-- RLS: hr / admin / co_owner only (the person themself cannot read these).
ALTER TABLE public.hr_people          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.person_notes       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_change_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_jobs            ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hr_people_hr_all ON public.hr_people;
CREATE POLICY hr_people_hr_all ON public.hr_people FOR ALL
  USING ((SELECT public.get_my_role()) = ANY (ARRAY['admin','co_owner','hr']))
  WITH CHECK ((SELECT public.get_my_role()) = ANY (ARRAY['admin','co_owner','hr']));
DROP POLICY IF EXISTS person_notes_hr_all ON public.person_notes;
CREATE POLICY person_notes_hr_all ON public.person_notes FOR ALL
  USING ((SELECT public.get_my_role()) = ANY (ARRAY['admin','co_owner','hr']))
  WITH CHECK ((SELECT public.get_my_role()) = ANY (ARRAY['admin','co_owner','hr']));
DROP POLICY IF EXISTS hr_change_requests_hr_all ON public.hr_change_requests;
CREATE POLICY hr_change_requests_hr_all ON public.hr_change_requests FOR ALL
  USING ((SELECT public.get_my_role()) = ANY (ARRAY['admin','co_owner','hr']))
  WITH CHECK ((SELECT public.get_my_role()) = ANY (ARRAY['admin','co_owner','hr']));
DROP POLICY IF EXISTS hr_jobs_hr_all ON public.hr_jobs;
CREATE POLICY hr_jobs_hr_all ON public.hr_jobs FOR ALL
  USING ((SELECT public.get_my_role()) = ANY (ARRAY['admin','co_owner','hr']))
  WITH CHECK ((SELECT public.get_my_role()) = ANY (ARRAY['admin','co_owner','hr']));

-- Joined date from the signed offer (latest offer per person). HR fills the rest.
INSERT INTO public.hr_people (user_id, joined_on, updated_by)
SELECT DISTINCT ON (o.converted_user_id) o.converted_user_id, o.joining_date, NULL
  FROM public.hr_offers o
  JOIN public.users u ON u.id = o.converted_user_id
 WHERE o.converted_user_id IS NOT NULL
 ORDER BY o.converted_user_id, o.created_at DESC
ON CONFLICT (user_id) DO NOTHING;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect tables 4, policies 4, offer_check_ok true, kind_col 1, referred_col 1, trigger 1
SELECT
  (SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tablename IN ('hr_people','person_notes','hr_change_requests','hr_jobs')) AS tables,
  (SELECT count(*) FROM pg_policies WHERE tablename IN ('hr_people','person_notes','hr_change_requests','hr_jobs')) AS policies,
  (SELECT pg_get_constraintdef(oid) ~ 'draft.*pending_approval.*approved.*sent.*filled.*accepted.*converted_to_user.*cancelled.*declined.*no_show' FROM pg_constraint WHERE conname='hr_offers_status_check') AS offer_check_ok,
  (SELECT count(*) FROM information_schema.columns WHERE table_name='onboarding_templates' AND column_name='kind') AS kind_col,
  (SELECT count(*) FROM information_schema.columns WHERE table_name='hr_candidates' AND column_name='referred_by') AS referred_col,
  (SELECT count(*) FROM pg_trigger WHERE tgname='trg_hr_change_request_decide') AS trigger,
  (SELECT count(*) FROM public.hr_people WHERE joined_on IS NOT NULL) AS joined_backfilled;
