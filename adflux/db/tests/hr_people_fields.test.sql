-- Phase 880: HR people fields, notes, change requests, jobs. Rolled back.
BEGIN;
DO $$
DECLARE u uuid; h uuid; a uuid; r uuid; ok boolean;
BEGIN
  SELECT id INTO u FROM public.users WHERE role = 'sales' AND is_active ORDER BY created_at LIMIT 1;
  SELECT id INTO h FROM public.users WHERE role = 'hr' AND is_active ORDER BY created_at LIMIT 1;
  SELECT id INTO a FROM public.users WHERE role = 'admin' AND is_active ORDER BY created_at LIMIT 1;

  -- probation decision only takes the 3 words
  INSERT INTO public.hr_people (user_id) VALUES (u) ON CONFLICT (user_id) DO NOTHING;
  ok := false;
  BEGIN UPDATE public.hr_people SET probation_decision = 'maybe' WHERE user_id = u; EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'probation_decision_checked'; END IF;

  -- offer can be declined / no_show
  UPDATE public.hr_offers SET status = 'declined' WHERE id = (SELECT id FROM public.hr_offers ORDER BY created_at DESC LIMIT 1);

  -- template kind defaults to joining
  INSERT INTO public.onboarding_templates (role, name) VALUES ('test_role', 'Test template') RETURNING id INTO r;
  IF (SELECT kind FROM public.onboarding_templates WHERE id = r) <> 'joining' THEN RAISE EXCEPTION 'kind_defaults_joining'; END IF;

  -- HR asks for a change, HR cannot approve it
  PERFORM set_config('request.jwt.claims', json_build_object('sub', h, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  INSERT INTO public.hr_change_requests (user_id, new_salary, from_date) VALUES (u, 25000, current_date) RETURNING id INTO r;
  ok := false;
  BEGIN UPDATE public.hr_change_requests SET status = 'approved' WHERE id = r; EXCEPTION WHEN raise_exception THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'hr_cannot_approve_change'; END IF;
  -- HR can read and write HR fields and notes
  INSERT INTO public.person_notes (user_id, body) VALUES (u, 'test note');
  UPDATE public.hr_people SET probation_decision = 'confirmed' WHERE user_id = u;

  -- the person cannot read their own notes or HR fields
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  IF EXISTS (SELECT 1 FROM public.person_notes WHERE user_id = u) THEN RAISE EXCEPTION 'person_cannot_read_notes'; END IF;
  IF EXISTS (SELECT 1 FROM public.hr_people WHERE user_id = u) THEN RAISE EXCEPTION 'person_cannot_read_hr_fields'; END IF;

  -- admin can approve, and the decision is stamped
  PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  UPDATE public.hr_change_requests SET status = 'approved' WHERE id = r;
  IF (SELECT decided_by FROM public.hr_change_requests WHERE id = r) IS DISTINCT FROM a THEN RAISE EXCEPTION 'decision_stamped'; END IF;

  -- after approval HR cannot change the pay, flip it back or delete it
  PERFORM set_config('request.jwt.claims', json_build_object('sub', h, 'role', 'authenticated')::text, true);
  ok := false;
  BEGIN UPDATE public.hr_change_requests SET new_salary = 99000 WHERE id = r; EXCEPTION WHEN raise_exception THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'decided_request_locked_for_hr'; END IF;
  ok := false;
  BEGIN DELETE FROM public.hr_change_requests WHERE id = r; EXCEPTION WHEN raise_exception THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'decided_request_not_deletable_by_hr'; END IF;
  -- HR cannot fake who decided a pending request
  INSERT INTO public.hr_change_requests (user_id, new_role, from_date, decided_by) VALUES (u, 'sales', current_date, h) RETURNING id INTO r;
  IF (SELECT decided_by FROM public.hr_change_requests WHERE id = r) IS NOT NULL THEN RAISE EXCEPTION 'decided_by_not_fakeable'; END IF;
END $$;
ROLLBACK;
SELECT 'hr_people_fields tests passed' AS result;
