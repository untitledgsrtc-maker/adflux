-- Phase 710: phone health record. Rolled back.
-- Run: bash scripts/run-sql-test.sh db/tests/device_health.test.sql
BEGIN;
DO $$
DECLARE u uuid; u2 uuid; r record; n int;
BEGIN
  SELECT id INTO u  FROM public.users WHERE role = 'sales' AND is_active ORDER BY created_at LIMIT 1;
  SELECT id INTO u2 FROM public.users WHERE role = 'sales' AND is_active ORDER BY created_at OFFSET 1 LIMIT 1;
  DELETE FROM public.device_health WHERE user_id IN (u, u2);
  UPDATE public.users SET app_version_code = 96019 WHERE id IN (u, u2);   -- start as "old app" (rolled back)

  -- no record at all
  SELECT * INTO r FROM public.device_health_status WHERE user_id = u;
  IF r.status IS DISTINCT FROM 'no_app' THEN RAISE EXCEPTION 'no_row_is_no_app: %', r.status; END IF;

  -- installed the new app (version reported) but no report ever arrived: notifications are off
  UPDATE public.users SET app_version_code = 97000 WHERE id = u;
  SELECT * INTO r FROM public.device_health_status WHERE user_id = u;
  IF r.status IS DISTINCT FROM 'needs_fix' OR r.fix_text IS DISTINCT FROM 'Allow Notifications, then reopen the app'
    THEN RAISE EXCEPTION 'installed_but_silent: % / %', r.status, r.fix_text; END IF;

  -- all good
  PERFORM public.record_device_health(u, jsonb_build_object('device_id','d1','app_version_code',97000,'collector_ver',1,
    'brand','vivo','model','V2230','android_ver','15','location_perm','always','battery_unrestricted',true,'gps_on',true,
    'call_log_perm',true,'audio_read_perm',true,'notif_perm',true,'exact_alarm_perm',true,
    'last_point_at', now(), 'last_upload_at', now(), 'queue_len', 0, 'last_call_upload_at', now(),
    'recorder_files_found','yes', 'something_new', 'ignored'));
  SELECT * INTO r FROM public.device_health_status WHERE user_id = u;
  IF r.status IS DISTINCT FROM 'ok' OR r.fix_text IS NOT NULL THEN RAISE EXCEPTION 'all_good_is_ok / unknown_keys_ignored: % %', r.status, r.fix_text; END IF;

  -- second report from the same phone replaces the first
  PERFORM public.record_device_health(u, jsonb_build_object('device_id','d1','collector_ver',1,'location_perm','while_using',
    'battery_unrestricted',false,'gps_on',true,'call_log_perm',true,'last_upload_at', now()));
  SELECT count(*) INTO n FROM public.device_health WHERE user_id = u;
  SELECT * INTO r FROM public.device_health_status WHERE user_id = u;
  IF n <> 1 THEN RAISE EXCEPTION 'upsert_replaces: % rows', n; END IF;
  -- two things wrong: the FIRST one in the fixed order is shown
  IF r.status IS DISTINCT FROM 'needs_fix' OR r.fix_text IS DISTINCT FROM 'Set Location to Allow all the time'
    THEN RAISE EXCEPTION 'status_order: % / %', r.status, r.fix_text; END IF;

  PERFORM public.record_device_health(u, jsonb_build_object('device_id','d1','collector_ver',1,'location_perm','always',
    'battery_unrestricted',false,'gps_on',true,'call_log_perm',true,'last_upload_at', now()));
  SELECT * INTO r FROM public.device_health_status WHERE user_id = u;
  IF r.fix_text IS DISTINCT FROM 'Set Battery to Unrestricted' THEN RAISE EXCEPTION 'battery_fix: %', r.fix_text; END IF;

  PERFORM public.record_device_health(u, jsonb_build_object('device_id','d1','collector_ver',1,'location_perm','always',
    'battery_unrestricted',true,'gps_on',false,'call_log_perm',false,'last_upload_at', now()));
  SELECT * INTO r FROM public.device_health_status WHERE user_id = u;
  IF r.fix_text IS DISTINCT FROM 'Turn Location on' THEN RAISE EXCEPTION 'gps_fix: %', r.fix_text; END IF;

  PERFORM public.record_device_health(u, jsonb_build_object('device_id','d1','collector_ver',1,'location_perm','always',
    'battery_unrestricted',true,'gps_on',true,'call_log_perm',false,'last_upload_at', now()));
  SELECT * INTO r FROM public.device_health_status WHERE user_id = u;
  IF r.fix_text IS DISTINCT FROM 'Allow Call logs' THEN RAISE EXCEPTION 'call_fix: %', r.fix_text; END IF;

  -- notifications off comes first: without them nothing can be uploaded
  PERFORM public.record_device_health(u, jsonb_build_object('device_id','d1','collector_ver',1,'location_perm','denied',
    'battery_unrestricted',false,'gps_on',true,'call_log_perm',false,'notif_perm',false));
  SELECT * INTO r FROM public.device_health_status WHERE user_id = u;
  IF r.fix_text IS DISTINCT FROM 'Allow Notifications, then reopen the app' THEN RAISE EXCEPTION 'notifications_first: %', r.fix_text; END IF;

  -- a bad label never breaks the upload: it is stored as empty
  PERFORM public.record_device_health(u, jsonb_build_object('device_id','d1','collector_ver',1,'location_perm','sometimes',
    'recorder_files_found','maybe','queue_len','abc','battery_unrestricted','not-a-bool'));
  SELECT * INTO r FROM public.device_health WHERE user_id = u;
  IF r.location_perm IS NOT NULL OR r.recorder_files_found IS NOT NULL OR r.queue_len IS NOT NULL OR r.battery_unrestricted IS NOT NULL
    THEN RAISE EXCEPTION 'bad_enum_rejected_cleanly: %', to_jsonb(r); END IF;

  -- a phone that reports no collector version is the old app
  PERFORM public.record_device_health(u2, jsonb_build_object('device_id','old1','app_version_code',96019));
  SELECT * INTO r FROM public.device_health_status WHERE user_id = u2;
  IF r.status IS DISTINCT FROM 'old_app' THEN RAISE EXCEPTION 'old_app: %', r.status; END IF;

  -- no device id: nothing stored, no error
  PERFORM public.record_device_health(u2, '{"collector_ver":1}'::jsonb);
  PERFORM public.record_device_health(u2, NULL);
  SELECT count(*) INTO n FROM public.device_health WHERE user_id = u2;
  IF n <> 1 THEN RAISE EXCEPTION 'no_device_id_ignored: % rows', n; END IF;
END $$;
ROLLBACK;
SELECT CASE WHEN (SELECT count(*) FROM public.device_health WHERE device_id IN ('d1','old1')) = 0
       THEN 'device_health tests passed' ELSE 'LEFTOVER ROWS - rollback failed' END AS result;
