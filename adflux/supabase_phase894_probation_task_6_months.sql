-- Phase 894 (13 Dec 2026, owner): the new-hire "probation confirmation" task for HR comes 6 months after joining
-- (probation is 6 months, as the offer letter says), was 90 days. Only that one line changed; the rest is the live
-- hr_hire_tasks() byte-for-byte. Tasks already created for past hires are not moved. Idempotent (CREATE OR REPLACE).
CREATE OR REPLACE FUNCTION public.hr_hire_tasks()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date; v_hr uuid; v_bank uuid; v_cr uuid; v_join date; v_j date; p text;
BEGIN
  SELECT user_id INTO v_hr FROM public.work_rule_settings WHERE key='hr_tasks_assignee';
  SELECT user_id INTO v_bank FROM public.work_rule_settings WHERE key='hire_bank_assignee';
  SELECT id INTO v_cr FROM public.users WHERE role='admin' AND is_active ORDER BY created_at LIMIT 1;
  IF v_hr IS NULL THEN RETURN NEW; END IF;
  SELECT o.joining_date INTO v_join FROM public.hr_offers o
   WHERE (NEW.email IS NOT NULL AND lower(o.candidate_email) = lower(NEW.email)) OR lower(btrim(o.candidate_name)) = lower(btrim(NEW.name))
   ORDER BY o.created_at DESC LIMIT 1;
  v_j := GREATEST(COALESCE(v_join, v_today), v_today);
  p := 'Hire: ' || left(NEW.name, 60) || ' - ';
  PERFORM public.work__plain_task(p || 'send the offer letter in the right role format', v_today, v_hr, v_cr);
  PERFORM public.work__plain_task(p || 'collect documents: PAN, Aadhaar, bank details, photo', v_today, v_hr, v_cr);
  PERFORM public.work__plain_task(p || 'create the login (Add Member) with the correct role and a typed salary', v_today, v_hr, v_cr);
  PERFORM public.work__plain_task(p || 'map the WhatsApp number', v_today, v_hr, v_cr);
  PERFORM public.work__plain_task(p || 'email signature banner, real contact email and profile picture', v_today, v_hr, v_cr);
  PERFORM public.work__plain_task(p || 'introduction to the team and their head', v_j, v_hr, v_cr);
  PERFORM public.work__plain_task(p || 'welcome message and joining-day arrangements: seat, system, access', v_j, v_hr, v_cr);
  PERFORM public.work__plain_task(p || 'install the Android or Windows app and grant the phone permissions', v_j, v_hr, v_cr);
  PERFORM public.work__plain_task(p || 'check that they checked in on day 1', v_j, v_hr, v_cr);
  PERFORM public.work__plain_task(p || 'ID card or visiting card', v_j + 2, v_hr, v_cr);
  PERFORM public.work__plain_task(p || 'start role training (onboarding checklist and tests)', v_j + 1, v_hr, v_cr);
  PERFORM public.work__plain_task(p || '1-week check-in', v_j + 7, v_hr, v_cr);
  PERFORM public.work__plain_task(p || '30-day review', v_j + 30, v_hr, v_cr);
  PERFORM public.work__plain_task(p || 'probation confirmation', (v_j + interval '6 months')::date, v_hr, v_cr);
  PERFORM public.work__plain_task(p || 'add the new joiner''s bank details for salary payment', v_today + 2, v_bank, v_cr);
  PERFORM public.work_push(v_hr, 'New hire: ' || left(NEW.name, 50), '14 tasks added to your list', '/my-work', 'work-hire-' || NEW.id::text);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $function$;

NOTIFY pgrst, 'reload schema';

-- VERIFY: SELECT prosrc LIKE '%interval ''6 months''%' AS six_months, prosrc NOT LIKE '%v_j + 90%' AS no_90 FROM pg_proc WHERE proname = 'hr_hire_tasks';
