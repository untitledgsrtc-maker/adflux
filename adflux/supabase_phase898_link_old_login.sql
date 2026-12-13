-- ============================================================================
-- Phase 898 (14-12-2026): Make login can reuse an old switched-off login.
-- A returning person (old login switched off) gets their old login back instead
-- of a second login: same email + password + history.
--
-- hr_link_old_login(p_offer_id, p_user_id)  SECURITY DEFINER
--   caller: admin / co_owner / hr (NULL short-circuit, section 41)
--   target: an existing login that is switched OFF, not admin/co_owner, not the caller
--   offer:  accepted, not linked to anyone else (re-run on the same pair = no-op, safe retry)
--   does, in one go:
--     users           -> switched on; name, role, team, title, manager, segment,
--                        travel switches, city from the offer; WhatsApp mapped if free
--     staff_incentive_profiles -> salary + incentive + join date from the offer
--     hr_people       -> joined_on = offer joining date; last day / reason / probation cleared
--     hr_offers       -> converted_user_id + status converted_to_user
--     hr_candidates   -> converted_user_id + stage hired
--     daily_targets   -> old open row ends the day before joining
--     onboarding_runs -> the one run moves to the new role's checklist, its steps back to pending
--   Daily targets + training start are then done by the app (same as Make login).
--   Password is never touched (HR cannot see or set it).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.hr_link_old_login(p_offer_id uuid, p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller text := public.get_my_role();
  o        record;
  u        record;
  v_role   text;
  v_team   text;
  v_wa     text;
  v_inc    boolean;
BEGIN
  IF v_caller IS NULL OR v_caller NOT IN ('admin', 'co_owner', 'hr') THEN
    RAISE EXCEPTION 'Only admin / co_owner / HR can do this' USING ERRCODE = '42501';
  END IF;
  IF p_offer_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'offer and login required';
  END IF;

  SELECT * INTO o FROM public.hr_offers WHERE id = p_offer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offer not found'; END IF;
  IF o.converted_user_id = p_user_id THEN
    SELECT id, email INTO u FROM public.users WHERE id = p_user_id;
    RETURN jsonb_build_object('id', u.id, 'email', u.email, 'already', true);
  END IF;
  IF o.converted_user_id IS NOT NULL THEN
    RAISE EXCEPTION 'This offer already has a login';
  END IF;
  IF o.status IS DISTINCT FROM 'accepted' THEN
    RAISE EXCEPTION 'The candidate has not accepted the offer yet';
  END IF;

  SELECT * INTO u FROM public.users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Login not found'; END IF;
  IF u.is_active IS NOT FALSE THEN
    RAISE EXCEPTION 'Only a switched-off login can be used again';
  END IF;
  IF u.role IN ('admin', 'co_owner', 'agency') OR p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'This login cannot be used' USING ERRCODE = '42501';
  END IF;

  v_role := COALESCE(o.designation_auth_role, 'sales');
  v_team := COALESCE(o.designation_team_role, 'sales');
  IF v_role IN ('admin', 'co_owner') AND v_caller = 'hr' THEN
    RAISE EXCEPTION 'HR cannot give an owner login' USING ERRCODE = '42501';
  END IF;

  -- WhatsApp = last 10 digits of the offer mobile, only if no other person has it (same rule as admin_create_user)
  v_wa := NULLIF(right(regexp_replace(COALESCE(o.mobile, ''), '\D', '', 'g'), 10), '');
  IF v_wa IS NULL OR length(v_wa) <> 10
     OR EXISTS (SELECT 1 FROM public.users x WHERE x.whatsapp_number = v_wa AND x.id <> p_user_id) THEN
    v_wa := NULL;
  END IF;

  UPDATE public.users SET
    is_active       = true,
    name            = COALESCE(NULLIF(BTRIM(o.full_legal_name), ''), NULLIF(BTRIM(o.candidate_name), ''), name),
    role            = v_role,
    team_role       = v_team,
    designation     = COALESCE(o.designation_name, o.position, designation),
    manager_id      = COALESCE(o.manager_id, manager_id),
    segment_access  = COALESCE(o.segment_access, CASE WHEN v_role IN ('sales', 'telecaller') THEN 'PRIVATE' ELSE 'ALL' END),
    allow_ta        = COALESCE(o.allow_ta, false),
    allow_da        = COALESCE(o.allow_da, false),
    allow_hotel     = COALESCE(o.allow_hotel, false),
    allow_other     = COALESCE(o.allow_other, true),
    city            = COALESCE(o.city, city),
    whatsapp_number = COALESCE(v_wa, whatsapp_number)
  WHERE id = p_user_id;

  v_inc := o.designation_has_incentive IS DISTINCT FROM false;
  INSERT INTO public.staff_incentive_profiles
    (user_id, monthly_salary, join_date, is_active, sales_multiplier, new_client_rate, renewal_rate, flat_bonus)
  VALUES (p_user_id, COALESCE(o.fixed_salary_monthly, 0), COALESCE(o.joining_date, (now() AT TIME ZONE 'Asia/Kolkata')::date), true,
    CASE WHEN v_inc THEN COALESCE(o.incentive_sales_multiplier, 5) ELSE 0 END,
    CASE WHEN v_inc THEN COALESCE(o.incentive_new_client_rate, 0.05) ELSE 0 END,
    CASE WHEN v_inc THEN COALESCE(o.incentive_renewal_rate, 0.02) ELSE 0 END,
    CASE WHEN v_inc THEN COALESCE(o.incentive_flat_bonus, 0) ELSE 0 END)
  ON CONFLICT (user_id) DO UPDATE SET
    monthly_salary = EXCLUDED.monthly_salary, join_date = EXCLUDED.join_date, is_active = true,
    sales_multiplier = EXCLUDED.sales_multiplier, new_client_rate = EXCLUDED.new_client_rate,
    renewal_rate = EXCLUDED.renewal_rate, flat_bonus = EXCLUDED.flat_bonus;

  INSERT INTO public.hr_people (user_id, joined_on, left_on, left_reason, probation_until, probation_decision, updated_by, updated_at)
  VALUES (p_user_id, o.joining_date, NULL, NULL, NULL, NULL, auth.uid(), now())
  ON CONFLICT (user_id) DO UPDATE SET joined_on = EXCLUDED.joined_on, left_on = NULL, left_reason = NULL,
    probation_until = NULL, probation_decision = NULL, updated_by = auth.uid(), updated_at = now();

  -- old targets from the first stint end the day before joining, so the app adds the offer's targets
  UPDATE public.daily_targets
     SET effective_to = GREATEST(effective_from, COALESCE(o.joining_date, (now() AT TIME ZONE 'Asia/Kolkata')::date) - 1)
   WHERE user_id = p_user_id AND effective_to IS NULL;

  -- training starts fresh: the one run per person moves to the new role's checklist; steps of that checklist
  -- go back to pending (rows of the old role's checklist stay as they were, the joining list ignores them)
  UPDATE public.onboarding_runs r
     SET template_id = COALESCE((SELECT t.id FROM public.onboarding_templates t
                                  WHERE t.role = v_role AND t.is_active ORDER BY t.created_at DESC LIMIT 1), r.template_id),
         status = 'active', started_at = now()
   WHERE r.user_id = p_user_id;
  UPDATE public.onboarding_progress g
     SET status = 'pending', done_by = NULL, done_at = NULL, test_score = NULL, test_passed = NULL
    FROM public.onboarding_runs r, public.onboarding_steps st
   WHERE r.user_id = p_user_id AND g.run_id = r.id AND st.id = g.step_id AND st.template_id = r.template_id;

  UPDATE public.hr_offers SET converted_user_id = p_user_id, converted_at = now(), status = 'converted_to_user'
   WHERE id = p_offer_id;
  IF o.candidate_id IS NOT NULL THEN
    UPDATE public.hr_candidates SET converted_user_id = p_user_id, stage = 'hired' WHERE id = o.candidate_id;
  END IF;

  RETURN jsonb_build_object('id', p_user_id, 'email', u.email, 'already', false);
END $function$;

REVOKE ALL ON FUNCTION public.hr_link_old_login(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hr_link_old_login(uuid, uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect 1 row, prosecdef = true
-- SELECT proname, prosecdef FROM pg_proc WHERE proname = 'hr_link_old_login';
