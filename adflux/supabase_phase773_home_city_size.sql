-- Phase 773 (04-12-2026) - owner: home area = the city itself, same way for every person.
-- city_da_ceilings.radius_km was a wide region (20-25 km), so nearby towns counted as "home".
-- Now the six home cities in use are city-sized. Effect: the outstation label (>= 30 min outside the
-- home circle) and which city a day is placed in. Km pay is NOT affected (every city pays 3/km).
-- Owner decision: city only for everyone, including people whose base is outside the city
-- (Mayur ~13 km from Veraval, Kirti ~21 km from Gandhinagar, Gohil ~10 km from Vadodara) - they will
-- often show outstation; judged when approving claims. Past approved days do not change.
UPDATE public.city_da_ceilings c SET radius_km = v.r
  FROM (VALUES ('Vadodara', 10), ('Gandhinagar', 8), ('Bhavnagar', 7), ('Jamnagar', 7), ('Junagadh', 6), ('Veraval', 5)) AS v(name, r)
 WHERE c.city_name = v.name AND c.radius_km IS DISTINCT FROM v.r;
NOTIFY pgrst, 'reload schema';
-- VERIFY (expect 6 rows with the new radius):
-- SELECT city_name, radius_km FROM city_da_ceilings WHERE city_name IN ('Vadodara','Gandhinagar','Bhavnagar','Jamnagar','Junagadh','Veraval') ORDER BY 1;

-- Kirti's base is Ahmedabad (owner, 04-12-2026; her median point is 6.3 km from Ahmedabad centre).
-- Ahmedabad was not in the city master. Added as category A with Vadodara's rates (bike 3/km, DA 200,
-- hotel 700) - hotel ceiling to be confirmed by the owner. City-only circle 12 km.
INSERT INTO public.city_da_ceilings (city_name, category, daily_da, bike_per_km, hotel_rate, center_lat, center_lng, radius_km, is_home, is_active, display_order)
SELECT 'Ahmedabad', 'A', 200, 3, 700, 23.0225, 72.5714, 12, false, true, 0
 WHERE NOT EXISTS (SELECT 1 FROM public.city_da_ceilings WHERE city_name = 'Ahmedabad');
UPDATE public.user_tracking_settings SET home_city_id = (SELECT id FROM public.city_da_ceilings WHERE city_name = 'Ahmedabad')
 WHERE user_id = '421693b4-e03e-41dc-aa41-2d1f0c151716';
UPDATE public.users SET city = 'Ahmedabad' WHERE id = '421693b4-e03e-41dc-aa41-2d1f0c151716';
-- Owner 04-12-2026: Ahmedabad hotel ceiling = Surat's (1100).
UPDATE public.city_da_ceilings SET hotel_rate = (SELECT hotel_rate FROM public.city_da_ceilings WHERE city_name = 'Surat (City)') WHERE city_name = 'Ahmedabad';
