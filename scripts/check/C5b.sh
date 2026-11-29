#!/usr/bin/env bash
# C5b acceptance: Chapter 5b, "Bring your own key" (five levels: four code levels and one decision level).
# Static part: the chapter validates with 5 levels and the campaign with 9 chapters and 101 levels; the chapter sits
# between ch5 and the finale in the canonical order; the four contacts slots are in the app's registry and in the
# engine's copy; every solution parses and exports what its level needs; every planted envelope is checked with an
# independent opener (the honest ones open with the vault recipe, Mukul's forgery opens only with Gomti's key, the copied
# one does not open); the values level 3 says stay untouched are the ones its fixture plants; no fiction-rule words.
# Live part: its own compose project quest-c5b (env .env.c5b: ports 3510/6394/5436/5546, ENGINE_DEV=1), with scratch
# workspace, logs, progress and levels under logs/.c5b-check, the same isolation as G-01. It grades the chapter with the
# real engine, runner, app and Postgres (scripts/grade/grade.sh), then smoke-tests the four app routes. Never the default
# project. bash 3.2 compatible.
set -u

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT" || exit 1

CH=levels/ch5b-bring-your-own-key
PROJECT=quest-c5b
ENV_FILE=.env.c5b
OVERRIDE=scripts/grade/compose.g01.yaml
CHECK_DIR="$ROOT/logs/.c5b-check"
BASE=http://127.0.0.1:3510
SERVICES="redis postgres engine app runner proxy"
FAILED=0
LIVE="${C5B_LIVE:-1}"

say() { printf '\n== %s\n' "$*"; }
pass() { printf 'PASS  %s\n' "$*"; }
fail() { printf 'FAIL  %s\n' "$*"; FAILED=1; }
dc() { docker compose -p "$PROJECT" --env-file "$ENV_FILE" -f docker-compose.yml -f "$OVERRIDE" "$@"; }

say "build @quest/shared (the validator and the loader come from it)"
n=0
until pnpm --filter @quest/shared build >/dev/null 2>&1; do
  n=$((n + 1)); [ $n -ge 3 ] && { fail "pnpm --filter @quest/shared build"; exit 1; }
  sleep 5
done
pass "@quest/shared built"

say "validate"
v="$(node packages/shared/dist/levels/cli.js "$CH" 2>&1)"
case "$v" in *"OK (1 chapter(s), 5 level(s))"*) pass "$CH: $v" ;; *) fail "$CH: $v" ;; esac
v="$(node packages/shared/dist/levels/cli.js levels 2>&1)"
case "$v" in *"OK (9 chapter(s), 101 level(s))"*) pass "campaign: $v" ;; *) fail "campaign: $v" ;; esac
order="$(node -e "import('./packages/shared/dist/index.js').then((m) => console.log(m.CANONICAL_CHAPTER_DIRS.join(' ')))")"
case "$order" in *"ch5-survive ch5b-bring-your-own-key finale"*) pass "canonical order: ch5, ch5b, finale" ;; *) fail "canonical order: $order" ;; esac

say "slots: the app's registry and the engine's copy"
for pair in "contacts.saveContact ch5b/contact-save.js" "contacts.readContact ch5b/contact-read.js" \
  "contacts.rotateKeys ch5b/contact-rotate.js" "contacts.forgetCollege ch5b/contact-forget.js"; do
  set -- $pair
  if grep -q "name: '$1'" app/src/slots/registry.ts && grep -q "file: '$2'" app/src/slots/registry.ts \
    && grep -q "'$1': '$2'" engine/src/verify/slots.ts; then pass "$1 -> $2 in both"; else fail "$1 -> $2 missing in app or engine"; fi
done

say "solutions parse and export what their levels need"
SOLS="$CH/solutions"
exports() { node --input-type=module -e "import(process.argv[1]).then((m) => console.log(Object.keys(m).sort().join(' ')))" "$ROOT/$1" 2>&1; }
for f in "$SOLS"/0[12]-*.js; do
  e="$(exports "$f")"
  case "$e" in "default readContact saveContact") pass "$(basename "$f"): $e" ;; *) fail "$(basename "$f"): exports '$e'" ;; esac
done
for f in "$SOLS"/03-*.js; do
  e="$(exports "$f")"
  case "$e" in "default readContact rotateKeys saveContact") pass "$(basename "$f"): $e" ;; *) fail "$(basename "$f"): exports '$e'" ;; esac
done
for f in "$SOLS"/04-*.js; do
  e="$(exports "$f")"
  case "$e" in "default forgetCollege readContact") pass "$(basename "$f"): $e" ;; *) fail "$(basename "$f"): exports '$e'" ;; esac
done

say "planted envelopes, opened independently with the vault recipe"
if node --input-type=module - "$CH" <<'EOF'
import { createDecipheriv, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
// yaml is a dependency of @quest/shared, not of the repo root (pnpm does not hoist it).
const { parse } = createRequire(`${process.cwd()}/packages/shared/package.json`)('yaml');
const ch = process.argv[2];
const secret = (kid) => createHash('sha256').update(`redis-quest vault ${kid}`).digest();
const opens = (env, kid, aad) => {
  try {
    const [, , iv, tag, body] = env.split('.');
    const d = createDecipheriv('aes-256-gcm', secret(kid), Buffer.from(iv, 'base64url'));
    d.setAAD(Buffer.from(aad));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8'));
  } catch { return null; }
};
const sets = (file) => Object.fromEntries(parse(readFileSync(`${ch}/fixtures/${file}`, 'utf8')).steps
  .filter((s) => s.cmd && s.cmd[0] === 'SET').map((s) => [s.cmd[1], s.cmd[2]]));
let bad = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) bad++; };
const honest = { '01-planted.yaml': 'app-k1', '02-planted.yaml': null, '03-before-rotation.yaml': null, '04-gomti-left.yaml': null };
for (const file of Object.keys(honest)) {
  for (const [key, env] of Object.entries(sets(file))) {
    const kid = env.split('.')[1];
    const forged = file === '02-planted.yaml' && key === 'contact:c-02:u-000024';
    const copied = file === '02-planted.yaml' && key === 'contact:c-02:u-000033';
    const owner = key.split(':')[1];
    if (forged) {
      check(kid === 'c-06-k1' && opens(env, 'c-06-k1', key) !== null && opens(env, 'c-02-k1', key) === null,
        `${file} ${key}: Mukul's forgery names c-06-k1, opens only with Gomti's key`);
    } else if (copied) {
      check(opens(env, kid, key) === null && opens(env, kid, 'contact:c-02:u-000039') !== null,
        `${file} ${key}: the copied envelope opens only under its original key name`);
    } else {
      const c = opens(env, kid, key);
      const ownerOk = file === '01-planted.yaml' ? kid === 'app-k1' : kid.startsWith(`${owner}-`);
      check(c !== null && ownerOk && /^\+91 90000 \d{5}$/.test(c.phone) && /@(sit|gce)\.example$/.test(c.email),
        `${file} ${key}: opens with ${kid} to ${c ? c.email : 'nothing'}`);
    }
  }
}
const l3 = parse(readFileSync(`${ch}/03-rotate-without-downtime.yaml`, 'utf8'));
const planted = sets('03-before-rotation.yaml');
for (const se of l3.verify[0].assertions[0].sideEffect.filter((x) => 'equals' in x)) {
  check(planted[se.cmd[1]] === se.equals, `level 3 expects ${se.cmd[1]} untouched: the value it checks is the one its fixture plants`);
}
process.exit(bad ? 1 : 0);
EOF
then pass "every planted envelope behaves as its level says"; else fail "planted envelopes (see above)"; fi

say "fiction rules (no money, no real league, no AI or vector content)"
hits="$(grep -n -i -E '\b(bet|bets|stake|payout|cash|salary|IPL|LLM|embedding|vector)\b' "$CH"/*.yaml "$CH"/solutions/*.js || true)"
if [ -z "$hits" ]; then pass "no forbidden words in the chapter"; else fail "forbidden words:"; printf '%s\n' "$hits"; fi

if [ "$LIVE" != 1 ]; then
  say "live grading SKIPPED (C5B_LIVE=$LIVE)"
  if [ $FAILED -eq 0 ]; then echo; echo "C5b OK (static only)"; exit 0; fi
  echo; echo "C5b FAILED"; exit 1
fi

say "live: project $PROJECT, ports 3510/6394/5436/5546 (never the default project)"
if docker info >/dev/null 2>&1; then pass "docker is running"; else fail "docker is not running"; exit 1; fi
setvar() { grep -v "^$1=" "$ENV_FILE" > "$ENV_FILE.tmp" 2>/dev/null; printf '%s=%s\n' "$1" "$2" >> "$ENV_FILE.tmp"; mv "$ENV_FILE.tmp" "$ENV_FILE"; }
[ -f "$ENV_FILE" ] || cp .env.example "$ENV_FILE"
setvar PROXY_PORT 3510
setvar REDIS_PORT 6394
setvar PG_PORT 5436
setvar INSIGHT_PORT 5546
setvar ENGINE_DEV 1
export G01_WORKSPACE="$CHECK_DIR/workspace" G01_LOGS="$CHECK_DIR/logs" G01_PROGRESS="$CHECK_DIR/progress" G01_LEVELS="$CHECK_DIR/levels"

cleanup() {
  say "cleanup"
  dc down -v --remove-orphans >/dev/null 2>&1 && echo "docker compose -p $PROJECT down -v: done"
  rm -rf "$CHECK_DIR" "$ENV_FILE" && echo "removed logs/.c5b-check and $ENV_FILE"
}
trap cleanup EXIT

rm -rf "$CHECK_DIR"
mkdir -p "$G01_WORKSPACE" "$G01_LOGS" "$G01_PROGRESS" "$G01_LEVELS"
cp -R "$CH" "$G01_LEVELS/"

dc down -v --remove-orphans >/dev/null 2>&1
n=0
until dc build engine >"$CHECK_DIR/build.log" 2>&1; do
  n=$((n + 1))
  if [ $n -ge 3 ]; then fail "docker build failed 3 times"; tail -30 "$CHECK_DIR/build.log"; exit 1; fi
  echo "build attempt $n failed, retrying"; sleep 10
done
pass "image built"
# shellcheck disable=SC2086
dc up -d --no-build $SERVICES >/dev/null 2>&1 || { fail "compose up"; exit 1; }
i=0; h=""
while [ $i -lt 120 ]; do
  h="$(curl -s -m 2 "$BASE/health" || true)"
  case "$h" in *'"redis":"up"'*'"postgres":"up"'*) break ;; esac
  sleep 2; i=$((i + 1))
done
case "$h" in *'"levels":"ok"'*) pass "engine healthy, levels ok: $h" ;; *) fail "engine not healthy: ${h:-none}"; dc logs --tail 40 engine; exit 1 ;; esac
i=0
until curl -s -m 2 "$BASE/app/health" | grep -q '"service":"app"'; do
  i=$((i + 1)); [ $i -ge 40 ] && { fail "app did not answer /app/health"; dc logs --tail 40 app; exit 1; }
  sleep 2
done
pass "app healthy"
# A first start loads the Postgres seed after answering: wait until the users table is full.
i=0
until [ "$(dc exec -T postgres psql -U quest -d quest -tAc 'select count(*) from users' 2>/dev/null | tr -d ' \r')" = "20000" ]; do
  i=$((i + 1)); [ $i -ge 90 ] && { fail "Postgres seed did not finish loading"; exit 1; }
  sleep 2
done
pass "Postgres seed loaded (20000 users)"

say "grade chapter 5b through the real engine, runner, app and Postgres"
scripts/grade/grade.sh --engine "$BASE" --json "$CHECK_DIR/ch5b.json" "$G01_LEVELS/ch5b-bring-your-own-key"
rc=$?
case $rc in
  0) pass "every graded solution matches its declaration" ;;
  1) fail "mismatches (listed above)" ;;
  *) fail "the grading tool could not run (exit $rc)" ;;
esac
if [ -f "$CHECK_DIR/ch5b.json" ]; then
  node -e '
    const j = require(process.argv[1]);
    for (const [ch, c] of Object.entries(j.summary)) console.log(`${ch}: PASS ${c.PASS}  MISMATCH ${c.MISMATCH}  SKIPPED ${c.SKIPPED}`);
    // A wrong verdict is only half the proof: show which check failed, to compare with the solution s "because".
    console.log("\nwhy each wrong solution is wrong (the first failing check):");
    for (const r of j.rows.filter((x) => x.declared === "wrong")) {
      const f = (r.feedback || []).find((x) => x.tag !== "ok" && x.tag !== "skip");
      console.log(`  ${r.level.slice(0, 7)} ${String(r.solution).slice(0, 44).padEnd(44)} #${f ? f.index : "?"} ${f ? f.type : ""}: ${f ? f.message.replace(/\n/g, " | ").slice(0, 190) : "(no failing check recorded)"}`);
    }
  ' "$CHECK_DIR/ch5b.json"
fi

say "the app's four contacts routes (slots inactive: the planted plain-JSON baseline)"
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
r="$(curl -s -X PUT "$BASE/app/contacts/c-02/u-000009" -H 'content-type: application/json' -d '{"phone":"+91 90000 00009","email":"gul.gowda43@sit.example"}')"
case "$r" in *'"kid":"plaintext"'*) pass "PUT /app/contacts/c-02/u-000009 -> $r" ;; *) fail "PUT answered: $r" ;; esac
raw="$(dc exec -T redis redis-cli GET contact:c-02:u-000009 | tr -d '\r')"
case "$raw" in *'gul.gowda43@sit.example'*) pass "the baseline stores plain JSON (the incident): $raw" ;; *) fail "stored: $raw" ;; esac
r="$(curl -s "$BASE/app/contacts/c-02/u-000009")"
case "$r" in *'"phone":"+91 90000 00009"'*) pass "GET /app/contacts/c-02/u-000009 -> $r" ;; *) fail "GET answered: $r" ;; esac
[ "$(code "$BASE/app/contacts/c-02/u-999999")" = 404 ] && pass "GET of a missing contact -> 404" || fail "GET of a missing contact is not 404"
[ "$(code "$BASE/app/contacts/gomti/u-000009")" = 400 ] && pass "a bad college id -> 400" || fail "a bad college id is not 400"
r="$(curl -s -X POST "$BASE/app/contacts/c-02/rotate")"
case "$r" in *'"resealed":0'*) pass "POST /app/contacts/c-02/rotate -> $r" ;; *) fail "rotate answered: $r" ;; esac
r="$(curl -s -X DELETE "$BASE/app/contacts/c-02")"
case "$r" in *'"removed":'*) pass "DELETE /app/contacts/c-02 -> $r" ;; *) fail "delete answered: $r" ;; esac

if [ $FAILED -eq 0 ]; then echo; echo "C5b OK"; exit 0; fi
echo; echo "C5b FAILED"; exit 1
