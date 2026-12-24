#!/usr/bin/env bash
# Applies server/migrations/quarterly_scorecards_open_date.sql to the DEV database only (refuses any other project).
set -euo pipefail
cd "$(dirname "$0")/.."
PSQL="$(brew --prefix postgresql@17)/bin/psql"
read -r -p "DEV session pooler URI (no password): " DB_URL
[[ "$DB_URL" == *ebnoorcymdjmmgornyys* ]] || { echo "🛑 not the DEV project"; exit 1; }
read -r -s -p "DEV database password: " PGPASSWORD; echo; export PGPASSWORD
"$PSQL" "$DB_URL" -X -q -v ON_ERROR_STOP=1 -c "SET lock_timeout='5s'" -f server/migrations/quarterly_scorecards_open_date.sql
echo "✅ applied on DEV"
"$PSQL" "$DB_URL" -X -A -t -c "SELECT 'trigger: '||tgname||' · enabled: '||tgenabled FROM pg_trigger WHERE tgname = 'quarterly_scorecards_open_date'"
