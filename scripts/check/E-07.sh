#!/usr/bin/env bash
# E-07 acceptance: the engine can run `sql` steps (setup and fixtures) through @quest/shared's createSqlExecutor.
# Starts ONE throwaway postgres:16 container (quest-e07-pg, 127.0.0.1:5441) and, for the unit tests, one throwaway
# redis:8 (quest-e07-redis, 127.0.0.1:6398). Never touches a compose project or the player's game. Bash 3.2.
set -u
cd "$(dirname "$0")/../.." || exit 1

PG=quest-e07-pg
RD=quest-e07-redis
PGPORT=5441
RDPORT=6398
FAILED=0
ok()   { printf 'PASS  %s\n' "$1"; }
bad()  { printf 'FAIL  %s\n' "$1"; FAILED=1; }
info() { printf '      %s\n' "$1"; }
section() { printf '\n== %s\n' "$1"; }

cleanup() { docker rm -f "$PG" "$RD" >/dev/null 2>&1; }
trap cleanup EXIT
trap 'exit 130' INT TERM

section "setup"
docker rm -f "$PG" "$RD" >/dev/null 2>&1
docker run -d --rm --name "$PG" --platform linux/arm64 -e POSTGRES_USER=quest -e POSTGRES_PASSWORD=quest \
  -e POSTGRES_DB=quest -p 127.0.0.1:$PGPORT:5432 postgres:16 >/dev/null || { bad "could not start $PG"; exit 1; }
docker run -d --rm --name "$RD" --platform linux/arm64 -p 127.0.0.1:$RDPORT:6379 redis:8 >/dev/null \
  || { bad "could not start $RD"; exit 1; }
i=0
until docker exec "$PG" pg_isready -U quest -d quest >/dev/null 2>&1 && docker exec "$PG" psql -U quest -d quest -c 'select 1' >/dev/null 2>&1; do
  i=$((i+1)); [ $i -gt 60 ] && { bad "postgres did not start"; exit 1; }; sleep 1
done
i=0
until docker exec "$RD" redis-cli ping 2>/dev/null | grep -q PONG; do
  i=$((i+1)); [ $i -gt 40 ] && { bad "redis did not start"; exit 1; }; sleep 0.5
done
ok "throwaway postgres on 127.0.0.1:$PGPORT and redis on 127.0.0.1:$RDPORT are up"

export REDIS_URL=redis://127.0.0.1:$RDPORT
export DATABASE_URL=postgres://quest:quest@127.0.0.1:$PGPORT/quest

section "build"
if pnpm --silent --filter @quest/shared build && pnpm --silent --filter @quest/engine build; then
  ok "@quest/shared and @quest/engine build"
else
  bad "build failed"; exit 1
fi

section "unit tests"
if pnpm --silent --filter @quest/shared exec vitest run src/learner/__tests__/sql.test.ts >/tmp/quest-e07-t1.log 2>&1; then
  ok "shared: sql.test.ts passes ($(grep -E 'Tests ' /tmp/quest-e07-t1.log | tr -s ' '))"
else
  bad "shared sql.test.ts failed"; cat /tmp/quest-e07-t1.log
fi
if pnpm --silent --filter @quest/engine exec vitest run test/sql-steps.test.ts >/tmp/quest-e07-t2.log 2>&1; then
  ok "engine: sql-steps.test.ts passes ($(grep -E 'Tests ' /tmp/quest-e07-t2.log | tr -s ' '))"
else
  bad "engine sql-steps.test.ts failed"; cat /tmp/quest-e07-t2.log
fi
rm -f /tmp/quest-e07-t1.log /tmp/quest-e07-t2.log

section "real Postgres through the built createSqlExecutor"
SHARED_DIR="$(pwd)/packages/shared"
OUT=$(cd "$SHARED_DIR" && DATABASE_URL="$DATABASE_URL" node --input-type=module -e '
import { createSqlExecutor } from "./dist/index.js";
import pg from "pg";
const url = process.env.DATABASE_URL;
const sql = createSqlExecutor(url);
const step = "CREATE SCHEMA IF NOT EXISTS vault; CREATE TABLE IF NOT EXISTS vault.keys (kid text PRIMARY KEY, owner text NOT NULL, secret text NOT NULL, state text NOT NULL); DELETE FROM vault.keys; INSERT INTO vault.keys VALUES (\x27ncl-k1\x27,\x27ncl\x27,encode(sha256(\x27x\x27::bytea),\x27base64\x27),\x27active\x27);";
await sql.query(step);
await sql.query(step); // a level start twice: the reset must be idempotent
let failed = "";
try { await sql.query("SELECT * FROM vault.no_such_table"); } catch (e) { failed = e.message; }
await sql.close();
const c = new pg.Client({ connectionString: url });
await c.connect();
const r = await c.query("SELECT kid, owner, state, secret FROM vault.keys");
await c.end();
console.log(JSON.stringify({ rows: r.rows, failed }));
' 2>&1)
if printf '%s' "$OUT" | grep -q '"kid":"ncl-k1"' \
   && printf '%s' "$OUT" | grep -q '"rows":\[{[^]]*}\]' \
   && ! printf '%s' "$OUT" | grep -q '},{'; then
  ok "multi-statement step ran twice; exactly one row, vault.keys ncl-k1 / ncl / active"
else
  bad "unexpected result: $OUT"
fi
if printf '%s' "$OUT" | grep -q 'no_such_table'; then
  ok "a failing step rejects with the Postgres message"
else
  bad "failing step did not reject with the Postgres message: $OUT"
fi

section "result"
if [ "$FAILED" -eq 0 ]; then printf 'E-07 OK\n'; exit 0; fi
printf 'E-07 FAILED\n'; exit 1
