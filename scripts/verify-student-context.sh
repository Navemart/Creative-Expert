#!/usr/bin/env bash
# Read-only: checks that every Student Context source reaches NaveAI's context, on real production data.
#   bash scripts/verify-student-context.sh            # production (asks for the pooler URI and password)
#   LOCAL_URL=<conn> bash scripts/verify-student-context.sh   # a local restored copy
set -euo pipefail
export PSQL="$(brew --prefix postgresql@17)/bin/psql"
if [ -n "${LOCAL_URL:-}" ]; then export DB_URL="$LOCAL_URL"; else
  read -r -p "Session pooler URI (no password): " DB_URL
  read -r -s -p "Database password: " PGPASSWORD; echo; export PGPASSWORD
  [[ "$DB_URL" == *cyzbblfrciwaacylwxpn* ]] || { echo "🛑 not the production project"; exit 1; }
  export DB_URL
fi
node "$(dirname "$0")/verify-student-context.mjs"
