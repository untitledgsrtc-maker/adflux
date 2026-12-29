-- Phase 969.3: company WhatsApp message after a "Not answered" call.
-- Meta-approved template post_call_not_answered (gu): {{1}} lead name, {{2}} rep name.
BEGIN;
ALTER TABLE public.wa_outcome_templates DROP CONSTRAINT IF EXISTS wa_outcome_templates_outcome_check;
ALTER TABLE public.wa_outcome_templates ADD CONSTRAINT wa_outcome_templates_outcome_check
  CHECK (outcome = ANY (ARRAY['positive','neutral','callback','nurture','negative','meeting','meeting_done','quote_followup','no_answer']));
INSERT INTO public.wa_outcome_templates (outcome, meta_template_name, language, is_active, preview_body)
VALUES ('no_answer', 'post_call_not_answered', 'gu', true,
'નમસ્તે {{1}}, અમે *GSRTC બસ-સ્ટેશન LED સ્ક્રીન* વિશે વાત કરવા તમને ફોન કર્યો હતો, પણ વાત થઈ શકી નહીં.

અમે ફરી ફોન કરીશું. જો તમને કોઈ ચોક્કસ સમય અનુકૂળ હોય, તો અહીં જ જવાબ આપો — ગોઠવી લઈશું.

— {{2}}, Untitled Advertising')
ON CONFLICT (outcome) DO NOTHING;
COMMIT;
NOTIFY pgrst, 'reload schema';

-- VERIFY: expect post_call_not_answered
SELECT meta_template_name AS no_answer_template FROM public.wa_outcome_templates WHERE outcome = 'no_answer';
