-- Phase 963.63 (25 Dec 2026, owner yes): remove 51,260 false location points (one exact spot, the app's default
-- map centre, every ~5 s) from Ankit 19-22 Dec and Gulshan 22-24 Dec. Copy kept in _bak_false_gps_p963.
-- Safe to re-run: stops if the copy already exists. daily_ta (km, pay) is not touched; gps_pings has no delete trigger.
-- Undo: INSERT INTO public.gps_pings SELECT * FROM public._bak_false_gps_p963;
--       (fires the insert triggers, so check daily_ta for those days after an undo)
DO $$
DECLARE n int; m int;
BEGIN
  IF to_regclass('public._bak_false_gps_p963') IS NOT NULL THEN
    RAISE NOTICE 'already done'; RETURN;
  END IF;
  CREATE TABLE public._bak_false_gps_p963 AS
    SELECT * FROM public.gps_pings
     WHERE source = 'interval' AND lat = 22.3072 AND lng = 73.1812
       AND user_id IN ('6ffec358-0284-4936-bd06-4ed9c1ecb947','d40f1d1e-94d4-46a6-9182-23875a5e7998')
       AND captured_at >= '2026-12-19 00:00+05:30' AND captured_at < '2026-12-25 00:00+05:30';
  GET DIAGNOSTICS n = ROW_COUNT;
  ALTER TABLE public._bak_false_gps_p963 ENABLE ROW LEVEL SECURITY;  -- no policy: nobody can read it from the app
  REVOKE ALL ON public._bak_false_gps_p963 FROM anon, authenticated;
  DELETE FROM public.gps_pings g USING public._bak_false_gps_p963 b WHERE g.id = b.id;
  GET DIAGNOSTICS m = ROW_COUNT;
  IF n <> 51260 OR m <> n THEN RAISE EXCEPTION 'count mismatch: copied %, deleted %', n, m; END IF;
END $$;
-- VERIFY: copy 51260, left 0
SELECT (SELECT count(*) FROM public._bak_false_gps_p963) AS copy,
       (SELECT count(*) FROM public.gps_pings g JOIN public._bak_false_gps_p963 b ON b.id = g.id) AS still_there;
