-- Phase 976 (31-12-2026): discount with a reason on government payments.
-- Owner: a discount closes the balance AND lowers the incentive.
-- Model (same as TDS, Phase 274): the discount is counted inside amount_received
-- so balance / Fully Paid work everywhere; discount_amount records the part that
-- was never paid. rebuild_monthly_sales subtracts its ex-GST share from the credit.
-- Run order: this file, then db/functions/rebuild_monthly_sales.sql.
BEGIN;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS discount_amount numeric;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS discount_reason text;
ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_discount_check;
ALTER TABLE public.payments ADD CONSTRAINT payments_discount_check CHECK (
  discount_amount IS NULL OR discount_amount = 0 OR
  (discount_amount > 0 AND discount_amount <= amount_received
   AND length(btrim(coalesce(discount_reason,''))) > 0));
COMMIT;
NOTIFY pgrst, 'reload schema';
-- VERIFY: 2 columns, 1 constraint
-- SELECT (SELECT count(*) FROM information_schema.columns WHERE table_name='payments'
--          AND column_name IN ('discount_amount','discount_reason')) cols,
--        (SELECT count(*) FROM pg_constraint WHERE conname='payments_discount_check') chk;
