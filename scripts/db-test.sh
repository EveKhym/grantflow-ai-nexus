#!/usr/bin/env bash
# Applies every migration in supabase/migrations to a throwaway local Postgres
# (with Supabase stand-ins from supabase/tests/_bootstrap.sql) and runs each
# supabase/tests/*.test.sql file. Exits non-zero on the first failure.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
[ -x "$PGBIN/initdb" ] || { echo "PostgreSQL server binaries not found (set PGBIN)"; exit 2; }
WORK="$(mktemp -d)"
PORT="${PGPORT_TEST:-55432}"
RUN_AS=()
if [ "$(id -u)" = "0" ]; then chown -R postgres "$WORK"; RUN_AS=(runuser -u postgres --); fi
cleanup() { "${RUN_AS[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
"${RUN_AS[@]}" "$PGBIN/initdb" -D "$WORK/data" -U postgres -A trust >/dev/null
"${RUN_AS[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/log" -w start >/dev/null
PSQL=(psql -h "$WORK" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X)

"${PSQL[@]}" -f "$ROOT/supabase/tests/_bootstrap.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  # pg_cron/pg_net are stubbed by the bootstrap; skip their CREATE EXTENSION lines.
  if ! grep -v -E "CREATE EXTENSION IF NOT EXISTS (pg_cron|pg_net)" "$f" | "${PSQL[@]}" >/dev/null 2>"$WORK/err"; then
    echo "MIGRATION FAILED: $(basename "$f")"; cat "$WORK/err"; exit 1
  fi
done
echo "migrations: OK ($(ls "$ROOT"/supabase/migrations/*.sql | wc -l) applied)"

# Optional: run a command against the migrated database instead of the test files
# (used by scripts/live-catalog-check.sh). PGHOST/PGPORT/PGUSER are exported for it.
if [ "$#" -gt 0 ]; then
  export PGHOST="$WORK" PGPORT="$PORT" PGUSER=postgres PGDATABASE=postgres
  "$@"
  exit $?
fi

fail=0
for t in "$ROOT"/supabase/tests/*.test.sql; do
  [ -e "$t" ] || continue
  if "${PSQL[@]}" -1 -f "$t" >/dev/null 2>"$WORK/err"; then
    echo "PASS $(basename "$t")"
  else
    echo "FAIL $(basename "$t")"; sed 's/^/    /' "$WORK/err"; fail=1
  fi
done
exit $fail
