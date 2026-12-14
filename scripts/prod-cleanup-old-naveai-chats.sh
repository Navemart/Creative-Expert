#!/usr/bin/env bash
# =============================================================================
# One-time production cleanup (Nave, 2026-12-14): remove every NaveAI conversation from before the new version
# went live (PR #23, Vercel production deployment created 2026-12-13T20:13:10Z), so each user starts clean.
#
#   bash scripts/prod-cleanup-old-naveai-chats.sh             # step 1, read-only: backup + counts
#   CONFIRM="<T> <M> <U>" bash scripts/prod-cleanup-old-naveai-chats.sh   # step 2, after Nave approves the counts
#
# Scope: ai_threads created before the cutoff and their ai_messages (ai_threads/ai_messages are used only by
# NaveAI), and nave_ai_usage rows of agent 'nave-ai' from before the cutoff. Nothing else is touched: other
# agents' usage, student profiles, the knowledge library and the new cost ledger code stay as they are.
# Step 2 deletes in one transaction, only if the counts still equal CONFIRM, and only if no old thread has
# messages from after the cutoff; otherwise it rolls back.
# =============================================================================
set -euo pipefail
umask 077
PROD_REF=cyzbblfrciwaacylwxpn
CUTOFF='2026-12-13T20:13:10Z'
PGBIN="$(brew --prefix postgresql@17 2>/dev/null)/bin"
[ -x "$PGBIN/psql" ] || { echo "🛑 psql 17 missing"; exit 1; }

if [ -n "${LOCAL_URL:-}" ]; then DB_URL="$LOCAL_URL"; PROD_REF=; echo "🧪 DRY RUN on a local copy"; else
read -r -p "Session pooler URI (no password): " DB_URL
read -r -s -p "Database password: " PGPASSWORD; echo; export PGPASSWORD; fi
[[ "$DB_URL" == *"$PROD_REF"* ]] || { echo "🛑 not the production project ($PROD_REF)"; exit 1; }
case "$DB_URL" in *\?*) DB_URL="$DB_URL&" ;; *) DB_URL="$DB_URL?" ;; esac
DB_URL="${DB_URL}keepalives=1&application_name=nave-ai-cleanup"
P() { "$PGBIN/psql" "$DB_URL" -X -A -t -q -v ON_ERROR_STOP=1 "$@"; }
q() { P -c "SET default_transaction_read_only = on" -c "$1"; }

OLD_T="SELECT id FROM public.ai_threads WHERE coalesce(created_at, '-infinity') < '$CUTOFF'"
OLD_U="public.nave_ai_usage WHERE agent = 'nave-ai' AND created_at < '$CUTOFF'"

echo "== Cutoff: $CUTOFF (PR #23 production deployment)"
q "SELECT 'old threads:          ' || count(*) || ' (users: ' || count(DISTINCT user_id) || ')' FROM public.ai_threads WHERE id IN ($OLD_T)"
q "SELECT 'old messages:         ' || count(*) FROM public.ai_messages WHERE thread_id IN ($OLD_T)"
q "SELECT 'old usage rows:       ' || count(*) || ' (nave-ai, before cutoff)' FROM $OLD_U"
q "SELECT '⚠️ old threads with messages after cutoff: ' || count(DISTINCT thread_id) FROM public.ai_messages WHERE thread_id IN ($OLD_T) AND created_at >= '$CUTOFF'"
q "SELECT 'kept threads (new):   ' || count(*) FROM public.ai_threads WHERE created_at >= '$CUTOFF'"
q "SELECT 'kept messages (new):  ' || count(*) FROM public.ai_messages WHERE thread_id NOT IN ($OLD_T)"
q "SELECT 'kept usage rows:      ' || count(*) || ' (all agents: ' || coalesce(string_agg(DISTINCT agent, ','), '-') || ')' FROM public.nave_ai_usage WHERE NOT (agent = 'nave-ai' AND created_at < '$CUTOFF')"
T=$(q "SELECT count(*) FROM public.ai_threads WHERE id IN ($OLD_T)")
M=$(q "SELECT count(*) FROM public.ai_messages WHERE thread_id IN ($OLD_T)")
U=$(q "SELECT count(*) FROM $OLD_U")

if [ -z "${CONFIRM:-}" ]; then
  B=~/NaveAI-cleanup-backup-$(date +%Y%m%d-%H%M%S); mkdir -m 700 "$B"
  P -c "\copy (SELECT * FROM public.ai_threads WHERE id IN ($OLD_T) ORDER BY created_at) TO '$B/ai_threads_old.csv' CSV HEADER"
  P -c "\copy (SELECT * FROM public.ai_messages WHERE thread_id IN ($OLD_T) ORDER BY created_at) TO '$B/ai_messages_old.csv' CSV HEADER"
  P -c "\copy (SELECT * FROM $OLD_U ORDER BY created_at) TO '$B/nave_ai_usage_old.csv' CSV HEADER"
  for f in ai_threads_old ai_messages_old nave_ai_usage_old; do
    echo "   backup $f.csv: $(python3 -I -c "import csv,sys; csv.field_size_limit(sys.maxsize); print(sum(1 for _ in csv.DictReader(open(sys.argv[1], newline=''))))" "$B/$f.csv") records"; done
  (cd "$B" && shasum -a 256 *.csv > SHA256SUMS && chmod 600 *)
  echo "== Backup: $B (folder 700, files 600)"
  echo "== Nothing deleted. To delete after approval:  CONFIRM=\"$T $M $U\""
  exit 0
fi

[ "$CONFIRM" = "$T $M $U" ] || { echo "🛑 counts changed since approval (now: $T $M $U) — nothing deleted"; exit 1; }
ls -d ~/NaveAI-cleanup-backup-* >/dev/null 2>&1 || { echo "🛑 no backup folder — run step 1 first"; exit 1; }
echo "== Deleting in one transaction"
P -c "SET lock_timeout = '5s'" -c "SET statement_timeout = '60s'" -f - <<SQL
BEGIN;
CREATE TEMP TABLE old_t ON COMMIT DROP AS $OLD_T;
DO \$\$ BEGIN
  IF (SELECT count(*) FROM old_t) <> $T
     OR (SELECT count(*) FROM public.ai_messages WHERE thread_id IN (SELECT id FROM old_t)) <> $M
     OR (SELECT count(*) FROM $OLD_U) <> $U
     OR EXISTS (SELECT 1 FROM public.ai_messages WHERE thread_id IN (SELECT id FROM old_t) AND created_at >= '$CUTOFF')
  THEN RAISE EXCEPTION 'counts differ from approval or an old thread has new messages — rolled back'; END IF;
END \$\$;
DELETE FROM public.ai_messages WHERE thread_id IN (SELECT id FROM old_t);
DELETE FROM public.ai_threads WHERE id IN (SELECT id FROM old_t);
DELETE FROM $OLD_U;
DO \$\$ BEGIN
  IF EXISTS (SELECT 1 FROM public.ai_threads WHERE coalesce(created_at, '-infinity') < '$CUTOFF')
     OR EXISTS (SELECT 1 FROM $OLD_U)
  THEN RAISE EXCEPTION 'old rows remain — rolled back'; END IF;
END \$\$;
COMMIT;
SQL
echo "== After"
q "SELECT 'threads left: ' || count(*) || ' (all from after the cutoff)', (SELECT 'messages left: ' || count(*) FROM public.ai_messages), (SELECT 'usage rows left: ' || count(*) FROM public.nave_ai_usage) FROM public.ai_threads"
echo "✅ done"
