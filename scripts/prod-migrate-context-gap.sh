#!/usr/bin/env bash
# =============================================================================
# Production: server/migrations/nave_ai_context_gap.sql (four profile columns + lesson_notes, locked down), then
# the read-only Student Context check on real production data. Nave runs it; the password is typed here only.
# Preflight is read-only and stops on any surprise; the migration runs once, with lock_timeout 5s (no queueing
# behind live traffic) and statement_timeout 60s, atomically (BEGIN/COMMIT in the file, checks before COMMIT).
# =============================================================================
set -euo pipefail
umask 077
PROD_REF=cyzbblfrciwaacylwxpn
REPO="$(cd "$(dirname "$0")/.." && pwd)"
export PSQL="$(brew --prefix postgresql@17)/bin/psql"
if [ -n "${LOCAL_URL:-}" ]; then DB_URL="$LOCAL_URL"; PROD_REF=; echo "🧪 DRY RUN on a local copy"; else
read -r -p "Session pooler URI (no password): " DB_URL
read -r -s -p "Database password: " PGPASSWORD; echo; export PGPASSWORD; fi
[[ "$DB_URL" == *"$PROD_REF"* ]] || { echo "🛑 not the production project ($PROD_REF)"; exit 1; }
export DB_URL
q() { "$PSQL" "$DB_URL" -X -A -t -q -v ON_ERROR_STOP=1 -c "SET default_transaction_read_only = on" -c "$1"; }
check() { local r; r=$(q "$2") || { echo "🛑 $1: query failed"; exit 1; }; [ "$r" = t ] && echo "   ✅ $1" || { echo "🛑 $1 (got '$r') — STOPPED"; exit 1; }; }

echo "== Preflight (read-only)"
check "the four profile columns are missing (not run before)" "SELECT count(*) = 0 FROM information_schema.columns WHERE table_schema='public' AND table_name='student_profiles' AND column_name IN ('ctx_success_vision','ctx_target_revenue','ctx_primary_bottleneck','ctx_current_priority')"
check "lesson_notes does not exist" "SELECT to_regclass('public.lesson_notes') IS NULL"
check "student_profiles: anon has no access, server has full access" "SELECT NOT has_table_privilege('anon','public.student_profiles','SELECT') AND has_table_privilege('service_role','public.student_profiles','SELECT')"
check "lock wait limit 5s applies through the pooler" "SET lock_timeout = '5s'; SELECT current_setting('lock_timeout') = '5s'"
check "no transaction open >30 s holds a lock on student_profiles / training_lessons" "SELECT NOT EXISTS (SELECT 1 FROM pg_locks l JOIN pg_stat_activity a USING (pid) WHERE l.relation IN ('public.student_profiles'::regclass, 'public.training_lessons'::regclass) AND a.xact_start < now() - interval '30 seconds' AND a.pid <> pg_backend_pid())"
BEFORE=$(q "SELECT (SELECT count(*) FROM public.student_profiles) || ' ' || (SELECT md5(string_agg(to_jsonb(p)::text, '|' ORDER BY id)) FROM public.student_profiles p)")

echo "== Migration (one attempt)"
"$PSQL" "$DB_URL" -X -q -v ON_ERROR_STOP=1 -c "SET lock_timeout = '5s'" -c "SET statement_timeout = '60s'" \
  -f "$REPO/server/migrations/nave_ai_context_gap.sql" || { echo "🛑 migration failed and was rolled back — nothing changed. STOPPED"; exit 1; }
echo "   ✅ applied (its own privilege checks passed before COMMIT)"
AFTER=$(q "SELECT (SELECT count(*) FROM public.student_profiles) || ' ' || (SELECT md5(string_agg((to_jsonb(p) - 'ctx_success_vision' - 'ctx_target_revenue' - 'ctx_primary_bottleneck' - 'ctx_current_priority')::text, '|' ORDER BY id)) FROM public.student_profiles p)")
[ "$BEFORE" = "$AFTER" ] && echo "   ✅ student profile data unchanged (every existing column, every row)" || { echo "🛑 profile data differs"; exit 1; }
check "lesson_notes: RLS on, anon none, owner policies only" "SELECT (SELECT relrowsecurity FROM pg_class WHERE oid='public.lesson_notes'::regclass) AND NOT has_table_privilege('anon','public.lesson_notes','SELECT') AND (SELECT count(*) = 4 FROM pg_policies WHERE tablename='lesson_notes' AND qual IS DISTINCT FROM 'true')"

echo "== Student Context on real production data (read-only)"
STUDENTS=3 node "$REPO/scripts/verify-student-context.mjs"
