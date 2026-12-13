-- Add tool-call logging to ai_messages (next to the token columns from add_token_logging.sql)
-- Run once in Supabase SQL editor — DEV first.
-- Deploy order: run this BEFORE deploying the server code that writes tool_calls,
-- otherwise the assistant-message insert (which also carries token usage) fails.
-- Rollback: ALTER TABLE ai_messages DROP COLUMN IF EXISTS tool_calls;
--
-- Shape: [{ round, name, input, ok, result_chars, source_ids }]

ALTER TABLE ai_messages
  ADD COLUMN IF NOT EXISTS tool_calls jsonb;
