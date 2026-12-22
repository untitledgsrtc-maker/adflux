-- supabase_phase941_nudge_seen_and_thanks.sql
-- Phase 941 (owner 22 Dec 2026, design _design_reference/task_nudge_thanks_clickable.html):
--   1. A nudge now opens a full screen on the other person's app; when they tap a button it is marked seen,
--      and the person who nudged sees "Seen 3:43 PM".
--   2. When a person finishes their part, the one who gave the task (or a head / HR / admin) can send one
--      thank-you with an emoji; it opens a full screen on the finisher's app.
-- ADDITIVE ONLY: two new columns on work_task_nudges (nobody writes them today), one new table, four new
-- functions. work_nudge_part and every existing table, rule and function stay byte-for-byte. No score / pay link.
BEGIN;

ALTER TABLE public.work_task_nudges ADD COLUMN IF NOT EXISTS seen_at  timestamptz;
ALTER TABLE public.work_task_nudges ADD COLUMN IF NOT EXISTS seen_how text;

CREATE TABLE IF NOT EXISTS public.work_task_thanks (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  part_id    uuid NOT NULL UNIQUE REFERENCES public.work_task_parts(id) ON DELETE CASCADE,   -- one thanks per finished part
  task_id    uuid NOT NULL REFERENCES public.work_tasks(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,                     -- the person thanked
  sent_by    uuid REFERENCES public.users(id) ON DELETE SET NULL,
  emoji      text NOT NULL CHECK (emoji IN ('🙏','👏','🎉','❤️','👍','⭐')),
  line       text NOT NULL CHECK (char_length(btrim(line)) BETWEEN 2 AND 60),
  seen_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS work_task_thanks_user_idx ON public.work_task_thanks (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS work_task_thanks_task_idx ON public.work_task_thanks (task_id);
ALTER TABLE public.work_task_thanks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS work_task_thanks_read ON public.work_task_thanks;
CREATE POLICY work_task_thanks_read ON public.work_task_thanks FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR sent_by = auth.uid() OR public.work_is_head());
REVOKE ALL ON public.work_task_thanks FROM anon, authenticated;
GRANT SELECT ON public.work_task_thanks TO authenticated;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.work_task_thanks; EXCEPTION WHEN OTHERS THEN NULL; END $$;

-- the nudged person taps a button on the full screen (first tap only counts)
CREATE OR REPLACE FUNCTION public.work_nudge_seen(p_nudge uuid, p_how text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_how IS NULL OR p_how NOT IN ('start','open','seen') THEN RAISE EXCEPTION 'bad answer'; END IF;
  UPDATE public.work_task_nudges SET seen_at = now(), seen_how = p_how
   WHERE id = p_nudge AND user_id = auth.uid() AND seen_at IS NULL;
END $$;

-- same people who may nudge may thank; only a finished part, never yourself, once per part
CREATE OR REPLACE FUNCTION public.work_thank_part(p_part uuid, p_emoji text, p_line text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_role text := public.get_my_role();
  p record; t record; v_sender text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO p FROM public.work_task_parts WHERE id = p_part;
  IF NOT FOUND THEN RAISE EXCEPTION 'task not found'; END IF;
  SELECT id, title, created_by INTO t FROM public.work_tasks WHERE id = p.task_id;
  IF NOT (COALESCE(v_role IN ('admin','co_owner','hr'), false) OR public.work_is_head() OR COALESCE(t.created_by = auth.uid(), false)) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF p.assignee_id = auth.uid() THEN RAISE EXCEPTION 'you cannot thank yourself'; END IF;
  IF p.status <> 'finished' THEN RAISE EXCEPTION 'thanks can be sent once the task is finished'; END IF;
  IF EXISTS (SELECT 1 FROM public.work_task_thanks WHERE part_id = p_part) THEN RAISE EXCEPTION 'already thanked for this task'; END IF;
  INSERT INTO public.work_task_thanks (part_id, task_id, user_id, sent_by, emoji, line)
  VALUES (p_part, t.id, p.assignee_id, auth.uid(), p_emoji, btrim(p_line));
  SELECT split_part(name, ' ', 1) INTO v_sender FROM public.users WHERE id = auth.uid();
  PERFORM public.work_push(p.assignee_id, COALESCE(v_sender, 'Your head') || ' says ' || btrim(p_line),
                           p_emoji || ' ' || left(t.title, 120), '/my-work', 'work-thanks-' || p_part::text);
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE OR REPLACE FUNCTION public.work_thanks_seen(p_thanks uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  UPDATE public.work_task_thanks SET seen_at = now() WHERE id = p_thanks AND user_id = auth.uid() AND seen_at IS NULL;
END $$;

-- what the full screen shows: my unseen nudges on still-open parts (last 2 days) + my unseen thanks (last 7 days)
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
         WHERE h.user_id = auth.uid() AND h.seen_at IS NULL AND h.created_at > now() - interval '7 days') y), '[]'::jsonb));
$$;

REVOKE ALL ON FUNCTION public.work_nudge_seen(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.work_thank_part(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.work_thanks_seen(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.work_my_alerts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.work_nudge_seen(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.work_thank_part(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.work_thanks_seen(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.work_my_alerts() TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY (all true):
-- SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='work_task_nudges' AND column_name='seen_at') AS seen_col,
--        to_regclass('public.work_task_thanks') IS NOT NULL AS thanks_tbl,
--        (SELECT count(*) FROM pg_proc WHERE proname IN ('work_nudge_seen','work_thank_part','work_thanks_seen','work_my_alerts')) = 4 AS four_fns,
--        NOT has_table_privilege('authenticated','public.work_task_thanks','insert') AS no_direct_insert;
