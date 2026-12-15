-- Phase 895.27 (15 Dec 2026): a screenshot when a job is finished (owner yes 15 Dec 2026).
-- Additive only: one nullable column nobody else reads, one private bucket, its 3 storage policies, one RPC.
-- Who can open a picture: the person who finished the job, the person who gave the job, a work head, admin / co_owner.
-- Path: work-done/<user id>/<part id>-<time>.jpg

BEGIN;

ALTER TABLE public.work_task_parts ADD COLUMN IF NOT EXISTS finish_image text;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('work-done', 'work-done', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS work_done_insert_own ON storage.objects;
CREATE POLICY work_done_insert_own ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'work-done' AND (storage.foldername(objects.name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS work_done_delete_own ON storage.objects;
CREATE POLICY work_done_delete_own ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'work-done' AND (storage.foldername(objects.name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS work_done_read ON storage.objects;
CREATE POLICY work_done_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'work-done' AND (
    (storage.foldername(objects.name))[1] = auth.uid()::text
    OR public.get_my_role() IN ('admin', 'co_owner')
    OR EXISTS (SELECT 1 FROM public.work_task_parts p JOIN public.work_tasks t ON t.id = p.task_id
                WHERE p.finish_image = objects.name AND (t.created_by = auth.uid() OR public.work_is_head()))));

-- The person who finished the job saves (or removes, p_path NULL) the picture on her own finished part.
CREATE OR REPLACE FUNCTION public.work_set_finish_image(p_part uuid, p_path text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := auth.uid(); v_part public.work_task_parts%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.work_is_active_user() THEN RAISE EXCEPTION 'login required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_part FROM public.work_task_parts WHERE id = p_part;
  IF NOT FOUND THEN RAISE EXCEPTION 'task not found'; END IF;
  IF v_part.assignee_id IS DISTINCT FROM v_uid THEN RAISE EXCEPTION 'not your task' USING ERRCODE = '42501'; END IF;
  IF v_part.status <> 'finished' THEN RAISE EXCEPTION 'finish the job first'; END IF;
  IF p_path IS NOT NULL AND (p_path NOT LIKE v_uid::text || '/%' OR p_path LIKE '%..%') THEN
    RAISE EXCEPTION 'bad picture path' USING ERRCODE = '42501';
  END IF;
  UPDATE public.work_task_parts SET finish_image = p_path WHERE id = p_part;
END;
$$;
REVOKE ALL ON FUNCTION public.work_set_finish_image(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.work_set_finish_image(uuid, text) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect column_ok = 1, bucket_ok = 1, policies = 3, rpc_ok = 1
SELECT (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'work_task_parts' AND column_name = 'finish_image') AS column_ok,
       (SELECT count(*) FROM storage.buckets WHERE id = 'work-done' AND NOT public) AS bucket_ok,
       (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND policyname LIKE 'work_done_%') AS policies,
       (SELECT count(*) FROM pg_proc WHERE proname = 'work_set_finish_image') AS rpc_ok;

-- 895.27.1 (15 Dec 2026): work_task_parts uses column-level SELECT grants; without this every job popup that reads finish_image failed ("permission denied for table work_task_parts").
GRANT SELECT (finish_image) ON public.work_task_parts TO authenticated;
NOTIFY pgrst, 'reload schema';
