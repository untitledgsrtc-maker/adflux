-- Phase 891 - two small HR additions (NOT applied; owner's yes needed).
--   1. HR can put a photo on someone else's file (today only the person themself or admin / co_owner can).
--      Storage: hr may upload into user-avatars/<that person's id>/... ; the photo link is set through
--      hr_set_profile_photo (HR has no write on users; same owner/self ceiling as set_user_active).
--   2. hr_day_reports: one row per person per day when the evening report is shared from the Me page,
--      so "did she send it?" can be answered. Own insert/update; hr + admin read.
-- Additive only: no existing policy, function or table changes. Nothing on a hot path.
BEGIN;

DROP POLICY IF EXISTS user_avatars_hr_insert ON storage.objects;
CREATE POLICY user_avatars_hr_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'user-avatars' AND public.get_my_role() = 'hr'
    AND (storage.foldername(name))[1] <> auth.uid()::text
    -- objects.name, not name: inside the subquery a bare name means users.name
    AND EXISTS (SELECT 1 FROM public.users u WHERE u.id::text = (storage.foldername(objects.name))[1])
    AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id::text = (storage.foldername(objects.name))[1] AND u.role IN ('admin','co_owner')));

CREATE OR REPLACE FUNCTION public.hr_set_profile_photo(p_user_id uuid, p_url text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_caller text := public.get_my_role(); v_target text;
BEGIN
  IF v_caller IS NULL OR v_caller NOT IN ('admin','co_owner','hr') THEN
    RAISE EXCEPTION 'Only admin / co_owner / HR can set a photo' USING ERRCODE = '42501';
  END IF;
  SELECT role INTO v_target FROM public.users WHERE id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found'; END IF;
  IF v_caller = 'hr' AND (v_target IN ('admin','co_owner') OR p_user_id = auth.uid()) THEN
    RAISE EXCEPTION 'HR cannot change this photo' USING ERRCODE = '42501';
  END IF;
  IF p_url IS NOT NULL AND p_url NOT LIKE 'https://%.supabase.co/storage/v1/object/public/user-avatars/' || p_user_id::text || '/%' THEN
    RAISE EXCEPTION 'Photo must be in this person''s folder';
  END IF;
  UPDATE public.users SET profile_image_url = p_url WHERE id = p_user_id;
END $$;
REVOKE ALL ON FUNCTION public.hr_set_profile_photo(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hr_set_profile_photo(uuid, text) TO authenticated;

CREATE TABLE IF NOT EXISTS public.hr_day_reports (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL DEFAULT auth.uid() REFERENCES public.users(id) ON DELETE CASCADE,
  report_date date NOT NULL,
  shared_at   timestamptz NOT NULL DEFAULT now(),
  body        text,
  UNIQUE (user_id, report_date)
);
ALTER TABLE public.hr_day_reports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hr_day_reports_own_write ON public.hr_day_reports;
CREATE POLICY hr_day_reports_own_write ON public.hr_day_reports FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS hr_day_reports_own_update ON public.hr_day_reports;
CREATE POLICY hr_day_reports_own_update ON public.hr_day_reports FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS hr_day_reports_read ON public.hr_day_reports;
CREATE POLICY hr_day_reports_read ON public.hr_day_reports FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.get_my_role() IN ('admin','co_owner','hr'));

COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY (expect: policy 1, function 1, table 1, table policies 3)
-- SELECT (SELECT count(*) FROM pg_policies WHERE policyname = 'user_avatars_hr_insert') AS storage_policy,
--        (SELECT count(*) FROM pg_proc WHERE proname = 'hr_set_profile_photo') AS fn,
--        (SELECT count(*) FROM pg_tables WHERE tablename = 'hr_day_reports') AS tbl,
--        (SELECT count(*) FROM pg_policies WHERE tablename = 'hr_day_reports') AS tbl_policies;
