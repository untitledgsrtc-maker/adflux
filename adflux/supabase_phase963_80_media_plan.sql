-- Phase 963.80 - media plan (design _design_reference/media_plan_click.html, final 28 Dec 2026).
-- Additive: 2 new empty columns, 7 new media hidden from the sales form (is_active = false),
-- and the lowest price on the plan's own media. No rate, rule or old quote is changed.
-- Staff price approval for plans comes later, with the switch-on for the sales team.
BEGIN;

-- 1. media_types.plan: set = this media is in the media plan; holds its extra charges / packages.
--    quote_cities.plan: one plan line exactly as it was made (cities, package, days).
ALTER TABLE public.media_types  ADD COLUMN IF NOT EXISTS plan jsonb;
ALTER TABLE public.quote_cities ADD COLUMN IF NOT EXISTS plan jsonb;

-- 2. The 7 media missing from the list. Not active = the sales team's Other Media form does not show them.
INSERT INTO public.media_types (name, group_name, unit_word, is_active, display_order) VALUES
  ('Auto sticker',    'Transit',          'auto',    false, 101),
  ('Cab branding',    'Transit',          'cab',     false, 102),
  ('Canter activity', 'Transit',          'van',     false, 103),
  ('Standee',         'Boards and print', 'standee', false, 104),
  ('Social media',    'Digital',          'month',   false, 105),
  ('Google ads',      'Digital',          'month',   false, 106),
  ('Influencer',      'Digital',          'post',    false, 107)
ON CONFLICT (name) DO NOTHING;

UPDATE public.media_types SET plan = CASE name
    WHEN 'Canter activity' THEN '{"fab":20000,"fuel":9,"food":300}'::jsonb
    WHEN 'Cab branding'    THEN '{"each":1100}'::jsonb
    WHEN 'Google ads'      THEN '{"fee":15}'::jsonb
    WHEN 'Social media'    THEN '{"packages":[
      {"k":"Basic","r":14999,"fee":20,"pf":2,"l":[["Monthly calendar",1],["12 posts",1],["Any 2 profiles",1],["Post write-up",1],["Post scheduling",1],["Ad spend management",0],["Monthly spending report",0]]},
      {"k":"Growth","r":19999,"fee":15,"pf":3,"l":[["Monthly calendar",1],["9 posts + 3 videos",1],["Any 3 profiles",1],["Post write-up",1],["Post scheduling",1],["Ad spend management",1],["Monthly spending report",1]]}]}'::jsonb
    ELSE '{}'::jsonb END
 WHERE plan IS NULL
   AND name IN ('Auto sticker','Auto hood','Cab branding','Backlit tricycle','Non-lit tricycle','Canter activity',
                'Temporary hoarding','Pole kiosk','No parking board','Standee','Social media','Google ads','Influencer');

-- 3. Prices of the new media (owner's sheet, before GST).
INSERT INTO public.media_rates (media_type_id, option_label, price_type, qty_from, qty_to, rate, min_rate, display_order)
SELECT m.id, v.o, v.price_type, v.f, v.t, v.r, v.min_rate, v.d
  FROM (VALUES
    ('Auto sticker',    'Back sticker', 'campaign', 1,    100,       175,   158,   1),
    ('Auto sticker',    'Back sticker', 'campaign', 100,  500,       160,   140,   2),
    ('Auto sticker',    'Back sticker', 'campaign', 500,  1000,      140,   120,   3),
    ('Auto sticker',    'Back sticker', 'campaign', 1000, NULL::int, 120,   90,    4),
    ('Cab branding',    '4 panels',     'campaign', 1,    NULL,      15000, 13500, 1),
    ('Canter activity', 'Tata Ace',     'per_day',  1,    NULL,      4500,  4050,  1),
    ('Standee',         '3 x 6 ft',     'one_time', 1,    NULL,      1800,  1620,  1)
  ) v(m, o, price_type, f, t, r, min_rate, d)
  JOIN public.media_types m ON m.name = v.m
 WHERE NOT EXISTS (SELECT 1 FROM public.media_rates x WHERE x.media_type_id = m.id);

-- 4. Lowest price = 10% below list, where none is set. The rates themselves do not change.
UPDATE public.media_rates r SET min_rate = round(r.rate * 0.9)
  FROM public.media_types m
 WHERE m.id = r.media_type_id AND m.plan IS NOT NULL AND r.min_rate IS NULL;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- VERIFY: plan_media 13, hidden_new 7, no_lowest 0, old_lines_with_plan 0
SELECT (SELECT count(*) FROM public.media_types WHERE plan IS NOT NULL) AS plan_media,
       (SELECT count(*) FROM public.media_types WHERE plan IS NOT NULL AND NOT is_active) AS hidden_new,
       (SELECT count(*) FROM public.media_rates r JOIN public.media_types m ON m.id = r.media_type_id WHERE m.plan IS NOT NULL AND r.min_rate IS NULL) AS no_lowest,
       (SELECT count(*) FROM public.quote_cities WHERE plan IS NOT NULL) AS old_lines_with_plan;
