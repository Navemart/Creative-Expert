-- =============================================================================
-- secure_monthly_submissions.sql — close anonymous access to students' monthly reports
-- =============================================================================
-- ⚠️  PRODUCTION only after Nave's separate explicit approval. Tested first in DEV
--     (scripts/dev-rls-monthly-submissions.sql runs the same statements).
--
-- Before: policy "Allow all" (FOR ALL TO anon USING true WITH CHECK true) + anon has ALL
--         privileges → anyone with the public anon key (it ships in the frontend bundle)
--         can read, change and delete every student's monthly report.
-- After:  students → own rows (existing policies "own data", "users read/update/write own
--         submissions"); admin → all rows via the existing policy "own monthly_submissions"
--         (own row OR is_admin()); server → service key (bypasses RLS, unchanged);
--         anon → nothing.
--
-- Deploy the frontend change in src/lib/supabase.js FIRST (Realtime uses the user's token),
-- otherwise the admin panel's live refresh stops until it is deployed. Nothing else depends on anon.
--
-- Precondition (checked below, aborts otherwise): is_admin() exists and the policy
-- "own monthly_submissions" exists. Verify beforehand with scripts/prod-rls-readonly-checks.sql
-- (Q1) that is_admin() recognises production's ADMIN_USER_ID.
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                  WHERE n.nspname = 'public' AND p.proname = 'is_admin') THEN
    RAISE EXCEPTION 'is_admin() is missing — aborting, admin flows would break';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
                  AND tablename = 'monthly_submissions' AND policyname = 'own monthly_submissions') THEN
    RAISE EXCEPTION 'policy "own monthly_submissions" is missing — aborting, admin flows would break';
  END IF;
END $$;

DROP POLICY IF EXISTS "Allow all" ON public.monthly_submissions;
REVOKE ALL ON TABLE public.monthly_submissions FROM anon;

COMMIT;

-- Verify (expected: no "Allow all"; anon absent from the grants list)
SELECT policyname, roles, cmd FROM pg_policies
 WHERE schemaname = 'public' AND tablename = 'monthly_submissions' ORDER BY policyname;
SELECT grantee, string_agg(privilege_type, ',' ORDER BY privilege_type) AS privileges
  FROM information_schema.role_table_grants
 WHERE table_schema = 'public' AND table_name = 'monthly_submissions' GROUP BY grantee ORDER BY grantee;

-- =============================================================================
-- ROLLBACK — restores the broken flow WITHOUT re-opening the table to anon.
-- Re-creating "Allow all" is NOT a rollback option (it re-exposes every student's reports).
-- Pick the block that matches what broke:
--
-- R1. Admin can't mark NPS / admin writes fail → is_admin() doesn't recognise the admin.
--     CREATE OR REPLACE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE AS $f$
--       SELECT auth.jwt()->>'sub' = '<production ADMIN_USER_ID>'
--     $f$;
--
-- R2. Something server-side that used the anon key breaks (none found in the code):
--     grant only what that server path needs, to the service key instead — never to anon.
--
-- R3. Students see an empty dashboard / analytics → their requests arrive without a user
--     token (token exchange failing: check SUPABASE_JWT_SECRET in the hosting env and
--     /api/auth/supabase-token logs). Fix the env/secret; do not open the table. As a last
--     resort, roll the frontend back on the host (Vercel → previous deployment) — the database
--     stays closed either way.
--
-- R4. Full undo of this migration's privilege change only (anon still has NO policy → still closed):
--     GRANT ALL ON TABLE public.monthly_submissions TO anon;
-- =============================================================================
