-- knowledge_map_v1.sql
-- Phase 3 Knowledge Pipeline — adds Knowledge Map columns and extraction tracking
-- Run once in Supabase SQL editor (dev environment only — no production until approval)
-- ⚠️  לפני הרצה: ודא שזוהי סביבת פיתוח (dev project), לא פרודקשן.

-- ── training_lessons ─────────────────────────────────────────────────────────
ALTER TABLE training_lessons
  ADD COLUMN IF NOT EXISTS knowledge_map_md        TEXT,
  ADD COLUMN IF NOT EXISTS extraction_status       TEXT DEFAULT 'pending'
                             CHECK (extraction_status IN ('pending','processing','done','failed','stale')),
  ADD COLUMN IF NOT EXISTS extraction_attempt_id   UUID,
  ADD COLUMN IF NOT EXISTS extraction_retry_count  INT  DEFAULT 0,
  ADD COLUMN IF NOT EXISTS transcript_hash         TEXT,
  ADD COLUMN IF NOT EXISTS takeaways_source        TEXT
                             CHECK (takeaways_source IN ('auto','manual') OR takeaways_source IS NULL);

-- Index for queue polling: find lessons needing extraction
CREATE INDEX IF NOT EXISTS idx_lessons_extraction_status
  ON training_lessons (extraction_status)
  WHERE extraction_status IN ('pending', 'stale', 'failed');

-- ── ai_documents ──────────────────────────────────────────────────────────────
ALTER TABLE ai_documents
  ADD COLUMN IF NOT EXISTS knowledge_map_md        TEXT,
  ADD COLUMN IF NOT EXISTS extraction_status       TEXT DEFAULT 'pending'
                             CHECK (extraction_status IN ('pending','processing','done','failed','stale')),
  ADD COLUMN IF NOT EXISTS extraction_attempt_id   UUID,
  ADD COLUMN IF NOT EXISTS extraction_retry_count  INT  DEFAULT 0,
  ADD COLUMN IF NOT EXISTS content_hash            TEXT;

-- ── app_settings — knowledge_version counter ──────────────────────────────────
INSERT INTO app_settings (key, value)
VALUES ('knowledge_version', '0')
ON CONFLICT (key) DO NOTHING;
