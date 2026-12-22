-- Phase 946: a technician's own fault job closes by itself 30 minutes after the screen is back on.
-- Before: ops_faults_reconcile closed only source='auto_offline' tickets, so 'manual' jobs waited for a tap on Fixed.
-- Left open: camera jobs, "can't fix" jobs, screens still off, jobs with no off-then-on record.
-- Pay is not read from these tables (monthly_score uses ops_uptime_daily).
BEGIN;

CREATE OR REPLACE FUNCTION public.ops_close_own_jobs(p_now timestamptz DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE n int := 0;
BEGIN
  -- An offline fault turns 'fixed' only after its screen stayed online 30 minutes; fixed_at = when it came back.
  WITH due AS (
    SELECT t.id, min(o.fixed_at) AS back_at
      FROM public.ops_tickets t
      JOIN public.ops_screens s ON s.id = t.screen_id AND s.is_active AND s.status = 'online'
      JOIN public.ops_screen_faults o ON o.screen_id = t.screen_id AND o.kind = 'offline' AND o.status = 'fixed'
       AND o.started_at <= t.opened_at + interval '30 minutes' AND o.fixed_at >= t.opened_at
       AND o.fixed_at <= p_now - interval '30 minutes'
      LEFT JOIN public.ops_issue_types i ON i.id = t.issue_type_id
     WHERE t.source = 'manual' AND t.type = 'fault' AND t.status IN ('open','in_progress')
       AND t.cant_fix_reason IS NULL
       AND COALESCE(t.cause,'') !~* 'camera' AND COALESCE(i.issue_en,'') !~* 'camera'
       AND NOT EXISTS (SELECT 1 FROM public.ops_screen_faults x WHERE x.screen_id = t.screen_id AND x.kind = 'offline' AND x.status = 'open')
     GROUP BY t.id
  ), f AS (
    UPDATE public.ops_screen_faults m SET status = 'fixed', fixed_at = d.back_at, closed_by_system = true,
           downtime_minutes = public.ops_working_minutes(m.started_at, d.back_at),
           response_minutes = CASE WHEN m.in_process_at IS NOT NULL THEN public.ops_working_minutes(m.in_process_at, d.back_at) END
      FROM due d WHERE m.ticket_id = d.id AND m.kind = 'manual' AND m.status = 'open'
  )
  UPDATE public.ops_tickets t SET status = 'resolved', resolved_at = d.back_at, updated_at = p_now,
         notes = btrim(COALESCE(t.notes,'') || ' [closed by the system - screen back online]')
    FROM due d WHERE t.id = d.id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $function$;
REVOKE ALL ON FUNCTION public.ops_close_own_jobs(timestamptz) FROM PUBLIC, anon, authenticated;

-- One-time clean-up, before the regular check gets the rule. Head's per-job alert is off only inside this transaction.
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.ops_tickets DISABLE TRIGGER trg_ops_tickets_resolved_push;
SELECT public.ops_close_own_jobs(now());
ALTER TABLE public.ops_tickets ENABLE TRIGGER trg_ops_tickets_resolved_push;

CREATE OR REPLACE FUNCTION public.ops_faults_reconcile(p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_ist_h numeric := extract(hour FROM (p_now AT TIME ZONE 'Asia/Kolkata')) + extract(minute FROM (p_now AT TIME ZONE 'Asia/Kolkata')) / 60.0;
  v_on boolean := (v_ist_h >= 7 AND v_ist_h < 21);
  v_open_ok boolean := (v_ist_h >= 7.5 AND v_ist_h < 21);
  v_today7 timestamptz := ((p_now AT TIME ZONE 'Asia/Kolkata')::date + time '07:00') AT TIME ZONE 'Asia/Kolkata';
  n_open int := 0; n_fixed int := 0; n_timer int := 0; n_res int := 0; n_can int := 0; n int; n_own int := 0;
BEGIN
  IF v_open_ok THEN
    INSERT INTO public.ops_screen_faults (screen_id, depot_id, kind, started_at, ticket_id)
    SELECT s.id, s.depot_id, 'offline', COALESCE(s.last_response_at, p_now),
           (SELECT t.id FROM public.ops_tickets t WHERE t.depot_id = s.depot_id AND t.source = 'auto_offline'
               AND t.status IN ('open','in_progress') ORDER BY t.opened_at DESC LIMIT 1)
      FROM public.ops_screens s
     WHERE s.is_active AND s.status = 'offline' AND s.depot_id IS NOT NULL
       AND (s.last_response_at IS NULL OR s.last_response_at < p_now - interval '15 minutes')
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n_open = ROW_COUNT;
  END IF;

  IF v_on THEN
    -- track how long each open offline fault's screen has been online in a row
    UPDATE public.ops_screen_faults f SET online_since = CASE WHEN s.status = 'online' THEN COALESCE(f.online_since, p_now) ELSE NULL END
      FROM public.ops_screens s
     WHERE f.screen_id = s.id AND f.kind = 'offline' AND f.status = 'open';
    -- close the ones stably online for 30 minutes
    UPDATE public.ops_screen_faults f SET status = 'fixed', fixed_at = f.online_since, closed_by_system = true,
           downtime_minutes = public.ops_working_minutes(f.started_at, f.online_since),
           response_minutes = CASE WHEN f.in_process_at IS NOT NULL THEN public.ops_working_minutes(f.in_process_at, f.online_since) END
     WHERE f.kind = 'offline' AND f.status = 'open' AND f.online_since IS NOT NULL AND f.online_since <= p_now - interval '30 minutes';
    GET DIAGNOSTICS n_fixed = ROW_COUNT;

    -- Phase 946: the technician's own jobs close too (own error guard, so it can never stop the rest)
    BEGIN
      n_own := public.ops_close_own_jobs(p_now);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'ops_close_own_jobs: %', SQLERRM;
    END;
  END IF;

  -- timer faults: screen switched off = good; still on at 07:00 = give up ("never switched off")
  UPDATE public.ops_screen_faults f SET status = 'fixed', fixed_at = p_now, closed_by_system = true,
         note = COALESCE(f.note || ' ', '') || CASE WHEN s.status = 'offline' THEN '[switched off]' ELSE '[never switched off]' END
    FROM public.ops_screens s
   WHERE f.screen_id = s.id AND f.kind = 'timer' AND f.status = 'open'
     AND ( s.status = 'offline' OR (v_on AND f.started_at < v_today7) );
  GET DIAGNOSTICS n_timer = ROW_COUNT;

  IF v_on THEN
    -- station auto ticket whose screens are all fine and no fault still open: Fixed if a fault was fixed under it, else a blip (cancelled)
    UPDATE public.ops_tickets t SET
           status = CASE WHEN t.status = 'in_progress' OR EXISTS (SELECT 1 FROM public.ops_screen_faults f WHERE f.depot_id = t.depot_id AND f.kind = 'offline' AND f.status = 'fixed' AND f.fixed_at >= t.opened_at)
                         THEN 'resolved' ELSE 'cancelled' END,
           resolved_at = p_now, updated_at = p_now,
           notes = btrim(COALESCE(t.notes,'') || ' [closed by the system - screens back online]')
     WHERE t.source = 'auto_offline' AND t.status IN ('open','in_progress')
       AND NOT EXISTS (SELECT 1 FROM public.ops_screens s WHERE s.depot_id = t.depot_id AND s.is_active AND s.status = 'offline')
       AND NOT EXISTS (SELECT 1 FROM public.ops_screen_faults f WHERE f.depot_id = t.depot_id AND f.kind = 'offline' AND f.status = 'open');
    GET DIAGNOSTICS n_res = ROW_COUNT;
  END IF;

  -- timer tickets close when no open timer fault is left at the station
  UPDATE public.ops_tickets t SET status = 'resolved', resolved_at = p_now, updated_at = p_now,
         notes = btrim(COALESCE(t.notes,'') || ' [timer fault closed by the system]')
   WHERE t.source = 'auto_timer' AND t.status IN ('open','in_progress')
     AND NOT EXISTS (SELECT 1 FROM public.ops_screen_faults f WHERE f.depot_id = t.depot_id AND f.kind = 'timer' AND f.status = 'open');
  GET DIAGNOSTICS n = ROW_COUNT; n_can := n;

  RETURN jsonb_build_object('opened', n_open, 'fixed', n_fixed, 'timer_closed', n_timer, 'tickets_closed', n_res + n_can, 'own_jobs_closed', n_own);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('error', SQLERRM);
END $function$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- VERIFY: true / true / 0 / O
SELECT pg_get_functiondef('public.ops_faults_reconcile'::regproc) LIKE '%ops_close_own_jobs%' AS rule_on,
       NOT has_function_privilege('authenticated','public.ops_close_own_jobs(timestamptz)','EXECUTE') AS locked,
       (SELECT count(*) FROM public.ops_tickets WHERE status = 'resolved' AND resolved_at < opened_at AND notes LIKE '%screen back online]') AS bad_dates,
       (SELECT tgenabled FROM pg_trigger WHERE tgname = 'trg_ops_tickets_resolved_push') AS alert_trigger;
