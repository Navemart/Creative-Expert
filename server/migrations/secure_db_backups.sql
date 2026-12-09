-- =============================================================================
-- secure_db_backups.sql — close anonymous access to the daily database backups
-- =============================================================================
-- ⚠️  PRODUCTION only after Nave's separate explicit approval. Tested first in DEV
--     (scripts/dev-security-round2.sql runs the same statements).
--
-- Why: db_backups holds a full daily snapshot of monthly_submissions, deals, sunday_wins,
-- zoom_meta and routine_tasks (server/routes/cron.js → runDbBackup). In production RLS is OFF
-- on it and anon has ALL privileges (read-only catalog check, 2026-12-09), so closing
-- monthly_submissions alone would leave the same income data readable here.
--
-- Who uses it: only the server cron job, with the service key (sbService), which bypasses RLS
-- and keeps its own privileges. No browser code touches this table.
-- Effect: anon and authenticated → no access; service_role → unchanged.
-- =============================================================================

BEGIN;
ALTER TABLE public.db_backups ENABLE ROW LEVEL SECURITY;   -- no policy = nobody but service_role
REVOKE ALL ON TABLE public.db_backups FROM anon, authenticated;
COMMIT;

-- Verify (expected: rls_enabled = true; grants without anon / authenticated)
SELECT relname, relrowsecurity AS rls_enabled FROM pg_class WHERE oid = 'public.db_backups'::regclass;
SELECT grantee, string_agg(privilege_type, ',' ORDER BY privilege_type) AS privileges
  FROM information_schema.role_table_grants
 WHERE table_schema = 'public' AND table_name = 'db_backups' GROUP BY grantee ORDER BY grantee;

-- =============================================================================
-- ROLLBACK (does not re-expose to anon). If the backup cron fails after this, the cause is
-- a non-service key in the cron's environment; fix the env. Only if the server truly needs it:
--   GRANT SELECT, INSERT, DELETE ON TABLE public.db_backups TO service_role;
-- =============================================================================
