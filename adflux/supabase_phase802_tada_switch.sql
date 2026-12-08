-- ============================================================================
-- Phase 802 (08-12-2026, owner-approved) — the per-person TA/DA switch now
-- controls the money, and HR + admin can change it after joining.
--
-- WHY: users.allow_ta / allow_da / allow_hotel / allow_other already existed
-- (set at offer / new-user time) but compute_daily_ta ignored them, so anyone
-- whose phone sent GPS got bike TA (Gulshan + Ankit, ops, rejected by hand
-- every month). The money half lives in db/functions/compute_daily_ta.sql —
-- RUN THAT FILE AFTER THIS ONE.
--
-- THIS FILE:
--   1. Jani Ajaykumar + Devang switched ON (owner 08-12-2026: their OFF values
--      were a setup mistake; they are paid TA today and must keep it).
--   2. Designation "Operation Execution" default TA/DA/Hotel → OFF (pre-fill only).
--   3. Guard trigger: only admin / co_owner / hr may change the 4 switches
--      (closes self-edit via the users_self_update_avatar policy, which does
--      not pin these columns). auth.uid() IS NULL (SQL editor / service role)
--      is allowed.
--   4. RPC set_user_ta_da — HR has no UPDATE on users, so HR changes go
--      through this. HR cannot change an admin / co_owner row (Phase 109 ceiling).
-- Idempotent. No existing daily_ta row is changed by this file.
-- ============================================================================
BEGIN;

UPDATE public.users
   SET allow_ta = true, allow_da = true, allow_hotel = true
 WHERE id IN ('5371a706-86f6-422e-9661-6382bee0a923',   -- Jani Ajaykumar
              '98c7c578-1426-4ab6-916d-e79a89bef9bd')   -- Devang
   AND (allow_ta IS NOT TRUE OR allow_da IS NOT TRUE OR allow_hotel IS NOT TRUE);

UPDATE public.designations
   SET default_allow_ta = false, default_allow_da = false, default_allow_hotel = false
 WHERE name = 'Operation Execution';

CREATE OR REPLACE FUNCTION public.users_tada_switch_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_role text;
BEGIN
  IF NEW.allow_ta    IS NOT DISTINCT FROM OLD.allow_ta
 AND NEW.allow_da    IS NOT DISTINCT FROM OLD.allow_da
 AND NEW.allow_hotel IS NOT DISTINCT FROM OLD.allow_hotel
 AND NEW.allow_other IS NOT DISTINCT FROM OLD.allow_other THEN
    RETURN NEW;
  END IF;
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;   -- SQL editor / service role
  v_role := public.get_my_role();
  IF v_role IS NULL OR v_role NOT IN ('admin', 'co_owner', 'hr') THEN
    RAISE EXCEPTION 'Only HR or admin can change TA/DA' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $function$;

DROP TRIGGER IF EXISTS trg_users_tada_switch_guard ON public.users;
CREATE TRIGGER trg_users_tada_switch_guard
  BEFORE UPDATE OF allow_ta, allow_da, allow_hotel, allow_other ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.users_tada_switch_guard();

CREATE OR REPLACE FUNCTION public.set_user_ta_da(
  p_user_id uuid, p_ta boolean, p_da boolean, p_hotel boolean, p_other boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_role text; v_target_role text;
BEGIN
  v_role := public.get_my_role();
  IF v_role IS NULL OR v_role NOT IN ('admin', 'co_owner', 'hr') THEN
    RAISE EXCEPTION 'Only HR or admin can change TA/DA' USING ERRCODE = '42501';
  END IF;
  SELECT role INTO v_target_role FROM public.users WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Person not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_role = 'hr' AND v_target_role IN ('admin', 'co_owner') THEN
    RAISE EXCEPTION 'HR cannot change TA/DA for an owner' USING ERRCODE = '42501';
  END IF;
  UPDATE public.users
     SET allow_ta    = COALESCE(p_ta, false),
         allow_da    = COALESCE(p_da, false),
         allow_hotel = COALESCE(p_hotel, false),
         allow_other = COALESCE(p_other, true)
   WHERE id = p_user_id;
END $function$;

REVOKE ALL ON FUNCTION public.set_user_ta_da(uuid, boolean, boolean, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_user_ta_da(uuid, boolean, boolean, boolean, boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.users_tada_switch_guard() FROM PUBLIC, anon, authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- VERIFY (all true):
-- SELECT
--   (SELECT bool_and(allow_ta AND allow_da) FROM users
--     WHERE id IN ('5371a706-86f6-422e-9661-6382bee0a923','98c7c578-1426-4ab6-916d-e79a89bef9bd')) AS jani_devang_on,
--   (SELECT NOT default_allow_ta FROM designations WHERE name = 'Operation Execution')     AS ops_default_off,
--   EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_users_tada_switch_guard')         AS guard_on,
--   has_function_privilege('authenticated', 'public.set_user_ta_da(uuid,boolean,boolean,boolean,boolean)', 'EXECUTE') AS rpc_ok,
--   NOT has_function_privilege('anon', 'public.set_user_ta_da(uuid,boolean,boolean,boolean,boolean)', 'EXECUTE')     AS anon_blocked;
-- REVERT: DROP TRIGGER trg_users_tada_switch_guard ON users; DROP FUNCTION set_user_ta_da(...);
--         and re-run the previous db/functions/compute_daily_ta.sql (git).
-- ============================================================================
