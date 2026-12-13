-- =============================================================================
-- app_settings_secure.sql: server-only settings table for production (Phase 8, 2026-12-13).
-- =============================================================================
-- ⚠️  PRODUCTION only after Nave's separate explicit approval. Run FIRST, before knowledge_map_v1.sql
--     (which inserts knowledge_version into this table) and before the new server is deployed.
--     In DEV the table already exists (scripts/setup-dev-db.sql), so this file aborts there.
--
-- Seeds:
--   env = 'prod'                 → DEV scripts check env = 'dev' and refuse to run here
--   knowledge_version = '0'      → knowledge library cache version (knowledgeExtraction.js bumps it)
--   nave_ai_enabled = 'false'    → NaveAI stays OFF for students after deploy until Nave switches it on
--                                   in /admin/nave-ai (the admin is exempt and can test)
--   nave_ai_allowlist = ''       → closed beta: even with the switch on, only the student ids listed here
--                                   may use NaveAI (empty = nobody but the admin). Edit with SQL:
--                                   UPDATE public.app_settings SET value = 'user_a,user_b' WHERE key = 'nave_ai_allowlist';
--                                   Deleting the row opens NaveAI to every active student.
-- Budget not seeded: the code default applies — one monthly budget of $30 for all of NaveAI (every student
-- and the admin together, UTC month). Nave changes it in /admin/nave-ai (key nave_ai_budget_monthly_usd).
--
-- Access: RLS on, no policy, no privileges for anon / authenticated / PUBLIC. Server (service_role) only.
--
-- ROLLBACK (only together with rolling the server back to a version that does not read app_settings):
--     DROP TABLE public.app_settings;
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.app_settings') IS NOT NULL THEN
    RAISE EXCEPTION 'public.app_settings already exists (DEV?) — aborting, nothing was changed';
  END IF;
END $$;

CREATE TABLE public.app_settings (
  key   text PRIMARY KEY,
  value text NOT NULL DEFAULT ''
);

INSERT INTO public.app_settings (key, value) VALUES
  ('env', 'prod'),
  ('knowledge_version', '0'),
  ('nave_ai_enabled', 'false'),
  ('nave_ai_allowlist', '');

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.app_settings FROM anon, authenticated, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.app_settings TO service_role;

-- ── Verify effective privileges before COMMIT (one privilege per call) ─────────────────────────
DO $$
DECLARE r text; p text;
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.app_settings'::regclass) THEN
    RAISE EXCEPTION 'RLS is not enabled on app_settings';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'app_settings') THEN
    RAISE EXCEPTION 'app_settings must have no policies';
  END IF;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
      IF has_table_privilege(r, 'public.app_settings', p) THEN
        RAISE EXCEPTION '% still has % on app_settings', r, p;
      END IF;
    END LOOP;
  END LOOP;
  FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE'] LOOP
    IF NOT has_table_privilege('service_role', 'public.app_settings', p) THEN
      RAISE EXCEPTION 'service_role lacks % on app_settings (the server would break)', p;
    END IF;
  END LOOP;
  IF (SELECT value FROM public.app_settings WHERE key = 'nave_ai_enabled') IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'nave_ai_enabled must start as false';
  END IF;
  IF (SELECT value FROM public.app_settings WHERE key = 'nave_ai_allowlist') IS DISTINCT FROM '' THEN
    RAISE EXCEPTION 'nave_ai_allowlist must start empty (closed beta)';
  END IF;
END $$;

COMMIT;
