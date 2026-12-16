-- Phase 907: load the training steps planned in the approved HR design
-- (_design_reference/hr_simple.html, TPL lists) into the app.
-- 1. create_onboarding_run + hr_link_old_login pick a list by job (users.team_role:
--    designer, video_editor, office_boy ...) first, else by login type (users.role),
--    and only 'joining' lists. Rest of both functions byte-for-byte live.
-- 2. One joining list per job; steps as in the design. Owner hire / hr / manager.
--    Tests are NOT switched on (no questions written yet; has_test would block the tick).
--    Videos / PDFs are added later on Training steps by role.
-- 3. Sales: the 2 placeholder steps are switched off (kept, not deleted).
-- Idempotent: CREATE OR REPLACE, NOT EXISTS guards. New active steps reach open lists
-- through the existing trg_onboarding_step_seed_runs.

CREATE OR REPLACE FUNCTION public.create_onboarding_run(p_user_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_role     text;
  v_team     text;
  v_template uuid;
  v_run      uuid;
BEGIN
  IF public.get_my_role() IS NULL OR public.get_my_role() NOT IN ('admin','co_owner','hr') THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  SELECT role, team_role INTO v_role, v_team FROM public.users WHERE id = p_user_id;
  IF v_role IS NULL THEN RETURN NULL; END IF;

  SELECT id INTO v_template FROM public.onboarding_templates
    WHERE role IN (v_team, v_role) AND kind = 'joining' AND is_active
    ORDER BY (role = v_team) DESC, created_at DESC LIMIT 1;   -- Phase 907: job list (designer, office_boy...) first, else login type
  IF v_template IS NULL THEN RETURN NULL; END IF;   -- no template for the role yet

  INSERT INTO public.onboarding_runs (user_id, template_id, created_by)
    VALUES (p_user_id, v_template, auth.uid())
    ON CONFLICT (user_id) DO NOTHING
    RETURNING id INTO v_run;

  IF v_run IS NULL THEN
    SELECT id INTO v_run FROM public.onboarding_runs WHERE user_id = p_user_id;  -- already onboarding
  END IF;

  -- (Re)seed one pending progress row per active step of the RUN's template.
  -- Re-runnable: a re-call backfills steps added to the template after the run
  -- started (the seed trigger below is the primary path; this is the manual one).
  INSERT INTO public.onboarding_progress (run_id, step_id)
    SELECT v_run, s.id
      FROM public.onboarding_steps s
      JOIN public.onboarding_runs r ON r.id = v_run
     WHERE s.template_id = r.template_id AND s.is_active
    ON CONFLICT (run_id, step_id) DO NOTHING;

  RETURN v_run;
END;
$function$;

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
                                  WHERE t.role IN (v_team, v_role) AND t.kind = 'joining' AND t.is_active ORDER BY (t.role = v_team) DESC, t.created_at DESC LIMIT 1), r.template_id),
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


INSERT INTO public.onboarding_templates (role, name, kind)
SELECT t.role, t.name, 'joining'
  FROM (VALUES ('operation_executive','Operation Execution training'),('designer','Graphic Designer training'),
               ('video_editor','Video Editor training'),('accounts','Accounts training'),('office_boy','Office Boy training'),
               ('hr','HR training'),('office_admin','Office Admin training'),('staff','Office team training')) t(role, name)
 WHERE NOT EXISTS (SELECT 1 FROM public.onboarding_templates x WHERE x.role = t.role AND x.kind = 'joining' AND x.is_active);

UPDATE public.onboarding_templates SET name = 'Sales executive training' WHERE role = 'sales' AND name = 'sales onboarding';
UPDATE public.onboarding_steps SET is_active = false
 WHERE title IN ('Hire', 'New step') AND template_id IN (SELECT id FROM public.onboarding_templates WHERE role = 'sales');

WITH r(t) AS (VALUES ('Sales and telecalling: on time by 9:30, after 11:30 it is a half day, no check-in by 8:30 PM is absent. Office and operations: on time by 10:15, after 12:00 it is a half day, no check-in all day is absent. Leave: ask in the app. Pay and leave rules: Roles page.')),
s(role, ord, title, owner, descr) AS (VALUES
 ('telecaller',-1,'Company rules: timings, leave, pay','hire',(SELECT t FROM r)),
 ('telecaller',0,'Phone, SIM and app login check','hr',NULL),
 ('telecaller',11,'Sit with a senior for 20 calls','manager',NULL),
 ('telecaller',12,'First 50 answered calls alone','manager',NULL),
 ('sales',1,'Company rules: timings, leave, pay','hire',(SELECT t FROM r)),
 ('sales',2,'App training: Today, Leads, Quotes','hire',NULL),
 ('sales',3,'Products, prices and how to quote','hire',NULL),
 ('sales',4,'Phone check: location set to Allow all the time, battery Unrestricted, app login','hr',NULL),
 ('sales',5,'Start day, I''m here at the client, log the meeting. A booked meeting does not count until it is done','hire',NULL),
 ('sales',6,'After every call, pick what happened','hire',NULL),
 ('sales',7,'Travel pay: ₹3 a km from GPS, hotel and DA limits, bill photo','hire',NULL),
 ('sales',8,'Evening report and check out','hire',NULL),
 ('sales',9,'3 field visits with a senior','manager',NULL),
 ('sales',10,'First quote sent alone','manager',NULL),
 ('operation_executive',1,'Company rules: timings, leave, pay','hire',(SELECT t FROM r)),
 ('operation_executive',2,'App training: My Work, the timer, adding forgotten time (pick AM or PM)','hire',NULL),
 ('operation_executive',3,'How screen running time is counted. Full pay at 95%','hire',NULL),
 ('operation_executive',4,'Phone and app login check','hr',NULL),
 ('operation_executive',5,'Site visit with the Operation Head: screens, power, player','manager',NULL),
 ('operation_executive',6,'First screen fixed alone, with a photo in the app','manager',NULL),
 ('operation_executive',7,'Travel is not in salary. Ask the Operation Head, paid by hand','hire',NULL),
 ('designer',1,'Company rules: timings, leave, pay','hire',(SELECT t FROM r)),
 ('designer',2,'App training: My Work, the timer, adding forgotten time (pick AM or PM)','hire',NULL),
 ('designer',3,'Brand guide: logo, colours, fonts, the two company letterheads','hire',NULL),
 ('designer',4,'Laptop, fonts and shared folder set-up','hr',NULL),
 ('designer',5,'Screen sizes for each city and how files are named','hire',NULL),
 ('designer',6,'First design with the team head','manager',NULL),
 ('video_editor',1,'Company rules: timings, leave, pay','hire',(SELECT t FROM r)),
 ('video_editor',2,'App training: My Work, the timer, adding forgotten time (pick AM or PM)','hire',NULL),
 ('video_editor',3,'Brand guide: logo, colours, fonts','hire',NULL),
 ('video_editor',4,'Laptop, software and shared folder set-up','hr',NULL),
 ('video_editor',5,'Video sizes: LED screen, reel, story. Length and file format','hire',NULL),
 ('video_editor',6,'First edit with the team head','manager',NULL),
 ('accounts',1,'Company rules: timings, leave, pay','hire',(SELECT t FROM r)),
 ('accounts',2,'App training: My Work, the timer, adding forgotten time (pick AM or PM)','hire',NULL),
 ('accounts',3,'Quotes, payments and receipts in the app','hire',NULL),
 ('accounts',4,'Travel claims: ₹3 a km cap 200 km a day, hotel ₹1,100 / ₹900 / ₹700, DA ₹200','hire',NULL),
 ('accounts',5,'Two companies: which GST and bank for Government and Private','hire',NULL),
 ('accounts',6,'Laptop and files set-up','hr',NULL),
 ('accounts',7,'First month close with the owner','manager',NULL),
 ('office_boy',1,'Company rules: timings, leave, pay','hire',(SELECT t FROM r)),
 ('office_boy',2,'App: check in and see your tasks','hire',NULL),
 ('office_boy',3,'Travel claim with a bill photo','hire',NULL),
 ('office_boy',4,'Phone and app login check','hr',NULL),
 ('office_boy',5,'Keys, courier and petty cash','manager',NULL),
 ('office_boy',6,'First week with the Office Admin','manager',NULL),
 ('hr',1,'Company rules: timings, leave, pay','hire',(SELECT t FROM r)),
 ('hr',2,'App training: My Work, the timer, adding forgotten time (pick AM or PM)','hire',NULL),
 ('hr',3,'Tools and file set-up','hr',NULL),
 ('hr',4,'First task with the team head','manager',NULL),
 ('office_admin',1,'Company rules: timings, leave, pay','hire',(SELECT t FROM r)),
 ('office_admin',2,'App training: My Work, the timer, adding forgotten time (pick AM or PM)','hire',NULL),
 ('office_admin',3,'Tools and file set-up','hr',NULL),
 ('office_admin',4,'First task with the team head','manager',NULL),
 ('staff',1,'Company rules: timings, leave, pay','hire',(SELECT t FROM r)),
 ('staff',2,'App training: My Work, the timer, adding forgotten time (pick AM or PM)','hire',NULL),
 ('staff',3,'Tools and file set-up','hr',NULL),
 ('staff',4,'First task with the team head','manager',NULL))
INSERT INTO public.onboarding_steps (template_id, step_order, title, owner, description)
SELECT tp.id, s.ord, s.title, s.owner, s.descr
  FROM s
  JOIN LATERAL (SELECT id FROM public.onboarding_templates x WHERE x.role = s.role AND x.kind = 'joining' AND x.is_active
                 ORDER BY x.created_at DESC LIMIT 1) tp ON true
 WHERE NOT EXISTS (SELECT 1 FROM public.onboarding_steps z WHERE z.template_id = tp.id AND z.title = s.title);

NOTIFY pgrst, 'reload schema';

-- VERIFY: steps per active joining list = telecaller 14, sales 10, operation_executive 7,
-- designer 6, video_editor 6, accounts 7, office_boy 6, hr 4, office_admin 4, staff 4.
-- SELECT t.role, count(s.*) FILTER (WHERE s.is_active) steps FROM onboarding_templates t
--   LEFT JOIN onboarding_steps s ON s.template_id = t.id WHERE t.kind='joining' AND t.is_active GROUP BY 1 ORDER BY 1;
