-- Phase 944 (22 Dec 2026, owner yes) - a technician (operation_executive) can read their OWN offer letter.
-- My Offer said "No offer letter on file" for Ankit and Gulshan because hr_offers_self_read left the role out.
-- Read only, own row only (converted_user_id = the signed-in person). Nothing else in the rule changes. Safe to re-run.
ALTER POLICY hr_offers_self_read ON public.hr_offers
  USING (
    (SELECT public.get_my_role()) = ANY (ARRAY['sales','telecaller','agency','co_owner','hr','operation_executive'])
    AND converted_user_id = (SELECT auth.uid())
  );

NOTIFY pgrst, 'reload schema';

-- VERIFY: technician_in = true, own_row_only = true, read_only = true
SELECT pg_get_expr(polqual, polrelid) LIKE '%operation_executive%' AS technician_in,
       pg_get_expr(polqual, polrelid) LIKE '%converted_user_id%auth.uid()%' AS own_row_only,
       polcmd = 'r' AS read_only
FROM pg_policy WHERE polrelid = 'public.hr_offers'::regclass AND polname = 'hr_offers_self_read';

-- ROLLBACK: run the same ALTER POLICY without 'operation_executive'.
