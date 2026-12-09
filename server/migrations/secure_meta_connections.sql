-- =============================================================================
-- secure_meta_connections.sql — close facebook_connections / instagram_connections
-- =============================================================================
-- ⚠️  PRODUCTION only after Nave's separate explicit approval, and only AFTER the code that
--     disables /api/instagram and /api/facebook is deployed (those routers use the anon key and
--     would fail against closed tables). Tested first in DEV (scripts/dev-meta-connections.sql).
--
-- Why: both tables hold Meta access tokens (access_token) and, in production, have RLS OFF with
-- ALL privileges for anon (read-only catalog check, 2026-12-09): anyone with the public anon key
-- could read and overwrite students' tokens.
-- Who uses them after the code change: nobody (routes disabled). The token-revocation script
-- (scripts/revoke-meta-tokens.mjs) uses the service key, which bypasses RLS.
-- Effect: anon and authenticated → no access; service_role → unchanged. Rows and structure are
-- kept, so the feature can be re-enabled later behind authenticated server routes.
-- =============================================================================

BEGIN;
-- Production has a leftover policy "own data" (ALL, public) on both tables, inert while RLS was off.
-- The feature is disabled, so nobody but the server needs a policy: drop it, leaving service_role only.
DROP POLICY IF EXISTS "own data" ON public.facebook_connections;
DROP POLICY IF EXISTS "own data" ON public.instagram_connections;
ALTER TABLE public.facebook_connections  ENABLE ROW LEVEL SECURITY;   -- no policy = service_role only
ALTER TABLE public.instagram_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.facebook_connections  FROM anon, authenticated;
REVOKE ALL ON TABLE public.instagram_connections FROM anon, authenticated;
COMMIT;

-- Verify (one result table; expected: rls true ×2, no policy rows, grants only postgres / service_role)
SELECT c.relname || ' rls' AS chk, c.relrowsecurity::text AS detail
  FROM pg_class c WHERE c.oid IN ('public.facebook_connections'::regclass, 'public.instagram_connections'::regclass)
UNION ALL
SELECT tablename || ' policy', policyname
  FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('facebook_connections', 'instagram_connections')
UNION ALL
SELECT table_name || ' grant', grantee || ': ' || string_agg(privilege_type, ',' ORDER BY privilege_type)
  FROM information_schema.role_table_grants
 WHERE table_schema = 'public' AND table_name IN ('facebook_connections', 'instagram_connections')
 GROUP BY table_name, grantee
ORDER BY 1, 2;

-- =============================================================================
-- ROLLBACK (never re-opens the tokens to anon / authenticated):
--   Nothing in the app reads these tables while the routes are disabled, so no access needs to
--   be restored, and the dropped "own data" policy is not restored. If the feature is re-enabled
--   later, the server must use the service key; no browser policy is needed.
-- =============================================================================
