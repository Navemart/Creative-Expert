-- Add per-interaction usage detail to ai_messages (next to the token totals and tool_calls).
-- DEV only for now (creative-expert-dev). Production: not approved yet.
-- Deploy order: preferably run this before deploying the server code that writes usage_detail.
-- If the code lands first, the server saves the assistant message without usage_detail and logs a warning.
-- Rollback: ALTER TABLE public.ai_messages DROP COLUMN IF EXISTS usage_detail;
--
-- Contents: usage numbers, model names, tool names/outcomes, estimated cost. No message text,
-- no tool inputs, no personal data.
-- Shape: { model_calls, tool_calls: [{ round, name, ok }], totals: {input, output, cache_read, cache_write},
--          calls: [{ call, attempt, model, fallback?, partial?, input, output, cache_read, cache_write,
--                    cache_write_5m, cache_write_1h, cost_usd }],
--          cost_usd, cost_complete, prices }
-- ai_messages is server-only (no grants to anon/authenticated, see secure_release2_tables.sql);
-- a new column does not change that, and the check below stops the migration if it ever did.

BEGIN;

ALTER TABLE public.ai_messages ADD COLUMN IF NOT EXISTS usage_detail jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'ai_messages' AND column_name = 'usage_detail') THEN
    RAISE EXCEPTION 'usage_detail column missing';
  END IF;
  IF has_table_privilege('anon', 'public.ai_messages', 'SELECT')
     OR has_table_privilege('authenticated', 'public.ai_messages', 'SELECT')
     OR has_table_privilege('anon', 'public.ai_messages', 'INSERT')
     OR has_table_privilege('authenticated', 'public.ai_messages', 'INSERT')
     OR has_table_privilege('anon', 'public.ai_messages', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.ai_messages', 'UPDATE') THEN
    RAISE EXCEPTION 'ai_messages must stay server-only (anon/authenticated have privileges)';
  END IF;
END $$;

COMMIT;
