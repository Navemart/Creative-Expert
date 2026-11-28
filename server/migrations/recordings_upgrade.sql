-- Migration: recordings upgrade
-- 1. Add category column to zoom_meta (safe, backward compatible)
-- 2. Create recording_favorites table (server-side favorites)

-- Step 1: category column
ALTER TABLE zoom_meta
  ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'general';

-- Step 2: recording_favorites table
CREATE TABLE IF NOT EXISTS recording_favorites (
  user_id    TEXT        NOT NULL,
  uuid       TEXT        NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (user_id, uuid)
);

CREATE INDEX IF NOT EXISTS idx_recording_favorites_user ON recording_favorites (user_id);
