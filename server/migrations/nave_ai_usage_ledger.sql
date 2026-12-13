-- =============================================================================
-- nave_ai_usage_ledger.sql: NaveAI usage ledger, independent of conversations (Phase 8, 2026-12-13).
-- =============================================================================
-- ⚠️  DEV first (Supabase creative-expert-dev). PRODUCTION only after Nave's separate explicit approval.
--
-- Why: ai_messages is deleted with its conversation (ON DELETE CASCADE), and /chat without a
-- threadId wrote nothing, so a student could get around the cost caps. This ledger keeps one row per
-- /chat request: who, when, which model, tokens and cost. NO message text, no titles, no content.
--
-- Caps under concurrency: the server calls nave_ai_usage_reserve() BEFORE the model call. It takes one
-- transaction-scoped advisory lock, sums today's/this month's spend (finalized cost, or the reserved
-- estimate while a request is still running), refuses when a cap is already reached, and otherwise
-- inserts a 'reserved' row. Parallel requests are therefore checked one at a time and each sees the
-- others' reservations. nave_ai_usage_finalize() then writes the real cost exactly once
-- (status reserved → final); a repeated call changes nothing, so a request is never counted twice.
--
-- Access: server only. RLS on, no policy, no privileges for anon / authenticated / PUBLIC (table and
-- functions). service_role gets SELECT, INSERT, UPDATE on the table (no DELETE: rows are not removed by
-- the app) and EXECUTE on the two functions. Verified below before COMMIT.
--
-- ROLLBACK (safe; the server must be rolled back to the previous version FIRST, because the new server
-- refuses NaveAI requests when the ledger is unreachable):
--     BEGIN;
--     DROP FUNCTION public.nave_ai_usage_finalize(uuid, numeric, text, integer, integer, integer, integer, integer, text);
--     DROP FUNCTION public.nave_ai_usage_reserve(uuid, text, text, uuid, numeric, boolean, numeric, numeric, numeric, timestamptz, timestamptz);
--     DROP TABLE public.nave_ai_usage;
--     COMMIT;
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.nave_ai_usage') IS NOT NULL THEN
    RAISE EXCEPTION 'public.nave_ai_usage already exists — aborting';
  END IF;
END $$;

CREATE TABLE public.nave_ai_usage (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id         uuid NOT NULL UNIQUE,                 -- one row per /chat request (server-generated)
  user_id            text NOT NULL,                        -- Clerk user id (from the verified token)
  agent              text NOT NULL,                        -- 'nave-ai' | 'content-creator' | 'other'
  thread_id          uuid,                                 -- informational; deliberately NOT a foreign key
  status             text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'final')),
  reserved_usd       numeric(10,6) NOT NULL CHECK (reserved_usd >= 0),
  cost_usd           numeric(10,6) CHECK (cost_usd >= 0),  -- null while reserved, or when the model is unpriced
  model              text,
  input_tokens       integer,
  output_tokens      integer,
  cache_read_tokens  integer,
  cache_write_tokens integer,
  model_calls        integer,
  stop_reason        text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  finalized_at       timestamptz
);
CREATE INDEX nave_ai_usage_user_created_idx ON public.nave_ai_usage (user_id, created_at);
CREATE INDEX nave_ai_usage_created_idx ON public.nave_ai_usage (created_at);

COMMENT ON TABLE public.nave_ai_usage IS
  'NaveAI usage/cost per /chat request. Server only. No message content. Not deleted with conversations.';

ALTER TABLE public.nave_ai_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.nave_ai_usage FROM anon, authenticated, PUBLIC;
REVOKE ALL ON TABLE public.nave_ai_usage FROM service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.nave_ai_usage TO service_role;

-- Reserve: returns 'ok' | 'duplicate' | 'global_daily' | 'user_daily' | 'user_monthly'.
-- p_enforce = false (admin) records the request without checking caps.
CREATE FUNCTION public.nave_ai_usage_reserve(
  p_request_id uuid, p_user_id text, p_agent text, p_thread_id uuid, p_reserve_usd numeric,
  p_enforce boolean, p_user_daily numeric, p_user_monthly numeric, p_global_daily numeric,
  p_day_start timestamptz, p_month_start timestamptz)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_global_day numeric;
  v_user_day   numeric;
  v_user_month numeric;
BEGIN
  -- Every reservation waits for this lock, so concurrent requests are checked one after another.
  PERFORM pg_advisory_xact_lock(hashtext('public.nave_ai_usage_reserve'));

  IF EXISTS (SELECT 1 FROM public.nave_ai_usage WHERE request_id = p_request_id) THEN
    RETURN 'duplicate';
  END IF;

  IF p_enforce THEN
    SELECT coalesce(sum(coalesce(cost_usd, reserved_usd)), 0) INTO v_global_day
      FROM public.nave_ai_usage WHERE created_at >= p_day_start;
    IF v_global_day >= p_global_daily THEN RETURN 'global_daily'; END IF;

    SELECT coalesce(sum(coalesce(cost_usd, reserved_usd)) FILTER (WHERE created_at >= p_day_start), 0),
           coalesce(sum(coalesce(cost_usd, reserved_usd)) FILTER (WHERE created_at >= p_month_start), 0)
      INTO v_user_day, v_user_month
      FROM public.nave_ai_usage
     WHERE user_id = p_user_id AND created_at >= least(p_day_start, p_month_start);
    IF v_user_day >= p_user_daily THEN RETURN 'user_daily'; END IF;
    IF v_user_month >= p_user_monthly THEN RETURN 'user_monthly'; END IF;
  END IF;

  INSERT INTO public.nave_ai_usage (request_id, user_id, agent, thread_id, reserved_usd)
  VALUES (p_request_id, p_user_id, p_agent, p_thread_id, p_reserve_usd);
  RETURN 'ok';
END $$;

-- Finalize: writes the real cost once. Returns true when this call finalized the row.
CREATE FUNCTION public.nave_ai_usage_finalize(
  p_request_id uuid, p_cost_usd numeric, p_model text, p_input integer, p_output integer,
  p_cache_read integer, p_cache_write integer, p_model_calls integer, p_stop_reason text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.nave_ai_usage
     SET status = 'final', cost_usd = p_cost_usd, model = p_model,
         input_tokens = p_input, output_tokens = p_output,
         cache_read_tokens = p_cache_read, cache_write_tokens = p_cache_write,
         model_calls = p_model_calls, stop_reason = p_stop_reason, finalized_at = now()
   WHERE request_id = p_request_id AND status = 'reserved';
  RETURN FOUND;
END $$;

REVOKE ALL ON FUNCTION public.nave_ai_usage_reserve(uuid, text, text, uuid, numeric, boolean, numeric, numeric, numeric, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.nave_ai_usage_finalize(uuid, numeric, text, integer, integer, integer, integer, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nave_ai_usage_reserve(uuid, text, text, uuid, numeric, boolean, numeric, numeric, numeric, timestamptz, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.nave_ai_usage_finalize(uuid, numeric, text, integer, integer, integer, integer, integer, text) TO service_role;

-- ── Verify effective privileges before COMMIT (one privilege per call) ─────────────────────────
DO $$
DECLARE r text; p text; f text;
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.nave_ai_usage'::regclass) THEN
    RAISE EXCEPTION 'RLS is not enabled on nave_ai_usage';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'nave_ai_usage') THEN
    RAISE EXCEPTION 'nave_ai_usage must have no policies';
  END IF;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
      IF has_table_privilege(r, 'public.nave_ai_usage', p) THEN
        RAISE EXCEPTION '% still has % on nave_ai_usage', r, p;
      END IF;
    END LOOP;
  END LOOP;
  FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE'] LOOP
    IF NOT has_table_privilege('service_role', 'public.nave_ai_usage', p) THEN
      RAISE EXCEPTION 'service_role lacks % on nave_ai_usage (the server would break)', p;
    END IF;
  END LOOP;
  FOREACH p IN ARRAY ARRAY['DELETE','TRUNCATE'] LOOP
    IF has_table_privilege('service_role', 'public.nave_ai_usage', p) THEN
      RAISE EXCEPTION 'service_role must not have % on nave_ai_usage', p;
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'public.nave_ai_usage_reserve(uuid, text, text, uuid, numeric, boolean, numeric, numeric, numeric, timestamptz, timestamptz)',
    'public.nave_ai_usage_finalize(uuid, numeric, text, integer, integer, integer, integer, integer, text)'] LOOP
    IF has_function_privilege('anon', f, 'EXECUTE') OR has_function_privilege('authenticated', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'anon/authenticated can execute %', f;
    END IF;
    IF NOT has_function_privilege('service_role', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'service_role cannot execute % (the server would break)', f;
    END IF;
  END LOOP;
END $$;

COMMIT;
