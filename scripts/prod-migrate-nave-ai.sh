#!/usr/bin/env bash
# =============================================================================
# NaveAI beta: the six production migrations (rollout plan §3), one by one, each verified before the next.
# Nave runs it in his own terminal (password typed here only). Stops at the first failure or surprise.
#
#   BACKUP_DIR=~/NaveAI-prod-backup-<date> bash scripts/prod-migrate-nave-ai.sh
#
# Preflight (read-only): the backup's checksums verify; the database has exactly the 52 tables of the backup
# (same project, nothing new since); app_settings / nave_ai_usage do not exist yet (not DEV, not run before);
# anon/authenticated have no access to ai_messages (otherwise 3.5 would abort).
# Each migration is taken from the release branch (release/nave-ai-beta), runs with lock_timeout 5s so live
# traffic is never queued behind it, is atomic (own BEGIN/COMMIT, or --single-transaction), then verified.
# LOCAL_URL=<conn> runs the same path against a local copy (dry run), without prompts.
# =============================================================================
set -euo pipefail
umask 077
PROD_REF=cyzbblfrciwaacylwxpn
REL=release/nave-ai-beta
PGBIN="$(brew --prefix postgresql@17 2>/dev/null)/bin"
[ -x "$PGBIN/psql" ] || { echo "🛑 psql 17 missing — brew install postgresql@17"; exit 1; }
BACKUP_DIR="${BACKUP_DIR%/}"
[ -s "$BACKUP_DIR/counts_prod.csv" ] || { echo "🛑 set BACKUP_DIR to the verified backup folder"; exit 1; }
(cd "$BACKUP_DIR" && shasum -a 256 -c -s SHA256SUMS) || { echo "🛑 backup checksums do not verify"; exit 1; }

if [ -n "${LOCAL_URL:-}" ]; then DB_URL="$LOCAL_URL"; echo "🧪 DRY RUN on $LOCAL_URL"
else
  read -r -p "Session pooler URI (no password): " DB_URL
  read -r -s -p "Database password: " PGPASSWORD; echo; export PGPASSWORD
fi
[[ "$DB_URL" == *"$PROD_REF"* ]] || { echo "🛑 not the production project ($PROD_REF)"; exit 1; }
case "$DB_URL" in *\?*) DB_URL="$DB_URL&" ;; *) DB_URL="$DB_URL?" ;; esac
DB_URL="${DB_URL}keepalives=1&keepalives_idle=15&application_name=nave-ai-migrations"

LOG="$BACKUP_DIR/migrations-$(date +%Y%m%d-%H%M%S).log"
exec > >(tee -a "$LOG") 2>&1
# Session settings are sent as SET inside the session: the Supabase pooler ignores PGOPTIONS (2026-12-13:
# lock_timeout 5s did not apply and 3.2 waited 120 s for its lock, then the server's statement_timeout cancelled it).
q() { "$PGBIN/psql" "$DB_URL" -X -A -t -q -v ON_ERROR_STOP=1 -c "SET default_transaction_read_only = on" -c "$1"; }
long_tx() { q "SELECT 'pid ' || pid || ' · ' || coalesce(nullif(application_name,''),'-') || ' · ' || coalesce(state,'-') || ' · tx ' || date_trunc('second', now()-xact_start) || ' · ' || left(regexp_replace(query, '\s+', ' ', 'g'), 90)
  FROM pg_stat_activity WHERE xact_start < now() - interval '10 seconds' AND pid <> pg_backend_pid() ORDER BY xact_start" | sed 's/^/      /'; }
check() { local r; r=$(q "$2") || { echo "🛑 $1: check query failed"; exit 1; }
  [ "$r" = t ] && echo "   ✅ $1" || { echo "🛑 $1: expected t, got '$r' — STOPPED"; exit 1; }; }

echo "== Preflight (read-only)"
DB_TABLES=$(q "SELECT string_agg(table_name, ',' ORDER BY table_name) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name NOT IN ('app_settings','nave_ai_usage')")
BK_TABLES=$(cut -d, -f1 "$BACKUP_DIR/counts_prod.csv" | sort | paste -sd, -)
[ "$DB_TABLES" = "$BK_TABLES" ] && echo "   ✅ same 52-table set as the backup ($(echo "$BK_TABLES" | tr , '\n' | wc -l | tr -d ' '))" \
  || { echo "🛑 table set differs from the backup — STOPPED"; diff <(tr , '\n' <<<"$BK_TABLES") <(tr , '\n' <<<"$DB_TABLES") || true; exit 1; }
# exactly the mechanism run() uses: SET in the session, through the pooler
LT=$("$PGBIN/psql" "$DB_URL" -X -A -t -q -v ON_ERROR_STOP=1 -c "SET lock_timeout = '5s'" -c "SET statement_timeout = '60s'" -c "SELECT current_setting('lock_timeout') || ',' || current_setting('statement_timeout')")
[ "$LT" = "5s,1min" ] && echo "   ✅ through the pooler: lock_timeout 5s, statement_timeout 1min" || { echo "🛑 session settings not applied through the pooler ('$LT') — STOPPED"; exit 1; }
echo "   transactions open > 10 s now:"; long_tx
check "no transaction open > 30 s holds a lock on training_lessons / ai_documents / ai_messages" "SELECT NOT EXISTS (SELECT 1 FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid WHERE l.relation IN ('public.training_lessons'::regclass, 'public.ai_documents'::regclass, 'public.ai_messages'::regclass) AND a.pid <> pg_backend_pid() AND a.xact_start < now() - interval '30 seconds')"
check "anon/authenticated have no access to ai_messages" "SELECT NOT (has_table_privilege('anon','public.ai_messages','SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated','public.ai_messages','SELECT,INSERT,UPDATE,DELETE'))"

col() { echo "(SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='$1' AND column_name IN ($2))"; }
locked() { # new table: RLS on, no policies, no anon/authenticated access to it or to its functions
  echo "(SELECT c.relrowsecurity FROM pg_class c WHERE c.oid='public.$1'::regclass)
   AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='$1')
   AND NOT has_table_privilege('anon','public.$1','SELECT,INSERT,UPDATE,DELETE')
   AND NOT has_table_privilege('authenticated','public.$1','SELECT,INSERT,UPDATE,DELETE')"; }

DONE_SQL=""
run() { # $1 step, $2 file. Skipped when its verification (DONE_SQL, set just before) already passes (resume).
  echo "== $1 $2"
  if [ -n "$DONE_SQL" ] && [ "$(q "$DONE_SQL")" = t ]; then echo "   already applied — skipped"; return; fi
  local f="/tmp/nave-mig-$$-$2" err="/tmp/nave-mig-$$-err"; git show "$REL:server/migrations/$2" > "$f"
  local single=--single-transaction; grep -qiE '^[[:space:]]*BEGIN;' "$f" && single=
  for try in 1; do   # one attempt only: a busy table stops the run (Nave, 2026-12-13) instead of retrying near students
    # lock_timeout 5s: a busy table makes this attempt fail after 5 s instead of queueing live traffic behind it
    if "$PGBIN/psql" "$DB_URL" -X -q -v ON_ERROR_STOP=1 $single -c "SET lock_timeout = '5s'" -c "SET statement_timeout = '60s'" -f "$f" 2>"$err"; then
      rm -f "$f" "$err"; echo "   applied"; return; fi
    cat "$err"
    grep -q "lock timeout" "$err" || break
    echo "   table busy: lock not granted within 5 s. Open transactions:"; long_tx
  done
  rm -f "$f" "$err"; echo "🛑 $1 $2 FAILED — rolled back, nothing after it ran. STOPPED"; exit 1
}

DONE_SQL="SELECT to_regclass('public.app_settings') IS NOT NULL"
run 3.1 app_settings_secure.sql
check "env=prod, NaveAI switch OFF, allowlist EMPTY" "SELECT (SELECT value FROM public.app_settings WHERE key='env')='prod' AND (SELECT value FROM public.app_settings WHERE key='nave_ai_enabled')='false' AND (SELECT value FROM public.app_settings WHERE key='nave_ai_allowlist')=''"
check "app_settings locked (RLS, no policies, no anon/authenticated)" "SELECT $(locked app_settings)"

DONE_SQL="SELECT $(col training_lessons "'knowledge_map_md','extraction_status','extraction_attempt_id','extraction_retry_count','transcript_hash','takeaways_source'") = 6 AND $(col ai_documents "'knowledge_map_md','extraction_status','extraction_attempt_id','extraction_retry_count','content_hash'") = 5"
run 3.2 knowledge_map_v1.sql
check "11 knowledge columns" "SELECT $(col training_lessons "'knowledge_map_md','extraction_status','extraction_attempt_id','extraction_retry_count','transcript_hash','takeaways_source'") = 6 AND $(col ai_documents "'knowledge_map_md','extraction_status','extraction_attempt_id','extraction_retry_count','content_hash'") = 5"

DONE_SQL="SELECT $(col training_lessons "'extraction_started_at'") = 1"
run 3.3 add_extraction_started_at.sql
check "training_lessons.extraction_started_at" "SELECT $(col training_lessons "'extraction_started_at'") = 1"

DONE_SQL="SELECT $(col ai_messages "'tool_calls'") = 1"
run 3.4 add_tool_call_logging.sql
check "ai_messages.tool_calls" "SELECT $(col ai_messages "'tool_calls'") = 1"

DONE_SQL="SELECT $(col ai_messages "'usage_detail'") = 1 AND NOT (has_table_privilege('anon','public.ai_messages','SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated','public.ai_messages','SELECT,INSERT,UPDATE,DELETE'))"
run 3.5 add_usage_detail.sql
check "ai_messages.usage_detail, still server-only" "SELECT $(col ai_messages "'usage_detail'") = 1 AND NOT (has_table_privilege('anon','public.ai_messages','SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated','public.ai_messages','SELECT,INSERT,UPDATE,DELETE'))"

DONE_SQL="SELECT to_regclass('public.nave_ai_usage') IS NOT NULL"
run 3.6 nave_ai_usage_ledger.sql
check "nave_ai_usage locked (RLS, no policies, no anon/authenticated)" "SELECT $(locked nave_ai_usage)"
check "reserve/finalize exist, not callable by anon/authenticated" "SELECT (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('nave_ai_usage_reserve','nave_ai_usage_finalize')) = 2 AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('nave_ai_usage_reserve','nave_ai_usage_finalize') AND (has_function_privilege('anon',oid,'EXECUTE') OR has_function_privilege('authenticated',oid,'EXECUTE')))"

echo "== Final state"
check "switch still OFF and allowlist still EMPTY" "SELECT (SELECT value FROM public.app_settings WHERE key='nave_ai_enabled')='false' AND (SELECT value FROM public.app_settings WHERE key='nave_ai_allowlist')=''"
q "SELECT key || ' = ' || quote_literal(value) FROM public.app_settings ORDER BY key" | sed 's/^/   /'
echo "   monthly budget: $(q "SELECT coalesce((SELECT '\$' || value || ' (row)' FROM public.app_settings WHERE key='nave_ai_budget_monthly_usd'), 'no row → code default \$30 (naveAiLimits.js DEFAULTS)')")"
echo "   row counts now vs backup (existing data untouched):"
while IFS=, read -r t n; do
  r=$(q "SELECT count(*) FROM public.\"$t\""); [ "$r" = "$n" ] || echo "   ⚠️  $t: backup $n, now $r (live table)"
done < "$BACKUP_DIR/counts_prod.csv"
echo "✅ all six migrations applied and verified. Log: $LOG"
