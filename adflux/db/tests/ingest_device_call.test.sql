-- Phase 709: server-side call ingest. Year-2020 calls for one telecaller, rolled back.
-- Run: bash scripts/run-sql-test.sh db/tests/ingest_device_call.test.sql
BEGIN;
DO $$
DECLARE
  u uuid; lead uuid; lphone text; res text; n int; r record;
  t0 bigint := (extract(epoch from timestamptz '2020-05-04 11:00:00+05:30') * 1000)::bigint;
  ms bigint;
  unk text := '9000000001'; unk2 text := '9000000002'; unk3 text := '9000000003';
BEGIN
  -- a telecaller and one of their leads whose phone is unique among their leads
  SELECT l.telecaller_id, l.id, right(regexp_replace(l.phone, '[^0-9]', '', 'g'), 10)
    INTO u, lead, lphone
    FROM public.leads l JOIN public.users x ON x.id = l.telecaller_id AND x.is_active AND x.role = 'telecaller'
   WHERE length(regexp_replace(l.phone, '[^0-9]', '', 'g')) >= 10
     AND NOT EXISTS (SELECT 1 FROM public.leads o WHERE o.id <> l.id
                       AND (o.telecaller_id = l.telecaller_id OR o.assigned_to = l.telecaller_id)
                       AND right(regexp_replace(o.phone, '[^0-9]', '', 'g'), 10) = right(regexp_replace(l.phone, '[^0-9]', '', 'g'), 10))
   ORDER BY l.created_at DESC LIMIT 1;
  IF u IS NULL THEN RAISE EXCEPTION 'fixture: no telecaller lead found'; END IF;

  -- 1. a new outgoing call to an unknown number
  res := public.ingest_device_call(u, jsonb_build_object('number', unk, 'type', 'outgoing', 'date_ms', t0, 'duration_s', 95, 'device_call_id', 'a1'));
  SELECT * INTO r FROM public.call_logs WHERE user_id = u AND client_phone = unk;
  IF res <> 'inserted' OR r.direction <> 'outgoing' OR r.duration_seconds <> 95 OR r.outcome <> 'connected' OR r.lead_id IS NOT NULL
    THEN RAISE EXCEPTION 'outgoing_new_inserts: % %', res, to_jsonb(r); END IF;

  -- 2. same call again: by device id, then by time without an id
  res := public.ingest_device_call(u, jsonb_build_object('number', unk, 'type', 'outgoing', 'date_ms', t0, 'duration_s', 95, 'device_call_id', 'a1'));
  IF res <> 'duplicate' THEN RAISE EXCEPTION 'same_device_call_id_twice_is_duplicate: %', res; END IF;
  res := public.ingest_device_call(u, jsonb_build_object('number', '+91 90000 00001', 'type', 'outgoing', 'date_ms', t0 + 20000, 'duration_s', 95));
  SELECT count(*) INTO n FROM public.call_logs WHERE user_id = u AND client_phone = unk;
  IF res <> 'duplicate' OR n <> 1 THEN RAISE EXCEPTION 'exact_dup_is_duplicate: %, % rows', res, n; END IF;

  -- 3. app tap row 40 s before the phone's own entry: fill the duration, keep the outcome
  ms := t0 + 3600000;
  INSERT INTO public.call_logs (user_id, lead_id, client_phone, call_at, outcome, notes)
  VALUES (u, lead, lphone, to_timestamp((ms - 40000) / 1000.0), 'no_answer', 'tel-tap audit (test)');
  res := public.ingest_device_call(u, jsonb_build_object('number', lphone, 'type', 'outgoing', 'date_ms', ms, 'duration_s', 95, 'device_call_id', 'a2'));
  SELECT count(*) INTO n FROM public.call_logs WHERE user_id = u AND client_phone = lphone AND call_at < '2021-01-01';
  SELECT * INTO r FROM public.call_logs WHERE user_id = u AND client_phone = lphone AND call_at < '2021-01-01';
  IF res <> 'patched_tap' OR n <> 1 OR r.duration_seconds <> 95 OR r.outcome <> 'no_answer' OR r.direction IS DISTINCT FROM 'outgoing'
    THEN RAISE EXCEPTION 'outgoing_patches_tap: %, % rows, %', res, n, to_jsonb(r); END IF;

  -- 4. a good duration already on the row is never overwritten
  res := public.ingest_device_call(u, jsonb_build_object('number', lphone, 'type', 'outgoing', 'date_ms', ms + 5000, 'duration_s', 300));
  SELECT duration_seconds INTO n FROM public.call_logs WHERE user_id = u AND client_phone = lphone AND call_at < '2021-01-01';
  IF res <> 'duplicate' OR n <> 95 THEN RAISE EXCEPTION 'already_good_duration_not_overwritten: %, %', res, n; END IF;

  -- 5. tap saved under the lead's number, phone dialled a different stored number 3 min later
  ms := t0 + 2 * 3600000;
  INSERT INTO public.call_logs (user_id, lead_id, client_phone, call_at, outcome, notes)
  VALUES (u, lead, lphone, to_timestamp((ms - 180000) / 1000.0), 'no_answer', 'tel-tap audit (test)');
  res := public.ingest_device_call(u, jsonb_build_object('number', unk2, 'type', 'outgoing', 'date_ms', ms, 'duration_s', 61));
  SELECT count(*) INTO n FROM public.call_logs WHERE user_id = u AND client_phone = unk2;
  IF res <> 'patched_tap' OR n <> 0 THEN RAISE EXCEPTION 'tap_different_number_within_5min_patched: %, % new rows', res, n; END IF;
  PERFORM 1 FROM public.call_logs WHERE user_id = u AND client_phone = lphone AND call_at < '2021-01-01' AND duration_seconds = 61;
  IF NOT FOUND THEN RAISE EXCEPTION 'tap_different_number_within_5min_patched: duration not filled'; END IF;

  -- 6. missed call: ring seconds are not talk time
  ms := t0 + 3 * 3600000;
  res := public.ingest_device_call(u, jsonb_build_object('number', unk3, 'type', 'missed', 'date_ms', ms, 'duration_s', 23));
  SELECT * INTO r FROM public.call_logs WHERE user_id = u AND client_phone = unk3;
  IF res <> 'inserted' OR r.duration_seconds <> 0 OR r.direction <> 'missed' OR r.outcome <> 'no_answer'
    THEN RAISE EXCEPTION 'missed_duration_zero: % %', res, to_jsonb(r); END IF;

  -- 7. the same ring later reported as answered: upgrade the row, no second row
  res := public.ingest_device_call(u, jsonb_build_object('number', unk3, 'type', 'incoming', 'date_ms', ms, 'duration_s', 40));
  SELECT count(*) INTO n FROM public.call_logs WHERE user_id = u AND client_phone = unk3;
  SELECT * INTO r FROM public.call_logs WHERE user_id = u AND client_phone = unk3;
  IF n <> 1 OR r.direction <> 'incoming' OR r.outcome <> 'connected' THEN RAISE EXCEPTION 'missed_upgrades_to_incoming: % rows %', n, to_jsonb(r); END IF;

  -- 8. rejected is stored as missed; voicemail / blocked are skipped
  res := public.ingest_device_call(u, jsonb_build_object('number', '9000000004', 'type', 'rejected', 'date_ms', ms + 60000, 'duration_s', 4));
  PERFORM 1 FROM public.call_logs WHERE user_id = u AND client_phone = '9000000004' AND direction = 'missed' AND duration_seconds = 0;
  IF res <> 'inserted' OR NOT FOUND THEN RAISE EXCEPTION 'rejected_becomes_missed: %', res; END IF;
  res := public.ingest_device_call(u, jsonb_build_object('number', '9000000005', 'type', 'voicemail', 'date_ms', ms, 'duration_s', 4));
  PERFORM 1 FROM public.call_logs WHERE user_id = u AND client_phone = '9000000005';
  IF res <> 'skipped' OR FOUND THEN RAISE EXCEPTION 'voicemail_skipped: %', res; END IF;
  IF public.ingest_device_call(u, jsonb_build_object('number', '', 'type', 'outgoing', 'date_ms', ms)) <> 'skipped'
     OR public.ingest_device_call(u, jsonb_build_object('number', '9000000006', 'type', 'outgoing')) <> 'skipped'
    THEN RAISE EXCEPTION 'bad_input_skipped'; END IF;

  -- 9. a fresh incoming call from the lead's number (any formatting) is linked to the lead
  res := public.ingest_device_call(u, jsonb_build_object('number', '+91-' || lphone, 'type', 'incoming', 'date_ms', t0 + 5 * 3600000, 'duration_s', 70));
  PERFORM 1 FROM public.call_logs WHERE user_id = u AND client_phone = lphone AND call_at < '2021-01-01' AND direction = 'incoming' AND lead_id = lead AND duration_seconds = 70;
  IF res <> 'inserted' OR NOT FOUND THEN RAISE EXCEPTION 'lead_matched_any_format: %', res; END IF;
END $$;
ROLLBACK;
SELECT CASE WHEN (SELECT count(*) FROM public.call_logs WHERE call_at < '2020-12-31') = 0
       THEN 'ingest_device_call tests passed' ELSE 'LEFTOVER ROWS - rollback failed' END AS result;
