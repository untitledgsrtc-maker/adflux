-- ============================================================================
-- Phase 925 (18-12-2026, owner yes "Fix km first" + "received request of TA after 8pm")
-- A TA day can be approved only once the day is over: from 8:15 PM IST on that date.
--
-- Why: compute_daily_ta never overwrites an approved row (by design). Days were being
-- approved mid-day (Kirti 17 Dec approved 11:04 AM), so every km ridden after the
-- approval was never paid. 8 PM = automatic check-out; +15 min = the 10-min TA
-- recount (Phase 663) has caught up with the last points.
--
-- Part 1: guard trigger on daily_ta (covers every approve path: Approvals queue,
--         Travel page bulk approve, sales_head_approve_ta_rows RPC, HR).
-- Part 2: one-time recount of the 7 days approved before the day was over
--         (Kirti 14/16/17, Mayur 16, Salpesh 14/16, Devang 14). Approval kept
--         (same approver + time); only km / amount are brought up to date.
--         December 2026 is not paid yet (0 salary_payouts rows), so nothing paid moves.
-- Revert part 1: DROP TRIGGER trg_daily_ta_approve_after_day_end ON public.daily_ta;
-- ============================================================================

CREATE OR REPLACE FUNCTION public.daily_ta_approve_after_day_end()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.status IN ('approved', 'paid')
     AND OLD.status IS DISTINCT FROM NEW.status
     AND OLD.status NOT IN ('approved', 'paid')
     AND now() < ((NEW.ta_date + time '20:15') AT TIME ZONE 'Asia/Kolkata') THEN
    RAISE EXCEPTION 'TA_DAY_NOT_OVER: travel for % can be approved after 8:15 PM that day.',
      to_char(NEW.ta_date, 'DD Mon') USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $function$;

DROP TRIGGER IF EXISTS trg_daily_ta_approve_after_day_end ON public.daily_ta;
CREATE TRIGGER trg_daily_ta_approve_after_day_end
  BEFORE UPDATE OF status ON public.daily_ta
  FOR EACH ROW EXECUTE FUNCTION public.daily_ta_approve_after_day_end();

-- Part 2: recount days approved before 8:15 PM of their own date (December only).
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT id, user_id, ta_date, approved_by, approved_at, km_traveled AS old_km
      FROM public.daily_ta
     WHERE status = 'approved'
       AND ta_date >= date '2026-12-01'
       AND ta_date < (now() AT TIME ZONE 'Asia/Kolkata')::date   -- re-run safe: never today's row
       AND approved_at < ((ta_date + time '20:15') AT TIME ZONE 'Asia/Kolkata')
  LOOP
    UPDATE public.daily_ta SET status = 'pending' WHERE id = r.id;
    PERFORM public.compute_daily_ta(r.user_id, r.ta_date);
    UPDATE public.daily_ta
       SET status = 'approved', approved_by = r.approved_by, approved_at = r.approved_at
     WHERE id = r.id;
    RAISE NOTICE 'recount % % : % -> % km', r.user_id, r.ta_date, r.old_km,
      (SELECT km_traveled FROM public.daily_ta WHERE id = r.id);
  END LOOP;
END $$;

-- VERIFY:
-- SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_daily_ta_approve_after_day_end';  -- 1
-- SELECT count(*) FROM daily_ta WHERE status='approved' AND ta_date >= '2026-12-01'
--   AND approved_at < ((ta_date + time '20:15') AT TIME ZONE 'Asia/Kolkata');          -- 7 (kept, now recounted)
