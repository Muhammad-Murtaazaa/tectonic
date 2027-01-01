# Tectonic runbook

Setup, run, deploy, backup/restore and day-to-day operations.

> **Read this first — current build vs target.** The build in this repo today
> (see `CONTRACTS.md`) is Next.js 15 + an embedded JSON-file store
> (`TECTONIC_DATA_FILE`, default `<repo>/data/tectonic.json`), npm workspaces,
> cookie auth (`tectonic_session`), and Ollama behind `OLLAMA_URL` with a
> deterministic fallback when no model answers. PostgreSQL 16 + RLS, S3/MinIO
> and the AWS topology in `docs/02-architecture.md` §7 are the **production
> target**, not what the current code runs on. Sections below mark which is
> which; never present the target as live.

## 1. Prerequisites

| Need | Version / notes |
| --- | --- |
| Node.js | 24 in the build VM (no `engines` field pins it; the smoke/screenshot harness uses global `WebSocket` + `fetch`; no Playwright/Puppeteer) |
| npm | Workspaces are npm in this VM (`pnpm-workspace.yaml` is kept for parity; do not switch package managers mid-build) |
| Chromium | Only for smoke/screenshots. `CHROME_PATH`, default `/opt/meta-chromium/chrome` — see §6 for its loopback limitation |
| Ollama | Optional locally; without it agents use the deterministic fallback and `/api/health` reports `"agents":"deterministic-fallback"` |
| Docker | Optional; `docker-compose.yml` provides Postgres 16 + pgvector, MinIO and Mailpit for the target stack |

## 2. Local setup

```bash
npm install                 # root + workspaces (apps/*, packages/*)
npm run db:seed             # demo tenants rehman + alnoor, role users, sample data
npm run dev                 # web on http://localhost:3000
```

- Demo sign-in: `owner@rehman.example` (owner, Ayesha Raza) plus
  `manager@`, `accountant@`, `cashier@`, `storekeeper@`, `viewer@` on the same
  domain. The password is coordinator-set and lives in the README / secret
  store only — never in this runbook, chat, or shell history files. Pass it to
  tools via environment variables.
- `npm run db:migrate` currently prints a note: the embedded store needs no
  migration. When the Postgres target lands it applies
  `packages/db/migrations/*.sql` in order as `app_owner`, then the RLS
  policies. Do not run migrations against production by hand outside a deploy
  (§7).
- Optional target-stack services: `docker compose up -d` (Postgres :5432,
  MinIO :9000/:9001, Mailpit :1025/:8025). Dev-only credentials are in
  `docker-compose.yml`; they must never be reused outside a laptop/VM.

### Environment variables

| Variable | Used by | Default / notes |
| --- | --- | --- |
| `TECTONIC_DATA_FILE` | core store | `<repo>/data/tectonic.json`. Point it outside the repo in production and back that path up (§8) |
| `OLLAMA_URL` | health + model gateway | e.g. `http://localhost:11434`. Unset = deterministic fallback |
| `MODEL_ONBOARDING` | model gateway (read today) | default `gemma4:e4b`; a tag only — it does not configure the gateway without `OLLAMA_URL` |
| `MODEL_BUILDER` | model gateway (read today) | default `qwen3:14b` |
| `MODEL_TEACHER` | model gateway (read today) | default `qwen3:32b` |
| `WHISPER_URL`, `WHISPER_API_KEY`, `WHISPER_MODEL` | `POST /api/agent/transcribe` | Unset `WHISPER_URL` = transcription returns 503 and the UI keeps typed input; model defaults to `whisper-1`. Not in `.env.example` yet |
| `NODE_ENV` | Next/auth | `production` disables the dev OTP `devCode` in API responses — always set it in production |
| `BASE_URL`, `DEMO_EMAIL`, `DEMO_PASSWORD`, `CHROME_PATH`/`CHROMIUM_PATH`, `SMOKE_*`, `SCREENSHOTS_DIR`, `SHOTS_*` | smoke/screenshots | §6 |
| `DATABASE_URL`, `AUTH_SECRET`, `S3_ENDPOINT`, `S3_BUCKET`, `SMTP_URL` | target stack only — present in `.env.example`, read by no code today | From the secret store (AWS KMS/Secrets Manager) when the target lands, never committed |

## 3. Run

```bash
npm run dev        # development, :3000, hot reload
npm run build      # production build of @tectonic/web
npm start          # production server, :3000
curl -s localhost:3000/api/health
# {"db":"ok","ollama":"ok|unavailable","models":[...],"agents":"ollama|deterministic-fallback"}
```

Gates before any deploy:

```bash
npm run lint       # no hex colour literals in ui/renderer
npm run typecheck  # tsc --noEmit, strict
npm test           # vitest
npm run eval -- --suite smoke   # agent eval, when touching agents/gateway
```

## 4. Ollama operations

```bash
ollama pull gemma4:e4b     # onboarding
ollama pull qwen3:14b      # builder / change / assistant
ollama pull qwen3:32b      # teacher / baseline (eval only, not request path)
ollama list                # confirm tags match MODEL_* env
curl -s $OLLAMA_URL/api/tags
```

- Warm the request-path models after a restart (`keep_alive: 30m` is set by
  the gateway; the first call after idle pays model load). A one-line
  `POST /api/chat` per model is enough.
- On the GPU host: `nvidia-smi` for VRAM/utilisation; one 14B model at
  `num_ctx 8192` is the sizing assumption in `docs/02-architecture.md` §6.
- Model timeouts surface as `MODEL_TIMEOUT`; the product must degrade to the
  deterministic fallback / a retry message, never a half-applied change
  (SafeApply: schema → rule guard → dry run → approval → versioned commit).
- After fine-tuning, swap tags via env (`tectonic-onboard:v1`,
  `tectonic-builder:v1`) — no code change, and roll back by restoring the env.

## 5. Data safety rules (why ops is careful here)

- Posted journal entries, invoices, stock moves and POS orders are immutable;
  corrections are reversing documents. There is no "edit the row" fix in prod.
- Every mutation is audited (`auditLog`); when investigating, read the audit
  trail before touching data.
- Tenant isolation: today enforced in the service layer (forged cross-tenant
  id ⇒ `NOT_FOUND`); target adds Postgres RLS. Never debug by querying across
  tenants in production without a recorded reason.

## 6. Smoke tests and screenshots

```bash
BASE_URL=http://localhost:3000 \
DEMO_EMAIL=owner@rehman.example DEMO_PASSWORD=... \
npm run smoke                  # node scripts/smoke.mjs
npm run screenshots            # node scripts/screenshots.mjs -> screenshots/ + INDEX.md
```

- `smoke.mjs` drives headless Chromium over CDP (no Playwright): public routes
  signed out, then `POST /api/auth/sign-in`, captures the `tectonic_session`
  cookie, and checks 107 routes by default — landing/waitlist/auth, all onboarding
  steps, `/dev/ui`, `/dev/screens` index + samples, workspace home, every
  module dashboard/list, record pages discovered from list-page links,
  finance (+ `?state=` probes, optional), POS, reports, settings, module
  builder, and the later modules (people/manufacturing/projects/service).
  Each route must return HTTP 200, land on the expected path (a bounce to
  `/sign-in` fails), and produce no console errors. Prints a pass/fail table.
  Exit codes: `0` pass, `1` route failures, `2` preflight (app unreachable,
  login failed, credentials missing, browser failed).
- Useful flags/env: `--only <regex>`, `--list`, `--json <path>`,
  `--public-only` / `SMOKE_PUBLIC_ONLY=1` (unauthenticated routes, no
  credentials), `SMOKE_TENANT` (default `rehman`), `SMOKE_TENANT2` (default
  `alnoor`, optional), `SMOKE_STRICT=1` (optional routes fail the run),
  `SMOKE_EXTRA_ROUTES=/a,/b`, `SMOKE_IGNORE_CONSOLE=<regex>`,
  `SMOKE_TIMEOUT_MS`, `SMOKE_SETTLE_MS`, `CHROME_PATH`/`CHROMIUM_PATH`,
  `CHROME_EXTRA_ARGS`. `npm run e2e` is an alias for this same harness.
- `screenshots.mjs` captures 56 labelled 1440×900 PNGs (landing dark/light,
  onboarding, workspace, assistant dock attempt, each module, finance
  accounts/journals/trial-balance, POS register + payment step attempt,
  module builder, reports P&L/ask, settings permissions/audit, Urdu RTL
  samples) and writes `screenshots/INDEX.md` with route, HTTP status, file
  size, dimensions and notes. A failed shot is recorded, never silently
  dropped; exit `1` if any shot is not HTTP 200 (or, with `SHOTS_STRICT=1`,
  has console errors), exit `2` on preflight failure. `SHOTS_FULL_PAGE=1`
  for full-height captures, `SCREENSHOTS_DIR` to redirect output,
  `--only <regex>` / `--list` as with smoke. As of 2026-12-25 `screenshots/`
  is empty: the harness exists but no set has been captured in the build VM
  yet — never cite screenshots that have not been taken.
- **Chromium caveat (verified 2026-12-25):** the VM build at
  `/opt/meta-chromium/chrome` needs a Hatch WebGL domain-policy file to start
  at all (the harness supplies an empty allow-list automatically) and then
  hard-blocks loopback navigation with
  `ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS`. So against
  `http://localhost:3000` use a stock Chromium via `CHROME_PATH`, or point
  `BASE_URL` at a reachable staging URL. As a last resort
  `SMOKE_HTTP_ONLY=1 npm run smoke` checks the same routes over `fetch`
  (HTTP 200 + landing path; console errors are **not** checked — say so in
  any report that relies on it). Screenshots have no HTTP fallback.

## 7. Deploy (AWS target)

Topology per `docs/02-architecture.md` §7, region **me-central-1 (UAE)**:

- Next.js on ECS (or EC2) behind an ALB; TLS via ACM; DNS in Route 53.
- Ollama on a GPU EC2 instance (g5/g6, 24 GB) in a **private** subnet; only
  the app tier may reach `:11434`. Never expose Ollama publicly.
- RDS PostgreSQL 16 (pgvector), PITR 7 days, nightly snapshots; app connects
  as `app_user` (no `BYPASSRLS`), migrations as `app_owner`.
- S3 for uploads (signed URLs, 20 MB cap, virus scan), KMS for secrets,
  CloudWatch for logs/alarms.
- Until the Postgres cutover, the app tier's `TECTONIC_DATA_FILE` must live on
  a backed-up volume and the app must run as a **single writer** — do not
  scale the JSON-store build horizontally.

Deploy checklist:

1. Gates green (§3) on the exact commit; note the commit SHA.
2. Back up first (§8) and confirm the backup completed.
3. Build once, promote the same artifact staging → production.
4. Run migrations (target stack) as `app_owner`; verify RLS policies present.
5. Deploy app; keep the previous version running until health is green
   (zero-downtime: never break the page in use).
6. `curl /api/health` — `db:"ok"`, and `agents:"ollama"` if models are up.
7. Smoke against staging, then production:
   `BASE_URL=https://<host> DEMO_EMAIL=... DEMO_PASSWORD=... npm run smoke`
   (use a dedicated smoke account, not a person's login).
8. Screenshots for the release record: `npm run screenshots`.
9. Rollback = redeploy previous artifact + restore env; data rollback only
   via §8 restore (a code rollback must not silently rewind business data).

No production push/deploy without explicit go-ahead from the owner, and never
seed demo data into a production tenant.

## 8. Backup and restore

### Current build (JSON store)

```bash
# Backup (stop the app or snapshot the volume first — the store writes atomically,
# but a copy taken mid-write is still a copy you have not verified)
TECTONIC_DATA_FILE="${TECTONIC_DATA_FILE:-data/tectonic.json}"  # app default when unset
stamp=$(date +%F-%H%M)
cp "$TECTONIC_DATA_FILE" "tectonic-$stamp.json"
sha256sum "tectonic-$stamp.json" > "tectonic-$stamp.json.sha256"

# Restore
systemctl stop tectonic        # or stop the container/process
cp tectonic-<stamp>.json "$TECTONIC_DATA_FILE"
systemctl start tectonic
curl -s localhost:3000/api/health
BASE_URL=http://localhost:3000 DEMO_EMAIL=... DEMO_PASSWORD=... npm run smoke
```

Keep backups off the app host (S3 with versioning in the target topology),
retain daily 14 / weekly 8 / monthly 12 unless the owner sets otherwise, and
encrypt at rest — the file contains every tenant's business records and
password hashes.

### Target stack (Postgres + S3)

- RDS automated backups + PITR 7 days, nightly snapshots copied cross-region
  if the owner approves the cost.
- Logical backup before risky migrations:
  `pg_dump --format=custom "$DATABASE_URL" > tectonic-<stamp>.dump`
  and restore with `pg_restore --clean --if-exists` into a scratch database
  first, never straight over production.
- S3 versioning on the uploads bucket; a DB restore without the matching
  files (or vice versa) is a partial restore — record both timestamps.

### Restore drill (weekly, and after any backup change)

1. Pick the newest backup; restore into an isolated environment.
2. Start the app against it; `/api/health` green.
3. Sign in as the demo/smoke owner; open workspace, finance trial balance,
   one invoice and one POS order; totals must match the source of truth.
4. Run `npm run smoke` against the restored instance.
5. Record date, backup stamp, duration, result and who ran it below.
   A backup that has never been restored is a hope, not a backup.

| Date | Backup stamp | Restored to | Smoke | By | Notes |
| --- | --- | --- | --- | --- | --- |
| _pending first drill_ | | | | | |

## 9. Operations

Daily/weekly rhythm:

- Daily: `/api/health`, backup success, disk headroom on app + data volume,
  Ollama model tags vs env, error log scan.
- Weekly: restore drill (§8), dependency/security updates review, screenshot
  set from production for visual regression.
- Monthly: access review (who has owner/admin, demo accounts disabled),
  secret rotation check, cost review (GPU instance is the big line).

Common incidents:

| Symptom | First checks | Action |
| --- | --- | --- |
| App down / 502 | process/container status, port 3000, disk full | Restart once; if it loops, roll back artifact (§7) and read logs before retrying |
| `/api/health` `db:"error"` | `TECTONIC_DATA_FILE` exists, permissions, valid JSON | Restore last verified backup (§8); do not hand-edit the JSON in place |
| `agents:"deterministic-fallback"` | `OLLAMA_URL` set, `curl $OLLAMA_URL/api/tags`, GPU host up | Restart Ollama, re-warm models (§4); product keeps working degraded |
| Login loop / bounce to `/sign-in` | cookie domain vs host, `NODE_ENV`, clock skew | Fix host/cookie config; smoke table shows which routes bounce |
| Smoke fails one module only | route table note (HTTP, landing path, console error) | Treat as a real regression until proven otherwise; `--only <module>` to iterate |
| Screenshots blank/wrong theme | `INDEX.md` notes (`data-theme`, `dir`, landed-on) | Theme/locale are localStorage-driven (`tectonic-theme`, `tectonic-locale`); check the shell honours them |
| Period locked / unbalanced errors | finance close checklist, journal status | Business-rule errors, not outages — route to the accountant flow, never force-post |
| Disk filling | data file + backups + screenshots + logs | Prune per retention (§8); screenshots are regenerable |

Security reminders: secrets only via env/secret store; demo and smoke
accounts disabled or rotated outside demos; OTP `devCode` must never appear
with `NODE_ENV=production`; uploads size-capped and scanned (target);
rate limits on auth and agent routes (today only OTP requests are throttled
in code — 5/hour/email; general auth/agent rate limiting is still target); model output is data that a human
approves — no agent path writes business records directly.
