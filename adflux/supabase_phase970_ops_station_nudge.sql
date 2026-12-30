-- supabase_phase970_ops_station_nudge.sql
-- Phase 970 (owner 30 Dec 2026): "Nudge" on the Operations page. The technician who has the station gets a phone
-- notification and the full red "Urgent" screen (WorkAlertGate, Phase 941) until he taps a button.
-- ADDITIVE ONLY: one new table, three new functions. No existing table, rule or function changes. No score / pay link.
BEGIN;

CREATE TABLE IF NOT EXISTS public.ops_nudges (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  depot_id   uuid NOT NULL REFERENCES public.ops_depots(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,      -- the technician nudged
  sent_by    uuid REFERENCES public.users(id) ON DELETE SET NULL,
  screens    int  NOT NULL,                                                    -- screens off when nudged
  created_at timestamptz NOT NULL DEFAULT now(),
  seen_at    timestamptz
);
CREATE INDEX IF NOT EXISTS ops_nudges_depot_idx ON public.ops_nudges (depot_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ops_nudges_user_idx  ON public.ops_nudges (user_id, created_at DESC);
ALTER TABLE public.ops_nudges ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ops_nudges_read ON public.ops_nudges;
CREATE POLICY ops_nudges_read ON public.ops_nudges FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.get_my_role()) IN ('admin','co_owner','operation_head'));
REVOKE ALL ON public.ops_nudges FROM anon, authenticated;
GRANT SELECT ON public.ops_nudges TO authenticated;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.ops_nudges; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE OR REPLACE FUNCTION public.ops_nudge_station(p_depot uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  d record; v_off int; v_last timestamptz; v_sender text;
BEGIN
  IF auth.uid() IS NULL OR NOT COALESCE(public.get_my_role() IN ('admin','co_owner','operation_head'), false) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('ops_nudge' || p_depot::text));   -- two quick taps = one nudge
  SELECT s.name, s.assigned_to INTO d FROM public.ops_depots s WHERE s.id = p_depot AND s.is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'station not found'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = d.assigned_to AND is_active AND role = 'operation_executive') THEN
    RAISE EXCEPTION 'no technician on this station - give it to someone first';
  END IF;
  SELECT count(*) INTO v_off FROM public.ops_screens WHERE depot_id = p_depot AND is_active AND status = 'offline';
  IF v_off = 0 THEN RAISE EXCEPTION 'all screens are on here - nothing to nudge'; END IF;
  SELECT max(created_at) INTO v_last FROM public.ops_nudges WHERE depot_id = p_depot AND user_id = d.assigned_to;
  IF v_last > now() - interval '2 hours' THEN
    RAISE EXCEPTION 'already nudged % - wait 2 hours between nudges', to_char(v_last AT TIME ZONE 'Asia/Kolkata', 'FMHH12:MI AM');
  END IF;
  INSERT INTO public.ops_nudges (depot_id, user_id, sent_by, screens) VALUES (p_depot, d.assigned_to, auth.uid(), v_off);
  SELECT split_part(name, ' ', 1) INTO v_sender FROM public.users WHERE id = auth.uid();
  PERFORM public.work_push(d.assigned_to, 'Urgent: ' || d.name,
    v_off || CASE WHEN v_off = 1 THEN ' screen is' ELSE ' screens are' END || ' off. ' || COALESCE(v_sender, 'Office') || ' is waiting, please fix it now.',
    '/ops-home?station=' || p_depot::text, 'ops-nudge-' || p_depot::text);
  RETURN jsonb_build_object('ok', true, 'phone', public.is_push_allowed_now());   -- phone alerts go 9 AM to 9 PM only
END $$;

-- what the red screen shows: my unseen nudges (last 2 days), one per station, only while a screen there is still off
CREATE OR REPLACE FUNCTION public.ops_my_nudges() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT COALESCE(jsonb_agg(x ORDER BY x.at), '[]'::jsonb) FROM (
    SELECT DISTINCT ON (n.depot_id) n.id, n.depot_id, n.created_at AS at, split_part(s.name, ' ', 1) AS sender, d.name AS title,
           (SELECT count(*) FROM public.ops_screens c WHERE c.depot_id = n.depot_id AND c.is_active AND c.status = 'offline') AS off
      FROM public.ops_nudges n
      JOIN public.ops_depots d ON d.id = n.depot_id AND d.assigned_to = n.user_id
      LEFT JOIN public.users s ON s.id = n.sent_by
     WHERE n.user_id = auth.uid() AND n.seen_at IS NULL AND n.created_at > now() - interval '2 days'
     ORDER BY n.depot_id, n.created_at DESC) x
   WHERE x.off > 0;
$$;

CREATE OR REPLACE FUNCTION public.ops_nudge_seen(p_nudge uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE public.ops_nudges n SET seen_at = now() FROM public.ops_nudges t
   WHERE t.id = p_nudge AND t.user_id = auth.uid() AND n.user_id = t.user_id AND n.depot_id = t.depot_id AND n.seen_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.ops_nudge_station(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ops_my_nudges() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ops_nudge_seen(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ops_nudge_station(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ops_my_nudges() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ops_nudge_seen(uuid) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY (all true):
-- SELECT to_regclass('public.ops_nudges') IS NOT NULL AS tbl,
--        (SELECT count(*) FROM pg_proc WHERE proname IN ('ops_nudge_station','ops_my_nudges','ops_nudge_seen')) = 3 AS three_fns,
--        NOT has_table_privilege('authenticated','public.ops_nudges','insert') AS no_direct_insert,
--        NOT has_function_privilege('anon','public.ops_nudge_station(uuid)','execute') AS anon_blocked;
