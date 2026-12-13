-- Phase 900 (14-12-2026): a training video step can hold a Hindi AND a Gujarati file;
-- the new person picks their language once (owner: "Both, pick once").
-- material_url stays the Hindi / only file, so every existing step and reader is unchanged.
-- Additive only: 2 nullable columns + 1 function. Idempotent.

ALTER TABLE public.onboarding_steps ADD COLUMN IF NOT EXISTS material_url_gu text;
ALTER TABLE public.onboarding_runs  ADD COLUMN IF NOT EXISTS language text;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'onboarding_runs_language_check') THEN
    ALTER TABLE public.onboarding_runs ADD CONSTRAINT onboarding_runs_language_check CHECK (language IN ('hi', 'gu'));
  END IF;
END $$;

-- The person can read but not edit their own run (RLS), so the pick goes through this one door:
-- it only ever sets the language on the caller's own run.
CREATE OR REPLACE FUNCTION public.set_my_onboarding_language(p_lang text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501'; END IF;
  IF p_lang IS NULL OR p_lang NOT IN ('hi', 'gu') THEN RAISE EXCEPTION 'language must be hi or gu' USING ERRCODE = '22023'; END IF;
  UPDATE public.onboarding_runs SET language = p_lang WHERE user_id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'no training assigned' USING ERRCODE = 'P0002'; END IF;
  RETURN p_lang;
END $$;

REVOKE ALL ON FUNCTION public.set_my_onboarding_language(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_my_onboarding_language(text) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect gu_col=1, lang_col=1, check=1, fn=1
SELECT
  (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='onboarding_steps' AND column_name='material_url_gu') AS gu_col,
  (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='onboarding_runs'  AND column_name='language')        AS lang_col,
  (SELECT count(*) FROM pg_constraint WHERE conname='onboarding_runs_language_check')                                                                AS "check",
  (SELECT count(*) FROM pg_proc WHERE proname='set_my_onboarding_language')                                                                         AS fn;
