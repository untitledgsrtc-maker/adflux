-- Phase 712 - home city per field person (owner: "you decide", 30-11-2026).
-- From where each person actually checked in over the last 30 days
-- (_reports/home_city_proposal.md). Label only: feeds the Outstation mark once
-- the new app sends points; changes no amount. Idempotent.
-- Not set: one operations person whose saved city is not in the city master.
INSERT INTO public.user_tracking_settings (user_id, home_city_id)
SELECT u.id, c.id
  FROM (VALUES
    ('Salpesh Sakhareliya',       'Junagadh'),
    ('Mayur',                     'Veraval'),
    ('Kirti Kotak',               'Gandhinagar'),
    ('Devang',                    'Vadodara'),
    ('Jani Ajaykumar',            'Bhavnagar'),
    ('Nirav Prakash Bhai Nanda',  'Jamnagar'),
    ('Gandhinagar',               'Gandhinagar'),
    ('Jagrut',                    'Gandhinagar'),
    ('GOHIL ANKITKUMAR',          'Vadodara')
  ) AS m(person, city)
  JOIN public.users u ON u.name = m.person AND u.is_active AND u.role IN ('sales','operation_executive')
  JOIN public.city_da_ceilings c ON c.city_name = m.city AND c.is_active
ON CONFLICT (user_id) DO UPDATE SET home_city_id = EXCLUDED.home_city_id, updated_at = now();

NOTIFY pgrst, 'reload schema';

-- VERIFY: 9 people with a home city, nobody with a check-in site yet.
SELECT (SELECT count(*) FROM public.user_tracking_settings WHERE home_city_id IS NOT NULL)    AS home_city_expect_9,
       (SELECT count(*) FROM public.user_tracking_settings WHERE checkin_site_id IS NOT NULL) AS sited_expect_0;
