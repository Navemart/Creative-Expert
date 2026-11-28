-- Context Room v3 — run in Supabase SQL Editor
-- Adds renamed/new columns, creates student_files table

ALTER TABLE student_profiles
  -- Tab 1 updates
  ADD COLUMN IF NOT EXISTS ctx_professional_approach text,

  -- Tab 2 additions
  ADD COLUMN IF NOT EXISTS ctx_customer_beliefs      text,

  -- Tab 4 replacements (keep old cols for migration safety)
  ADD COLUMN IF NOT EXISTS ctx_marketing_approach    text,
  ADD COLUMN IF NOT EXISTS ctx_sales_philosophy      text,
  ADD COLUMN IF NOT EXISTS ctx_common_sales_objections text,

  -- Tab 5 renames (new cols — old data migrated below)
  ADD COLUMN IF NOT EXISTS ctx_brand_personality     text,
  ADD COLUMN IF NOT EXISTS ctx_brand_values          text,
  ADD COLUMN IF NOT EXISTS ctx_professional_beliefs  text,
  ADD COLUMN IF NOT EXISTS ctx_contrarian_opinions   text;

-- Migrate Tab 5 data from old column names to new ones
UPDATE student_profiles SET
  ctx_brand_personality = COALESCE(NULLIF(ctx_brand_personality,''), ctx_industry_opinions),
  ctx_brand_values      = COALESCE(NULLIF(ctx_brand_values,''), ctx_brand_beliefs),
  ctx_professional_beliefs = COALESCE(NULLIF(ctx_professional_beliefs,''), ctx_brand_beliefs)
WHERE true;

-- Migrate Tab 4 sales objections
UPDATE student_profiles SET
  ctx_common_sales_objections = COALESCE(
    NULLIF(ctx_common_sales_objections,''),
    ctx_sales_objections_v2,
    ctx_customer_objections
  )
WHERE true;

-- ── student_files table ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS student_files (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          text NOT NULL,
  file_name        text NOT NULL,
  file_type        text,
  category         text DEFAULT 'general',
  description      text,
  storage_path     text,
  text_content     text,
  processing_status text DEFAULT 'pending',  -- pending | ready | failed
  is_active        boolean DEFAULT true,
  uploaded_at      timestamptz DEFAULT now(),
  updated_at       timestamptz DEFAULT now()
);

-- RLS: each user sees only their own files
ALTER TABLE student_files ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "student_files_own" ON student_files;
CREATE POLICY "student_files_own" ON student_files
  FOR ALL USING (user_id = auth.jwt() ->> 'sub');

CREATE INDEX IF NOT EXISTS student_files_user_idx ON student_files(user_id);
