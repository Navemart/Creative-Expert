-- Context Room v2 — run once in Supabase SQL Editor
-- Adds new structured fields while preserving all existing columns

ALTER TABLE student_profiles
  -- Tab 1: עליי והעסק שלי
  ADD COLUMN IF NOT EXISTS ctx_professional_role    jsonb    DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS ctx_experience_years     int,
  ADD COLUMN IF NOT EXISTS ctx_business_description text,
  ADD COLUMN IF NOT EXISTS ctx_specialization       text,
  ADD COLUMN IF NOT EXISTS ctx_unique_strengths     text,
  ADD COLUMN IF NOT EXISTS ctx_business_model       text,

  -- Tab 2: הלקוחות שלי
  ADD COLUMN IF NOT EXISTS ctx_ideal_customer       text,
  ADD COLUMN IF NOT EXISTS ctx_customer_problems    text,
  ADD COLUMN IF NOT EXISTS ctx_desired_outcomes     text,
  ADD COLUMN IF NOT EXISTS ctx_buying_triggers      text,
  ADD COLUMN IF NOT EXISTS ctx_customer_objections  text,
  ADD COLUMN IF NOT EXISTS ctx_customer_language    text,
  ADD COLUMN IF NOT EXISTS ctx_bad_fit_customers    text,

  -- Tab 3: ההצעה והשירותים שלי (dynamic array of offer objects)
  ADD COLUMN IF NOT EXISTS ctx_offers               jsonb    DEFAULT '[]',

  -- Tab 4: שיווק ומכירות
  ADD COLUMN IF NOT EXISTS ctx_marketing_channels   jsonb    DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS ctx_lead_sources         text,
  ADD COLUMN IF NOT EXISTS ctx_sales_process_desc   text,
  ADD COLUMN IF NOT EXISTS ctx_marketing_frequency  text,
  ADD COLUMN IF NOT EXISTS ctx_marketing_wins       text,
  ADD COLUMN IF NOT EXISTS ctx_sales_challenges     text,
  ADD COLUMN IF NOT EXISTS ctx_sales_objections_v2  text,

  -- Tab 5: הקול והמותג האישי שלי
  ADD COLUMN IF NOT EXISTS ctx_brand_voice          jsonb    DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS ctx_brand_beliefs        text,
  ADD COLUMN IF NOT EXISTS ctx_industry_opinions    text,
  ADD COLUMN IF NOT EXISTS ctx_personal_stories     jsonb    DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS ctx_writing_examples     jsonb    DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS ctx_voice_boundaries     text,

  -- Tab 6: מטרות ואתגרים
  ADD COLUMN IF NOT EXISTS ctx_current_revenue      int,
  ADD COLUMN IF NOT EXISTS ctx_revenue_hidden       boolean  DEFAULT false,
  ADD COLUMN IF NOT EXISTS ctx_target_revenue       int,
  ADD COLUMN IF NOT EXISTS ctx_primary_bottleneck   text,
  ADD COLUMN IF NOT EXISTS ctx_success_vision       text,
  ADD COLUMN IF NOT EXISTS ctx_previous_attempts    text,
  ADD COLUMN IF NOT EXISTS ctx_current_priority     text;

-- Migrate data from old columns to new ones where new column is still empty
UPDATE student_profiles SET
  ctx_business_description = COALESCE(NULLIF(ctx_business_description,''), ctx_offer),
  ctx_unique_strengths     = COALESCE(NULLIF(ctx_unique_strengths,''), ctx_differentiator),
  ctx_ideal_customer       = COALESCE(NULLIF(ctx_ideal_customer,''), ctx_who),
  ctx_customer_problems    = COALESCE(NULLIF(ctx_customer_problems,''), ctx_pains),
  ctx_customer_objections  = COALESCE(NULLIF(ctx_customer_objections,''), ctx_objections),
  ctx_brand_beliefs        = COALESCE(NULLIF(ctx_brand_beliefs,''), ctx_philosophy),
  ctx_voice_boundaries     = COALESCE(NULLIF(ctx_voice_boundaries,''), ctx_redlines),
  ctx_sales_process_desc   = COALESCE(NULLIF(ctx_sales_process_desc,''), ctx_sales_calls),
  ctx_writing_examples     = CASE
    WHEN ctx_writing_examples = '[]'::jsonb AND ctx_content_samples IS NOT NULL AND ctx_content_samples != ''
    THEN jsonb_build_array(jsonb_build_object('id', gen_random_uuid()::text, 'text', ctx_content_samples))
    ELSE ctx_writing_examples
  END
WHERE true;
