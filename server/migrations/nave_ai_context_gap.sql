-- =============================================================================
-- NaveAI student context: the two gaps found in production on 2026-12-14.
--
-- getStudentContext (server/routes/nave-ai.js) reads student_profiles with four columns that production
-- does not have, so the whole profile query fails and the mentor gets no business profile at all; it also
-- reads lesson_notes, a table production does not have. Server log: "[nave-ai][ctx] profile: column
-- student_profiles.ctx_success_vision does not exist" / "notes: Could not find the table 'public.lesson_notes'".
--
-- This replaces running context_room_v2.sql and training_v2.sql in production, which are NOT applied:
--   * context_room_v2 adds ~35 columns of an older naming (production already has the current ctx_ set
--     from a later version) and rewrites existing student profile text (UPDATE ... COALESCE from old
--     fields): it would change students' data. Only its four columns the code reads are taken here.
--   * training_v2: training_lessons.duration_text / transcript already exist in production; its
--     "CREATE POLICY IF NOT EXISTS" is not valid PostgreSQL (the file fails as a whole); its policy
--     "admin update lessons" would let ANY signed-in user edit lessons; and its lesson_notes policies use
--     auth.uid(), which does not hold a Clerk user id. Only lesson_notes is created here, locked to its
--     owner per the project rule (RLS, REVOKE, minimal GRANT, owner = auth.jwt()->>'sub').
--
-- Additive only: nothing is dropped, no existing row is changed. The four columns stay server-only
-- (student_profiles uses column-level grants; none are granted here). lesson_notes is the table the
-- existing lesson page (TrainingLesson.jsx) already reads and upserts with the user's own token.
-- Rollback: DROP TABLE public.lesson_notes; ALTER TABLE public.student_profiles DROP COLUMN ctx_success_vision,
--   DROP COLUMN ctx_target_revenue, DROP COLUMN ctx_primary_bottleneck, DROP COLUMN ctx_current_priority;
-- =============================================================================
BEGIN;

ALTER TABLE public.student_profiles
  ADD COLUMN IF NOT EXISTS ctx_success_vision     text,
  ADD COLUMN IF NOT EXISTS ctx_target_revenue     int,
  ADD COLUMN IF NOT EXISTS ctx_primary_bottleneck text,
  ADD COLUMN IF NOT EXISTS ctx_current_priority   text;

CREATE TABLE public.lesson_notes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    text NOT NULL,
  lesson_id  uuid NOT NULL REFERENCES public.training_lessons(id) ON DELETE CASCADE,
  body       text NOT NULL DEFAULT '',
  updated_at timestamptz DEFAULT now(),
  UNIQUE (user_id, lesson_id)
);
ALTER TABLE public.lesson_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lesson_notes FROM anon, authenticated, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.lesson_notes TO authenticated;
CREATE POLICY "own notes select" ON public.lesson_notes FOR SELECT TO authenticated
  USING (user_id = auth.jwt()->>'sub');
CREATE POLICY "own notes insert" ON public.lesson_notes FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.jwt()->>'sub');
CREATE POLICY "own notes update" ON public.lesson_notes FOR UPDATE TO authenticated
  USING (user_id = auth.jwt()->>'sub') WITH CHECK (user_id = auth.jwt()->>'sub');
CREATE POLICY "own notes delete" ON public.lesson_notes FOR DELETE TO authenticated
  USING (user_id = auth.jwt()->>'sub');

-- Effective privileges, checked before COMMIT; any failure aborts the whole migration.
DO $$
DECLARE c text; p text;
BEGIN
  FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
    IF has_table_privilege('anon', 'public.lesson_notes', p) THEN
      RAISE EXCEPTION 'anon has % on lesson_notes — aborting', p; END IF;
  END LOOP;
  FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE'] LOOP
    IF NOT has_table_privilege('authenticated', 'public.lesson_notes', p) THEN
      RAISE EXCEPTION 'authenticated lacks % on lesson_notes — aborting', p; END IF;
    IF NOT has_table_privilege('service_role', 'public.lesson_notes', p) THEN
      RAISE EXCEPTION 'service_role lacks % on lesson_notes — aborting (the server would break)', p; END IF;
  END LOOP;
  FOREACH p IN ARRAY ARRAY['TRUNCATE','REFERENCES','TRIGGER'] LOOP
    IF has_table_privilege('authenticated', 'public.lesson_notes', p) THEN
      RAISE EXCEPTION 'authenticated has % on lesson_notes — aborting', p; END IF;
  END LOOP;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.lesson_notes'::regclass) THEN
    RAISE EXCEPTION 'RLS is off on lesson_notes — aborting'; END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'lesson_notes'
             AND (qual = 'true' OR with_check = 'true' OR 'anon' = ANY(roles) OR 'public' = ANY(roles))) THEN
    RAISE EXCEPTION 'open policy on lesson_notes — aborting'; END IF;
  FOREACH c IN ARRAY ARRAY['ctx_success_vision','ctx_target_revenue','ctx_primary_bottleneck','ctx_current_priority'] LOOP
    FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE'] LOOP
      IF has_column_privilege('anon', 'public.student_profiles', c, p)
         OR has_column_privilege('authenticated', 'public.student_profiles', c, p) THEN
        RAISE EXCEPTION 'student_profiles.% is open to anon/authenticated (%) — aborting', c, p; END IF;
    END LOOP;
    IF NOT has_column_privilege('service_role', 'public.student_profiles', c, 'SELECT') THEN
      RAISE EXCEPTION 'service_role cannot read student_profiles.% — aborting', c; END IF;
  END LOOP;
END $$;

COMMIT;
