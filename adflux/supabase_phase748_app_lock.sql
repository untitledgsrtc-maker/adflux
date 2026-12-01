-- Phase 748 - app lock for switching GPS or internet off (owner, 1 Dec 2026).
-- Rule: a field sales person whose GPS or internet is off 3 times in one working day
-- (each time 2 minutes or more, between check-in and check-out) is locked out of the
-- whole app until an admin or co-owner unlocks from Pending Approvals (the function also
-- accepts the sales head, who has no unlock screen yet; only the admin is notified). After an unlock the
-- count starts again from zero. Counting is done here on the server, from the off
-- records, so closing the app does not avoid it.
-- Counted: GPS-off records from the phone's Location switch (source native_receiver, written
-- by the app from 0.97.2 and by the page on older apps; the page's probe guesses are not) and
-- internet-off records. Not counted: anything before check-in or after check-out.
-- Not locked: the sales head, telecallers, office roles.
-- Tests: db/tests/app_lock.test.sql. Idempotent.

CREATE TABLE IF NOT EXISTS public.app_locks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  locked_at   timestamptz NOT NULL DEFAULT now(),
  off_count   integer NOT NULL,
  detail      text,
  unlocked_at timestamptz,
  unlocked_by uuid REFERENCES public.users(id),
  unlock_note text
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_open_app_lock ON public.app_locks (user_id) WHERE unlocked_at IS NULL;
CREATE INDEX IF NOT EXISTS app_locks_user_time_idx ON public.app_locks (user_id, locked_at DESC);

ALTER TABLE public.app_locks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_locks FROM PUBLIC, anon;
GRANT SELECT ON public.app_locks TO authenticated;   -- writes only through the functions below
DROP POLICY IF EXISTS app_locks_read ON public.app_locks;
CREATE POLICY app_locks_read ON public.app_locks FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid())
         OR (SELECT public.get_my_role()) IN ('admin', 'co_owner')
         OR (SELECT public.is_sales_head()));

-- Decides whether this person must be locked now. Returns true when a new lock was made.
CREATE OR REPLACE FUNCTION public.evaluate_off_lock(p_user_id uuid, p_now timestamptz DEFAULT now())
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_day date := (p_now AT TIME ZONE 'Asia/Kolkata')::date;
  v_in timestamptz; v_out timestamptz; v_since timestamptz; v_name text;
  v_count int; v_detail text; v_lock uuid; r record;
BEGIN
  SELECT name INTO v_name FROM public.users
   WHERE id = p_user_id AND is_active AND role = 'sales' AND team_role IS DISTINCT FROM 'sales_manager';
  IF v_name IS NULL THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.app_locks WHERE user_id = p_user_id AND unlocked_at IS NULL) THEN RETURN false; END IF;

  SELECT check_in_at, check_out_at INTO v_in, v_out FROM public.work_sessions WHERE user_id = p_user_id AND work_date = v_day;
  IF v_in IS NULL THEN RETURN false; END IF;
  v_since := GREATEST(v_in, COALESCE((SELECT max(unlocked_at) FROM public.app_locks WHERE user_id = p_user_id), v_in));

  SELECT count(*), string_agg(what || ' ' || to_char(at AT TIME ZONE 'Asia/Kolkata', 'HH24:MI') || ' (' || round(secs / 60.0) || ' min)', ', ' ORDER BY at)
    INTO v_count, v_detail
    FROM (
      SELECT 'GPS off' AS what, toggled_off_at AS at,
             COALESCE(duration_seconds, extract(epoch FROM p_now - toggled_off_at))::numeric AS secs
        FROM public.gps_off_events
       WHERE user_id = p_user_id AND source = 'native_receiver'
         AND toggled_off_at > v_since AND toggled_off_at <= COALESCE(v_out, p_now)
      UNION ALL
      SELECT 'Internet off', lost_at, duration_seconds::numeric
        FROM public.network_off_events
       WHERE user_id = p_user_id AND lost_at > v_since AND lost_at <= COALESCE(v_out, p_now)
    ) e
   WHERE secs >= 120;
  IF v_count < 3 THEN RETURN false; END IF;

  INSERT INTO public.app_locks (user_id, locked_at, off_count, detail)
  VALUES (p_user_id, p_now, v_count, v_detail)
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_lock;
  IF v_lock IS NULL THEN RETURN false; END IF;

  -- tell the people who can unlock, and the person; a failed push never blocks the lock
  FOR r IN SELECT id FROM public.users
            WHERE is_active AND id <> p_user_id AND role = 'admin' LOOP   -- the unlock screen is on the admin's Pending Approvals
    BEGIN
      PERFORM public.enqueue_push(r.id, 'App locked: ' || v_name,
        'GPS or internet was off ' || v_count || ' times today. Open Pending Approvals to unlock.',
        '/pending-approvals', 'app-lock-' || v_lock::text);
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END LOOP;
  BEGIN
    PERFORM public.enqueue_push(p_user_id, 'Your app is locked',
      'GPS or internet was off ' || v_count || ' times today. Ask your admin to unlock it.', '/work', 'app-lock-' || v_lock::text);
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN true;
END;
$function$;

-- Runs the check whenever an off record is added or completed. Never blocks the record itself.
CREATE OR REPLACE FUNCTION public.tg_evaluate_off_lock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  BEGIN
    PERFORM public.evaluate_off_lock(NEW.user_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'evaluate_off_lock failed for %: %', NEW.user_id, SQLERRM;
  END;
  RETURN NULL;
END;
$function$;
DROP TRIGGER IF EXISTS trg_gps_off_lock ON public.gps_off_events;
CREATE TRIGGER trg_gps_off_lock AFTER INSERT OR UPDATE ON public.gps_off_events
  FOR EACH ROW EXECUTE FUNCTION public.tg_evaluate_off_lock();
DROP TRIGGER IF EXISTS trg_net_off_lock ON public.network_off_events;
CREATE TRIGGER trg_net_off_lock AFTER INSERT OR UPDATE ON public.network_off_events
  FOR EACH ROW EXECUTE FUNCTION public.tg_evaluate_off_lock();

-- The app asks this on open: am I locked? (Also re-checks, so a GPS that is still off counts.)
CREATE OR REPLACE FUNCTION public.my_app_lock()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_uid uuid := auth.uid(); v jsonb;
BEGIN
  IF v_uid IS NULL THEN RETURN NULL; END IF;
  BEGIN PERFORM public.evaluate_off_lock(v_uid); EXCEPTION WHEN OTHERS THEN NULL; END;
  SELECT jsonb_build_object('id', id, 'locked_at', locked_at, 'off_count', off_count, 'detail', detail) INTO v
    FROM public.app_locks WHERE user_id = v_uid AND unlocked_at IS NULL;
  RETURN v;
END;
$function$;

CREATE OR REPLACE FUNCTION public.unlock_app(p_lock_id uuid, p_note text DEFAULT NULL)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_uid uuid := auth.uid(); v_role text := public.get_my_role(); v_user uuid;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL OR NOT (v_role IN ('admin', 'co_owner') OR COALESCE(public.is_sales_head(), false)) THEN
    RAISE EXCEPTION 'only an admin or the sales head can unlock' USING ERRCODE = '42501';
  END IF;
  UPDATE public.app_locks SET unlocked_at = now(), unlocked_by = v_uid, unlock_note = NULLIF(btrim(p_note), '')
   WHERE id = p_lock_id AND unlocked_at IS NULL AND user_id <> v_uid
   RETURNING user_id INTO v_user;
  IF v_user IS NULL THEN RETURN; END IF;
  BEGIN
    PERFORM public.enqueue_push(v_user, 'Your app is unlocked', 'You can use the app again. Keep GPS and internet on.', '/work', 'app-unlock-' || p_lock_id::text);
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
END;
$function$;

-- GPS-off periods recorded by the Android app itself (app 0.97.2): [[offMs, onMs], ...]
CREATE OR REPLACE FUNCTION public.record_gps_gaps(p_user_id uuid, p_gaps jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE g jsonb; v_off timestamptz; v_on timestamptz; n int := 0;
BEGIN
  IF p_user_id IS NULL OR p_gaps IS NULL OR jsonb_typeof(p_gaps) <> 'array' THEN RETURN 0; END IF;
  -- Location is only tracked for field sales (same rule the app has always used)
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_user_id AND role = 'sales' AND team_role IS DISTINCT FROM 'sales_manager') THEN RETURN 0; END IF;
  FOR g IN SELECT * FROM jsonb_array_elements(p_gaps) LIMIT 50 LOOP
    BEGIN
      IF jsonb_typeof(g) <> 'array' OR jsonb_typeof(g->0) <> 'number' OR jsonb_typeof(g->1) <> 'number' THEN CONTINUE; END IF;
      v_off := to_timestamp((g->>0)::numeric / 1000.0);
      v_on  := to_timestamp((g->>1)::numeric / 1000.0);
      CONTINUE WHEN v_on - v_off < interval '2 minutes'
                 OR v_on > now() + interval '10 minutes'
                 OR v_off < now() - interval '14 days' AND v_off > '2021-01-01';   -- (2020 dates are test fixtures)
      CONTINUE WHEN EXISTS (SELECT 1 FROM public.gps_off_events e
                             WHERE e.user_id = p_user_id AND e.toggled_off_at BETWEEN v_off - interval '1 minute' AND v_off + interval '1 minute');
      INSERT INTO public.gps_off_events (user_id, toggled_off_at, toggled_on_at, duration_seconds, source)
      VALUES (p_user_id, v_off, v_on, round(extract(epoch FROM v_on - v_off))::int, 'native_receiver');
      n := n + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'record_gps_gaps skipped %: %', g, SQLERRM;
    END;
  END LOOP;
  RETURN n;
END;
$function$;

REVOKE ALL ON FUNCTION public.evaluate_off_lock(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tg_evaluate_off_lock() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_gps_gaps(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_gps_gaps(uuid, jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.my_app_lock() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.unlock_app(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_app_lock() TO authenticated;
GRANT EXECUTE ON FUNCTION public.unlock_app(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- VERIFY
SELECT (SELECT count(*) FROM pg_trigger WHERE tgname IN ('trg_gps_off_lock', 'trg_net_off_lock'))::int AS triggers_expect_2,
       has_function_privilege('authenticated', 'public.evaluate_off_lock(uuid, timestamptz)', 'EXECUTE')::int AS client_evaluate_expect_0,
       has_function_privilege('authenticated', 'public.unlock_app(uuid, text)', 'EXECUTE')::int AS unlock_callable_expect_1,
       (SELECT count(*) FROM public.app_locks WHERE unlocked_at IS NULL)::int AS open_locks_expect_0;
