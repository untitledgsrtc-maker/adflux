-- Phase 710 - phone health record (tracking rebuild, spec section 6) + housekeeping.
-- Spec: docs/superpowers/specs/2026-11-30-field-tracking-rebuild-design.md
-- Tests: db/tests/device_health.test.sql
-- The new app reports its own settings so a silent failure shows the same day.
-- Idempotent. No phone reports yet (old app), so the status view shows
-- 'no_app' for everyone until the new APK is installed.

CREATE TABLE IF NOT EXISTS public.device_health (
  user_id              uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  device_id            text NOT NULL,
  reported_at          timestamptz NOT NULL DEFAULT now(),
  app_version_code     int,
  collector_ver        int,
  brand                text,
  model                text,
  android_ver          text,
  location_perm        text CHECK (location_perm IN ('always','while_using','denied')),
  battery_unrestricted boolean,
  gps_on               boolean,
  call_log_perm        boolean,
  audio_read_perm      boolean,
  notif_perm           boolean,
  exact_alarm_perm     boolean,
  last_point_at        timestamptz,
  last_upload_at       timestamptz,
  queue_len            int,
  last_call_upload_at  timestamptz,
  recorder_files_found text CHECK (recorder_files_found IN ('yes','no','recorder_off','unknown')),
  PRIMARY KEY (user_id, device_id)
);
ALTER TABLE public.device_health ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS dh_self_read ON public.device_health;
CREATE POLICY dh_self_read ON public.device_health FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS dh_admin ON public.device_health;
CREATE POLICY dh_admin ON public.device_health FOR ALL TO authenticated
  USING ((SELECT public.get_my_role()) IN ('admin','co_owner'))
  WITH CHECK ((SELECT public.get_my_role()) IN ('admin','co_owner'));

-- Stores one phone's report. Never raises on odd input: a value that does not
-- fit is stored as empty, so a health problem can never fail a GPS upload.
CREATE OR REPLACE FUNCTION public.record_device_health(p_user_id uuid, p_health jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  h   jsonb := p_health;
  dev text;
BEGIN
  IF p_user_id IS NULL OR h IS NULL OR jsonb_typeof(h) <> 'object' THEN RETURN; END IF;
  dev := NULLIF(left(h->>'device_id', 80), '');
  IF dev IS NULL THEN RETURN; END IF;

  INSERT INTO public.device_health AS d (
    user_id, device_id, reported_at, app_version_code, collector_ver, brand, model, android_ver,
    location_perm, battery_unrestricted, gps_on, call_log_perm, audio_read_perm, notif_perm, exact_alarm_perm,
    last_point_at, last_upload_at, queue_len, last_call_upload_at, recorder_files_found)
  VALUES (
    p_user_id, dev, now(),
    public._dh_int(h->>'app_version_code'), public._dh_int(h->>'collector_ver'),
    left(h->>'brand', 60), left(h->>'model', 80), left(h->>'android_ver', 20),
    CASE WHEN h->>'location_perm' IN ('always','while_using','denied') THEN h->>'location_perm' END,
    public._dh_bool(h->'battery_unrestricted'), public._dh_bool(h->'gps_on'), public._dh_bool(h->'call_log_perm'),
    public._dh_bool(h->'audio_read_perm'), public._dh_bool(h->'notif_perm'), public._dh_bool(h->'exact_alarm_perm'),
    public._dh_ts(h->>'last_point_at'), public._dh_ts(h->>'last_upload_at'),
    public._dh_int(h->>'queue_len'), public._dh_ts(h->>'last_call_upload_at'),
    CASE WHEN h->>'recorder_files_found' IN ('yes','no','recorder_off','unknown') THEN h->>'recorder_files_found' END)
  ON CONFLICT (user_id, device_id) DO UPDATE SET
    reported_at = now(),
    app_version_code = EXCLUDED.app_version_code, collector_ver = EXCLUDED.collector_ver,
    brand = EXCLUDED.brand, model = EXCLUDED.model, android_ver = EXCLUDED.android_ver,
    location_perm = EXCLUDED.location_perm, battery_unrestricted = EXCLUDED.battery_unrestricted,
    gps_on = EXCLUDED.gps_on, call_log_perm = EXCLUDED.call_log_perm, audio_read_perm = EXCLUDED.audio_read_perm,
    notif_perm = EXCLUDED.notif_perm, exact_alarm_perm = EXCLUDED.exact_alarm_perm,
    last_point_at = EXCLUDED.last_point_at, last_upload_at = EXCLUDED.last_upload_at,
    queue_len = EXCLUDED.queue_len, last_call_upload_at = EXCLUDED.last_call_upload_at,
    recorder_files_found = EXCLUDED.recorder_files_found;
END;
$function$;

CREATE OR REPLACE FUNCTION public._dh_int(v text) RETURNS int LANGUAGE sql IMMUTABLE
AS $$ SELECT CASE WHEN v ~ '^-?[0-9]{1,9}$' THEN v::int END $$;
CREATE OR REPLACE FUNCTION public._dh_bool(v jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE
AS $$ SELECT CASE WHEN jsonb_typeof(v) = 'boolean' THEN v::text::boolean END $$;
CREATE OR REPLACE FUNCTION public._dh_ts(v text) RETURNS timestamptz LANGUAGE plpgsql STABLE
AS $$ BEGIN RETURN v::timestamptz; EXCEPTION WHEN OTHERS THEN RETURN NULL; END $$;

REVOKE ALL ON FUNCTION public._dh_int(text), public._dh_bool(jsonb), public._dh_ts(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._dh_int(text), public._dh_bool(jsonb), public._dh_ts(text) TO service_role;
REVOKE ALL ON FUNCTION public.record_device_health(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_device_health(uuid, jsonb) TO service_role;

-- One row per tracked person, with a plain status and the first thing to fix.
-- security_invoker: the caller's own row-level rules apply (admin sees all, a rep sees self).
DROP VIEW IF EXISTS public.device_health_status;
CREATE VIEW public.device_health_status WITH (security_invoker = true) AS
SELECT u.id AS user_id, u.name, u.role,
       d.device_id, d.brand, d.model, d.android_ver, d.app_version_code, d.collector_ver, d.reported_at,
       d.location_perm, d.battery_unrestricted, d.gps_on, d.call_log_perm, d.notif_perm, d.exact_alarm_perm,
       d.last_point_at, d.last_upload_at, d.queue_len, d.last_call_upload_at, d.recorder_files_found,
       -- Phase 738: installed (the phone reported version 97000+) but no report has ever
       -- arrived = the phone has no upload key yet, which means notifications are not allowed.
       CASE WHEN d.user_id IS NULL AND COALESCE(u.app_version_code, 0) >= 97000 THEN 'needs_fix'
            WHEN d.user_id IS NULL THEN 'no_app'
            WHEN d.collector_ver IS NULL THEN 'old_app'
            WHEN f.fix_text IS NOT NULL THEN 'needs_fix'
            ELSE 'ok' END AS status,
       CASE WHEN d.user_id IS NULL AND COALESCE(u.app_version_code, 0) >= 97000 THEN 'Allow Notifications, then reopen the app'
            WHEN d.user_id IS NULL OR d.collector_ver IS NULL THEN NULL ELSE f.fix_text END AS fix_text
  FROM public.users u
  LEFT JOIN LATERAL (SELECT * FROM public.device_health x WHERE x.user_id = u.id
                      ORDER BY x.reported_at DESC LIMIT 1) d ON true
  CROSS JOIN LATERAL (SELECT (u.role = 'operation_executive'
                              OR (u.role = 'sales' AND u.team_role IS DISTINCT FROM 'sales_manager')) AS tracked) tr
  LEFT JOIN LATERAL (
    SELECT CASE
      -- Phase 738: notifications first (without them the phone has no upload key, so nothing
      -- it collects can be sent). Location and battery only matter for people who are
      -- location-tracked; a telecaller is not asked for them.
      WHEN d.notif_perm = false                           THEN 'Allow Notifications, then reopen the app'
      WHEN tr.tracked AND d.location_perm IS DISTINCT FROM 'always'    THEN 'Set Location to Allow all the time'
      WHEN tr.tracked AND d.battery_unrestricted IS DISTINCT FROM true THEN 'Set Battery to Unrestricted'
      WHEN tr.tracked AND d.gps_on = false                THEN 'Turn Location on'
      WHEN d.call_log_perm = false                        THEN 'Allow Call logs'
      -- Phase 738: judged from points that actually ARRIVED, not from the phone's own report
      -- (that report is only refreshed now and then, so it raised false alarms), and only
      -- for people who are location-tracked (field sales and operations, not telecallers
      -- or the sales manager). A parked phone still sends a point every 5 minutes.
      WHEN tr.tracked
           AND EXISTS (SELECT 1 FROM public.work_sessions ws
                    WHERE ws.user_id = u.id AND ws.work_date = (now() AT TIME ZONE 'Asia/Kolkata')::date
                      AND ws.check_in_at IS NOT NULL AND ws.check_out_at IS NULL
                      AND ws.check_in_at < now() - interval '30 minutes')
           AND NOT EXISTS (SELECT 1 FROM public.gps_pings g
                    WHERE g.user_id = u.id AND g.source = 'native_v2' AND g.captured_at > now() - interval '30 minutes')
                                                          THEN 'No location received in the last 30 minutes'
    END AS fix_text) f ON true
 WHERE u.is_active AND u.role IN ('sales','telecaller','operation_executive');
GRANT SELECT ON public.device_health_status TO authenticated;

-- Housekeeping: phones registered to people who have left no longer need a push registration.
DELETE FROM public.push_subscriptions p
 USING public.users u
 WHERE u.id = p.user_id AND u.is_active = false;

NOTIFY pgrst, 'reload schema';

-- VERIFY: table exists, no push registration left for an inactive user.
SELECT (SELECT count(*) FROM information_schema.tables WHERE table_name = 'device_health')                                   AS table_expect_1,
       (SELECT count(*) FROM public.push_subscriptions p JOIN public.users u ON u.id = p.user_id WHERE NOT u.is_active)     AS inactive_tokens_expect_0,
       (SELECT count(*) FROM public.device_health_status)                                                                    AS tracked_people;
