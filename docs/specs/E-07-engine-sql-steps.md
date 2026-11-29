# E-07: The engine runs `sql` steps in level setup and in behavior fixtures

**Goal.** The level schema has always allowed `{ sql: "..." }` as a setup step and as a fixture step, but the engine
skips it in `setup` (P0-06 left it as a skeleton) and refuses it in `fixtures` ("the engine cannot run yet"). Make
both run against the game's Postgres, so a level can prepare Postgres state the same way it prepares Redis state.
The first user is chapter 5b (C5b), whose key vault is a Postgres table `vault.keys` that every level resets.

**Depends on.** Nothing.

**Files owned.**
- `packages/shared/src/learner/sql.ts` (new) and its export line in `packages/shared/src/learner/index.ts`
- `engine/src/setup.ts`
- `engine/src/verify/behavior.ts` (only `runFixtureSteps` and what it needs)
- `engine/src/verify/index.ts` (only the fixture call site and how the verifier gets the SQL executor)
- `engine/src/server.ts` (only: create the executor once, pass it to `runSetup` and to the verifier, close it on shutdown)
- `engine/src/features/studio.ts` (only if `runSetup`'s signature changes: pass the executor through)
- new tests under `engine/test/` and `packages/shared/src/learner/__tests__/`
- `scripts/check/E-07.sh`
- `docs/handoffs/E-07.md`

**Must not touch.** `levels/` (C5b is writing chapter 5b at the same time), `levels/README.md`, `app/`, `ui/`,
`runner/`, every `package.json`, `pnpm-lock.yaml`, `docker-compose.yml`, `docs/BUILD.md`, `.claude-session-cache.md`.

**Interfaces to honour.**
- No new dependency. `@quest/shared` already depends on `pg`; add a small helper there and have the engine use it:
  `createSqlExecutor(databaseUrl: string): { query(text: string): Promise<void>; close(): Promise<void> }`. A lazy
  `pg.Pool` (`max: 2`) created on the first `query`, so an engine that never meets a `sql` step never connects.
- The engine's URL is `cfg.databaseUrl` (`engine/src/config.ts`, env `DATABASE_URL`). In an isolated check stack it
  already points at that project's Postgres; never hard-code a host or port.
- A `sql` step's text is sent as **one simple query with no parameters**, so a step may hold several statements
  separated by semicolons (`CREATE SCHEMA IF NOT EXISTS vault; CREATE TABLE IF NOT EXISTS ...; DELETE FROM ...;
  INSERT ...`). Templates are already rendered before steps run (`renderTemplates`); keep it that way.
- Steps run in list order, Redis and SQL interleaved exactly as written.
- `setup`: a `sql` step that fails stops the setup and fails the level start the same way a failing Redis setup
  command does today (find how `server.ts` reports it; keep that shape). `SetupResult.ran` counts SQL steps too;
  `skipped` keeps listing `script` steps only.
- `fixtures`: a failing `sql` step returns `fixtures step N failed: <message>` like a failing Redis step. A `script`
  step keeps today's refusal text. Never skip a step silently: a skipped reset could make a wrong solution pass.
- Community levels stay as they are: `packages/shared/src/levels/community.ts` already refuses `sql` steps there.
- No SQL inspection or allowlist: campaign levels are authored content, the same trust as their Redis setup.

**Work.**
1. `sql.ts` in shared with the helper above, exported; a unit test with a stub pool (no database) for laziness,
   statement passthrough and `close()` on a never-used executor.
2. `runSetup(level, ctx, redis, sql?)` and `runFixtureSteps(steps, send, sql?)`: run `sql` steps through the executor
   when one is given; without one, keep today's behaviour (setup skips, fixtures refuse) so existing callers and
   tests are unchanged.
3. Wire the executor in `server.ts` (one per engine, closed on shutdown) into level start, the verifier, and the
   studio play-test pass-through.
4. Unit tests in `engine/test/` with a fake executor: order (Redis, SQL, Redis), a failing SQL step in setup and in
   fixtures, `ran`/`skipped` counts, and the old behaviour when no executor is passed.
5. `scripts/check/E-07.sh`: builds `@quest/shared` and the engine, runs the new tests, then proves it against a real
   Postgres: start a throwaway `postgres:16` container with `docker run` (a unique name such as `quest-e07-pg`,
   bound to `127.0.0.1` on a free port such as 5441, removed on exit with a `trap`), and from a small Node script
   call the built `createSqlExecutor` with a multi-statement step (`CREATE SCHEMA IF NOT EXISTS vault; CREATE TABLE
   IF NOT EXISTS vault.keys (kid text PRIMARY KEY, owner text NOT NULL, secret text NOT NULL, state text NOT NULL);
   DELETE FROM vault.keys; INSERT INTO vault.keys VALUES ('ncl-k1','ncl',encode(sha256('x'::bytea),'base64'),'active');`)
   and read the row back. Print each verification. Bash 3.2, BSD tools.

**Acceptance check.** `scripts/check/E-07.sh` exits 0 on this Mac and prints what it verified; `pnpm --filter
@quest/engine test` and `pnpm --filter @quest/shared test` pass; lint and `prettier --check` clean on the touched files.

**Handoff complete when.** The check passes; `docs/handoffs/E-07.md` is written (what changed, the check output, what
the level README's setup section should now say about `sql` steps, in words C5b can paste); no files outside
"Files owned" changed; nothing committed.

**Model.** sonnet
