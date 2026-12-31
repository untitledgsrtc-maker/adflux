-- Phase 970 (31-12-2026) - AI answers replies on telecaller company-template chats.
--
-- Before: a telecaller's company template send set ai_paused=true, so the AI never
-- answered the client's reply (the dispatch trigger skips paused chats).
-- Now: new flag ai_reply_ok. send-template (telecaller) sets ai_paused=true AND
-- ai_reply_ok=true. ai_paused stays true, so the auto-chase crons (cadence, quote
-- nudge, quote follow-up, recovery) still leave the chat alone: the telecaller keeps
-- the follow-ups. The dispatch trigger now also fires when ai_reply_ok is true.
-- A human inbox reply (send.js) or an AI hand-off sets ai_reply_ok=false -> AI stops.
-- Only the ai_paused test in wa_ai_reply_dispatch changes; the rest is byte-for-byte live.
-- APPLIED live 31-12-2026. The secret is NOT stored in git: before any re-run, replace
-- <AI_REPLY_SECRET> with the AI_REPLY_SECRET value from Vercel, or the AI stops answering.

BEGIN;

ALTER TABLE public.whatsapp_conversations
  ADD COLUMN IF NOT EXISTS ai_reply_ok boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.whatsapp_conversations.ai_reply_ok IS
  'Phase 970: AI may answer inbound replies even while ai_paused (telecaller template chats). Cleared by a human reply or AI hand-off.';

CREATE OR REPLACE FUNCTION public.wa_ai_reply_dispatch()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_ai_enabled boolean;
  v_paused     boolean;
  v_reply_ok   boolean;
BEGIN
  IF NEW.direction <> 'in' THEN RETURN NEW; END IF;
  BEGIN
    SELECT a.ai_enabled, COALESCE(c.ai_paused, false), COALESCE(c.ai_reply_ok, false)
      INTO v_ai_enabled, v_paused, v_reply_ok
      FROM public.whatsapp_conversations c
      JOIN public.whatsapp_accounts a ON a.id = c.whatsapp_account_id
     WHERE c.id = NEW.conversation_id;

    IF COALESCE(v_ai_enabled, false) AND (NOT v_paused OR v_reply_ok) THEN
      PERFORM net.http_post(
        url     := 'https://app.untitledad.in/api/wa/ai-reply',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-ai-secret', '<AI_REPLY_SECRET>'),
        body    := jsonb_build_object('conversation_id', NEW.conversation_id, 'message_id', NEW.id),
        timeout_milliseconds := 4000
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Never let AI dispatch break the inbound message store (§45/§46).
    RAISE WARNING 'wa_ai_reply_dispatch failed for message %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$function$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- VERIFY:
-- SELECT count(*) FROM information_schema.columns
--  WHERE table_name='whatsapp_conversations' AND column_name='ai_reply_ok';        -- 1
-- SELECT pg_get_functiondef('public.wa_ai_reply_dispatch()'::regprocedure) LIKE '%v_reply_ok%';  -- true
-- SELECT count(*) FROM whatsapp_conversations WHERE ai_reply_ok;                   -- 0 right after (old chats untouched)
