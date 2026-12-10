-- Phase 806.21 (10 Dec 2026): WhatsApp message after a "Not answered" call (telecaller /tc pages).
-- Owner approved wording 10 Dec 2026. Additive: widens the stage CHECK by one value, adds one row.
-- Idempotent: re-running changes nothing.

ALTER TABLE public.message_templates DROP CONSTRAINT IF EXISTS message_templates_stage_check;
ALTER TABLE public.message_templates ADD CONSTRAINT message_templates_stage_check
  CHECK (stage = ANY (ARRAY['New','Working','QuoteSent','Nurture','Won','Lost','post_meeting','post_call','no_answer']));

INSERT INTO public.message_templates (name, stage, body, is_active, display_order)
SELECT 'Tried calling · not answered', 'no_answer',
       E'Hello {name},\n\nI am {rep} from Untitled Adflux. I tried calling you about outdoor advertising for {company}. Please let me know a good time to talk.\n\nBest regards,\n{rep}\nUntitled Adflux',
       true, 10
WHERE NOT EXISTS (SELECT 1 FROM public.message_templates WHERE stage = 'no_answer');

NOTIFY pgrst, 'reload schema';

-- VERIFY: expect 1 row, is_active = true
-- SELECT stage, name, is_active FROM public.message_templates WHERE stage = 'no_answer';
