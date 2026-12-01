-- Phase 756 - one-time clean-up after Phase 755 (owner approved, 1 Dec 2026). Idempotent.
--  a. Unfinished rule tasks whose quote was deleted before the new delete rule existed
--     (deleted quotes UA/AUTO/2026-27/0282 and test quote UA-2026-0903): removed, with a copy
--     kept in _bak_work_tasks_p756 (drop after 30 days).
--  b. Repeating tasks of deleted quotes: switched off.
--  c. Open "Report making" tasks of live quotes: given their due date (day after the campaign ends).
CREATE TABLE IF NOT EXISTS public._bak_work_tasks_p756 (task jsonb, parts jsonb, saved_at timestamptz DEFAULT now());
ALTER TABLE public._bak_work_tasks_p756 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public._bak_work_tasks_p756 FROM PUBLIC, anon, authenticated;

WITH gone AS (
  SELECT w.id FROM public.work_tasks w
   WHERE w.source_kind IS NOT NULL AND w.source_quote_id IS NULL AND w.status <> 'finished'
), saved AS (
  INSERT INTO public._bak_work_tasks_p756 (task, parts)
  SELECT to_jsonb(w), (SELECT jsonb_agg(to_jsonb(p)) FROM public.work_task_parts p WHERE p.task_id = w.id)
    FROM public.work_tasks w WHERE w.id IN (SELECT id FROM gone)
  RETURNING 1
)
DELETE FROM public.work_tasks WHERE id IN (SELECT id FROM gone) AND (SELECT count(*) FROM saved) >= 0;

UPDATE public.work_templates SET is_active = false
 WHERE is_active AND ((govt_kind IS NOT NULL AND govt_quote_id IS NULL)
                   OR (source_quote_id IS NULL AND govt_quote_id IS NULL AND title LIKE '%(UA-2026-0903)%'));

UPDATE public.work_task_parts p SET due_date = q.campaign_end_date + 1
  FROM public.work_tasks t JOIN public.quotes q ON q.id = t.source_quote_id
 WHERE p.task_id = t.id AND t.source_kind = 'report' AND p.status <> 'finished' AND p.due_date IS NULL AND q.campaign_end_date IS NOT NULL;
UPDATE public.work_tasks t SET due_date = q.campaign_end_date + 1
  FROM public.quotes q
 WHERE q.id = t.source_quote_id AND t.source_kind = 'report' AND t.status <> 'finished' AND t.due_date IS NULL AND q.campaign_end_date IS NOT NULL;

-- VERIFY
SELECT (SELECT count(*) FROM public.work_tasks WHERE source_kind IS NOT NULL AND source_quote_id IS NULL AND status <> 'finished')::int AS leftover_open_tasks_expect_0,
       (SELECT count(*) FROM public._bak_work_tasks_p756)::int AS copies_kept,
       (SELECT count(*) FROM public.work_templates WHERE is_active AND govt_kind IS NOT NULL AND govt_quote_id IS NULL)::int AS leftover_repeating_expect_0,
       (SELECT count(*) FROM public.work_tasks t JOIN public.quotes q ON q.id = t.source_quote_id
         WHERE t.source_kind = 'report' AND t.status <> 'finished' AND t.due_date IS NULL AND q.campaign_end_date IS NOT NULL)::int AS report_without_date_expect_0;
