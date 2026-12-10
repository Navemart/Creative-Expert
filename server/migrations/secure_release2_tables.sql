-- =============================================================================
-- secure_release2_tables.sql: release 2, least-privilege access for every remaining public table.
-- =============================================================================
-- ⚠️  PRODUCTION only after Nave's separate explicit approval, and only AFTER release 1 is deployed
--     and verified (it moves analytics/transcriptions off the anon key, makes QuarterlyScorecard use
--     the signed-in client, and makes the Agents page read gpt_tools without system_prompt).
--     Tested first in DEV by running this same file there.
--
-- Principles:
--   * anon (the public key) gets NO table privileges on any table in this file.
--   * Every existing policy on these tables is dropped and replaced: no "true"/"Allow all" policy stays.
--   * authenticated (any signed-in user) gets only the privileges the browser actually uses, and RLS
--     limits the rows: own rows (user_id = the token's sub), or read-only content, with writes only
--     for the admin (public.is_admin()). TRUNCATE / REFERENCES / TRIGGER are never granted.
--   * Server-only tables: RLS on, no policy, no grants → reachable only with the service key.
--   * Nothing is deleted: no rows, no tables, no columns. monthly_submissions, student_profiles,
--     db_backups and the Meta tables were done earlier and are only trimmed (section 5).
--
-- ROLLBACK (safe): never reopen to anon and never re-add a "true" policy. If one browser flow breaks,
-- grant exactly the missing privilege on that table to authenticated with an own-row or is_admin()
-- policy, e.g.:
--     GRANT UPDATE ON public.<table> TO authenticated;
--     CREATE POLICY "own rows update" ON public.<table> FOR UPDATE TO authenticated
--       USING (user_id = (auth.jwt() ->> 'sub')) WITH CHECK (user_id = (auth.jwt() ->> 'sub'));
-- =============================================================================

BEGIN;

-- ── 0. Pre-check: abort if the database is not in the expected state ───────────────────────────
DO $$
DECLARE missing text;
BEGIN
  IF to_regprocedure('public.is_admin()') IS NULL THEN
    RAISE EXCEPTION 'public.is_admin() is missing — aborting';
  END IF;
  SELECT string_agg(t, ',') INTO missing FROM unnest(ARRAY[
    'training_lessons','training_modules','lesson_resources','content_library','gpt_tools','ai_documents',
    'ai_threads','ai_messages','agent_skills','news_items','dashboard_labels','roadmap_phases','roadmap_weeks',
    'roadmap_tasks','posi_questionnaires','posi_questions','diagnosis_content','expertise_engine_config',
    'clients','projects','leads','tasks','routine_tasks','routine_completions','lesson_completions',
    'roadmap_completions','quarterly_scorecards','deals','sunday_wins','members','transcriptions',
    'monthly_reports','user_events','student_checkins','traffic_light_status','traffic_light_cadence',
    'recording_favorites','zoom_meta','zoom_upcoming_cache','instagram_profiles','instagram_history',
    'pipeline_leads','rank_upgrade_requests','module_access','posi_submissions','diagnosis_results',
    'expertise_audit_submissions']) AS t
   WHERE to_regclass('public.' || t) IS NULL;
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'tables missing: % — aborting', missing;
  END IF;
  -- The server (service key) must keep full access: every table here must be readable by service_role.
  SELECT string_agg(t, ',') INTO missing FROM unnest(ARRAY[
    'training_lessons','training_modules','lesson_resources','content_library','gpt_tools','ai_documents',
    'ai_threads','ai_messages','agent_skills','news_items','dashboard_labels','roadmap_phases','roadmap_weeks',
    'roadmap_tasks','posi_questionnaires','posi_questions','diagnosis_content','expertise_engine_config',
    'clients','projects','leads','tasks','routine_tasks','routine_completions','lesson_completions',
    'roadmap_completions','quarterly_scorecards','deals','sunday_wins','members','transcriptions',
    'monthly_reports','user_events','student_checkins','traffic_light_status','traffic_light_cadence',
    'recording_favorites','zoom_meta','zoom_upcoming_cache','instagram_profiles','instagram_history',
    'pipeline_leads','rank_upgrade_requests','module_access','posi_submissions','diagnosis_results',
    'expertise_audit_submissions']) AS t
     , unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) AS priv
   -- one privilege per call: a comma list in has_table_privilege is true if ANY of them is held
   WHERE NOT has_table_privilege('service_role', ('public.' || t)::regclass, priv);
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'service_role lacks privileges on: % — aborting (the server would break)', missing;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
              AND tablename IN ('student_profiles','monthly_submissions') AND policyname = 'Allow all') THEN
    RAISE EXCEPTION 'earlier migrations not applied (Allow all on student_profiles/monthly_submissions) — aborting';
  END IF;
END $$;

-- ── Reset every table in this file: drop all policies, RLS on, no grants for anon/authenticated ─
DO $$
DECLARE t text; p record;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'training_lessons','training_modules','lesson_resources','content_library','gpt_tools','ai_documents',
    'ai_threads','ai_messages','agent_skills','news_items','dashboard_labels','roadmap_phases','roadmap_weeks',
    'roadmap_tasks','posi_questionnaires','posi_questions','diagnosis_content','expertise_engine_config',
    'clients','projects','leads','tasks','routine_tasks','routine_completions','lesson_completions',
    'roadmap_completions','quarterly_scorecards','deals','sunday_wins','members','transcriptions',
    'monthly_reports','user_events','student_checkins','traffic_light_status','traffic_light_cadence',
    'recording_favorites','zoom_meta','zoom_upcoming_cache','instagram_profiles','instagram_history',
    'pipeline_leads','rank_upgrade_requests','module_access','posi_submissions','diagnosis_results',
    'expertise_audit_submissions']
  LOOP
    FOR p IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t);
    END LOOP;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated, PUBLIC', t);
  END LOOP;
END $$;

-- ── 1. Knowledge library, lessons, NaveAI (priority): read for signed-in users, write admin only ─
-- training_lessons / training_modules / content_library / roadmap_* / dashboard_labels:
--   students read (lesson pages, content library, roadmap, dashboard); the admin edits from the browser.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['training_lessons','training_modules','content_library',
                           'roadmap_phases','roadmap_weeks','roadmap_tasks','dashboard_labels']
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('CREATE POLICY "signed-in read" ON public.%I FOR SELECT TO authenticated USING (true)', t);
    EXECUTE format('CREATE POLICY "admin insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_admin())', t);
    EXECUTE format('CREATE POLICY "admin update" ON public.%I FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin())', t);
    EXECUTE format('CREATE POLICY "admin delete" ON public.%I FOR DELETE TO authenticated USING (public.is_admin())', t);
  END LOOP;
END $$;

-- lesson_resources: students read; writes go through the server (/api/lesson-resources, admin).
GRANT SELECT ON public.lesson_resources TO authenticated;
CREATE POLICY "signed-in read" ON public.lesson_resources FOR SELECT TO authenticated USING (true);

-- gpt_tools: the agent list is readable, the instructions (system_prompt) are NOT, for anyone in the
-- browser (column privileges apply to the whole authenticated role, admin included; the Agents page
-- never reads it). Writes from the browser: admin only.
GRANT SELECT (id, name, tm, description, url, category, category_label, sort_order, created_at)
  ON public.gpt_tools TO authenticated;
GRANT INSERT (name, tm, description, url, category, category_label, sort_order)
  ON public.gpt_tools TO authenticated;
GRANT UPDATE (name, tm, description, url, category, category_label, sort_order)
  ON public.gpt_tools TO authenticated;
GRANT DELETE ON public.gpt_tools TO authenticated;
CREATE POLICY "signed-in read" ON public.gpt_tools FOR SELECT TO authenticated USING (true);
CREATE POLICY "admin insert" ON public.gpt_tools FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "admin update" ON public.gpt_tools FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "admin delete" ON public.gpt_tools FOR DELETE TO authenticated USING (public.is_admin());

-- ai_documents / ai_threads / ai_messages (NaveAI), agent_skills, news_items, posi_questionnaires,
-- posi_questions: server only (all reads and writes go through /api with the service key).
-- Nothing more to grant: the reset above left them closed.

-- ── 2. Students' personal and business data: own rows only ──────────────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['clients','projects','leads','tasks','routine_tasks','routine_completions',
                           'lesson_completions','roadmap_completions','quarterly_scorecards']
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format($p$CREATE POLICY "own rows" ON public.%I FOR ALL TO authenticated
                     USING (user_id = (auth.jwt() ->> 'sub')) WITH CHECK (user_id = (auth.jwt() ->> 'sub'))$p$, t);
  END LOOP;
END $$;

-- deals / sunday_wins: students read their own, the admin reads all (AdminStudents, AdminMembersGrid).
-- They are written only by the server (/api/submit, /api/admin) → no browser write privileges.
GRANT SELECT ON public.deals, public.sunday_wins TO authenticated;
CREATE POLICY "own or admin read" ON public.deals FOR SELECT TO authenticated
  USING (user_id = (auth.jwt() ->> 'sub') OR public.is_admin());
CREATE POLICY "own or admin read" ON public.sunday_wins FOR SELECT TO authenticated
  USING (user_id = (auth.jwt() ->> 'sub') OR public.is_admin());

-- members (old page, contains emails): admin read only.
GRANT SELECT ON public.members TO authenticated;
CREATE POLICY "admin read" ON public.members FOR SELECT TO authenticated USING (public.is_admin());

-- ── 3. Transcripts and private data, 4. internal system tables, 6. unused tables: server only ─────
-- transcriptions, monthly_reports, user_events, student_checkins, traffic_light_status,
-- traffic_light_cadence, recording_favorites, zoom_meta, zoom_upcoming_cache, instagram_profiles,
-- instagram_history, pipeline_leads, rank_upgrade_requests, module_access, posi_submissions,
-- diagnosis_content, diagnosis_results, expertise_engine_config, expertise_audit_submissions:
-- closed by the reset above (RLS on, no policy, no grants). Not deleted.

-- ── 5. Earlier tables: remove privileges the browser never uses (RLS policies unchanged) ─────────
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.monthly_submissions FROM authenticated;

-- ── 7. Verify inside the transaction: any unexpected result aborts the whole migration ──────────
DO $$
DECLARE
  all47 text[] := ARRAY[
    'training_lessons','training_modules','lesson_resources','content_library','gpt_tools','ai_documents',
    'ai_threads','ai_messages','agent_skills','news_items','dashboard_labels','roadmap_phases','roadmap_weeks',
    'roadmap_tasks','posi_questionnaires','posi_questions','diagnosis_content','expertise_engine_config',
    'clients','projects','leads','tasks','routine_tasks','routine_completions','lesson_completions',
    'roadmap_completions','quarterly_scorecards','deals','sunday_wins','members','transcriptions',
    'monthly_reports','user_events','student_checkins','traffic_light_status','traffic_light_cadence',
    'recording_favorites','zoom_meta','zoom_upcoming_cache','instagram_profiles','instagram_history',
    'pipeline_leads','rank_upgrade_requests','module_access','posi_submissions','diagnosis_results',
    'expertise_audit_submissions'];
  writable text[] := ARRAY['training_lessons','training_modules','content_library','roadmap_phases','roadmap_weeks',
    'roadmap_tasks','dashboard_labels','gpt_tools','clients','projects','leads','tasks','routine_tasks',
    'routine_completions','lesson_completions','roadmap_completions','quarterly_scorecards'];
  readable text[] := writable || ARRAY['lesson_resources','deals','sunday_wins','members'];
  bad text;
BEGIN
  -- anon: no table or column privilege at all (PUBLIC grants and role membership included)
  SELECT string_agg(t || ':' || p, ',') INTO bad FROM unnest(all47) t,
         unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
   WHERE has_table_privilege('anon', ('public.' || t)::regclass, p);
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'verify: anon still has %', bad; END IF;
  SELECT string_agg(t, ',') INTO bad FROM unnest(all47) t
   WHERE has_any_column_privilege('anon', ('public.' || t)::regclass, 'SELECT,INSERT,UPDATE,REFERENCES');
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'verify: anon has column privileges on %', bad; END IF;
  -- no grants to PUBLIC
  SELECT string_agg(table_name || ':' || privilege_type, ',') INTO bad FROM information_schema.role_table_grants
   WHERE grantee = 'PUBLIC' AND table_schema = 'public' AND table_name = ANY (all47);
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'verify: PUBLIC grants on %', bad; END IF;
  -- RLS on everywhere
  SELECT string_agg(c.relname, ',') INTO bad FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relname = ANY (all47) AND NOT c.relrowsecurity;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'verify: RLS off on %', bad; END IF;
  -- policies: only for authenticated; "true" only in the read-only "signed-in read" policies; exactly 45
  SELECT string_agg(tablename || '.' || policyname, ',') INTO bad FROM pg_policies
   WHERE schemaname = 'public' AND tablename = ANY (all47)
     AND (roles <> '{authenticated}'
       OR ((qual = 'true' OR with_check = 'true') AND NOT (cmd = 'SELECT' AND policyname = 'signed-in read')));
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'verify: unexpected policies %', bad; END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = ANY (all47)) <> 45 THEN
    RAISE EXCEPTION 'verify: expected 45 policies, found %',
      (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = ANY (all47));
  END IF;
  -- authenticated: never TRUNCATE/REFERENCES/TRIGGER; writes only where expected; reads only where expected
  SELECT string_agg(t || ':' || p, ',') INTO bad FROM unnest(all47 || ARRAY['monthly_submissions']) t,
         unnest(ARRAY['TRUNCATE','REFERENCES','TRIGGER']) p
   WHERE has_table_privilege('authenticated', ('public.' || t)::regclass, p);
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'verify: authenticated has %', bad; END IF;
  SELECT string_agg(t || ':' || p, ',') INTO bad FROM unnest(all47) t, unnest(ARRAY['INSERT','UPDATE','DELETE']) p
   WHERE NOT (t = ANY (writable))
     AND (has_table_privilege('authenticated', ('public.' || t)::regclass, p)
       OR (p <> 'DELETE' AND has_any_column_privilege('authenticated', ('public.' || t)::regclass, p)));
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'verify: unexpected authenticated write %', bad; END IF;
  SELECT string_agg(t, ',') INTO bad FROM unnest(all47) t
   WHERE NOT (t = ANY (readable)) AND has_any_column_privilege('authenticated', ('public.' || t)::regclass, 'SELECT');
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'verify: server-only table readable by authenticated: %', bad; END IF;
  IF has_column_privilege('authenticated', 'public.gpt_tools', 'system_prompt', 'SELECT')
     OR has_column_privilege('authenticated', 'public.gpt_tools', 'system_prompt', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.gpt_tools', 'system_prompt', 'INSERT') THEN
    RAISE EXCEPTION 'verify: gpt_tools.system_prompt reachable by authenticated';
  END IF;
  -- the server keeps full access
  SELECT string_agg(t || ':' || p, ',') INTO bad FROM unnest(all47) t, unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) p
   WHERE NOT has_table_privilege('service_role', ('public.' || t)::regclass, p);
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'verify: service_role lost %', bad; END IF;
  RAISE NOTICE 'verify: all checks passed';
END $$;

COMMIT;

-- ── After-check (one result table): effective privileges, not only direct GRANTs ──────────────────
-- has_table_privilege / has_column_privilege include PUBLIC grants and role membership.
SELECT * FROM (
  SELECT 'anon: tables with ANY privilege' AS chk,
         coalesce(string_agg(c.relname::text, ',' ORDER BY c.relname), '(none)') AS detail
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m')
     AND (has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('anon', c.oid, 'INSERT')
       OR has_table_privilege('anon', c.oid, 'UPDATE') OR has_table_privilege('anon', c.oid, 'DELETE')
       OR has_any_column_privilege('anon', c.oid, 'SELECT'))
  UNION ALL
  SELECT 'tables with RLS off', coalesce(string_agg(c.relname::text, ',' ORDER BY c.relname), '(none)')
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND NOT c.relrowsecurity
  UNION ALL
  SELECT 'policies with USING/CHECK true', coalesce(string_agg(tablename::text || '.' || policyname::text, ',' ORDER BY tablename), '(none)')
    FROM pg_policies WHERE schemaname = 'public'
     AND (qual = 'true' OR with_check = 'true') AND NOT (cmd = 'SELECT' AND roles = '{authenticated}')
  UNION ALL
  SELECT 'authenticated: TRUNCATE anywhere', coalesce(string_agg(c.relname::text, ','), '(none)')
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind = 'r' AND has_table_privilege('authenticated', c.oid, 'TRUNCATE')
  UNION ALL
  SELECT 'authenticated can read gpt_tools.system_prompt',
         has_column_privilege('authenticated', 'public.gpt_tools', 'system_prompt', 'SELECT')::text
  UNION ALL
  SELECT 'authenticated: write on knowledge tables (policy = admin only)',
         string_agg(t || '=' || has_table_privilege('authenticated', ('public.' || t)::regclass, 'UPDATE')::text, ',')
    FROM unnest(ARRAY['training_lessons','training_modules','content_library','lesson_resources','ai_documents','agent_skills']) t
  UNION ALL
  SELECT 'server-only tables readable by authenticated', coalesce(string_agg(t, ','), '(none)')
    FROM unnest(ARRAY['transcriptions','monthly_reports','user_events','student_checkins','traffic_light_status',
                      'traffic_light_cadence','recording_favorites','zoom_meta','zoom_upcoming_cache','instagram_profiles',
                      'instagram_history','pipeline_leads','rank_upgrade_requests','module_access','posi_submissions',
                      'ai_documents','ai_threads','ai_messages','agent_skills','news_items','posi_questionnaires',
                      'posi_questions','diagnosis_content','diagnosis_results','expertise_engine_config',
                      'expertise_audit_submissions']) t
   WHERE has_table_privilege('authenticated', ('public.' || t)::regclass, 'SELECT')
) x ORDER BY 1;
-- Expected: anon (none) except tables outside this file listed by name · RLS off (none) ·
-- true-policies (none) · TRUNCATE (none) · system_prompt false · knowledge UPDATE true only for
-- training_lessons/training_modules/content_library (policy = is_admin) · server-only (none).
