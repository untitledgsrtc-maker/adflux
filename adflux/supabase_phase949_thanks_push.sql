-- supabase_phase949_thanks_push.sql
-- Phase 949 (owner 22 Dec 2026): a Monday-meeting thank-you now sends a phone notification to the
-- person thanked, or to every active member of the team thanked. Before this, it only showed as a
-- home-page card. ADDITIVE ONLY: one new function + one new trigger. Tables, rules and other
-- functions are untouched. Push failure never blocks HR's save (work_push swallows errors, and so does this).
-- Quiet hours are respected (work_push -> is_push_allowed_now). Old meetings (over 7 days) send nothing.
BEGIN;

CREATE OR REPLACE FUNCTION public.thank_you_push() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t record; v_from text; v_body text; u record;
BEGIN
  SELECT meeting_date, from_user_id, reason INTO t FROM public.thank_yous WHERE id = NEW.thank_you_id;
  IF NOT FOUND OR t.meeting_date < (now() AT TIME ZONE 'Asia/Kolkata')::date - 7 THEN RETURN NEW; END IF;
  SELECT split_part(name, ' ', 1) INTO v_from FROM public.users WHERE id = t.from_user_id;
  v_body := 'From ' || COALESCE(v_from, 'a teammate') || ': ' || left(btrim(t.reason), 150);
  IF NEW.user_id IS NOT NULL THEN
    PERFORM public.work_push(NEW.user_id, 'You were thanked', v_body, '/', 'thanks-' || NEW.thank_you_id::text);
  ELSE
    FOR u IN SELECT id FROM public.users
              WHERE is_active AND id IS DISTINCT FROM t.from_user_id
                AND (CASE WHEN team_role = 'sales_manager' THEN 'sales' ELSE team_role END) = NEW.team_role
    LOOP
      PERFORM public.work_push(u.id, 'Your team was thanked', v_body, '/', 'thanks-' || NEW.thank_you_id::text);
    END LOOP;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;   -- never block the thank-you save
END $$;

REVOKE ALL ON FUNCTION public.thank_you_push() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_thank_you_push ON public.thank_you_recipients;
CREATE TRIGGER trg_thank_you_push AFTER INSERT ON public.thank_you_recipients
  FOR EACH ROW EXECUTE FUNCTION public.thank_you_push();

COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY (both true):
-- SELECT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'thank_you_push') AS fn,
--        EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_thank_you_push' AND NOT tgisinternal) AS trg;
