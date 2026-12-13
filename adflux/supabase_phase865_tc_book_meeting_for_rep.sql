-- ============================================================================
-- Phase 865 (13-12-2026, owner): a telecaller books a meeting FOR a sales rep.
-- Owner decision: the lead is SHARED - the telecaller stays on it (telecaller_id,
-- she still sees it and keeps her own follow-ups) and the sales rep is added as
-- assigned_to, so he sees it on Today, gets the reminder, can log the meeting and
-- make the quote. A telecaller cannot write a follow-up in another person's name
-- (fu_* RLS), so this SECURITY DEFINER function does the three writes together:
--   1. leads: telecaller_id kept (filled with the caller if empty), assigned_to = rep
--   2. follow_ups: 'Meeting - <place>' for the rep at the booked time (push trigger tells him)
--   3. lead_activities: 'Meeting scheduled ...' history row (section 33: never counted)
-- Guards: caller must be an active telecaller on this lead (or admin); rep must be an
-- active sales person with access to the lead's segment; time must be in the future (IST).
-- ============================================================================
CREATE OR REPLACE FUNCTION public.tc_book_meeting_for_rep(
  p_lead_id uuid, p_rep_id uuid, p_date date, p_time time, p_place text DEFAULT NULL)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_role   text;
  v_team   text;
  v_lead   public.leads%ROWTYPE;
  v_rep    public.users%ROWTYPE;
  v_place  text := NULLIF(btrim(COALESCE(p_place, '')), '');
  v_fu     uuid;
BEGIN
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Sign in again.' USING ERRCODE = '42501'; END IF;
  SELECT role, team_role INTO v_role, v_team FROM public.users WHERE id = v_caller AND is_active;
  IF v_role IS NULL OR NOT (v_team = 'telecaller' OR v_role = 'admin') THEN
    RAISE EXCEPTION 'Only a telecaller can book a meeting for a sales person.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_lead FROM public.leads WHERE id = p_lead_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead not found.' USING ERRCODE = 'P0002'; END IF;
  IF v_role <> 'admin' AND v_caller IS DISTINCT FROM v_lead.telecaller_id AND v_caller IS DISTINCT FROM v_lead.assigned_to THEN
    RAISE EXCEPTION 'This is not your lead.' USING ERRCODE = '42501';
  END IF;
  -- never take a lead from someone else: another telecaller's lead, or one already with a different sales person
  IF v_role <> 'admin' AND v_lead.telecaller_id IS NOT NULL AND v_lead.telecaller_id <> v_caller THEN
    RAISE EXCEPTION 'This lead belongs to another telecaller.' USING ERRCODE = '42501';
  END IF;
  IF v_lead.assigned_to IS NOT NULL AND v_lead.assigned_to IS DISTINCT FROM p_rep_id
     AND v_lead.assigned_to IS DISTINCT FROM v_lead.telecaller_id AND v_lead.assigned_to IS DISTINCT FROM v_caller
     AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = v_lead.assigned_to AND u.is_active) THEN
    RAISE EXCEPTION 'This lead is already with %. Book with them, or ask the admin to move it.',
      (SELECT name FROM public.users WHERE id = v_lead.assigned_to) USING ERRCODE = '22023';
  END IF;
  IF v_lead.stage IN ('Won', 'Lost') THEN
    RAISE EXCEPTION 'This lead is closed. Reopen it first.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_rep FROM public.users WHERE id = p_rep_id;
  IF NOT FOUND OR NOT v_rep.is_active OR v_rep.role <> 'sales' OR v_rep.team_role NOT IN ('sales', 'sales_manager')
     OR COALESCE(v_rep.segment_access, 'ALL') NOT IN ('ALL', v_lead.segment) THEN
    RAISE EXCEPTION 'Pick an active sales person who works on this kind of lead.' USING ERRCODE = '22023';
  END IF;

  IF p_date IS NULL OR p_time IS NULL OR (p_date + p_time) <= (now() AT TIME ZONE 'Asia/Kolkata') THEN
    RAISE EXCEPTION 'That time has already gone. Pick a later time.' USING ERRCODE = '22023';
  END IF;

  -- 1. share the lead: the telecaller stays, the rep is added
  IF v_lead.assigned_to IS DISTINCT FROM p_rep_id OR v_lead.telecaller_id IS NULL THEN
    UPDATE public.leads
       SET telecaller_id = COALESCE(telecaller_id, CASE WHEN v_team = 'telecaller' THEN v_caller END),
           assigned_to   = p_rep_id,
           updated_at    = now()
     WHERE id = p_lead_id;
  END IF;

  -- 2. the meeting booking in the rep's name
  INSERT INTO public.follow_ups (lead_id, assigned_to, follow_up_date, follow_up_time, note, is_done)
  VALUES (p_lead_id, p_rep_id, p_date, p_time, 'Meeting ' || chr(8212) || ' ' || COALESCE(v_place, 'booked by telecaller'), false)
  RETURNING id INTO v_fu;

  -- 3. history line (section 33 prefix 'Meeting scheduled' = never counted)
  INSERT INTO public.lead_activities (lead_id, activity_type, outcome, notes, created_by)
  VALUES (p_lead_id, 'meeting', NULL,
          'Meeting scheduled · ' || to_char(p_date, 'YYYY-MM-DD') || ' ' || to_char(p_time, 'HH24:MI')
            || ' · for ' || COALESCE(v_rep.name, 'sales') || COALESCE(' ' || chr(8212) || ' ' || v_place, ''),
          v_caller);

  RETURN v_fu;
END $function$;

REVOKE ALL ON FUNCTION public.tc_book_meeting_for_rep(uuid, uuid, date, time, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tc_book_meeting_for_rep(uuid, uuid, date, time, text) TO authenticated;
NOTIFY pgrst, 'reload schema';

-- VERIFY:
-- SELECT to_regprocedure('public.tc_book_meeting_for_rep(uuid,uuid,date,time,text)') IS NOT NULL;  -- t
-- SELECT prosecdef FROM pg_proc WHERE proname = 'tc_book_meeting_for_rep';                          -- t
