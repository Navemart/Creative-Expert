#!/usr/bin/env bash
# =============================================================================
# Production backup + restore check, BEFORE the NaveAI migrations. Nave runs it in his own terminal
# (the database password is typed here and never leaves this machine). Read-only on production:
# every production session runs with default_transaction_read_only=on.
#
# What it does:
#   1. pg_dump of the public schema (all app tables: structure, data, functions, policies) → custom format
#   2. CSV of the knowledge that re-extraction will overwrite (training_lessons.takeaways_md)
#   3. restores the dump into a throwaway local Postgres and compares row counts table by table
# Output folder: ~/NaveAI-prod-backup-<date>/ (outside the repo — never commit it).
# Not included: Supabase Storage files (the migrations do not touch them).
#
# One-time setup:  brew install postgresql@17
# Run:             bash scripts/prod-backup-verify.sh
#   It asks for the Session pooler connection string (Supabase → production project → Connect →
#   Session pooler, WITHOUT the password) and then for the password (hidden).
# =============================================================================
set -euo pipefail
PROD_REF=cyzbblfrciwaacylwxpn
PGBIN="$(brew --prefix postgresql@17 2>/dev/null)/bin"
[ -x "$PGBIN/pg_dump" ] || { echo "🛑 pg_dump 17 missing — run: brew install postgresql@17"; exit 1; }

read -r -p "Session pooler URI (no password): " DB_URL
[[ "$DB_URL" == *"$PROD_REF"* ]] || { echo "🛑 not the production project ($PROD_REF) — stopped"; exit 1; }
read -r -s -p "Database password: " PGPASSWORD; echo
export PGPASSWORD
export PGOPTIONS='-c default_transaction_read_only=on'

OUT="$HOME/NaveAI-prod-backup-$(date +%Y%m%d-%H%M)"
mkdir -p "$OUT"; chmod 700 "$OUT"
echo "📁 $OUT"

COUNT_SQL="SELECT table_name, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::bigint
           FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1"

echo "1/4 production row counts…"
"$PGBIN/psql" "$DB_URL" -X -A -t -F ',' -v ON_ERROR_STOP=1 -c "$COUNT_SQL" > "$OUT/counts_prod.csv"
"$PGBIN/psql" "$DB_URL" -X -A -t -c "select version()" > "$OUT/server_version.txt"

echo "2/4 dump (public schema)…"
"$PGBIN/pg_dump" "$DB_URL" -Fc --no-owner --no-privileges -n public -f "$OUT/prod_public.dump"

echo "    knowledge that re-extraction overwrites (takeaways_md)…"
"$PGBIN/psql" "$DB_URL" -X -v ON_ERROR_STOP=1 -c "\copy (SELECT id, title, takeaways_md, takeaways_source FROM public.training_lessons WHERE takeaways_md IS NOT NULL) TO '$OUT/training_lessons_takeaways.csv' CSV HEADER"
unset PGPASSWORD PGOPTIONS

echo "3/4 restore into a throwaway local Postgres…"
DATA="$OUT/verify-pgdata"; PORT=54329
"$PGBIN/initdb" -D "$DATA" -U postgres -A trust >/dev/null
"$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT -k $OUT" -l "$OUT/verify-pg.log" start >/dev/null
trap '"$PGBIN/pg_ctl" -D "$DATA" stop -m fast >/dev/null 2>&1 || true' EXIT
L="host=$OUT port=$PORT user=postgres"
"$PGBIN/createdb" -h "$OUT" -p $PORT -U postgres verify
# Minimal Supabase stand-ins so policies and defaults restore (roles, auth.jwt(), extensions schema)
"$PGBIN/psql" "$L dbname=verify" -X -q -v ON_ERROR_STOP=1 <<'SQL'
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '{}'::jsonb $$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
CREATE SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto SCHEMA extensions;
SQL
set +e
"$PGBIN/pg_restore" -h "$OUT" -p $PORT -U postgres -d verify --no-owner --no-privileges "$OUT/prod_public.dump" 2> "$OUT/restore_errors.log"
set -e
ERRS=$(grep -c "ERROR" "$OUT/restore_errors.log" || true)

echo "4/4 compare row counts…"
"$PGBIN/psql" "$L dbname=verify" -X -A -t -F ',' -v ON_ERROR_STOP=1 -c "$COUNT_SQL" > "$OUT/counts_restored.csv"
CRITICAL="training_lessons ai_documents ai_threads ai_messages student_profiles training_modules gpt_tools"
FAIL=0
while IFS=, read -r t n; do
  r=$(grep "^$t," "$OUT/counts_restored.csv" | cut -d, -f2)
  if [ "$r" != "$n" ]; then
    if [[ " $CRITICAL " == *" $t "* ]]; then echo "  ❌ $t: production $n, restored ${r:-missing}"; FAIL=1
    else echo "  ⚠️  $t: production $n, restored ${r:-missing} (live table — may have changed during the dump)"; fi
  fi
done < "$OUT/counts_prod.csv"
TABLES=$(wc -l < "$OUT/counts_prod.csv" | tr -d ' ')
DUMP_SIZE=$(du -h "$OUT/prod_public.dump" | cut -f1)
echo
echo "Tables: $TABLES · dump: $DUMP_SIZE · restore errors: $ERRS (details: restore_errors.log)"
if [ $FAIL = 0 ]; then echo "✅ backup restored and the critical tables match production"; else echo "🛑 critical tables do not match — do NOT run the migrations"; fi
echo "Keep $OUT (prod_public.dump + training_lessons_takeaways.csv) until the beta is stable. Do not commit it."
exit $FAIL
