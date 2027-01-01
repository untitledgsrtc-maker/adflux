-- Phase 977.2 (01-01-2027): every work task asks for a screenshot, for everyone.
-- Owner: "Every task with proof" + "For everyone". The Phase 956/957/977 trigger now sets needs_proof on
-- every new task; all open tasks get it. The Phase 952 rule in work_finish_part does the asking
-- (the assignee must attach one; a head finishing someone else's part may still skip it).
-- website_give_photo: the photo put on the website is the proof, so that blog task is finished without a
-- screenshot (before this, the Phase 957 blog-photo rule made that finish fail).
BEGIN;

CREATE OR REPLACE FUNCTION public.tg_work_report_needs_proof()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.needs_proof := true;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_work_report_needs_proof ON public.work_tasks;
CREATE TRIGGER trg_work_report_needs_proof
  BEFORE INSERT ON public.work_tasks
  FOR EACH ROW EXECUTE FUNCTION public.tg_work_report_needs_proof();

UPDATE public.work_tasks SET needs_proof = true WHERE status <> 'finished' AND NOT needs_proof;

CREATE OR REPLACE FUNCTION public.website_give_photo(p_article bigint, p_photo text, p_alt text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_task uuid; v_live timestamptz; v_part record;
BEGIN
  SELECT photo_task, published_at INTO v_task, v_live FROM public.website_articles WHERE id = p_article FOR UPDATE;
  IF v_live IS NOT NULL THEN RAISE EXCEPTION 'This article is already on the website.'; END IF;
  IF NOT public.website_may_give_photo(p_article) THEN RAISE EXCEPTION 'not your task' USING ERRCODE = '42501'; END IF;
  IF p_photo !~ ('^a' || p_article || '-[0-9]{13}[.]jpg$')
     OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'website-photos' AND o.name = p_photo) THEN RAISE EXCEPTION 'The photo did not arrive. Try again.'; END IF;
  IF char_length(btrim(coalesce(p_alt, ''))) NOT BETWEEN 5 AND 140 THEN RAISE EXCEPTION 'Write what the photo shows.'; END IF;
  UPDATE public.website_articles SET photo = p_photo, photo_alt = btrim(p_alt), published_at = now(), updated_at = now() WHERE id = p_article;
  UPDATE public.work_tasks SET needs_proof = false WHERE id = v_task;   -- Phase 977.2: the website photo is the proof
  FOR v_part IN SELECT id, status FROM public.work_task_parts WHERE task_id = v_task AND assignee_id = auth.uid() AND status <> 'finished' LOOP
    IF v_part.status = 'postponed' THEN PERFORM public.work_move_part(v_part.id, 'assigned'); END IF;
    PERFORM public.work_finish_part(v_part.id, 'Photo added, the article is on the website');
  END LOOP;
END $function$;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY: trigger_on = true, open_without_proof = 0, photo_fix = true
SELECT
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_work_report_needs_proof' AND NOT tgisinternal) AS trigger_on,
  (SELECT count(*) FROM public.work_tasks WHERE status <> 'finished' AND NOT needs_proof) AS open_without_proof,
  (SELECT prosrc LIKE '%needs_proof = false%' FROM pg_proc WHERE proname = 'website_give_photo') AS photo_fix;
