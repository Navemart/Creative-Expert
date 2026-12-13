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
umask 077   # every file of the backup is readable by this user only
PROD_REF=cyzbblfrciwaacylwxpn
PGBIN="$(brew --prefix postgresql@17 2>/dev/null)/bin"
[ -x "$PGBIN/pg_dump" ] || { echo "🛑 pg_dump 17 missing — run: brew install postgresql@17"; exit 1; }

BIG=db_backups   # large snapshot rows: its data is copied in small chunks, not in the single dump stream
COUNT_SQL="SELECT table_name, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::bigint
           FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1"

if [ -n "${RESUME_DIR:-}" ]; then
  # Re-run only the local restore check on a finished download (no production connection):
  #   RESUME_DIR=~/NaveAI-prod-backup-<date> bash scripts/prod-backup-verify.sh
  OUT="${RESUME_DIR%/}"; [ -s "$OUT/prod_public.dump" ] && [ -s "$OUT/counts_prod.csv" ] || { echo "🛑 $OUT has no finished download"; exit 1; }
  rm -rf "$OUT/verify-pgdata" "$OUT/counts_restored.csv" "$OUT/restore_errors.log"
  echo "📁 $OUT (resume: local restore check only)"
else
read -r -p "Session pooler URI (no password): " DB_URL
[[ "$DB_URL" == *"$PROD_REF"* ]] || { echo "🛑 not the production project ($PROD_REF) — stopped"; exit 1; }
read -r -s -p "Database password: " PGPASSWORD; echo
export PGPASSWORD
export PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=0'
# TCP keepalives: the Session pooler dropped a long COPY (2026-12-13, table db_backups)
case "$DB_URL" in *\?*) DB_URL="$DB_URL&" ;; *) DB_URL="$DB_URL?" ;; esac
DB_URL="${DB_URL}keepalives=1&keepalives_idle=15&keepalives_interval=5&keepalives_count=6"

OUT="$HOME/NaveAI-prod-backup-$(date +%Y%m%d-%H%M)"
mkdir -p "$OUT"; chmod 700 "$OUT"
echo "📁 $OUT"

echo "1/4 production row counts…"
"$PGBIN/psql" "$DB_URL" -X -A -t -F ',' -v ON_ERROR_STOP=1 -c "$COUNT_SQL" > "$OUT/counts_prod.csv"
"$PGBIN/psql" "$DB_URL" -X -A -t -c "select version()" > "$OUT/server_version.txt"

echo "2/4 dump (public schema)…"
"$PGBIN/pg_dump" "$DB_URL" -Fc --no-owner --no-privileges -n public --exclude-table-data="public.$BIG" -f "$OUT/prod_public.dump"

BIG_N=$(grep "^$BIG," "$OUT/counts_prod.csv" | cut -d, -f2); BIG_N=${BIG_N:-0}; CHUNK=5
echo "    $BIG: ${BIG_N} rows, in chunks of ${CHUNK}…"
mkdir -p "$OUT/$BIG"
for ((off=0; off<BIG_N; off+=CHUNK)); do
  f="$OUT/$BIG/$(printf '%06d' $off).csv"; ok=0
  for try in 1 2 3; do
    if "$PGBIN/psql" "$DB_URL" -X -q -v ON_ERROR_STOP=1 -c "\\copy (SELECT * FROM public.$BIG ORDER BY id LIMIT $CHUNK OFFSET $off) TO '$f' CSV" 2>>"$OUT/$BIG/errors.log"; then ok=1; break; fi
    sleep 3
  done
  [ $ok = 1 ] || { echo "🛑 $BIG rows $off+ failed 3 times (see $BIG/errors.log) — backup incomplete"; exit 1; }
done

unset PGPASSWORD PGOPTIONS
fi

echo "3/4 restore into a throwaway local Postgres…"
export LC_ALL=C   # a missing/invalid locale stops the local postmaster on macOS
DATA="$OUT/verify-pgdata"; PORT=54329
"$PGBIN/initdb" -D "$DATA" -U postgres -A trust --no-locale -E UTF8 >/dev/null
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
for f in "$OUT/$BIG"/*.csv; do
  [ -e "$f" ] || continue
  "$PGBIN/psql" "$L dbname=verify" -X -q -v ON_ERROR_STOP=1 -c "\\copy public.$BIG FROM '$f' CSV" 2>> "$OUT/restore_errors.log" || true
done
echo "    knowledge that re-extraction overwrites (takeaways_md), from the restored copy…"
"$PGBIN/psql" "$L dbname=verify" -X -q -v ON_ERROR_STOP=1 -c "\\copy (SELECT id, title, takeaways_md FROM public.training_lessons WHERE takeaways_md IS NOT NULL ORDER BY id) TO '$OUT/training_lessons_takeaways.csv' CSV HEADER"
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
(cd "$OUT" && shasum -a 256 prod_public.dump training_lessons_takeaways.csv "$BIG"/*.csv > SHA256SUMS)
echo "Keep $OUT (prod_public.dump + $BIG/ + training_lessons_takeaways.csv + SHA256SUMS) until the beta is stable. Do not commit it."
exit $FAIL
