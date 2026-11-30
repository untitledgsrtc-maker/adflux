-- Phase 703 - labelled GPS point columns for the native collector (tracking rebuild).
-- Spec: docs/superpowers/specs/2026-11-30-field-tracking-rebuild-design.md
-- Additive only: every column is nullable, old rows and the old app are untouched.
-- Idempotent. Safe to re-run.

ALTER TABLE public.gps_pings ADD COLUMN IF NOT EXISTS speed_mps     numeric;
ALTER TABLE public.gps_pings ADD COLUMN IF NOT EXISTS bearing_deg   numeric;
ALTER TABLE public.gps_pings ADD COLUMN IF NOT EXISTS provider      text;
ALTER TABLE public.gps_pings ADD COLUMN IF NOT EXISTS motion        text;
ALTER TABLE public.gps_pings ADD COLUMN IF NOT EXISTS is_mock       boolean;
ALTER TABLE public.gps_pings ADD COLUMN IF NOT EXISTS battery_pct   int;
ALTER TABLE public.gps_pings ADD COLUMN IF NOT EXISTS client_id     uuid;
ALTER TABLE public.gps_pings ADD COLUMN IF NOT EXISTS collector_ver int;

-- NOT VALID + VALIDATE so live inserts are never blocked by a full-table check.
BEGIN;
ALTER TABLE public.gps_pings DROP CONSTRAINT IF EXISTS gps_pings_source_check;
ALTER TABLE public.gps_pings ADD CONSTRAINT gps_pings_source_check
  CHECK (source = ANY (ARRAY['checkin','interval','checkout','manual','native_v2'])) NOT VALID;
COMMIT;
ALTER TABLE public.gps_pings VALIDATE CONSTRAINT gps_pings_source_check;

ALTER TABLE public.gps_pings DROP CONSTRAINT IF EXISTS gps_pings_motion_check;
ALTER TABLE public.gps_pings ADD CONSTRAINT gps_pings_motion_check
  CHECK (motion IS NULL OR motion IN ('still','walking','bicycle','vehicle','unknown')) NOT VALID;
ALTER TABLE public.gps_pings VALIDATE CONSTRAINT gps_pings_motion_check;

ALTER TABLE public.gps_pings DROP CONSTRAINT IF EXISTS gps_pings_provider_check;
ALTER TABLE public.gps_pings ADD CONSTRAINT gps_pings_provider_check
  CHECK (provider IS NULL OR provider IN ('gps','fused','network')) NOT VALID;
ALTER TABLE public.gps_pings VALIDATE CONSTRAINT gps_pings_provider_check;

-- Idempotent uploads: the phone gives every point an id; a replayed batch is a no-op.
CREATE UNIQUE INDEX IF NOT EXISTS gps_pings_user_client_uidx
  ON public.gps_pings (user_id, client_id) WHERE client_id IS NOT NULL;

NOTIFY pgrst, 'reload schema';

-- VERIFY: 8 column rows, then the source constraint containing native_v2.
SELECT column_name AS item FROM information_schema.columns
 WHERE table_schema='public' AND table_name='gps_pings'
   AND column_name IN ('speed_mps','bearing_deg','provider','motion','is_mock','battery_pct','client_id','collector_ver')
UNION ALL
SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname='gps_pings_source_check';
