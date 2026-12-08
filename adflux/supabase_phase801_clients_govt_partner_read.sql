-- Phase 801 — government partner (Vishal) can READ government clients only.
--
-- Why: clients has no segment column and no quote FK, so before this the
-- co_owner + team_role='government_partner' user matched no clients policy
-- and saw an empty Clients page. Owner (08-12-2026): "show only govt clients".
-- §42 D4 doctrine kept: no private clients, no admin-policy widening.
--
-- A client counts as government when a GOVERNMENT quote matches it:
--   * client has a phone  -> same last-10 digits as the quote's client_phone
--   * client has no phone -> same lower(company, else name) as the quote
-- (same keys syncClientFromQuote uses). SELECT only; no write access.
-- Additive: new policy on clients; nothing existing changed. The first
-- EXISTS is uncorrelated (runs once per query), so for every other role it
-- is false and the quote scan never runs -> no slowdown for the team.

BEGIN;

DROP POLICY IF EXISTS clients_govt_partner_read ON public.clients;
CREATE POLICY clients_govt_partner_read ON public.clients
  FOR SELECT
  USING (
    EXISTS (SELECT 1 FROM public.users u
             WHERE u.id = (SELECT auth.uid())
               AND u.team_role = 'government_partner')
    AND EXISTS (
      SELECT 1 FROM public.quotes q
       WHERE q.segment = 'GOVERNMENT'
         AND (
           (clients.phone IS NOT NULL
             AND length(regexp_replace(clients.phone, '\D', '', 'g')) >= 10
             AND right(regexp_replace(coalesce(q.client_phone, ''), '\D', '', 'g'), 10)
               = right(regexp_replace(clients.phone, '\D', '', 'g'), 10))
           OR
           (clients.phone IS NULL
             AND lower(trim(coalesce(nullif(q.client_company, ''), q.client_name)))
               = lower(trim(coalesce(nullif(clients.company, ''), clients.name))))
         )
    )
  );

COMMIT;

NOTIFY pgrst, 'reload schema';

-- VERIFY:
-- SELECT polname FROM pg_policy WHERE polname = 'clients_govt_partner_read';  -- 1 row
-- Expected visible to Vishal on 08-12-2026: about 133 clients (17 by phone + 116 by name).
