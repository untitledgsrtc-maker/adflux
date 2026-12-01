-- Phase 720: which calls get their recording uploaded, and who may attach one. Rolled back.
-- Run: bash scripts/run-sql-test.sh db/tests/call_recordings.test.sql
BEGIN;
DO $$
DECLARE
  u uuid; u2 uuid; lead uuid; lphone text; r record; cid uuid; cid_nolead uuid; cid_short uuid;
  ms bigint := (extract(epoch from timestamptz '2020-06-01 11:00:00+05:30') * 1000)::bigint;
BEGIN
  SELECT l.telecaller_id, l.id, right(regexp_replace(l.phone, '[^0-9]', '', 'g'), 10) INTO u, lead, lphone
    FROM public.leads l JOIN public.users x ON x.id = l.telecaller_id AND x.is_active AND x.role = 'telecaller'
   WHERE length(regexp_replace(l.phone, '[^0-9]', '', 'g')) >= 10 ORDER BY l.created_at DESC LIMIT 1;
  SELECT id INTO u2 FROM public.users WHERE is_active AND role = 'sales' ORDER BY created_at LIMIT 1;

  INSERT INTO public.call_logs (user_id, lead_id, client_phone, call_at, duration_seconds, outcome, direction, device_call_id)
  VALUES (u, lead, lphone, timestamptz 'epoch' + ms * interval '1 millisecond', 95, 'connected', 'outgoing', 'r1') RETURNING id INTO cid;
  INSERT INTO public.call_logs (user_id, client_phone, call_at, duration_seconds, outcome, direction, device_call_id)
  VALUES (u, '9000000011', timestamptz 'epoch' + (ms + 600000) * interval '1 millisecond', 95, 'connected', 'outgoing', 'r2') RETURNING id INTO cid_nolead;
  INSERT INTO public.call_logs (user_id, lead_id, client_phone, call_at, duration_seconds, outcome, direction, device_call_id)
  VALUES (u, lead, lphone, timestamptz 'epoch' + (ms + 1200000) * interval '1 millisecond', 3, 'connected', 'outgoing', 'r3') RETURNING id INTO cid_short;

  SELECT * INTO r FROM public.call_recording_target(u, 'r1', ms);
  IF r.call_id IS DISTINCT FROM cid OR r.wanted IS DISTINCT FROM true THEN RAISE EXCEPTION 'wanted_for_lead_call: %', to_jsonb(r); END IF;

  SELECT * INTO r FROM public.call_recording_target(u, 'r2', ms + 600000);
  IF r.wanted IS DISTINCT FROM false THEN RAISE EXCEPTION 'personal_call_not_wanted: %', to_jsonb(r); END IF;

  SELECT * INTO r FROM public.call_recording_target(u, 'r3', ms + 1200000);
  IF r.wanted IS DISTINCT FROM false THEN RAISE EXCEPTION 'very_short_call_not_wanted: %', to_jsonb(r); END IF;

  -- Phase 736: a call dialled from the app is stored at the TAP time, a little before the
  -- phone's own time for it. The recording must still be wanted (matched by the phone's call id).
  SELECT * INTO r FROM public.call_recording_target(u, 'r1', ms + 41000);
  IF r.call_id IS DISTINCT FROM cid OR r.wanted IS DISTINCT FROM true THEN RAISE EXCEPTION 'wanted_when_stored_time_differs: %', to_jsonb(r); END IF;

  -- unknown call, or another person's call id: nothing wanted
  IF EXISTS (SELECT 1 FROM public.call_recording_target(u, 'nope', ms) WHERE wanted) THEN RAISE EXCEPTION 'unknown_call_not_wanted'; END IF;
  IF EXISTS (SELECT 1 FROM public.call_recording_target(u2, 'r1', ms) WHERE wanted) THEN RAISE EXCEPTION 'other_users_call_not_wanted'; END IF;

  -- another person cannot attach to this call; a path outside the caller's own folder is refused
  PERFORM public.attach_call_recording(u2, cid, u2::text || '/2020-06/' || cid::text || '.m4a');
  PERFORM public.attach_call_recording(u, cid, u2::text || '/2020-06/' || cid::text || '.m4a');
  IF (SELECT recording_url FROM public.call_logs WHERE id = cid) IS NOT NULL THEN RAISE EXCEPTION 'attach_only_own_call_and_folder'; END IF;

  PERFORM public.attach_call_recording(u, cid, u::text || '/2020-06/' || cid::text || '.m4a');
  IF (SELECT recording_url FROM public.call_logs WHERE id = cid) IS DISTINCT FROM u::text || '/2020-06/' || cid::text || '.m4a'
    THEN RAISE EXCEPTION 'attach_sets_path'; END IF;

  -- once attached it is not wanted again, and cannot be overwritten
  SELECT * INTO r FROM public.call_recording_target(u, 'r1', ms);
  IF r.wanted IS DISTINCT FROM false THEN RAISE EXCEPTION 'not_wanted_twice'; END IF;
  PERFORM public.attach_call_recording(u, cid, u::text || '/2020-06/other.m4a');
  IF (SELECT recording_url FROM public.call_logs WHERE id = cid) LIKE '%other.m4a' THEN RAISE EXCEPTION 'no_overwrite'; END IF;

  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'call-recordings' AND public = false) THEN RAISE EXCEPTION 'private_bucket_missing'; END IF;
END $$;
ROLLBACK;
SELECT CASE WHEN (SELECT count(*) FROM public.call_logs WHERE call_at < '2020-12-31') = 0
       THEN 'call_recordings tests passed' ELSE 'LEFTOVER ROWS - rollback failed' END AS result;
