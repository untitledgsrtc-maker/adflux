-- Phase 969 (owner, 28 Dec 2026): every article on untitledad.in needs a photo. The daily agent's draft without one gives
-- Safika a job with a link (/website-photo/<article>); her photo puts the article on the website at once, without a second look.
-- Adds: 3 columns on website_articles, 1 public bucket, 1 storage rule, 4 functions. No table of this app is changed. Safe to run again.
-- UNDO: DROP FUNCTION public.website_add_draft(text,text,text,text,text,text,text,text); then rename website_add_draft_base back to
--       website_add_draft and GRANT EXECUTE on it to anon.
BEGIN;

ALTER TABLE public.website_articles
  ADD COLUMN IF NOT EXISTS photo_ask text NOT NULL DEFAULT '' CHECK (char_length(photo_ask) <= 300),
  ADD COLUMN IF NOT EXISTS photo_alt text NOT NULL DEFAULT '' CHECK (char_length(photo_alt) <= 140),
  ADD COLUMN IF NOT EXISTS photo_task uuid REFERENCES public.work_tasks(id) ON DELETE SET NULL;
ALTER TABLE public.website_articles DROP CONSTRAINT IF EXISTS website_articles_photo_needed;
ALTER TABLE public.website_articles ADD CONSTRAINT website_articles_photo_needed CHECK (published_at IS NULL OR photo <> '');

-- Public to look at (the website shows it), closed to everything else.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('website-photos', 'website-photos', true, 5242880, ARRAY['image/jpeg'])
ON CONFLICT (id) DO NOTHING;

-- May this person give the photo of this article? The one who has the job now, or an admin.
CREATE OR REPLACE FUNCTION public.website_may_give_photo(p_article bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.website_articles a WHERE a.id = p_article AND a.published_at IS NULL AND (public.website_is_admin()
  OR EXISTS (SELECT 1 FROM public.work_task_parts p JOIN public.users u ON u.id = p.assignee_id AND u.is_active
              WHERE p.task_id = a.photo_task AND p.assignee_id = (SELECT auth.uid())))) $$;
REVOKE ALL ON FUNCTION public.website_may_give_photo(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.website_may_give_photo(bigint) TO authenticated;

-- File name: a<article>-<time>.jpg
DROP POLICY IF EXISTS website_photo_insert ON storage.objects;
CREATE POLICY website_photo_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'website-photos' AND CASE WHEN objects.name ~ '^a[0-9]{1,15}-[0-9]{13}[.]jpg$'
    THEN public.website_may_give_photo(substring(objects.name FROM '^a([0-9]+)-')::bigint) ELSE false END);

-- What the photo page shows. Nothing for people who do not have the job.
CREATE OR REPLACE FUNCTION public.website_photo_job(p_article bigint) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT jsonb_build_object('title', a.title, 'summary', a.summary, 'ask', a.photo_ask, 'slug', a.slug, 'live', a.published_at IS NOT NULL)
  FROM public.website_articles a WHERE a.id = p_article AND (public.website_is_admin()
    OR EXISTS (SELECT 1 FROM public.work_task_parts p WHERE p.task_id = a.photo_task AND p.assignee_id = (SELECT auth.uid()))) $$;
REVOKE ALL ON FUNCTION public.website_photo_job(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.website_photo_job(bigint) TO authenticated;

-- The photo is uploaded: put it on the article, put the article on the website, finish the job.
CREATE OR REPLACE FUNCTION public.website_give_photo(p_article bigint, p_photo text, p_alt text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_task uuid; v_live timestamptz; v_part record;
BEGIN
  SELECT photo_task, published_at INTO v_task, v_live FROM public.website_articles WHERE id = p_article FOR UPDATE;
  IF v_live IS NOT NULL THEN RAISE EXCEPTION 'This article is already on the website.'; END IF;
  IF NOT public.website_may_give_photo(p_article) THEN RAISE EXCEPTION 'not your task' USING ERRCODE = '42501'; END IF;
  IF p_photo !~ ('^a' || p_article || '-[0-9]{13}[.]jpg$')
     OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'website-photos' AND o.name = p_photo) THEN RAISE EXCEPTION 'The photo did not arrive. Try again.'; END IF;
  IF char_length(btrim(coalesce(p_alt, ''))) NOT BETWEEN 5 AND 140 THEN RAISE EXCEPTION 'Write what the photo shows.'; END IF;
  UPDATE public.website_articles SET photo = p_photo, photo_alt = btrim(p_alt), published_at = now(), updated_at = now() WHERE id = p_article;
  FOR v_part IN SELECT id, status FROM public.work_task_parts WHERE task_id = v_task AND assignee_id = auth.uid() AND status <> 'finished' LOOP
    IF v_part.status = 'postponed' THEN PERFORM public.work_move_part(v_part.id, 'assigned'); END IF;
    PERFORM public.work_finish_part(v_part.id, 'Photo added, the article is on the website');
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.website_give_photo(bigint, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.website_give_photo(bigint, text, text) TO authenticated;

-- The agent's door: the old one stays inside (it checks the secret code and the limit of 15 drafts), the new one adds the photo job.
DO $$ BEGIN
  IF to_regprocedure('public.website_add_draft_base(text,text,text,text,text,text,text)') IS NULL THEN
    ALTER FUNCTION public.website_add_draft(text, text, text, text, text, text, text) RENAME TO website_add_draft_base;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.website_add_draft_base(text, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.website_add_draft(code text, slug text, title text, summary text, body text, photo text, service text, photo_ask text DEFAULT '')
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_article bigint; v_to uuid; v_from uuid; v_task uuid; v_due date := (now() AT TIME ZONE 'Asia/Kolkata')::date + 1;
BEGIN
  PERFORM public.website_add_draft_base($1, $2, $3, $4, $5, $6, $7);
  IF $6 <> '' THEN RETURN true; END IF;
  IF char_length(btrim(coalesce($8, ''))) < 10 THEN RAISE EXCEPTION 'An article needs a photo, or photo_ask: what the photo must show.'; END IF;
  SELECT a.id INTO v_article FROM public.website_articles a WHERE a.slug = $2;
  SELECT u.id INTO v_to FROM public.users u WHERE u.role = 'staff' AND u.is_active AND u.name ILIKE 'safika%' ORDER BY u.created_at LIMIT 1;
  SELECT u.id INTO v_from FROM public.users u WHERE u.role = 'admin' AND u.is_active ORDER BY u.created_at LIMIT 1;
  IF v_to IS NOT NULL THEN
    INSERT INTO public.work_members (user_id, added_by) VALUES (v_to, v_from) ON CONFLICT (user_id) DO NOTHING;
    INSERT INTO public.work_tasks (title, note, created_by, due_date) VALUES (left('Blog photo: ' || $3, 120),
      'Photo needed: ' || btrim($8) || E'\n\nAdd it here: https://app.untitledad.in/website-photo/' || v_article || E'\nThe blog goes on the website as soon as you add it.', v_from, v_due) RETURNING id INTO v_task;
    INSERT INTO public.work_task_parts (task_id, assignee_id, due_date) VALUES (v_task, v_to, v_due);
    INSERT INTO public.work_task_log (task_id, user_id, event, detail) VALUES (v_task, v_from, 'created', '{"rule":"website"}');
    PERFORM public.work_push(v_to, 'Blog photo needed', left($3, 80), '/website-photo/' || v_article, 'work-task-' || v_task);
  END IF;
  -- Nobody found: the draft still waits in Website, Articles, marked "Needs a photo".
  UPDATE public.website_articles a SET photo_ask = btrim($8), photo_task = v_task WHERE a.id = v_article;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.website_add_draft(text, text, text, text, text, text, text, text) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.website_add_draft(text, text, text, text, text, text, text, text) TO anon;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY: expect bucket = 1, doors = 1, old_door_closed = true, safika = 1
SELECT (SELECT count(*) FROM storage.buckets WHERE id = 'website-photos' AND public) AS bucket,
       (SELECT count(*) FROM pg_proc WHERE proname = 'website_add_draft') AS doors,
       NOT has_function_privilege('anon', 'public.website_add_draft_base(text,text,text,text,text,text,text)', 'execute') AS old_door_closed,
       (SELECT count(*) FROM public.users WHERE role = 'staff' AND is_active AND name ILIKE 'safika%') AS safika;
