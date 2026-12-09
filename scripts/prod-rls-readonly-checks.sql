-- =============================================================================
-- prod-rls-readonly-checks.sql — READ-ONLY catalog checks for production
-- =============================================================================
-- One SELECT on the system catalog: no table rows, no personal data, no changes.
-- Run in the production SQL editor (project cyzbblfrciwaacylwxpn) and copy the result table.
--
--  Q1  is_admin(): does it exist, which Clerk id does it recognise (compare with ADMIN_USER_ID)
--  Q2  dangerous policies on any public table: open to anon, or USING/WITH CHECK true
--  Q3  public tables with RLS disabled, and what anon may do on them
--  Q4  monthly_submissions: all policies and grants (exact "before" state)
--  Q5  Realtime publication for monthly_submissions / quarterly_scorecards
-- =============================================================================

BEGIN READ ONLY;   -- the session cannot write anything, even by mistake

SELECT 'Q1 is_admin' AS chk, pg_get_functiondef(p.oid) AS detail
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname = 'is_admin'
UNION ALL
SELECT 'Q2 open policy',
       tablename || ' | ' || policyname || ' | ' || cmd || ' | roles=' || array_to_string(roles, ',')
       || ' | using=' || coalesce(qual, '') || ' | check=' || coalesce(with_check, '')
  FROM pg_policies
 WHERE schemaname = 'public' AND ('anon' = ANY(roles) OR qual = 'true' OR with_check = 'true')
UNION ALL
SELECT 'Q3 RLS off',
       c.relname || ' | anon=' || coalesce((
         SELECT string_agg(g.privilege_type, ',' ORDER BY g.privilege_type)
           FROM information_schema.role_table_grants g
          WHERE g.table_schema = 'public' AND g.table_name = c.relname AND g.grantee = 'anon'), 'none')
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity
UNION ALL
SELECT 'Q4 monthly policy',
       policyname || ' | ' || permissive || ' | ' || cmd || ' | roles=' || array_to_string(roles, ',')
       || ' | using=' || coalesce(qual, '') || ' | check=' || coalesce(with_check, '')
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'monthly_submissions'
UNION ALL
SELECT 'Q4 monthly grants', grantee || ': ' || string_agg(privilege_type, ',' ORDER BY privilege_type)
  FROM information_schema.role_table_grants
 WHERE table_schema = 'public' AND table_name = 'monthly_submissions' GROUP BY grantee
UNION ALL
SELECT 'Q5 realtime', tablename
  FROM pg_publication_tables
 WHERE pubname = 'supabase_realtime' AND tablename IN ('monthly_submissions', 'quarterly_scorecards')
ORDER BY 1, 2;

ROLLBACK;
