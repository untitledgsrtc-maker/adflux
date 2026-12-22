-- Phase 941.2 (owner 22 Dec 2026): a Monday-meeting thank-you must never be missed.
-- It was shown only as a home-page card + a phone push (push only 09:00-20:59, and none for
-- thanks saved before Phase 949). Now it also opens the green full screen (WorkAlertGate)
-- and waits there until the person closes it. Additive only: one nullable column, one new
-- function, work_my_alerts gets a 'meet' list (nudges/thanks parts byte-identical).
BEGIN;

ALTER TABLE public.thank_you_recipients ADD COLUMN IF NOT EXISTS seen_at timestamptz;

CREATE OR REPLACE FUNCTION public.work_meeting_thanks_seen(p_rec uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE public.thank_you_recipients SET seen_at = now()
   WHERE id = p_rec AND user_id = auth.uid() AND seen_at IS NULL;
$$;
REVOKE ALL ON FUNCTION public.work_meeting_thanks_seen(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.work_meeting_thanks_seen(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.work_my_alerts() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'nudges', COALESCE((SELECT jsonb_agg(x ORDER BY x.at) FROM (
        SELECT n.id, n.part_id, n.created_at AS at, split_part(s.name, ' ', 1) AS sender, t.title,
               COALESCE(p.due_date, t.due_date) AS due_date, p.due_time, pr.name AS client
          FROM public.work_task_nudges n
          JOIN public.work_task_parts p ON p.id = n.part_id
          JOIN public.work_tasks t ON t.id = n.task_id
          LEFT JOIN public.users s ON s.id = n.sent_by
          LEFT JOIN public.work_projects pr ON pr.id = t.project_id
         WHERE n.user_id = auth.uid() AND n.seen_at IS NULL AND n.created_at > now() - interval '2 days'
           AND p.assignee_id = auth.uid() AND p.status NOT IN ('finished','postponed')) x), '[]'::jsonb),
    'thanks', COALESCE((SELECT jsonb_agg(y ORDER BY y.at) FROM (
        SELECT h.id, h.part_id, h.created_at AS at, split_part(s.name, ' ', 1) AS sender, h.emoji, h.line, t.title,
               p.finished_at, COALESCE(p.due_date, t.due_date) AS due_date, p.due_time
          FROM public.work_task_thanks h
          JOIN public.work_task_parts p ON p.id = h.part_id
          JOIN public.work_tasks t ON t.id = h.task_id
          LEFT JOIN public.users s ON s.id = h.sent_by
         WHERE h.user_id = auth.uid() AND h.seen_at IS NULL AND h.created_at > now() - interval '7 days') y), '[]'::jsonb),
    -- Phase 941.2: Monday-meeting thank-yous naming this person (last 3 days, not seen, not from herself)
    'meet', COALESCE((SELECT jsonb_agg(z ORDER BY z.at) FROM (
        SELECT r.id, ty.id AS thank_id, ty.created_at AS at, split_part(s.name, ' ', 1) AS sender,
               ty.reason AS line, ty.meeting_date
          FROM public.thank_you_recipients r
          JOIN public.thank_yous ty ON ty.id = r.thank_you_id
          LEFT JOIN public.users s ON s.id = ty.from_user_id
         WHERE r.user_id = auth.uid() AND r.seen_at IS NULL AND ty.created_at > now() - interval '3 days'
           AND ty.from_user_id IS DISTINCT FROM auth.uid()) z), '[]'::jsonb));
$$;
REVOKE ALL ON FUNCTION public.work_my_alerts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.work_my_alerts() TO authenticated;

COMMIT;

-- live pop-up while the app is open (read policy is already open to all logged-in users)
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.thank_you_recipients;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

NOTIFY pgrst, 'reload schema';

-- VERIFY (all true):
-- SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='thank_you_recipients' AND column_name='seen_at') AS seen_col,
--        to_regprocedure('public.work_meeting_thanks_seen(uuid)') IS NOT NULL AS seen_fn,
--        position('''meet''' in pg_get_functiondef('public.work_my_alerts()'::regprocedure)) > 0 AS meet_list,
--        EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND tablename='thank_you_recipients') AS realtime;
