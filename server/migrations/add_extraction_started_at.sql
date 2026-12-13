-- When the current extraction claim was taken. Lets the reconciliation sweep tell an in-flight
-- extraction from one orphaned by a crash (knowledgeRealtime.js STUCK_PROCESSING_MS).
-- Run once in Supabase SQL editor — DEV first.
-- Deploy order: run this BEFORE deploying the code that writes it, otherwise the CAS claim in
-- extractLesson fails and no lesson is extracted.
-- Rollback: ALTER TABLE training_lessons DROP COLUMN IF EXISTS extraction_started_at;

ALTER TABLE training_lessons
  ADD COLUMN IF NOT EXISTS extraction_started_at timestamptz;
