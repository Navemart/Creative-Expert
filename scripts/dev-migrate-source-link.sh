#!/usr/bin/env bash
# Applies server/migrations/ai_documents_source_link.sql to the DEV database only (refuses any other project).
set -euo pipefail
cd "$(dirname "$0")/.."
PSQL="$(brew --prefix postgresql@17)/bin/psql"
read -r -p "DEV session pooler URI (no password): " DB_URL
[[ "$DB_URL" == *ebnoorcymdjmmgornyys* ]] || { echo "🛑 not the DEV project"; exit 1; }
read -r -s -p "DEV database password: " PGPASSWORD; echo; export PGPASSWORD
"$PSQL" "$DB_URL" -X -q -v ON_ERROR_STOP=1 -c "SET lock_timeout='5s'" -f server/migrations/ai_documents_source_link.sql
echo "✅ applied on DEV"
"$PSQL" "$DB_URL" -X -A -t -c "SELECT 'docs: '||count(*)||' · with link: '||count(source_url)||' · kinds: '||string_agg(DISTINCT source_kind, ',') FROM public.ai_documents"
