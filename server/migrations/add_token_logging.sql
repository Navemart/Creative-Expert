-- Add token logging columns to ai_messages
-- Run once in Supabase SQL editor

ALTER TABLE ai_messages
  ADD COLUMN IF NOT EXISTS model            text,
  ADD COLUMN IF NOT EXISTS input_tokens     int,
  ADD COLUMN IF NOT EXISTS output_tokens    int,
  ADD COLUMN IF NOT EXISTS cache_read_tokens  int,
  ADD COLUMN IF NOT EXISTS cache_write_tokens int,
  ADD COLUMN IF NOT EXISTS stop_reason      text;
