-- supabase_phase789_accounts_checkins_payments.sql
--
-- Owner decisions (05-12-2026):
--   1. Accounts may READ check-ins (work_sessions), like HR and office admin. Nothing else.
--   2. Accounts may approve / reject payments from reps (her daily Finance task).
--      Done through ONE gated function, not by widening payments / quotes writes.
--      It does exactly what the admin button in PendingApprovalsV2 does:
--        approve: approval_status='approved', approved_by, decided_at, rejection_reason=NULL;
--                 if it is the FINAL payment, the quote goes to 'won'.
--        reject:  approval_status='rejected', approved_by, decided_at, reason, sales_notified_at=NULL.
--      Only a still-pending payment can be decided. Admin's own path stays the direct update.
-- Idempotent. Run as a whole.

-- 1. Check-ins: read only
DROP POLICY IF EXISTS work_sessions_accounts_read ON public.work_sessions;
CREATE POLICY work_sessions_accounts_read ON public.work_sessions
  FOR SELECT TO authenticated
  USING ((SELECT public.get_my_role()) = 'accounts');

-- 2. Payment decision
CREATE OR REPLACE FUNCTION public.decide_payment(p_payment_id uuid, p_approve boolean, p_reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_uid  uuid := auth.uid();
  v_role text := public.get_my_role();
  v_pay  public.payments%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL OR v_role NOT IN ('admin', 'accounts') THEN
    RAISE EXCEPTION 'only admin or accounts can approve payments' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'payment not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_pay.approval_status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'this payment was already decided (%)', v_pay.approval_status USING ERRCODE = '55000';
  END IF;

  IF p_approve THEN
    UPDATE public.payments
       SET approval_status = 'approved', approved_by = v_uid, decided_at = now(), rejection_reason = NULL
     WHERE id = p_payment_id;
    IF v_pay.is_final_payment THEN
      UPDATE public.quotes SET status = 'won' WHERE id = v_pay.quote_id;
    END IF;
  ELSE
    IF p_reason IS NULL OR btrim(p_reason) = '' THEN
      RAISE EXCEPTION 'a reason is required to reject' USING ERRCODE = '22023';
    END IF;
    UPDATE public.payments
       SET approval_status = 'rejected', approved_by = v_uid, decided_at = now(),
           rejection_reason = btrim(p_reason), sales_notified_at = NULL
     WHERE id = p_payment_id;
  END IF;
END $$;

REVOKE EXECUTE ON FUNCTION public.decide_payment(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_payment(uuid, boolean, text) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- VERIFY:
-- SELECT polname FROM pg_policy WHERE polrelid = 'public.work_sessions'::regclass AND polname = 'work_sessions_accounts_read';  -- 1 row
-- SELECT proname, prosecdef FROM pg_proc WHERE proname = 'decide_payment';                                                     -- 1 row, true
-- UNDO: DROP POLICY work_sessions_accounts_read ON public.work_sessions; DROP FUNCTION public.decide_payment(uuid, boolean, text);
