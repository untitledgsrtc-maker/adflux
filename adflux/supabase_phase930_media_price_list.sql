-- Phase 930 · Other Media price list (19-12-2026)
-- Owner: "build with the 7 media that have prices, in Master I can change it".
-- Design: _design_reference/media_plan_design.html. Additive only:
--   1. quotes_media_type_check gains 'OTHER_MEDIA' (Phase 830 file, never run). Today every
--      Other Media save fails with 23514; live table holds 0 such rows.
--   2. media_types gains catalogue columns (group, unit word, materials, photo, PDF texts, reach).
--   3. media_rates: price rows per media (option / city / quantity range / rate / lowest rate).
--      Readable by every signed-in user (reps need them on the quote form), written by admin.
--   4. media_rate_costs: owner's cost per price row. ADMIN ONLY (reps never see cost).
--   5. quote_cities gains media_type_id / media_rate_id / price_type (nullable; no old reader).
--   6. quote_line_costs: cost per quote line, ADMIN ONLY. Filled by a SECURITY DEFINER trigger
--      from media_rate_costs when a rep saves a line (rep never reads it).
--   7. Seed: the 8 media with prices from Other_Media_Price_Template.xlsx (owner's 7 + tricycle split).
-- Government stays AUTO_HOOD + GSRTC_LED only (quotes_govt_media_check untouched).
BEGIN;

-- 1 ---------------------------------------------------------------------------
ALTER TABLE public.quotes DROP CONSTRAINT IF EXISTS quotes_media_type_check;
ALTER TABLE public.quotes ADD CONSTRAINT quotes_media_type_check
  CHECK (media_type IN ('LED_OTHER','AUTO_HOOD','GSRTC_LED','HOARDING','MALL','CINEMA','DIGITAL','OTHER','OTHER_MEDIA'));

-- 2 ---------------------------------------------------------------------------
ALTER TABLE public.media_types
  ADD COLUMN IF NOT EXISTS group_name     text,
  ADD COLUMN IF NOT EXISTS unit_word      text,
  ADD COLUMN IF NOT EXISTS materials      text,
  ADD COLUMN IF NOT EXISTS photo_url      text,
  ADD COLUMN IF NOT EXISTS process_text   text,
  ADD COLUMN IF NOT EXISTS report_text    text,
  ADD COLUMN IF NOT EXISTS reach_text     text,
  ADD COLUMN IF NOT EXISTS reach_per_unit numeric;   -- people a day per piece, for "Reach a day"

-- 3 ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_rates (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  media_type_id uuid NOT NULL REFERENCES public.media_types(id) ON DELETE CASCADE,
  option_label  text NOT NULL DEFAULT '',          -- size / station / kind, '' = only one
  city          text,                               -- NULL = any city
  price_type    text NOT NULL DEFAULT 'one_time'
                CHECK (price_type IN ('campaign','one_time','per_day','per_second','per_sqft','package')),
  qty_from      integer NOT NULL DEFAULT 1 CHECK (qty_from >= 1),
  qty_to        integer CHECK (qty_to IS NULL OR qty_to > qty_from),   -- NULL = and above; exclusive
  rate          numeric NOT NULL CHECK (rate > 0),
  min_rate      numeric CHECK (min_rate IS NULL OR min_rate > 0),       -- lowest without approval
  is_active     boolean NOT NULL DEFAULT true,
  display_order integer NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS media_rates_media_idx ON public.media_rates(media_type_id);
ALTER TABLE public.media_rates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS media_rates_read_all ON public.media_rates;
CREATE POLICY media_rates_read_all ON public.media_rates FOR SELECT USING ((SELECT auth.uid()) IS NOT NULL);
DROP POLICY IF EXISTS media_rates_admin_all ON public.media_rates;
CREATE POLICY media_rates_admin_all ON public.media_rates FOR ALL
  USING ((SELECT public.get_my_role()) = 'admin') WITH CHECK ((SELECT public.get_my_role()) = 'admin');

-- 4 ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_rate_costs (
  rate_id    uuid PRIMARY KEY REFERENCES public.media_rates(id) ON DELETE CASCADE,
  cost       numeric NOT NULL CHECK (cost >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.media_rate_costs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS media_rate_costs_admin_all ON public.media_rate_costs;
CREATE POLICY media_rate_costs_admin_all ON public.media_rate_costs FOR ALL
  USING ((SELECT public.get_my_role()) = 'admin') WITH CHECK ((SELECT public.get_my_role()) = 'admin');

-- 5 ---------------------------------------------------------------------------
ALTER TABLE public.quote_cities
  ADD COLUMN IF NOT EXISTS media_type_id uuid REFERENCES public.media_types(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS media_rate_id uuid REFERENCES public.media_rates(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS price_type    text;

-- 6 ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quote_line_costs (
  quote_city_id uuid PRIMARY KEY REFERENCES public.quote_cities(id) ON DELETE CASCADE,
  quote_id      uuid NOT NULL REFERENCES public.quotes(id) ON DELETE CASCADE,
  unit_cost     numeric NOT NULL DEFAULT 0,
  cost_total    numeric NOT NULL DEFAULT 0,
  set_by_owner  boolean NOT NULL DEFAULT false,   -- true once the owner typed it on the quote
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quote_line_costs_quote_idx ON public.quote_line_costs(quote_id);
ALTER TABLE public.quote_line_costs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS quote_line_costs_admin_all ON public.quote_line_costs;
CREATE POLICY quote_line_costs_admin_all ON public.quote_line_costs FOR ALL
  USING ((SELECT public.get_my_role()) = 'admin') WITH CHECK ((SELECT public.get_my_role()) = 'admin');

-- Cost follows the line: same multiplier as the price (amount / unit_rate), so months, days and
-- seconds are counted once. Never blocks a quote save.
CREATE OR REPLACE FUNCTION public.quote_line_cost_fill()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_cost numeric;
BEGIN
  IF NEW.media_rate_id IS NULL THEN RETURN NULL; END IF;
  SELECT cost INTO v_cost FROM public.media_rate_costs WHERE rate_id = NEW.media_rate_id;
  IF v_cost IS NULL THEN RETURN NULL; END IF;
  INSERT INTO public.quote_line_costs (quote_city_id, quote_id, unit_cost, cost_total)
  VALUES (NEW.id, NEW.quote_id, v_cost,
          CASE WHEN COALESCE(NEW.unit_rate, 0) > 0 THEN round(v_cost * COALESCE(NEW.amount, 0) / NEW.unit_rate) ELSE 0 END)
  ON CONFLICT (quote_city_id) DO NOTHING;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'quote_line_cost_fill failed (ignored): %', SQLERRM;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.quote_line_cost_fill() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_quote_line_cost_fill ON public.quote_cities;
CREATE TRIGGER trg_quote_line_cost_fill AFTER INSERT ON public.quote_cities
  FOR EACH ROW EXECUTE FUNCTION public.quote_line_cost_fill();

-- 7 · seed (only when the media has no price rows yet, so a re-run never duplicates) ----------
INSERT INTO public.media_types (name, is_active, display_order, default_hsn_sac, default_cgst_pct, default_sgst_pct)
SELECT v.name, true, v.ord, '998397', 9, 9
  FROM (VALUES ('Temporary hoarding', 200), ('Pole kiosk', 210), ('No parking board', 220),
               ('Backlit tricycle', 230), ('Non-lit tricycle', 240), ('Look walker', 250), ('Auto hood', 260)) v(name, ord)
 WHERE NOT EXISTS (SELECT 1 FROM public.media_types m WHERE lower(m.name) = lower(v.name));

UPDATE public.media_types m SET
  group_name = s.grp, unit_word = s.unit, materials = s.mat, photo_url = s.photo, reach_per_unit = s.reach,
  process_text = s.proc, report_text = s.rep, reach_text = s.rtext
FROM (VALUES
  ('Temporary hoarding','Outdoor','hoarding','1 inch square iron pipe frame with centre support, normal flex, on 15-20 ft bamboo. Printing, mounting, labour, transport included.','/media/temp_hoarding.jpg',10000,
     'Advance 50% · printing 2 days · installation as per quantity and area · report after work · invoice after report.','Photos with size, Excel + PPT, GPS location if needed.','Medium city: about 10,000 vehicles and 15,000 people pass a hoarding a day.'),
  ('Pole kiosk','Outdoor','kiosk','Normal flex with iron frame, hanging on pole.','/media/pole_kiosk.jpg',3000,
     'Advance 50% · printing 2 days · installation as per quantity · report after work.','Photos of every kiosk.',NULL),
  ('No parking board','Unconventional','board','Sunpack / PVC or metal sheet.','/media/no_parking.jpg',NULL,
     'Advance 50% · printing 2 days · fixing as per quantity · report after work.','Photos of every board.',NULL),
  ('Radio','Outdoor','second','Radio spots; jingle making included.','/media/radio.jpg',NULL,
     'Advance 50% · jingle approval · airing as per schedule.','Station airing report.','Whole city.'),
  ('Backlit tricycle','Outdoor','tricycle','Backlit flex, 9x6 ft or 2x6 ft.','/media/bicycle_backlit.jpg',8000,
     'Advance 50% · printing 2 days · tricycle runs on agreed routes · report.','Daily route photos.',NULL),
  ('Non-lit tricycle','Outdoor','tricycle','Normal flex.','/media/bicycle_nonlit.jpg',6000,
     'Advance 50% · printing 2 days · tricycle runs on agreed routes · report.','Daily route photos.',NULL),
  ('Look walker','Unconventional','person','Backlit look walker, 4x1.5 ft.','/media/look_walker.jpg',3000,
     'Advance 50% · printing · walkers on agreed roads and times.','Photos and videos per day.',NULL),
  ('Auto hood','Transit','auto','Back 3x1.5 ft, sides 1.5x2 ft, top 2x0.5 ft. High quality rexine. Printing, mounting, labour, transport included.','/media/autohood.jpg',5000,
     'Advance 50% · design / printing 2 days · pasting 3 days · report 8 days · invoice after report.','Auto numbers, geo-tagged photos.','Medium city: 3,000 to 7,000 people a day per auto.')
) s(name, grp, unit, mat, photo, reach, proc, rep, rtext)
WHERE lower(m.name) = lower(s.name);

INSERT INTO public.media_rates (media_type_id, option_label, city, price_type, qty_from, qty_to, rate, display_order)
SELECT m.id, s.opt, s.city, s.pt, s.qf, s.qt, s.rate, s.ord
  FROM (VALUES
    ('Temporary hoarding','10x10 ft',NULL,'one_time',1,30,4500,1),('Temporary hoarding','10x10 ft',NULL,'one_time',30,50,4200,2),('Temporary hoarding','10x10 ft',NULL,'one_time',50,100,4000,3),('Temporary hoarding','10x10 ft',NULL,'one_time',100,NULL,3900,4),
    ('Temporary hoarding','20x20 ft',NULL,'one_time',1,30,9000,5),('Temporary hoarding','20x20 ft',NULL,'one_time',30,50,8400,6),('Temporary hoarding','20x20 ft',NULL,'one_time',50,100,8000,7),('Temporary hoarding','20x20 ft',NULL,'one_time',100,NULL,7800,8),
    ('Temporary hoarding','10x15 ft',NULL,'one_time',1,30,6800,9),('Temporary hoarding','10x15 ft',NULL,'one_time',30,50,6300,10),('Temporary hoarding','10x15 ft',NULL,'one_time',50,100,6000,11),('Temporary hoarding','10x15 ft',NULL,'one_time',100,NULL,5900,12),
    ('Pole kiosk','2x3 ft',NULL,'one_time',1,200,380,1),('Pole kiosk','2x3 ft',NULL,'one_time',200,500,320,2),('Pole kiosk','2x3 ft',NULL,'one_time',500,1000,280,3),('Pole kiosk','2x3 ft',NULL,'one_time',1000,NULL,250,4),
    ('Pole kiosk','3x3 ft',NULL,'one_time',1,200,500,5),('Pole kiosk','3x3 ft',NULL,'one_time',200,500,450,6),('Pole kiosk','3x3 ft',NULL,'one_time',500,1000,400,7),('Pole kiosk','3x3 ft',NULL,'one_time',1000,NULL,380,8),
    ('Pole kiosk','5x5 ft',NULL,'one_time',1,200,2500,9),('Pole kiosk','5x5 ft',NULL,'one_time',200,500,2200,10),('Pole kiosk','5x5 ft',NULL,'one_time',500,1000,1900,11),('Pole kiosk','5x5 ft',NULL,'one_time',1000,NULL,1600,12),
    ('No parking board','12x18 in, Sunpack/PVC',NULL,'one_time',1,100,165,1),('No parking board','12x18 in, Sunpack/PVC',NULL,'one_time',100,500,140,2),('No parking board','12x18 in, Sunpack/PVC',NULL,'one_time',500,1000,120,3),('No parking board','12x18 in, Sunpack/PVC',NULL,'one_time',1000,NULL,110,4),
    ('No parking board','24x16 in, Sunpack/PVC',NULL,'one_time',1,100,210,5),('No parking board','24x16 in, Sunpack/PVC',NULL,'one_time',100,500,190,6),('No parking board','24x16 in, Sunpack/PVC',NULL,'one_time',500,1000,150,7),('No parking board','24x16 in, Sunpack/PVC',NULL,'one_time',1000,NULL,130,8),
    ('No parking board','24x12 in, Sunpack/PVC',NULL,'one_time',1,100,180,9),('No parking board','24x12 in, Sunpack/PVC',NULL,'one_time',100,500,160,10),('No parking board','24x12 in, Sunpack/PVC',NULL,'one_time',500,1000,150,11),('No parking board','24x12 in, Sunpack/PVC',NULL,'one_time',1000,NULL,130,12),
    ('No parking board','12x18 in, Metal',NULL,'one_time',1,NULL,190,13),('No parking board','24x18 in, Metal',NULL,'one_time',1,NULL,210,14),
    ('Radio','Red FM 93.5','Vadodara','per_second',1,NULL,16,1),('Radio','Big FM 92.7','Vadodara','per_second',1,NULL,12,2),('Radio','Radio City 91.1','Vadodara','per_second',1,NULL,14,3),('Radio','Radio Mirchi 98.3','Vadodara','per_second',1,NULL,14,4),
    ('Radio','Red FM 93.5','Surat','per_second',1,NULL,16,5),('Radio','Big FM 92.7','Surat','per_second',1,NULL,16,6),('Radio','Radio Mirchi 98.3','Surat','per_second',1,NULL,18,7),('Radio','91.9','Surat','per_second',1,NULL,14,8),
    ('Radio','Red FM 93.5','Rajkot','per_second',1,NULL,14,9),('Radio','Radio Mirchi 98.3','Rajkot','per_second',1,NULL,14,10),
    ('Radio','Red FM 93.5','Ahmedabad','per_second',1,NULL,40,11),('Radio','Big FM 92.7','Ahmedabad','per_second',1,NULL,34,12),('Radio','Radio Mirchi 98.3','Ahmedabad','per_second',1,NULL,60,13),('Radio','104','Ahmedabad','per_second',1,NULL,34,14),
    ('Radio','91.9','Mehsana','per_second',1,NULL,13,15),('Radio','95','Jamnagar','per_second',1,NULL,13,16),
    ('Backlit tricycle','',NULL,'campaign',1,3,45000,1),('Backlit tricycle','',NULL,'campaign',3,5,44000,2),('Backlit tricycle','',NULL,'campaign',5,10,43000,3),('Backlit tricycle','',NULL,'campaign',10,NULL,40000,4),
    ('Non-lit tricycle','',NULL,'campaign',1,3,35000,1),('Non-lit tricycle','',NULL,'campaign',3,5,34000,2),('Non-lit tricycle','',NULL,'campaign',5,10,33000,3),('Non-lit tricycle','',NULL,'campaign',10,NULL,32000,4),
    ('Look walker','Per person a day',NULL,'per_day',1,10,1800,1),('Look walker','Per person a day',NULL,'per_day',10,NULL,1600,2),('Look walker','Printing + mounting',NULL,'one_time',1,NULL,1000,3),
    ('Auto hood','',NULL,'campaign',1,100,850,1),('Auto hood','',NULL,'campaign',100,500,750,2),('Auto hood','',NULL,'campaign',500,1000,650,3),('Auto hood','',NULL,'campaign',1000,NULL,600,4)
  ) s(name, opt, city, pt, qf, qt, rate, ord)
  JOIN public.media_types m ON lower(m.name) = lower(s.name)
 WHERE NOT EXISTS (SELECT 1 FROM public.media_rates r WHERE r.media_type_id = m.id);

COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY: expect other_media_allowed = true, media_with_rates = 8, rate_rows = 69, cost_tables_admin_only = 2
SELECT pg_get_constraintdef(oid) LIKE '%OTHER_MEDIA%' AS other_media_allowed FROM pg_constraint WHERE conname = 'quotes_media_type_check';
SELECT count(DISTINCT media_type_id) AS media_with_rates, count(*) AS rate_rows FROM public.media_rates;
SELECT count(*) AS cost_tables_admin_only FROM pg_policy WHERE polrelid IN ('public.media_rate_costs'::regclass, 'public.quote_line_costs'::regclass);
