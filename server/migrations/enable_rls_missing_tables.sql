-- SEC-8: Enable RLS on tables created without it.
-- Run in Supabase SQL Editor. Each statement is safe to run multiple times.
-- After enabling RLS, add policies as needed — without at least one policy,
-- RLS blocks all access (even for the service role via anon key).
-- The service key (SUPABASE_SERVICE_KEY) bypasses RLS entirely.

ALTER TABLE IF EXISTS lesson_sections   ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS context_rooms     ENABLE ROW LEVEL SECURITY;

-- Add read policy for authenticated users (adjust per your data model):
-- CREATE POLICY "Authenticated users can read lesson_sections" ON lesson_sections
--   FOR SELECT USING (auth.role() = 'authenticated');

-- Verify which tables have RLS disabled:
-- SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;
