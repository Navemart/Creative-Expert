-- DATA-3: Replace bare auth.uid() with (select auth.uid()) in RLS policies
-- to prevent per-row re-evaluation (performance + correctness fix).
--
-- Run in Supabase SQL Editor. Safe to run multiple times (DROP IF EXISTS + re-create).
-- Review each policy name below and adjust if your policies differ.

-- ai_threads
DROP POLICY IF EXISTS "Users can access their own threads" ON ai_threads;
CREATE POLICY "Users can access their own threads" ON ai_threads
  FOR ALL USING (user_id = (select auth.uid()));

-- posi_submissions (posi_system.sql)
DROP POLICY IF EXISTS "Users can read own submissions" ON posi_submissions;
CREATE POLICY "Users can read own submissions" ON posi_submissions
  FOR SELECT USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "Users can insert own submissions" ON posi_submissions;
CREATE POLICY "Users can insert own submissions" ON posi_submissions
  FOR INSERT WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "Users can update own submissions" ON posi_submissions;
CREATE POLICY "Users can update own submissions" ON posi_submissions
  FOR UPDATE USING (user_id = (select auth.uid()));

-- Verify: run this after applying to confirm no bare auth.uid() calls remain
-- SELECT schemaname, tablename, policyname, qual FROM pg_policies WHERE qual LIKE '%auth.uid()%' AND qual NOT LIKE '%(select auth.uid())%';
