-- Phase 830 · Allow Other Media quotes (12-12-2026)
-- quotes_media_type_check (Phase 4a) never listed 'OTHER_MEDIA', so every save from the
-- Other Media form (old wizard + new telecaller form) fails with 23514. Live table holds 0
-- such rows. Additive: same list + 'OTHER_MEDIA'. Government stays locked to AUTO_HOOD +
-- GSRTC_LED by the separate segment/media rule, untouched here.
BEGIN;
ALTER TABLE public.quotes DROP CONSTRAINT IF EXISTS quotes_media_type_check;
ALTER TABLE public.quotes ADD CONSTRAINT quotes_media_type_check
  CHECK (media_type IN ('LED_OTHER','AUTO_HOOD','GSRTC_LED','HOARDING','MALL','CINEMA','DIGITAL','OTHER','OTHER_MEDIA'));
COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY: expect one row whose definition contains OTHER_MEDIA
SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'quotes_media_type_check';
