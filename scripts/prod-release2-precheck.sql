-- =============================================================================
-- prod-release2-precheck.sql: READ ONLY. One SELECT, changes nothing.
-- Run in production BEFORE server/migrations/secure_release2_tables.sql.
-- Every row must show ok = true; the "now" rows describe the state the migration will change.
-- =============================================================================
WITH t(name) AS (SELECT unnest(ARRAY[
  'training_lessons','training_modules','lesson_resources','content_library','gpt_tools','ai_documents',
  'ai_threads','ai_messages','agent_skills','news_items','dashboard_labels','roadmap_phases','roadmap_weeks',
  'roadmap_tasks','posi_questionnaires','posi_questions','diagnosis_content','expertise_engine_config',
  'clients','projects','leads','tasks','routine_tasks','routine_completions','lesson_completions',
  'roadmap_completions','quarterly_scorecards','deals','sunday_wins','members','transcriptions',
  'monthly_reports','user_events','student_checkins','traffic_light_status','traffic_light_cadence',
  'recording_favorites','zoom_meta','zoom_upcoming_cache','instagram_profiles','instagram_history',
  'pipeline_leads','rank_upgrade_requests','module_access','posi_submissions','diagnosis_results',
  'expertise_audit_submissions']))
SELECT * FROM (
  SELECT '1 is_admin() exists' AS chk,
         (to_regprocedure('public.is_admin()') IS NOT NULL)::text AS ok, '' AS detail
  UNION ALL
  SELECT '2 all 47 tables exist',
         (count(*) FILTER (WHERE to_regclass('public.' || name) IS NULL) = 0)::text,
         coalesce(string_agg(name, ',') FILTER (WHERE to_regclass('public.' || name) IS NULL), 'none missing')
    FROM t
  UNION ALL
  -- one privilege per call: a comma list in has_table_privilege is true if ANY of them is held
  SELECT '3 service_role has SELECT, INSERT, UPDATE and DELETE (server keeps working)',
         (count(*) FILTER (WHERE to_regclass('public.' || name) IS NOT NULL
            AND NOT has_table_privilege('service_role', ('public.' || name)::regclass, priv)) = 0)::text,
         coalesce(string_agg(name || ':' || priv, ',') FILTER (WHERE to_regclass('public.' || name) IS NOT NULL
            AND NOT has_table_privilege('service_role', ('public.' || name)::regclass, priv)), 'all ok')
    FROM t, unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) AS priv
  UNION ALL
  SELECT '4 earlier migrations applied (no Allow all on student_profiles/monthly_submissions)',
         (NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
            AND tablename IN ('student_profiles','monthly_submissions') AND policyname = 'Allow all'))::text, ''
  UNION ALL
  SELECT '5 gpt_tools has every column the migration grants',
         (count(*) = 10)::text, string_agg(column_name::text, ',' ORDER BY column_name)
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'gpt_tools'
     AND column_name IN ('id','name','tm','description','url','category','category_label','sort_order','created_at','system_prompt')
  UNION ALL
  SELECT '6 user_id column exists on own-row tables',
         (count(*) = 11)::text, string_agg(table_name::text, ',' ORDER BY table_name)
    FROM information_schema.columns
   WHERE table_schema = 'public' AND column_name = 'user_id'
     AND table_name IN ('clients','projects','leads','tasks','routine_tasks','routine_completions','lesson_completions',
                        'roadmap_completions','quarterly_scorecards','deals','sunday_wins')
  UNION ALL
  SELECT 'now: tables anon can reach', '-',
         coalesce(string_agg(c.relname::text, ',' ORDER BY c.relname), '(none)')
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m')
     AND (has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('anon', c.oid, 'INSERT')
       OR has_table_privilege('anon', c.oid, 'UPDATE') OR has_table_privilege('anon', c.oid, 'DELETE')
       OR has_any_column_privilege('anon', c.oid, 'SELECT'))
  UNION ALL
  SELECT 'now: policies with USING/CHECK true', '-',
         coalesce(string_agg(tablename::text || '.' || policyname::text, ',' ORDER BY tablename), '(none)')
    FROM pg_policies WHERE schemaname = 'public' AND (qual = 'true' OR with_check = 'true')
  UNION ALL
  SELECT 'now: tables with RLS off', '-',
         coalesce(string_agg(c.relname::text, ',' ORDER BY c.relname), '(none)')
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND NOT c.relrowsecurity
) x ORDER BY 1;
