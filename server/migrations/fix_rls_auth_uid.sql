-- תיקון RLS policies — auth.uid() ← Clerk user ID
--
-- הסבר: auth.uid() ב-Supabase קורא את ה-sub claim מה-JWT.
-- ב-aiOS, השרת (server/routes/auth.js) יוצר JWT חתום עם SUPABASE_JWT_SECRET
-- שב-sub שלו יש את ה-Clerk user ID.
-- לכן auth.uid() = Clerk user ID — פוליסות RLS רגילות עובדות כרגיל.
--
-- הרץ ב-Supabase SQL Editor אחרי enable_rls_missing_tables.sql

-- ── monthly_submissions ─────────────────────────────────────
ALTER TABLE monthly_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users read own submissions"  ON monthly_submissions;
DROP POLICY IF EXISTS "users write own submissions" ON monthly_submissions;
DROP POLICY IF EXISTS "users update own submissions" ON monthly_submissions;

CREATE POLICY "users read own submissions" ON monthly_submissions
  FOR SELECT USING ((auth.jwt()->>'sub') = user_id);

CREATE POLICY "users write own submissions" ON monthly_submissions
  FOR INSERT WITH CHECK ((auth.jwt()->>'sub') = user_id);

CREATE POLICY "users update own submissions" ON monthly_submissions
  FOR UPDATE USING ((auth.jwt()->>'sub') = user_id);

-- ── sunday_wins ──────────────────────────────────────────────
ALTER TABLE sunday_wins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users read own wins"  ON sunday_wins;
DROP POLICY IF EXISTS "users write own wins" ON sunday_wins;

-- NOTE: auth.uid() requires UUID sub — Clerk IDs are not UUIDs.
-- Use auth.jwt()->>'sub' to get the raw string sub claim instead.
CREATE POLICY "users read own wins" ON sunday_wins
  FOR SELECT USING ((auth.jwt()->>'sub') = user_id);

CREATE POLICY "users write own wins" ON sunday_wins
  FOR INSERT WITH CHECK ((auth.jwt()->>'sub') = user_id);

-- ── deals ────────────────────────────────────────────────────
ALTER TABLE deals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users read own deals"  ON deals;
DROP POLICY IF EXISTS "users write own deals" ON deals;

CREATE POLICY "users read own deals" ON deals
  FOR SELECT USING ((auth.jwt()->>'sub') = user_id);

CREATE POLICY "users write own deals" ON deals
  FOR INSERT WITH CHECK ((auth.jwt()->>'sub') = user_id);

-- ── module_access ────────────────────────────────────────────
ALTER TABLE module_access ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users read own access" ON module_access;

CREATE POLICY "users read own access" ON module_access
  FOR SELECT USING ((auth.jwt()->>'sub') = user_id);

-- ── training_lessons — קריאה לכל מאומת ──────────────────────
ALTER TABLE training_lessons ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "authenticated can read lessons" ON training_lessons;

CREATE POLICY "authenticated can read lessons" ON training_lessons
  FOR SELECT USING (auth.role() = 'authenticated');

-- ── training_modules — קריאה לכל מאומת ─────────────────────
ALTER TABLE training_modules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "authenticated can read modules" ON training_modules;

CREATE POLICY "authenticated can read modules" ON training_modules
  FOR SELECT USING (auth.role() = 'authenticated');

-- ── ai_documents — קריאה לכל מאומת ─────────────────────────
ALTER TABLE ai_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "authenticated can read ai_docs" ON ai_documents;

CREATE POLICY "authenticated can read ai_docs" ON ai_documents
  FOR SELECT USING (auth.role() = 'authenticated' AND is_active = true);

-- ── lesson_completions ───────────────────────────────────────
ALTER TABLE lesson_completions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users read own completions"   ON lesson_completions;
DROP POLICY IF EXISTS "users write own completions"  ON lesson_completions;

CREATE POLICY "users read own completions" ON lesson_completions
  FOR SELECT USING ((auth.jwt()->>'sub') = user_id);

CREATE POLICY "users write own completions" ON lesson_completions
  FOR INSERT WITH CHECK ((auth.jwt()->>'sub') = user_id);

-- בדיקה — אמור להחזיר רשימת טבלאות עם rowsecurity = true:
-- SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;
