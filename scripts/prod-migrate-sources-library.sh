#!/usr/bin/env bash
# =============================================================================
# Production, release/sources-and-library-switch — run BEFORE the deployment, in this order:
#   1. server/migrations/ai_documents_source_link.sql   (optional link + type per document, locked down)
#   2. server/migrations/ai_documents_notion_links.sql  (27 public Notion links, only into empty fields)
#   3. server/migrations/content_library_switch.sql     (library switch, starts LOCKED; RLS on library tables)
# Nave runs it; the password is typed here only. Preflight is read-only and stops on any surprise; each migration
# runs once, atomically, with lock_timeout 5s and statement_timeout 60s. Rollback SQL is in each file's header.
# Dry run on a local copy: LOCAL_URL='host=… port=… user=postgres dbname=postgres' bash scripts/prod-migrate-sources-library.sh
# =============================================================================
set -euo pipefail
umask 077
PROD_REF=cyzbblfrciwaacylwxpn
ADMIN=user_3E7B1KvlqJykgxIdzMB6zL4oUUX
REPO="$(cd "$(dirname "$0")/.." && pwd)"
PSQL="$(brew --prefix postgresql@17)/bin/psql"
if [ -n "${LOCAL_URL:-}" ]; then DB_URL="$LOCAL_URL"; PROD_REF=; echo "🧪 DRY RUN on a local copy"; else
read -r -p "Session pooler URI (no password): " DB_URL
read -r -s -p "Database password: " PGPASSWORD; echo; export PGPASSWORD; fi
[[ "$DB_URL" == *"$PROD_REF"* ]] || { echo "🛑 not the production project ($PROD_REF)"; exit 1; }
q() { "$PSQL" "$DB_URL" -X -A -t -q -v ON_ERROR_STOP=1 -c "SET default_transaction_read_only = on" -c "$1"; }
check() { local r; r=$(q "$2") || { echo "🛑 $1: query failed"; exit 1; }; [ "$r" = t ] && echo "   ✅ $1" || { echo "🛑 $1 (got '$r') — STOPPED"; exit 1; }; }
LIB="'training_modules','training_lessons','content_library','lesson_resources'"
SNAP="SELECT (SELECT count(*) FROM public.module_access) || ' ' || (SELECT count(*) FROM public.lesson_completions) || ' ' || (SELECT md5(string_agg(to_jsonb(m)::text, '|' ORDER BY id)) FROM public.module_access m) || ' ' || (SELECT md5(string_agg(t::text, '|' ORDER BY id)) FROM (SELECT id, title, content FROM public.ai_documents) t)"

echo "== Preflight (read-only)"
check "ai_documents.source_url is missing (not run before)" "SELECT count(*) = 0 FROM information_schema.columns WHERE table_schema='public' AND table_name='ai_documents' AND column_name='source_url'"
check "the library switch is not set yet" "SELECT NOT EXISTS (SELECT 1 FROM public.app_settings WHERE key='content_library_open')"
check "is_admin() is Nave's account only" "SELECT pg_get_functiondef('public.is_admin()'::regprocedure) LIKE '%$ADMIN%'"
check "NaveAI is closed to students (nave_ai_enabled = false)" "SELECT coalesce((SELECT value FROM public.app_settings WHERE key='nave_ai_enabled'), 'missing') = 'false'"
check "library tables have today's single read policy (\"signed-in read\")" "SELECT count(*) = 4 FROM pg_policies WHERE tablename IN ($LIB) AND cmd IN ('SELECT','ALL') AND policyname = 'signed-in read'"
check "no transaction open >30 s holds a lock on the tables" "SELECT NOT EXISTS (SELECT 1 FROM pg_locks l JOIN pg_stat_activity a USING (pid) WHERE l.relation IN ('public.ai_documents'::regclass, 'public.training_lessons'::regclass, 'public.training_modules'::regclass, 'public.content_library'::regclass, 'public.lesson_resources'::regclass, 'public.app_settings'::regclass) AND a.xact_start < now() - interval '30 seconds' AND a.pid <> pg_backend_pid())"
BEFORE=$(q "$SNAP")

for f in ai_documents_source_link ai_documents_notion_links content_library_switch; do
  echo "== Migration: $f.sql (one attempt)"
  out=$("$PSQL" "$DB_URL" -X -q -v ON_ERROR_STOP=1 -c "SET lock_timeout = '5s'" -c "SET statement_timeout = '60s'" \
    -f "$REPO/server/migrations/$f.sql" 2>&1) || { echo "$out" | grep -E "ERROR" | head -3; echo "🛑 $f failed and was rolled back. Earlier steps stay applied (rollback SQL in their headers). STOPPED"; exit 1; }
  echo "$out" | grep -E "NOTICE:  notion links" | sed 's/^.*NOTICE:  /   /' || true
  echo "   ✅ applied (its own checks passed before COMMIT)"
done

echo "== After (read-only)"
[ "$BEFORE" = "$(q "$SNAP")" ] && echo "   ✅ personal permissions, progress and document content unchanged" || { echo "🛑 data differs"; exit 1; }
check "library is LOCKED to students" "SELECT value = 'false' FROM public.app_settings WHERE key='content_library_open'"
check "NaveAI still closed to students" "SELECT value = 'false' FROM public.app_settings WHERE key='nave_ai_enabled'"
check "27 Notion links set" "SELECT count(*) = 27 FROM public.ai_documents WHERE source_url LIKE 'https://%notion.%'"
check "ai_documents: anon and signed-in users have no access" "SELECT NOT has_table_privilege('anon','public.ai_documents','SELECT') AND NOT has_table_privilege('authenticated','public.ai_documents','SELECT')"
check "library read policies: one per table, none for anon" "SELECT count(*) = 4 AND bool_and(NOT ('anon' = ANY(roles)) AND NOT ('public' = ANY(roles))) FROM pg_policies WHERE tablename IN ($LIB) AND cmd IN ('SELECT','ALL') AND policyname = 'library read'"
check "anon cannot call the switch functions" "SELECT NOT has_function_privilege('anon','public.content_library_open()','EXECUTE') AND NOT has_function_privilege('anon','public.can_open_module(text)','EXECUTE')"
echo "✅ done — deploy next, then check the three domains"
