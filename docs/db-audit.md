# Database / RLS static re-audit (Wave C, agent C5)

Date: 2026-12-25. Scope: `packages/db/**` (2 migrations, `schema.ts`, `db.test.ts`,
`package.json`), plus `docker-compose.yml`, `.env.example`, and the seed-determinism
claim in `packages/core/src/seed.ts` / `scripts/seed.ts` (read-only; nothing edited
except this file).

**Method and honesty note.** This is a static text audit: every count below was
re-derived by parsing the SQL/TypeScript source, not copied from A16's report.
**No SQL was executed.** There is no PostgreSQL in this environment, `npm run
db:migrate` only prints a note (`scripts/migrate-note.mjs`), and no migration
runner exists. Every statement about runtime behaviour (RLS enforcement, trigger
firing, cascade order) is therefore a prediction from the DDL text, not an
observation. Targeted db tests were not run in this audit; `db.test.ts` is
assessed by reading it (see §7).

## 1. Verified counts (A16's claims re-derived)

| Claim | Re-derived result |
| --- | --- |
| Tables | **101** `create table` in `0001_init.sql` (2,205 lines): **94 tenant-scoped**, **7 platform** (`tenants`, `users`, `sessions`, `verification_tokens`, `otps`, `waitlist`, `plan_limits`) |
| `tenant_id` presence | 94/94 tenant tables: `tenant_id uuid not null references tenants(id) on delete cascade`, plus `created_at`/`updated_at`/`custom jsonb` on all 94 |
| RLS | `0002_rls.sql` (572 lines): **94 enable + 94 force + 94 `tenant_isolation` policies**, exactly the tenant-table set — 0 missing, 0 extra, 0 duplicates. All 94 policies are the identical expression, `using` + `with check` on `tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid` (fail-closed: unset setting ⇒ no rows, not an error) |
| Composite FKs | **121** `(tenant_id, col) → (tenant_id, id)`, 0 duplicate names, 0 duplicate (source, column) pairs, every source/target is a tenant table, every referenced column exists. **94/94** backing `unique (tenant_id, id)` indexes present |
| FK coverage arithmetic | 211 inline single-column FKs = 94 `tenant_id→tenants` + 4 `user_id→users` + **113** references to tenant tables. All 113 have a composite twin with **matching `on delete` behaviour (0 mismatches)**; the other **8** composites cover columns that had no FK at all (`business_profiles.source_conversation_id`, `change_requests`/`ai_calls`/`action_cards.conversation_id`, `imports.file_id`, `contacts.supplier_id`, `timesheets`/`field_visits.employee_id`). 113 + 8 = 121 ✓ |
| Migration order | Sound: tables (L8–1651, 0 forward inline FKs; 2 self-refs), tenant indexes, `(tenant_id,id)` uniques (L1682–1775), composite FKs (L1776–1896), natural-key uniques, then 10 functions / 111 triggers (101 `set_updated_at` — every table — + 8 guard triggers + 2 deferred balance constraint triggers). `0002` after `0001` |
| Guards | 10 plpgsql functions: journal balance (deferred), posted-entry/line immutability (line guard checks both `old.entry_id` and `new.entry_id`), open-period, done-stock-move immutability, append-only audit, negative-stock opt-in, membership tenant refs, fiscal-period overlap. 74 `check` constraints, 613 defaults, 211 indexes (109 unique, 209 tenant-leading, 12 partial) |
| Money/qty types | `numeric(18,2)` ×71, `numeric(18,4)` ×21, `numeric(9,6)` ×15, 0 float/real/double anywhere |
| `schema.ts` mirror | Exact at the level it expresses: 101 tables, 94/7 tenant split, column names identical to SQL on all 101, and **643 explicit columns with 0 type mismatches** against the SQL |

So A16's headline numbers (94/94 RLS, 121 composite FKs) are accurate as DDL text.
The risks below are about everything around that text.

## 2. Critical — RLS is not connected to any runtime, role, or login

1. **No role or grant model exists.** Both migrations contain **0 `create role`,
   0 `grant`, 0 `revoke`**. RLS policies apply to whoever connects; nothing defines
   a least-privilege application role, and nothing restricts the 7 platform tables.
2. **The documented connection cannot work as shipped, in either direction.**
   `docker-compose.yml` creates exactly one Postgres user, `app_owner` (the
   `POSTGRES_USER`, i.e. a **superuser** in the postgres image), while
   `.env.example`'s `DATABASE_URL` names a different user (`app_user`) with a
   password that does not match the compose dev password (verified by comparison;
   values not reproduced here). Nothing creates `app_user`, so a fresh
   `docker compose up` + `.env.example` cannot log in. The alternative —
   connecting as `app_owner`, as `scripts/migrate-note.mjs` suggests for applying
   migrations — is worse: **superusers (and `BYPASSRLS` roles) bypass RLS even
   with `force row level security`**, so all 94 policies would be decorative.
3. **No code sets the tenant setting.** Grepping `apps/`, `packages/` and
   `scripts/` for `app.tenant_id` / `set_config` / `DATABASE_URL` / a pg or
   Drizzle client finds only the string inside `schema.ts`'s `enableTenantRls`
   helper and the comment in `0002_rls.sql`. There is no pg/Drizzle dependency
   (`packages/db/package.json` has no deps and no scripts; `schema.ts` is plain
   metadata, despite the "Drizzle-style" comment). Per CONTRACTS.md the runtime
   store is the embedded JSON file, so golden rule 3 ("tenant isolation is
   enforced by the database") is **not currently enforced by any database** — it
   rests on application `tenantId` filtering in `packages/core`.

Until a non-superuser app role, grants, a real migrate command, and
`set_config('app.tenant_id', …, true)` per transaction exist and are exercised
against a live Postgres, tenant isolation in Postgres is unproven by construction.

## 3. High — migrations are single-shot, unrecorded, and unexecuted

- **Not idempotent.** 101 `create table` (0 `if not exists`), 211 `create index`,
  121 `add constraint`, 94 `create policy`, 111 `create trigger` — none guarded
  (only `create extension if not exists pgcrypto` is). Re-running either file
  fails on its first statement.
- **No transaction wrapper** (0 `begin`/`commit`), no migrations table, journal,
  checksum, or down migration. A failure halfway through `0001` leaves a
  half-built schema with no recorded state and no clean retry path.
- **Never executed** (see honesty note). Specific unexecuted predictions that
  most need a live test: composite FKs against `(tenant_id, id)` unique indexes;
  the deferred balance trigger interacting with the posted-line immutability
  guard (the header's draft → lines → posted pattern is mandatory: inserting a
  `posted` entry first makes its lines uninsertable); guard functions running as
  invoker under `force` RLS (they see only rows the current `app.tenant_id`
  allows — correct when the setting is right, silently vacuous for the balance
  check if it is wrong and the role can bypass RLS).

## 4. High — platform tables and credential material

The 7 platform tables have no RLS (by design) and, per §2, no grants either, so
their protection is entirely "whatever role the app eventually connects as".
They hold `users.password_hash`, `sessions.token_hash`, `otps.code_hash` — and
`verification_tokens.token`, stored **in plaintext** (unlike its hashed
neighbours), plus `tenants.db_url`, which invites embedding a credential-bearing
connection string in a row any future broad grant would expose. Also:
`users.email` / `tenants.slug` / `waitlist.email` uniques are case-sensitive
text, `otps` has no index on `(email, purpose)` and no check on `attempts`, and
`sessions` has no expiry index. None of this is fatal; all of it should be
settled when the role/grant design lands, not after.

## 5. Medium — reference columns the composite FKs do not cover

435 uuid columns total; **115 have no FK at all** (excluding `id`/`tenant_id`):

- **94 `created_by`** — no FK even to `users`; dangling or cross-tenant actor ids
  are accepted. Probably acceptable for an audit stamp, but it is a decision,
  not an accident to discover later.
- **21 others**: polymorphic by design (`journal_entries.source_id`,
  `stock_moves.source_id`, `journal_lines.partner_id`, `audit_log.entity_id` —
  the app must tenant-check these itself); user references with no FK
  (`actor_id`, `approved_by` ×2, `posted_by`, `decided_by`, `opened_by`,
  `author_id`, `owner_id` ×2, `manager_id`, `assignee_id`); file references
  (`tenants.logo_file_id`, `users.avatar_file_id`, `products.image_file_id`)
  pointing from platform/tenant rows into the tenant-scoped `files` table with
  nothing stopping a cross-tenant file id; `products.category_id` (no categories
  table exists); `pos_orders.client_uuid` (intentional, partial-unique per
  tenant); `memberships.location_ids` (array, guarded — see below).

**Membership guard gap (the sharpest of these).** `guard_membership_tenant_refs`
checks `role_key` against the role only `if new.role_id is not null`, but
`role_id` is nullable and `role_key` is free text with no check constraint. A
membership with `role_id = null, role_key = 'owner'` passes every database
check; if the app ever trusts `role_key` (CONTRACTS.md says services read
`roleKey`), that is a within-tenant privilege escalation the DB was meant to
prevent. Symmetrically, renaming `roles.key` silently stales every membership's
`role_key`, and deleting or re-tenanting a `locations` row leaves
`location_ids` arrays dangling/cross-tenant, because the guard runs only on
membership writes.

## 6. Medium — deletion, duplication, and guard races

- **Tenant deletion is effectively impossible once real data exists.**
  `tenant_id … on delete cascade` on all 94 tables collides with the
  append-only `audit_log` trigger, posted-journal immutability, and
  done-stock-move immutability, all of which raise on the cascade delete; the
  96 composite + 90 inline `NO ACTION` FKs between child tables add further
  order-dependent blocks. That may be the right immutability posture, but
  tenant offboarding/erasure then needs an explicit, designed path — currently
  there is none, and this has never been executed to see which trigger fires
  first.
- **113 duplicated FKs.** Every inline FK to a tenant table is duplicated by its
  composite twin (same `on delete`, verified). Correct but double RI-check cost
  on every write/delete; the inline copies could be dropped once the schema is
  proven live. Relatedly, **119 of 121 composite-FK columns have no index
  leading on that column** (only the `(tenant_id)` index), so parent deletes and
  FK checks scan the tenant's slice of the child table — fine at demo scale,
  worth revisiting before real volume.
- **Check-then-act races.** Fiscal-period overlap and open-period posting are
  trigger `exists` checks with no exclusion constraint or locking; two
  concurrent transactions can both pass. The negative-stock guard casts
  tenant `settings` jsonb to boolean — a malformed setting value turns stock
  writes into cast errors. `journal_entries.reversed_by_id` is not validated to
  point at an actual reversal, and `journal_lines.amount_base`/`fx_rate`
  consistency is unchecked. `audit_log.tenant_id` is `not null`, so
  platform-level system actions with no tenant cannot be audited in this table.

## 7. Seed determinism — claim holds for the JSON store, unproven for Postgres

Statically, the determinism claim is well-founded: fixed PRNG (mulberry32),
sequential fixed-format ids with the counter reset in `seedAll`, fixed
Jul–Dec 2026 dates, no `Math.random`/`Date.now`/`randomUUID` in `seed.ts`, and
`db.test.ts` asserts byte-identical `JSON.stringify` across two fresh stores
plus `seedIfEmpty` idempotence (`force` reseeds by wiping all collections).
Caveats, in descending order:

1. **There is no SQL seed.** `npm run db:seed` seeds only the embedded JSON
   store; seeded data has never been validated against the 101-table schema,
   its FKs, checks, or RLS. The shapes already diverge: core seed users carry
   a `tenantId` (the test asserts every non-`planLimits` row has one) while SQL
   `users` is a platform table with no `tenant_id`; core money is integer
   `*Minor`, SQL is `numeric(18,2)`. A future PG seed is a mapping project, not
   a replay.
2. Output depends on module-spec files read from `packages/modules` at seed
   time (with a minimal-spec fallback), so "byte-identical" holds for a fixed
   repo state, not across spec edits.
3. Fixed 2026 dates age: the "current" open fiscal period is Dec 2026 by
   construction and will silently become historical.
4. The demo credential is hardcoded in `seed.ts` source (value omitted here)
   and hashed with unsalted SHA-256. Acceptable for a local demo seed;
   must not be carried into any Postgres seed or shared environment.
5. `db.test.ts` itself is static: string/needle matching over the SQL plus
   JSON-seed assertions, with loose thresholds (`>= 95` tables, `>= 90` tenant
   tables) everywhere except the exact 94-policy and 121-FK counts. It would
   not catch a broken trigger body, a wrong policy expression on one table
   beyond the needle check, or any runtime RLS failure. (Not run in this audit.)

## 8. Low — compose / env consistency

- Postgres image is `pgvector/pgvector:pg16`, but **no migration creates the
  `vector` extension and no column uses it** (0 mentions) — docs/02 promises
  pgvector search; the schema does not deliver it yet. Only `pgcrypto` is
  created.
- MinIO: `.env.example` gives `S3_ENDPOINT`/`S3_BUCKET` but no access/secret
  keys, and nothing creates the `tectonic` bucket. Mailpit matches
  (`SMTP_URL` port 1025). Ollama is host-run per docs/02 (not in compose);
  model names match CONTRACTS.md. `AUTH_SECRET` is a 23-char placeholder.
- Compose hardcodes dev passwords (values not reproduced), publishes
  5432/9000/9001/1025/8025 on all interfaces, pins Postgres by tag not digest,
  leaves MinIO/Mailpit on `:latest`, and defines no healthchecks.
  `TECTONIC_DATA_FILE` is a relative path, so the store location depends on
  the process working directory.
- `schema.ts` cannot express defaults (613), checks (74), uniques, FK
  `on delete`, or triggers, and its `enableTenantRls` helper duplicates the
  `0002` policy text — two sources of truth for the isolation expression.
  Minor duplications in-schema: `tenants.currency` vs `base_currency`,
  `accounts.parent_id` vs `parent_code`, journal `number` unique per tenant
  across all journals (GJ/SJ numbering can collide).

## 9. Ranked remaining risks / recommended order

1. **(Critical)** Design the DB role model: non-superuser app role
   (`NOBYPASSRLS`), grants (platform tables restricted), fix the
   compose/`.env.example` user mismatch, real `db:migrate`, per-transaction
   `set_config('app.tenant_id', …, true)`. Then prove isolation on live
   Postgres with a two-tenant test. Nothing else in this file matters until
   this exists.
2. **(High)** Execute `0001`+`0002` once against Postgres 16; add transaction
   wrapping and a migrations ledger before any second migration is written.
3. **(High)** Decide platform-table protection and hash
   `verification_tokens.token`; keep credentials out of `tenants.db_url`.
4. **(Medium)** Close the membership `role_key` gap (require `role_id`, or
   check `role_key` against roles regardless), and decide the 115 no-FK uuid
   columns explicitly — especially file references and polymorphic ids.
5. **(Medium)** Design tenant offboarding against the immutability triggers;
   drop the 113 duplicate inline FKs and add FK-column indexes when volume
   justifies it; replace overlap/period trigger checks with exclusion
   constraints if concurrency ever matters.
6. **(Low)** pgvector extension or doc correction; MinIO bucket/keys;
   pin images, add healthchecks, bind dev ports to localhost; single-source
   the RLS expression between `schema.ts` and `0002`.
