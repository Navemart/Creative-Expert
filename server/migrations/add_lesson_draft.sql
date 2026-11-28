-- הוספת עמודת is_draft לשיעורי הכשרה
ALTER TABLE training_lessons
  ADD COLUMN IF NOT EXISTS is_draft boolean NOT NULL DEFAULT false;

-- אינדקס מהיר לסינון
CREATE INDEX IF NOT EXISTS idx_training_lessons_is_draft
  ON training_lessons (module_key, is_draft);
