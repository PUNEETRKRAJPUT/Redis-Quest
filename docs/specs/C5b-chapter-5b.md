# C5b: Chapter 5b, "Bring your own key"

**Goal.** A short chapter after "Survive and scale" that teaches what a password and ACLs cannot do: protect the copies.
The learner seals each student's contact details in the app before they reach Redis, gives every college its own key
(bring your own key), rotates a key with the app live, and lets a college leave with its data (crypto-shredding plus a
`SCAN` cleanup). Five levels: four code levels and one decision level.

**Depends on.** E-07 (the engine runs `sql` setup and fixture steps; the key vault is a Postgres table).

**Files owned.**
- `levels/ch5b-bring-your-own-key/` (chapter, five levels, fixtures, solutions)
- `packages/shared/src/levels/loader.ts` (one line: the chapter in `CANONICAL_CHAPTER_DIRS`, between ch5 and the finale)
- `app/src/slots/registry.ts`, `app/src/slots/baselines.ts`, `app/src/routes.ts` (the four contacts slots, their
  baselines and routes), `app/test/contacts.test.ts`
- `engine/src/verify/slots.ts` (the four slot files)
- `scripts/check/C5b.sh`, `scripts/check/G-01.sh` (grade the chapter with the rest)
- `levels/README.md`, `README.md`, `CONTRIBUTING.md`, `docs/PLAN.md`, `docs/launch/posts/02-redis-community.md`,
  `docs/launch/CHECKLIST.md` (the chapter, the counts: nine chapters, 101 levels)
- `docs/handoffs/C5b.md`

**Interfaces to honour.**
- **Fiction.** The tenants are the colleges (`fiction/colleges.json`): Sahyadri `c-02` (home) and Gomti `c-06` (the
  rival's). The sensitive data is a student's contact: `{ phone, email }`, with obviously fake values (`+91 90000
  0NNNN`, `<handle>@sit.example` / `@gce.example`, handles from the seed). No money anywhere (fiction bible §1).
- **Keys in Redis.** `contact:<collegeId>:<userId>` holds one string, the envelope
  `v1.<kid>.<iv>.<tag>.<ciphertext>` (AES-256-GCM, 12-byte IV, 16-byte tag, each part base64url). The associated data
  is the key name. Ids: colleges `c-\d{2}`, users `u-\d{6}` (the seed's format).
- **The vault.** `vault.keys (kid text PRIMARY KEY, owner text, secret text, state text CHECK IN ('active', 'retired',
  'revoked'))`, reset by every level's `setup` and by the behavior fixtures. Secrets are derived:
  `encode(sha256(convert_to('redis-quest vault ' || kid, 'UTF8')), 'base64')`, so no secret is written down anywhere
  and every run is the same. Learner queries: seal with `owner = $1 AND state = 'active'`; open with `owner = $1 AND
  kid = $2 AND state <> 'revoked'`.
- **Slots** (`area.verbNoun`, files under `workspace/ch5b/`):
  `contacts.saveContact(deps, collegeId, userId, contact)` → kid; `contacts.readContact(deps, collegeId, userId)` →
  `{ phone, email }` or null, throws when it cannot open; `contacts.rotateKeys(deps, collegeId)` → count re-sealed;
  `contacts.forgetCollege(deps, collegeId)` → count removed. Baselines are the incident: plain JSON, 0, and KEYS.
- **Routes.** `PUT|GET /app/contacts/:collegeId/:userId`, `POST /app/contacts/:collegeId/rotate`,
  `DELETE /app/contacts/:collegeId`.
- **Redis facts.** From `docs/redis-docs-digest.md` (persistence and backups, SCAN, transactions and WATCH, `SET ...
  IFEQ` in 8.4) or measured on this stack: `SET k v IFEQ old` answers `OK` on a match and nil on a mismatch or a missing
  key, writing nothing in either case (Redis 8.10.3). Level 3 sets `min_redis_version: "8.4"`.

**Work.**
1. The chapter thread and five levels: 01 seal with the app's key; 02 each college's own key, looked up by owner and
   kid (a forged envelope naming another college's key and a copied envelope must not open); 03 rotation with `SCAN`
   and `SET ... IFEQ`, plus a quiz on the lost update; 04 revocation and cleanup with `SCAN` + `UNLINK`, plus a quiz on
   crypto-shredding; 05 five decisions (where keys live, what to cache, the revocation window, what not to rank, what
   sealing does not protect).
2. Every code level ships a reference bundle and wrong solutions that fail for the reason their `because` gives.
3. The app slots, baselines and routes; the engine's slot map; the canonical chapter order.
4. `scripts/check/C5b.sh` and the doc counts.

**Acceptance check.** `scripts/check/C5b.sh` exits 0: static checks (validation, order, slots, exports, every planted
envelope checked by an independent opener, no fiction-rule words), then a live grade of the chapter in its own compose
project `quest-c5b` (every solution and the empty stub get their declared verdict) and a smoke test of the four routes.

**Model.** opus (the chapter design and its verifiers), with E-07 on sonnet.
