-- Context Room columns — run once in Supabase SQL Editor
ALTER TABLE student_profiles
  ADD COLUMN IF NOT EXISTS ctx_offer           text,
  ADD COLUMN IF NOT EXISTS ctx_differentiator  text,
  ADD COLUMN IF NOT EXISTS ctx_results         text,
  ADD COLUMN IF NOT EXISTS ctx_who             text,
  ADD COLUMN IF NOT EXISTS ctx_pains           text,
  ADD COLUMN IF NOT EXISTS ctx_objections      text,
  ADD COLUMN IF NOT EXISTS ctx_philosophy      text,
  ADD COLUMN IF NOT EXISTS ctx_tone            text,
  ADD COLUMN IF NOT EXISTS ctx_redlines        text,
  ADD COLUMN IF NOT EXISTS ctx_content_samples text,
  ADD COLUMN IF NOT EXISTS ctx_sales_calls     text,
  ADD COLUMN IF NOT EXISTS ctx_extra           text;
