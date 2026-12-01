-- Phase 761: the sales head bulk-reassigns more than 20 leads; a rep is still capped at 20. Rolled back.
-- Run: bash scripts/run-sql-test.sh db/tests/reassign_bulk_cap.test.sql
BEGIN;
DO $$
DECLARE head uuid; rep uuid; src uuid; ids uuid[]; r jsonb; blocked boolean := false;
BEGIN
  SELECT id INTO head FROM public.users WHERE is_active AND role = 'sales' AND team_role = 'sales_manager' LIMIT 1;
  -- rep = a plain sales rep; src = the rep with the most open leads (the head moves his leads to rep)
  SELECT u.id INTO src FROM public.users u WHERE u.is_active AND u.role = 'sales' AND u.team_role = 'sales'
   ORDER BY (SELECT count(*) FROM public.leads l WHERE l.assigned_to = u.id AND l.stage IN ('New','Working')) DESC LIMIT 1;
  SELECT id INTO rep FROM public.users WHERE is_active AND role = 'sales' AND team_role = 'sales' AND id <> src LIMIT 1;
  IF head IS NULL OR rep IS NULL OR src IS NULL THEN RAISE EXCEPTION 'fixtures_missing'; END IF;

  -- a plain rep asking for 21 is refused
  PERFORM set_config('request.jwt.claims', json_build_object('sub', rep, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.reassign_leads_bulk(array_fill(gen_random_uuid(), ARRAY[21]), head, 'test');
  EXCEPTION WHEN insufficient_privilege THEN blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'rep_still_capped_at_20'; END IF;

  -- the sales head handing out 25 of his own leads is not refused by the cap (individual leads may still fail their own rules)
  SELECT array_agg(id) INTO ids FROM (SELECT id FROM public.leads WHERE assigned_to = src AND stage IN ('New','Working') LIMIT 25) z;
  IF coalesce(array_length(ids, 1), 0) < 21 THEN RAISE EXCEPTION 'fixture_needs_21_leads: %', coalesce(array_length(ids,1),0); END IF;
  -- the head's real use: leads he uploaded sit with him, and he hands them out (rolled back; pushes are only sent on commit)
  UPDATE public.leads SET assigned_to = head WHERE id = ANY(ids);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', head, 'role', 'authenticated')::text, true);
  r := public.reassign_leads_bulk(ids, rep, 'test bulk', array_length(ids, 1), true);
  IF (r->>'total')::int <> array_length(ids, 1) THEN RAISE EXCEPTION 'head_bulk_runs: %', r; END IF;
  IF (r->>'succeeded')::int < 1 THEN RAISE EXCEPTION 'head_bulk_moves_leads: %', replace((r->'failures'->0->>'reason'), '"', ''); END IF;
END $$;
ROLLBACK;
SELECT 'reassign_bulk_cap tests passed' AS result;
