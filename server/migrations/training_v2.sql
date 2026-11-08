-- Training v2 — adds duration, transcript, and personal notes

-- duration_text on lessons (e.g. "06:31")
ALTER TABLE training_lessons
  ADD COLUMN IF NOT EXISTS duration_text TEXT;

-- transcript body (plain text or timestamped)
ALTER TABLE training_lessons
  ADD COLUMN IF NOT EXISTS transcript TEXT;

-- personal notes per user per lesson (private)
CREATE TABLE IF NOT EXISTS lesson_notes (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    TEXT NOT NULL,
  lesson_id  UUID NOT NULL REFERENCES training_lessons(id) ON DELETE CASCADE,
  body       TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (user_id, lesson_id)
);

ALTER TABLE lesson_notes ENABLE ROW LEVEL SECURITY;

-- Users can only read/write their own notes
CREATE POLICY "own notes select" ON lesson_notes
  FOR SELECT USING (auth.uid()::text = user_id);

CREATE POLICY "own notes insert" ON lesson_notes
  FOR INSERT WITH CHECK (auth.uid()::text = user_id);

CREATE POLICY "own notes update" ON lesson_notes
  FOR UPDATE USING (auth.uid()::text = user_id);

CREATE POLICY "own notes delete" ON lesson_notes
  FOR DELETE USING (auth.uid()::text = user_id);

-- Admin write policies for training_lessons (allow authenticated to update their own rows)
-- Note: service-role key bypasses RLS; frontend admin edits need a policy.
CREATE POLICY IF NOT EXISTS "admin update lessons" ON training_lessons
  FOR UPDATE USING (auth.role() = 'authenticated');
