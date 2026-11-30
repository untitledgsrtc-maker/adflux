-- Phase 707 - office check-in fence (tracking rebuild, spec section 4).
-- Spec: docs/superpowers/specs/2026-11-30-field-tracking-rebuild-design.md
-- Tests: db/tests/checkin_fence.test.sql
-- SAFE TO RUN LIVE: the trigger does nothing for a user who has no check-in
-- site, and this file assigns a site to NOBODY. Idempotent.

-- 1. Sites master ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.checkin_sites (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL UNIQUE,
  lat           numeric NOT NULL,
  lng           numeric NOT NULL,
  radius_m      int NOT NULL DEFAULT 150 CHECK (radius_m BETWEEN 30 AND 5000),
  is_active     boolean NOT NULL DEFAULT true,
  display_order int NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.checkin_sites (name, lat, lng, radius_m)
VALUES ('Vadodara Office', 22.3132, 73.1641, 150)
ON CONFLICT (name) DO NOTHING;

-- 2. Per-user tracking settings. Kept OFF public.users on purpose: users has a
--    self-update policy with pinned columns; a new unpinned column there could be
--    cleared by the user to switch their own fence off.
CREATE TABLE IF NOT EXISTS public.user_tracking_settings (
  user_id         uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  checkin_site_id uuid REFERENCES public.checkin_sites(id) ON DELETE SET NULL,
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- 3. Off-site check-in requests ----------------------------------------------
CREATE TABLE IF NOT EXISTS public.offsite_checkin_requests (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  work_date   date NOT NULL,
  reason      text NOT NULL CHECK (length(btrim(reason)) >= 3),
  lat         numeric,
  lng         numeric,
  accuracy_m  int,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decided_by  uuid REFERENCES public.users(id),
  decided_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, work_date)
);

ALTER TABLE public.work_sessions ADD COLUMN IF NOT EXISTS check_in_site_status   text;
ALTER TABLE public.work_sessions ADD COLUMN IF NOT EXISTS check_in_gps_accuracy_m int;
ALTER TABLE public.work_sessions DROP CONSTRAINT IF EXISTS work_sessions_check_in_site_status_check;
ALTER TABLE public.work_sessions ADD CONSTRAINT work_sessions_check_in_site_status_check
  CHECK (check_in_site_status IS NULL OR check_in_site_status IN ('inside','pending','approved','rejected'));

-- 4. RLS ---------------------------------------------------------------------
ALTER TABLE public.checkin_sites            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_tracking_settings   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.offsite_checkin_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS checkin_sites_read ON public.checkin_sites;
CREATE POLICY checkin_sites_read ON public.checkin_sites FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS checkin_sites_admin ON public.checkin_sites;
CREATE POLICY checkin_sites_admin ON public.checkin_sites FOR ALL TO authenticated
  USING ((SELECT public.get_my_role()) IN ('admin','co_owner'))
  WITH CHECK ((SELECT public.get_my_role()) IN ('admin','co_owner'));

DROP POLICY IF EXISTS uts_self_read ON public.user_tracking_settings;
CREATE POLICY uts_self_read ON public.user_tracking_settings FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS uts_admin ON public.user_tracking_settings;
CREATE POLICY uts_admin ON public.user_tracking_settings FOR ALL TO authenticated
  USING ((SELECT public.get_my_role()) IN ('admin','co_owner'))
  WITH CHECK ((SELECT public.get_my_role()) IN ('admin','co_owner'));

DROP POLICY IF EXISTS ocr_self_read ON public.offsite_checkin_requests;
CREATE POLICY ocr_self_read ON public.offsite_checkin_requests FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS ocr_admin ON public.offsite_checkin_requests;
CREATE POLICY ocr_admin ON public.offsite_checkin_requests FOR ALL TO authenticated
  USING ((SELECT public.get_my_role()) IN ('admin','co_owner'))
  WITH CHECK ((SELECT public.get_my_role()) IN ('admin','co_owner'));
-- (No self INSERT/UPDATE policy: requests are created only through
--  request_offsite_checkin, decided only through decide_offsite_checkin.)

-- 5. The fence ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tg_ws_checkin_fence()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_site   public.checkin_sites%ROWTYPE;
  v_dist_m numeric;
  v_req    text;
BEGIN
  -- check_in_site_status is written only here and by decide_offsite_checkin (which sets
  -- the transaction flag). Anything else a client sends for it is discarded.
  IF COALESCE(current_setting('app.site_status_write', true), '') <> '1' THEN
    IF TG_OP = 'UPDATE' THEN NEW.check_in_site_status := OLD.check_in_site_status;
    ELSE NEW.check_in_site_status := NULL; END IF;
  END IF;

  -- Only the moment of check-in is checked. Check-out and every other update pass through.
  IF NEW.check_in_at IS NULL OR (TG_OP = 'UPDATE' AND OLD.check_in_at IS NOT NULL) THEN
    RETURN NEW;
  END IF;

  SELECT s.* INTO v_site
    FROM public.user_tracking_settings t
    JOIN public.checkin_sites s ON s.id = t.checkin_site_id AND s.is_active
   WHERE t.user_id = NEW.user_id;
  IF NOT FOUND THEN
    RETURN NEW;                                    -- no site for this person: nothing to check
  END IF;

  -- An approved or waiting off-site request for this day lets the check-in through.
  SELECT status INTO v_req FROM public.offsite_checkin_requests
   WHERE user_id = NEW.user_id AND work_date = NEW.work_date AND status IN ('pending','approved');

  IF NEW.check_in_gps_lat IS NULL OR NEW.check_in_gps_lng IS NULL
     OR COALESCE(NEW.check_in_gps_accuracy_m, 0) > 100 THEN
    IF v_req IS NOT NULL THEN NEW.check_in_site_status := v_req; RETURN NEW; END IF;
    RAISE EXCEPTION 'CHECKIN_NO_FIX: location is needed to check in at %', v_site.name;
  END IF;

  v_dist_m := public.haversine_km(NEW.check_in_gps_lat, NEW.check_in_gps_lng, v_site.lat, v_site.lng) * 1000;
  IF v_dist_m <= v_site.radius_m THEN
    NEW.check_in_site_status := 'inside';
  ELSIF v_req IS NOT NULL THEN
    NEW.check_in_site_status := v_req;
  ELSE
    RAISE EXCEPTION 'CHECKIN_OUTSIDE_SITE: you are % m from % (limit % m)', round(v_dist_m), v_site.name, v_site.radius_m;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_ws_checkin_fence ON public.work_sessions;
CREATE TRIGGER trg_ws_checkin_fence
  BEFORE INSERT OR UPDATE ON public.work_sessions
  FOR EACH ROW EXECUTE FUNCTION public.tg_ws_checkin_fence();

-- 6. Ask for / decide an off-site check-in ----------------------------------
CREATE OR REPLACE FUNCTION public.request_offsite_checkin(p_reason text, p_lat numeric, p_lng numeric, p_accuracy_m int)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_uid uuid := auth.uid(); v_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.offsite_checkin_requests (user_id, work_date, reason, lat, lng, accuracy_m)
  VALUES (v_uid, (now() AT TIME ZONE 'Asia/Kolkata')::date, btrim(p_reason), p_lat, p_lng, p_accuracy_m)
  ON CONFLICT (user_id, work_date) DO UPDATE
    SET reason = EXCLUDED.reason, lat = EXCLUDED.lat, lng = EXCLUDED.lng, accuracy_m = EXCLUDED.accuracy_m
    WHERE public.offsite_checkin_requests.status = 'pending'      -- a decided request is never reopened
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    SELECT id INTO v_id FROM public.offsite_checkin_requests
     WHERE user_id = v_uid AND work_date = (now() AT TIME ZONE 'Asia/Kolkata')::date;
  END IF;
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.decide_offsite_checkin(p_request_id uuid, p_approve boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_role text := public.get_my_role(); v_req public.offsite_checkin_requests%ROWTYPE; v_new text;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('admin','co_owner') THEN
    RAISE EXCEPTION 'Restricted: only admin can decide an off-site check-in' USING ERRCODE = '42501';
  END IF;
  v_new := CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END;
  UPDATE public.offsite_checkin_requests
     SET status = v_new, decided_by = auth.uid(), decided_at = now()
   WHERE id = p_request_id
  RETURNING * INTO v_req;
  IF NOT FOUND THEN RAISE EXCEPTION 'request not found'; END IF;
  PERFORM set_config('app.site_status_write', '1', true);
  UPDATE public.work_sessions SET check_in_site_status = v_new
   WHERE user_id = v_req.user_id AND work_date = v_req.work_date
     AND check_in_site_status IN ('pending','approved','rejected');
  PERFORM set_config('app.site_status_write', '', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.request_offsite_checkin(text, numeric, numeric, int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_offsite_checkin(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_offsite_checkin(text, numeric, numeric, int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_offsite_checkin(uuid, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- VERIFY: one seeded site, trigger present, and NOBODY has a site yet.
SELECT (SELECT count(*) FROM public.checkin_sites WHERE name = 'Vadodara Office')                       AS site_rows_expect_1,
       (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_ws_checkin_fence' AND NOT tgisinternal)     AS trigger_expect_1,
       (SELECT count(*) FROM public.user_tracking_settings WHERE checkin_site_id IS NOT NULL)           AS sited_users_expect_0;
