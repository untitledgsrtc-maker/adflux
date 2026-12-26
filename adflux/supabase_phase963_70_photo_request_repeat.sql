-- Phase 963.70 - a repeated "Request live photo" reaches the technician (owner 26-12-2026, UA-2026-1057 Kheda).
-- CAUSE: phase 609 cancelled a repeat silently when the first request was still open: no push, note lost.
-- FIX: the open request keeps the new note, and the technician is pushed again. This file is now the canonical body.

CREATE OR REPLACE FUNCTION public.ops_route_photo_request_for(p_ticket uuid)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE NEW public.ops_tickets; c record; v_depot uuid; v_tech uuid; n int := 0; r record;
  v_open uuid; v_ids uuid[] := '{}'; v_note text;
BEGIN
  SELECT * INTO NEW FROM public.ops_tickets
   WHERE id = p_ticket AND type = 'photo_request' AND status = 'open' AND depot_id IS NULL AND quote_id IS NOT NULL;
  IF NOT FOUND THEN RETURN 0; END IF;
  v_note := COALESCE(NULLIF(btrim(substring(NEW.notes from ' — (.*)$')), ''), 'no new note');
  FOR c IN SELECT DISTINCT qc.city_id, upper(btrim(qc.city_name)) AS city
             FROM public.quote_cities qc WHERE qc.quote_id = NEW.quote_id LOOP
    v_depot := NULL; v_tech := NULL;
    SELECT d.id, d.assigned_to INTO v_depot, v_tech FROM public.ops_depots d
     WHERE d.is_active AND (d.city_id = c.city_id
        OR upper(d.name) LIKE split_part(replace(CASE WHEN c.city = 'DWRKA' THEN 'DWARKA' ELSE c.city END, '(', ' '), ' ', 1) || '%')
     ORDER BY (d.city_id = c.city_id) DESC NULLS LAST, d.name LIMIT 1;
    IF v_depot IS NULL THEN CONTINUE; END IF;
    -- asked before and still open: keep that one, add the new note, and remind the technician
    v_open := (SELECT x.id FROM public.ops_tickets x WHERE x.quote_id = NEW.quote_id AND x.type = 'photo_request'
                  AND x.depot_id = v_depot AND x.status IN ('open','in_progress') ORDER BY x.created_at LIMIT 1);
    IF v_open IS NOT NULL THEN
      IF NOT v_open = ANY (v_ids) THEN
        UPDATE public.ops_tickets SET updated_at = now(), notes = COALESCE(notes || E'\n', '') || 'Asked again '
               || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'FMDD Mon') || ': ' || v_note WHERE id = v_open;
        v_ids := v_ids || v_open;
      END IF;
      CONTINUE;
    END IF;
    INSERT INTO public.ops_tickets (type, depot_id, status, priority, assigned_to, requested_by, quote_id, source, cause, notes, created_by)
    VALUES ('photo_request', v_depot, 'open', NEW.priority, v_tech, NEW.requested_by, NEW.quote_id, NEW.source, NEW.cause,
            COALESCE(NEW.notes,'') || ' · ' || initcap(c.city), NEW.created_by)
    RETURNING id INTO v_open;
    v_ids := v_ids || v_open;
    n := n + 1;
  END LOOP;

  -- the request is now covered per station (new or already open) -> cancel the station-less original
  IF EXISTS (SELECT 1 FROM public.ops_tickets x WHERE x.quote_id = NEW.quote_id AND x.type = 'photo_request'
                AND x.depot_id IS NOT NULL AND x.status IN ('open','in_progress')) THEN
    UPDATE public.ops_tickets SET status = 'cancelled', resolved_at = now(), updated_at = now(),
           notes = COALESCE(notes || E'\n', '') || '[split into one request per station - Phase 609]'
     WHERE id = NEW.id;
  END IF;

  IF cardinality(v_ids) > 0 AND COALESCE(public.is_push_allowed_now(), false) THEN
    FOR r IN SELECT x.assigned_to AS uid, count(*)::int AS cnt FROM public.ops_tickets x
              WHERE x.id = ANY (v_ids) AND x.assigned_to IS NOT NULL
              GROUP BY 1 LOOP
      PERFORM public.enqueue_push(r.uid, 'ફોટો જોઈએ છે',
        format('%s સ્ટેશન પર જાહેરાતનો લાઇવ ફોટો મોકલો', r.cnt), '/ops-home',
        'ops-photo-' || NEW.quote_id::text || '-' || r.uid::text);
    END LOOP;
  END IF;
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.ops_route_photo_request_for(uuid) FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect true
SELECT prosrc LIKE '%Asked again%' AS repeat_is_live FROM pg_proc WHERE proname = 'ops_route_photo_request_for';
