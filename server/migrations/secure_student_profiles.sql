-- =============================================================================
-- secure_student_profiles.sql — close anonymous access to students' profiles (stage A)
-- =============================================================================
-- ⚠️  PRODUCTION only after Nave's separate explicit approval. Tested first in DEV
--     (scripts/dev-rls-student-profiles.sql runs the same statements).
--
-- Before (production read-only catalog, 2026-12-09): RLS on; policies
--   "Allow all"                      ALL  anon    USING true  WITH CHECK true
--   "own data"                       ALL  public  USING (jwt sub = user_id)
--   "own or admin student_profiles"  ALL  public  USING (own OR is_admin())  WITH CHECK (own)
-- and anon has ALL privileges → anyone with the public anon key can read, change, create and
-- delete every student's profile (email, phone, business data, ctx_* fields that NaveAI reads,
-- admin_rank, admin_notes).
--
-- After: students → own row only (the two existing own-row policies, unchanged); server → service
-- key (admin.js, nave-ai.js, trafficLights.js — bypasses RLS, unchanged); anon → nothing.
-- No code change needed: every browser access (Dashboard.jsx, Settings.jsx) is to the signed-in
-- user's own row with the user's token.
--
-- Not in this stage (stage B, separate): column-level limits so a student cannot change their
-- own admin_rank / member_status / total_paid / is_active / admin_notes, nor read admin_notes.
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'student_profiles'
                  AND policyname = 'own or admin student_profiles') THEN
    RAISE EXCEPTION 'policy "own or admin student_profiles" is missing — aborting, students would lose access';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                  WHERE n.nspname = 'public' AND p.proname = 'is_admin') THEN
    RAISE EXCEPTION 'is_admin() is missing — aborting';
  END IF;
END $$;

DROP POLICY IF EXISTS "Allow all" ON public.student_profiles;
REVOKE ALL ON TABLE public.student_profiles FROM anon;

COMMIT;

-- Verify (one result table; expected: no "Allow all", no anon grant, rls true)
SELECT * FROM (
  SELECT 'rls' AS chk, relrowsecurity::text AS detail FROM pg_class WHERE oid = 'public.student_profiles'::regclass
  UNION ALL
  SELECT 'policy', policyname::text || ' | ' || cmd::text || ' | roles=' || array_to_string(roles, ',')
    FROM pg_policies WHERE schemaname = 'public' AND tablename = 'student_profiles'
  UNION ALL
  SELECT 'grant', grantee::text || ': ' || string_agg(privilege_type::text, ',' ORDER BY privilege_type)
    FROM information_schema.role_table_grants
   WHERE table_schema = 'public' AND table_name = 'student_profiles' GROUP BY grantee
) x ORDER BY 1, 2;

-- =============================================================================
-- ROLLBACK — never re-creates "Allow all" and never re-grants anon:
-- R1. A student flow breaks (Dashboard / Settings save or load) → the own-row policies are
--     missing or wrong for that operation; add an explicit own-row policy, e.g.
--       CREATE POLICY "own profile rw" ON public.student_profiles FOR ALL TO authenticated
--         USING ((auth.jwt() ->> 'sub') = user_id) WITH CHECK ((auth.jwt() ->> 'sub') = user_id);
-- R2. A server flow breaks → it is not using the service key; fix the server, not the policy.
-- =============================================================================
