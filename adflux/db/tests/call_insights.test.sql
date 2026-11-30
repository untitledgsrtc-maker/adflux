-- Phase 726: AI call notes - who may read them, and the claim / save rules. Rolled back.
-- Run: bash scripts/run-sql-test.sh db/tests/call_insights.test.sql
BEGIN;
DO $$
DECLARE
  u uuid; adm uuid; lead uuid; lphone text; cid uuid; cid_short uuid; cid_norec uuid; r record; n int; ok boolean;
BEGIN
  SELECT l.telecaller_id, l.id, right(regexp_replace(l.phone, '[^0-9]', '', 'g'), 10) INTO u, lead, lphone
    FROM public.leads l JOIN public.users x ON x.id = l.telecaller_id AND x.is_active AND x.role = 'telecaller'
   WHERE length(regexp_replace(l.phone, '[^0-9]', '', 'g')) >= 10 ORDER BY l.created_at DESC LIMIT 1;
  SELECT id INTO adm FROM public.users WHERE role = 'admin' AND is_active ORDER BY created_at LIMIT 1;

  INSERT INTO public.call_logs (user_id, lead_id, client_phone, call_at, duration_seconds, outcome, direction, recording_url)
  VALUES (u, lead, lphone, '2020-07-01 11:00+05:30', 95, 'connected', 'outgoing', u::text || '/2020-07/a.m4a') RETURNING id INTO cid;
  INSERT INTO public.call_logs (user_id, lead_id, client_phone, call_at, duration_seconds, outcome, direction, recording_url)
  VALUES (u, lead, lphone, '2020-07-01 12:00+05:30', 12, 'connected', 'outgoing', u::text || '/2020-07/b.m4a') RETURNING id INTO cid_short;
  INSERT INTO public.call_logs (user_id, lead_id, client_phone, call_at, duration_seconds, outcome, direction)
  VALUES (u, lead, lphone, '2020-07-01 13:00+05:30', 95, 'connected', 'outgoing') RETURNING id INTO cid_norec;

  -- claim: only a recorded call of 30 s or more, and only once
  SELECT * INTO r FROM public.claim_call_insight(cid, 400);
  IF r.path IS DISTINCT FROM u::text || '/2020-07/a.m4a' THEN RAISE EXCEPTION 'claim_returns_path: %', to_jsonb(r); END IF;
  IF EXISTS (SELECT 1 FROM public.claim_call_insight(cid, 400)) THEN RAISE EXCEPTION 'claim_only_once'; END IF;
  IF EXISTS (SELECT 1 FROM public.claim_call_insight(cid_short, 400)) THEN RAISE EXCEPTION 'short_call_not_claimed'; END IF;
  IF EXISTS (SELECT 1 FROM public.claim_call_insight(cid_norec, 400)) THEN RAISE EXCEPTION 'no_recording_not_claimed'; END IF;
  SELECT status INTO r FROM public.call_insights WHERE call_id = cid;
  IF r.status <> 'processing' THEN RAISE EXCEPTION 'claimed_is_processing: %', r.status; END IF;

  -- a failed note can be claimed again (retry); a done note cannot
  PERFORM public.save_call_insight(cid, 'failed', NULL, NULL, NULL, 'service down');
  IF NOT EXISTS (SELECT 1 FROM public.claim_call_insight(cid, 400)) THEN RAISE EXCEPTION 'failed_can_retry'; END IF;
  PERFORM public.save_call_insight(cid, 'done', 'namaste ...', 'gu',
     '{"summary":"Client wants a quote.","objections":["price"],"offer_explained":"partly","next_step":"Send quote","coaching":"","client_said":"ok","worth_listening":true,"customer_mood":"unhappy","mood_reason":"waited two days","service_score":4,"complaint":true,"complaint_text":"screen off"}'::jsonb, NULL);
  SELECT * INTO r FROM public.call_insights WHERE call_id = cid;
  IF r.status <> 'done' OR r.summary <> 'Client wants a quote.' OR r.worth_listening IS NOT TRUE OR r.objections <> ARRAY['price']
     OR r.user_id <> u OR r.transcript <> 'namaste ...' THEN RAISE EXCEPTION 'save_done: %', to_jsonb(r); END IF;
  IF r.customer_mood IS DISTINCT FROM 'unhappy' OR r.service_score IS DISTINCT FROM 4 OR r.complaint IS NOT TRUE
     OR r.complaint_text IS DISTINCT FROM 'screen off' OR r.mood_reason IS DISTINCT FROM 'waited two days'
    THEN RAISE EXCEPTION 'save_score_fields: %', to_jsonb(r); END IF;
  IF EXISTS (SELECT 1 FROM public.claim_call_insight(cid, 400)) THEN RAISE EXCEPTION 'done_not_claimed_again'; END IF;

  -- daily spend guard: with the cap at 0 nothing is claimed
  INSERT INTO public.call_logs (user_id, lead_id, client_phone, call_at, duration_seconds, outcome, direction, recording_url)
  VALUES (u, lead, lphone, '2020-07-01 14:00+05:30', 95, 'connected', 'outgoing', u::text || '/2020-07/c.m4a') RETURNING id INTO cid_short;
  IF EXISTS (SELECT 1 FROM public.claim_call_insight(cid_short, 0)) THEN RAISE EXCEPTION 'daily_cap_blocks'; END IF;

  -- who can read (Phase 727): the rep reads their OWN notes; another rep reads none
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO n FROM public.call_insights WHERE call_id = cid;
  EXECUTE 'RESET ROLE';
  IF n <> 1 THEN RAISE EXCEPTION 'rep_reads_own_note: %', n; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub',
     (SELECT id FROM public.users WHERE is_active AND role = 'sales' AND COALESCE(is_sales_head, false) = false AND id <> u ORDER BY created_at LIMIT 1),
     'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO n FROM public.call_insights WHERE call_id = cid;
  EXECUTE 'RESET ROLE';
  IF n <> 0 THEN RAISE EXCEPTION 'other_rep_cannot_read: %', n; END IF;
  -- the sales head reads everyone's
  IF EXISTS (SELECT 1 FROM public.users WHERE is_active AND COALESCE(is_sales_head, false)) THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub',
       (SELECT id FROM public.users WHERE is_active AND COALESCE(is_sales_head, false) ORDER BY created_at LIMIT 1), 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    SELECT count(*) INTO n FROM public.call_insights WHERE call_id = cid;
    EXECUTE 'RESET ROLE';
    IF n <> 1 THEN RAISE EXCEPTION 'sales_head_reads_all: %', n; END IF;
  END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO n FROM public.call_insights WHERE call_id = cid;
  ok := public.can_request_call_insight();
  EXECUTE 'RESET ROLE';
  IF n <> 1 OR ok IS NOT TRUE THEN RAISE EXCEPTION 'admin_can_read_and_request: %, %', n, ok; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  ok := public.can_request_call_insight();
  EXECUTE 'RESET ROLE';
  IF ok IS NOT FALSE THEN RAISE EXCEPTION 'rep_cannot_request: %', ok; END IF;
END $$;
ROLLBACK;
SELECT CASE WHEN (SELECT count(*) FROM public.call_logs WHERE call_at < '2020-12-31') = 0
             AND (SELECT count(*) FROM public.call_insights WHERE call_at < '2020-12-31') = 0
       THEN 'call_insights tests passed' ELSE 'LEFTOVER ROWS - rollback failed' END AS result;
