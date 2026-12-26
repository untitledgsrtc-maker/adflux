-- Phase 967: "Invoice office copy (stamped)" upload row on won Govt quotes.
-- One attachment_templates row per Govt media type. The quote page shows it only once
-- the quote is won and the campaign end date has passed (or a file is already there),
-- keeps it out of the proposal enclosure list and the Combined PDF.
-- Label must NOT contain "oc copy" (that text is the Mark Sent gate for the proposal OC copy).
INSERT INTO public.attachment_templates (segment, media_type, display_order, label, is_required, is_active, notes)
SELECT 'GOVERNMENT', m.media_type, 20, 'Invoice office copy (stamped)', false, true,
       'Upload after the campaign ends and the invoice is submitted.'
  FROM (VALUES ('GSRTC_LED'), ('AUTO_HOOD')) AS m(media_type)
 WHERE NOT EXISTS (
   SELECT 1 FROM public.attachment_templates t
    WHERE t.segment = 'GOVERNMENT' AND t.media_type = m.media_type
      AND t.label = 'Invoice office copy (stamped)');

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect 2
SELECT count(*) AS invoice_copy_rows FROM public.attachment_templates
 WHERE segment = 'GOVERNMENT' AND label = 'Invoice office copy (stamped)';
