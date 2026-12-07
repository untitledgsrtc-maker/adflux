-- supabase_phase800_monday_meeting.sql
-- Monday meeting (HR): thank-yous + one-on-ones. Replaces HR's Excel sheet.
-- Additive only: 3 NEW tables, no trigger, no change to any existing table (CLAUDE.md §45).
--
-- thank_yous            one thank-you said in the meeting (who thanked + reason)
-- thank_you_recipients  who was thanked: a person (user_id) OR a whole team (team_role, counted once)
-- one_on_ones           HR's one-on-one notes: issue / solution / open-resolved / remarks
--
-- Access:
--   thank-yous   read: every logged-in user (staff will see their own thanks later)
--                write: hr + admin only
--   one-on-ones  read + write: hr + admin only (private; co_owner is govt-scoped, §42)
-- NULL-role guard: COALESCE(get_my_role(),'') so a JWT-less call never slips past (§41).

CREATE TABLE IF NOT EXISTS public.thank_yous (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_date  date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date,
  from_user_id  uuid NOT NULL REFERENCES public.users(id),
  reason        text NOT NULL CHECK (length(btrim(reason)) > 0),
  created_by    uuid DEFAULT auth.uid() REFERENCES public.users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS thank_yous_date_idx ON public.thank_yous (meeting_date);

CREATE TABLE IF NOT EXISTS public.thank_you_recipients (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thank_you_id  uuid NOT NULL REFERENCES public.thank_yous(id) ON DELETE CASCADE,
  user_id       uuid REFERENCES public.users(id),
  team_role     text,
  CONSTRAINT thank_you_recipient_one_kind CHECK ((user_id IS NULL) <> (team_role IS NULL))
);
CREATE INDEX IF NOT EXISTS thank_you_recipients_ty_idx ON public.thank_you_recipients (thank_you_id);
CREATE INDEX IF NOT EXISTS thank_you_recipients_user_idx ON public.thank_you_recipients (user_id);

CREATE TABLE IF NOT EXISTS public.one_on_ones (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES public.users(id),
  meeting_date  date NOT NULL,
  has_issue     boolean NOT NULL DEFAULT false,
  issue         text,
  solution      text,
  status        text CHECK (status IN ('open', 'resolved')),
  resolved_at   timestamptz,
  remarks       text,
  created_by    uuid DEFAULT auth.uid() REFERENCES public.users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT one_on_ones_one_per_day UNIQUE (user_id, meeting_date)
);
CREATE INDEX IF NOT EXISTS one_on_ones_date_idx ON public.one_on_ones (meeting_date);

ALTER TABLE public.thank_yous           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.thank_you_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.one_on_ones          ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS thank_yous_read ON public.thank_yous;
CREATE POLICY thank_yous_read ON public.thank_yous FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS thank_yous_hr_write ON public.thank_yous;
CREATE POLICY thank_yous_hr_write ON public.thank_yous FOR ALL TO authenticated
  USING (COALESCE(public.get_my_role(), '') IN ('hr', 'admin'))
  WITH CHECK (COALESCE(public.get_my_role(), '') IN ('hr', 'admin'));

DROP POLICY IF EXISTS thank_you_recipients_read ON public.thank_you_recipients;
CREATE POLICY thank_you_recipients_read ON public.thank_you_recipients FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS thank_you_recipients_hr_write ON public.thank_you_recipients;
CREATE POLICY thank_you_recipients_hr_write ON public.thank_you_recipients FOR ALL TO authenticated
  USING (COALESCE(public.get_my_role(), '') IN ('hr', 'admin'))
  WITH CHECK (COALESCE(public.get_my_role(), '') IN ('hr', 'admin'));

DROP POLICY IF EXISTS one_on_ones_hr_all ON public.one_on_ones;
CREATE POLICY one_on_ones_hr_all ON public.one_on_ones FOR ALL TO authenticated
  USING (COALESCE(public.get_my_role(), '') IN ('hr', 'admin'))
  WITH CHECK (COALESCE(public.get_my_role(), '') IN ('hr', 'admin'));

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect tables = 3, policies = 5, rls_on = 3
SELECT
  (SELECT count(*) FROM pg_tables WHERE schemaname = 'public'
     AND tablename IN ('thank_yous', 'thank_you_recipients', 'one_on_ones')) AS tables,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public'
     AND tablename IN ('thank_yous', 'thank_you_recipients', 'one_on_ones')) AS policies,
  (SELECT count(*) FROM pg_class WHERE relname IN ('thank_yous', 'thank_you_recipients', 'one_on_ones')
     AND relrowsecurity) AS rls_on;
