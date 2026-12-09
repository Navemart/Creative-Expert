-- =============================================================================
-- secure_student_profiles_columns.sql — column-level limits for students (stage B)
-- =============================================================================
-- ⚠️  PRODUCTION only after Nave's separate explicit approval, and only AFTER the frontend change
--     in src/pages/Settings.jsx (explicit column list instead of select('*')) is deployed —
--     select('*') fails once column privileges are in place.
--     Tested first in DEV by running this same file there (no DEV-specific statements needed).
--
-- Precondition: stage A done (no anon access; own-row policies only).
-- Goal: a signed-in student (role authenticated) can read and edit only the profile fields the app
-- needs, can read admin_rank (shown on the Dashboard) but not change it, cannot read admin_notes or
-- any admin/payment field, cannot change admin/status/payment fields, and cannot delete the row.
-- The server (service_role: admin panel, NaveAI, traffic lights) is unaffected.
-- RLS still restricts every statement to the student's own row.
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'student_profiles'
              AND policyname = 'Allow all') THEN
    RAISE EXCEPTION 'stage A not applied ("Allow all" still exists) — aborting';
  END IF;
END $$;

REVOKE ALL ON TABLE public.student_profiles FROM authenticated;

-- Read: own profile fields + admin_rank (read-only display)
GRANT SELECT (
  user_id, updated_at, admin_rank,
  first_name, last_name, email, business_name, website, instagram, bio,
  ctx_professional_roles, ctx_experience_years, ctx_business_description, ctx_specialization,
  ctx_unique_strengths, ctx_professional_approach, ctx_ideal_customer, ctx_customer_problems,
  ctx_desired_outcomes, ctx_buying_triggers, ctx_customer_beliefs, ctx_customer_objections,
  ctx_customer_language, ctx_bad_fit_customers, ctx_offers, ctx_marketing_channels, ctx_lead_sources,
  ctx_sales_process_desc, ctx_marketing_approach, ctx_sales_philosophy, ctx_common_sales_objections,
  ctx_brand_personality, ctx_brand_values, ctx_professional_beliefs, ctx_contrarian_opinions,
  ctx_personal_stories, ctx_writing_examples, ctx_voice_boundaries
) ON public.student_profiles TO authenticated;

-- Create own row (Dashboard / Settings upsert)
GRANT INSERT (
  user_id, updated_at,
  first_name, last_name, email, business_name, website, instagram, bio,
  ctx_professional_roles, ctx_experience_years, ctx_business_description, ctx_specialization,
  ctx_unique_strengths, ctx_professional_approach, ctx_ideal_customer, ctx_customer_problems,
  ctx_desired_outcomes, ctx_buying_triggers, ctx_customer_beliefs, ctx_customer_objections,
  ctx_customer_language, ctx_bad_fit_customers, ctx_offers, ctx_marketing_channels, ctx_lead_sources,
  ctx_sales_process_desc, ctx_marketing_approach, ctx_sales_philosophy, ctx_common_sales_objections,
  ctx_brand_personality, ctx_brand_values, ctx_professional_beliefs, ctx_contrarian_opinions,
  ctx_personal_stories, ctx_writing_examples, ctx_voice_boundaries
) ON public.student_profiles TO authenticated;

-- Edit own row. user_id is included only because PostgREST's upsert writes "SET user_id = EXCLUDED.user_id";
-- RLS WITH CHECK (user_id = jwt sub) still prevents moving a row to another student.
GRANT UPDATE (
  user_id, updated_at,
  first_name, last_name, email, business_name, website, instagram, bio,
  ctx_professional_roles, ctx_experience_years, ctx_business_description, ctx_specialization,
  ctx_unique_strengths, ctx_professional_approach, ctx_ideal_customer, ctx_customer_problems,
  ctx_desired_outcomes, ctx_buying_triggers, ctx_customer_beliefs, ctx_customer_objections,
  ctx_customer_language, ctx_bad_fit_customers, ctx_offers, ctx_marketing_channels, ctx_lead_sources,
  ctx_sales_process_desc, ctx_marketing_approach, ctx_sales_philosophy, ctx_common_sales_objections,
  ctx_brand_personality, ctx_brand_values, ctx_professional_beliefs, ctx_contrarian_opinions,
  ctx_personal_stories, ctx_writing_examples, ctx_voice_boundaries
) ON public.student_profiles TO authenticated;

-- No DELETE / TRUNCATE / REFERENCES / TRIGGER for authenticated.
COMMIT;

-- Verify (one result table)
SELECT * FROM (
  SELECT 'table grant' AS chk, grantee::text || ': ' || string_agg(privilege_type::text, ',' ORDER BY privilege_type) AS detail
    FROM information_schema.role_table_grants
   WHERE table_schema = 'public' AND table_name = 'student_profiles' GROUP BY grantee
  UNION ALL
  SELECT 'authenticated ' || privilege_type::text, count(*)::text || ' columns'
    FROM information_schema.column_privileges
   WHERE table_schema = 'public' AND table_name = 'student_profiles' AND grantee = 'authenticated'
   GROUP BY privilege_type
  UNION ALL
  SELECT 'authenticated can read admin_notes', has_column_privilege('authenticated', 'public.student_profiles', 'admin_notes', 'SELECT')::text
  UNION ALL
  SELECT 'authenticated can update admin_rank', has_column_privilege('authenticated', 'public.student_profiles', 'admin_rank', 'UPDATE')::text
  UNION ALL
  SELECT 'authenticated can delete', has_table_privilege('authenticated', 'public.student_profiles', 'DELETE')::text
) x ORDER BY 1, 2;

-- =============================================================================
-- ROLLBACK — restores stage A for students without giving them admin fields back in bulk:
--   only if the Settings/Dashboard flows break, re-grant the missing column explicitly, e.g.
--     GRANT UPDATE (<column>) ON public.student_profiles TO authenticated;
--   Never "GRANT ALL", never anon, never admin_notes / total_paid / member_status / is_active /
--   health_status / enrolled_at / checkin_cadence_days / admin_rank (update).
--   Frontend: the explicit-column Settings.jsx works under both stage A and stage B, so no
--   frontend rollback is needed.
-- =============================================================================
