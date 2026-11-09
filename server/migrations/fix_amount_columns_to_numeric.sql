-- ─────────────────────────────────────────────────────────────────
-- Migration: convert float amount columns to numeric(12,2)
--
-- Why: float/double precision cannot represent money exactly.
--   0.1 + 0.2 = 0.30000000000000004 as float.
--   numeric(12,2) stores money precisely with 2 decimal places.
--
-- Safe to run multiple times (checks column type before altering).
-- Run this in: Supabase Dashboard → SQL Editor → New query → Run
-- ─────────────────────────────────────────────────────────────────

DO $$
BEGIN

  -- ── deals table ─────────────────────────────────────────────

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'deals' AND column_name = 'total_amount'
    AND data_type IN ('real', 'double precision')
  ) THEN
    ALTER TABLE deals ALTER COLUMN total_amount TYPE numeric(12,2) USING total_amount::numeric;
    RAISE NOTICE 'deals.total_amount → numeric(12,2)';
  ELSE
    RAISE NOTICE 'deals.total_amount: already numeric or column not found, skipping';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'deals' AND column_name = 'received_amount'
    AND data_type IN ('real', 'double precision')
  ) THEN
    ALTER TABLE deals ALTER COLUMN received_amount TYPE numeric(12,2) USING received_amount::numeric;
    RAISE NOTICE 'deals.received_amount → numeric(12,2)';
  ELSE
    RAISE NOTICE 'deals.received_amount: already numeric or column not found, skipping';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'deals' AND column_name = 'amount'
    AND data_type IN ('real', 'double precision')
  ) THEN
    ALTER TABLE deals ALTER COLUMN amount TYPE numeric(12,2) USING amount::numeric;
    RAISE NOTICE 'deals.amount → numeric(12,2)';
  ELSE
    RAISE NOTICE 'deals.amount: already numeric or column not found, skipping';
  END IF;

  -- ── monthly_submissions table ────────────────────────────────

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'monthly_submissions' AND column_name = 'revenue'
    AND data_type IN ('real', 'double precision')
  ) THEN
    ALTER TABLE monthly_submissions ALTER COLUMN revenue TYPE numeric(12,2) USING revenue::numeric;
    RAISE NOTICE 'monthly_submissions.revenue → numeric(12,2)';
  ELSE
    RAISE NOTICE 'monthly_submissions.revenue: already numeric or column not found, skipping';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'monthly_submissions' AND column_name = 'revenue_goal'
    AND data_type IN ('real', 'double precision')
  ) THEN
    ALTER TABLE monthly_submissions ALTER COLUMN revenue_goal TYPE numeric(12,2) USING revenue_goal::numeric;
    RAISE NOTICE 'monthly_submissions.revenue_goal → numeric(12,2)';
  ELSE
    RAISE NOTICE 'monthly_submissions.revenue_goal: already numeric or column not found, skipping';
  END IF;

END $$;
