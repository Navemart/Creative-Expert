-- Add resource fields to training_lessons
ALTER TABLE training_lessons
  ADD COLUMN IF NOT EXISTS resource_url   TEXT,
  ADD COLUMN IF NOT EXISTS resource_label TEXT;
