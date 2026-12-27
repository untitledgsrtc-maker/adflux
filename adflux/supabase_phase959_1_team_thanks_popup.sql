-- Phase 959.1 (owner 28 Dec 2026): a thank-you to a whole team opens the photo popup for every
-- member, like a thank-you by name (Phase 941.2 covered only people named one by one).
-- A team recipient row is shared by the whole team, so "seen" is kept per person in a new table.
-- Additive: one new table, work_meeting_thanks_seen also handles team rows, work_my_alerts 'meet'
-- adds team rows + team flag + giver id. 'nudges' and 'thanks' parts are byte-identical to live.
-- Team match = same rule as the Phase 949 push: sales_manager counts as sales; active users only.
BEGIN;

CREATE TABLE IF NOT EXISTS public.thank_you_team_seen (
  thank_you_id uuid NOT NULL REFERENCES public.thank_yous(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  seen_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (thank_you_id, user_id)
);
ALTER TABLE public.thank_you_team_seen ENABLE ROW LEVEL SECURITY;   -- no policies: only the DEFINER functions below touch it

CREATE OR REPLACE FUNCTION public.work_meeting_thanks_seen(p_rec uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE public.thank_you_recipients SET seen_at = now()
   WHERE id = p_rec AND user_id = auth.uid() AND seen_at IS NULL;
  -- Phase 959.1: a team row is marked seen for this person only
  INSERT INTO public.thank_you_team_seen (thank_you_id, user_id)
  SELECT r.thank_you_id, auth.uid()
    FROM public.thank_you_recipients r
    JOIN public.users u ON u.id = auth.uid()
   WHERE r.id = p_rec AND r.user_id IS NULL
     AND r.team_role = CASE WHEN u.team_role = 'sales_manager' THEN 'sales' ELSE u.team_role END
  ON CONFLICT DO NOTHING;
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
    -- Monday-meeting thank-yous (last 3 days, not seen, not from herself): by name (941.2) or to her team (959.1).
    -- One per thank-you: named wins over team.
    'meet', COALESCE((SELECT jsonb_agg(z ORDER BY z.at) FROM (
        SELECT DISTINCT ON (ty.id) r.id, ty.id AS thank_id, ty.created_at AS at, split_part(s.name, ' ', 1) AS sender,
               ty.reason AS line, ty.meeting_date, ty.from_user_id AS from_id, (r.user_id IS NULL) AS team
          FROM public.thank_you_recipients r
          JOIN public.thank_yous ty ON ty.id = r.thank_you_id
          LEFT JOIN public.users s ON s.id = ty.from_user_id
          JOIN public.users me ON me.id = auth.uid()
         WHERE ty.created_at > now() - interval '3 days'
           AND ty.from_user_id IS DISTINCT FROM auth.uid()
           AND ((r.user_id = auth.uid() AND r.seen_at IS NULL)
             OR (r.user_id IS NULL AND me.is_active
                 AND r.team_role = CASE WHEN me.team_role = 'sales_manager' THEN 'sales' ELSE me.team_role END
                 AND NOT EXISTS (SELECT 1 FROM public.thank_you_team_seen v WHERE v.thank_you_id = ty.id AND v.user_id = auth.uid())
                 AND NOT EXISTS (SELECT 1 FROM public.thank_you_recipients d WHERE d.thank_you_id = ty.id AND d.user_id = auth.uid())))
         ORDER BY ty.id, (r.user_id IS NULL)) z), '[]'::jsonb));
$$;
REVOKE ALL ON FUNCTION public.work_my_alerts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.work_my_alerts() TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY (expect true, true, true):
-- SELECT to_regclass('public.thank_you_team_seen') IS NOT NULL AS table_ok,
--        position('thank_you_team_seen' in pg_get_functiondef('public.work_meeting_thanks_seen(uuid)'::regprocedure)) > 0 AS seen_fn_ok,
--        position('from_id' in pg_get_functiondef('public.work_my_alerts()'::regprocedure)) > 0 AS alerts_ok;
