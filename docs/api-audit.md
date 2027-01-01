# API registry audit (Phase B, A15)

Read-only audit of the action registry, `act()` call sites, API route handlers,
and page-route inventory. Method: static trace of every registered handler
(including same-file and imported helpers it delegates to — `auth.ts`,
`packages/agents/src/{assistant,import,installer}.ts`, posting/stock engines),
plus grep inventories of `apps/web`. No code was changed; no build/test run.

> **Wave B recheck (2026-12-25, docs accuracy pass).** The counts and gap
> text below are the Phase B snapshot; several gaps have since been fixed
> in code and the registry has grown. Current state, verified by static
> trace of the same files:
>
> - Registered actions: **119** (111 from the 10 module registries —
>   finance is now 13 and onboarding registers 6 including the
>   `agent.onboard`/`agent.plan`/`agent.applyPlan` aliases — plus 3 inline
>   and 5 aliases in `actions.ts`). API route handlers still 20; page
>   routes still 102. The `act()` call-site counts below were not
>   re-audited in this pass.
> - **Fixed since the snapshot:** G1 (`onboardApplyPlan` no longer forwards
>   client-supplied tenant/user identity; installer derives it from the
>   session ctx), G2 (transcribe requires a session, 401 otherwise, and
>   caps content-length at 25 MB), G3 (`agent.dismissAction` and the
>   `create_task` approve branch are permission-checked), G4
>   (`agent.pendingActions` filters to owner/manager or the card creator),
>   G5 (fallback counts are permission-filtered; `agent.chat` writes an
>   audit row), G9 (`store.all`/`store.get` with an empty-string tenantId
>   now match nothing — fail-closed), and the `agent.importPreview` part
>   of G6 (requires `inventory:create`) and the `auth.signOut`/`agent.chat`
>   parts of G7 (both audited).
> - **Still open:** G6 for `notifications.list`/`markAllRead` (tenant+user
>   scoped, low impact), G7 for `auth.requestOtp` (OTP insert unaudited;
>   requests are throttled to 5/hour/email), G8 (session-only gating on
>   `POST /api/import/upload` and spec reads; upload still writes no audit
>   row), G10 (`/api/health` public, discloses model names). Tenant
>   isolation is still application-level filtering over the embedded JSON
>   store; Postgres RLS remains shipped-but-not-live (see README).
>
> Read every "HIGH/MEDIUM" heading below through this recheck: G1–G5 and
> G9 describe the snapshot, not the current code.

## Counts

| Measure | Count |
|---|---|
| Registered actions (`ACTIONS`, `packages/core/src/actions.ts:17-24`) | **115** |
| Actions checked (wired / permission / audit / tenant) | **115 / 115** |
| Duplicate/shadowed action keys across module registries | 0 |
| Actions with an explicit permission check in-handler | 97 |
| Public-by-design actions (no permission check, see §3) | 8 |
| Authenticated but no/partial permission check (gaps G3–G6) | 7 (+3 aliases) |
| Mutating actions writing an `audit()` row | all except G7 |
| `act()` literal call sites in `apps/web` | 60 (55 distinct actions) |
| Dynamic `act(action, …)` sites, feeds traced to literals | 5 sites, all feeds registered |
| Unregistered actions called from `apps/web` | **0** |
| API route handlers (`apps/web/app/api/**/route.ts`) | 20 |
| Page routes expected (docs/05 §4) | 91 |
| Page routes found for those | 90 literal + 1 via dynamic segment = 91 functional |
| Page routes present (`page.tsx`) | 102 (20 extra vs docs/05 §4, §6) |

Registry composition: 107 actions from the 10 module registries
(waitlist, settings incl. `auth.*`, onboarding, agent, finance, inventory,
sales, purchasing, pos, reports — all 10 imported and spread at
`packages/core/src/actions.ts:1-10,18`), 3 inline
(`notifications.list`, `notifications.markAllRead`, `agent.pendingActions`,
`actions.ts:13-15`), 5 aliases (`agent.rejectAction`, `agent.ask`,
`assistant.ask`, `reports.arAgeing`, `import.run`, `actions.ts:19-23`).
Every alias target exists. No module registry is left unwired.

## 1. Per-module verdict

Permission = `requireCan`/`can` gate in handler or its delegate; Audit =
`audit()` on mutation (reads correctly unaudited); Tenant = all reads/writes
scoped by `ctx.tenantId` (session-derived, `apps/web/lib/session.ts` —
membership must be `active` and match the session tenant), forged ids resolve
via `store.must(coll, id, ctx.tenantId)` → `NOT_FOUND`
(`packages/core/src/store.ts:15`).

| Module (file) | Actions | Permission | Audit (mutations) | Tenant-scoped |
|---|---|---|---|---|
| finance (`services/finance.actions.ts:461`) | 12 | ✓ all (`finance.<entity>`) | ✓ 10/10 | ✓ |
| inventory (`services/inventory.actions.ts:488`) | 10 | ✓ all | ✓ 8/8 | ✓ |
| sales (`services/sales.actions.ts:588`) | 14 | ✓ all (`requireSales`, `:40`) | ✓ 14/14 | ✓ |
| purchasing (`services/purchasing.actions.ts:721`) | 15 | ✓ all | ✓ 15/15 | ✓ |
| pos (`services/pos.actions.ts:473`) | 5 | ✓ all (coarse `pos`) | ✓ 5/5 | ✓ |
| reports (`services/reports.actions.ts:614`) | 10 | ✓ all (`reports`) | ✓ 5/5 | ✓ (`catalogue` static, n/a) |
| settings (`services/settings.actions.ts:318`) | 19 | ✓ all (`settings` view/edit; `changePlan` owner/`settings.approve`, `:302`) | ✓ 8/8 | ✓ |
| auth (in settings registry, delegate `services/auth.ts`) | 8 | 3 gated (`invite`/`removeUser`/`changeRole`: `settings.edit`, `auth.ts:163,184,199`); 4 public; `signOut` self-only | sign-in/up/verify ✓ (`auth.ts:50,130`); OTP-request/sign-out ✗ (G7) | ✓ |
| agent (`services/agent.actions.ts:323`) | 10 | 7 ✓; `dismissAction`, `importPreview`, `chat` partial/none (G3–G5) | ✓ except `chat` conversation writes (G7) | ✓ |
| onboarding (`services/onboarding.actions.ts:21`) | 3 | public by design; `applyPlan` trusts client identity (G1) | `applyPlan` ✓ (`installer.ts:389`); turn/plan read-only | n/a → creates tenant (G1) |
| waitlist (`services/waitlist.actions.ts:132`) | 1 | public by design | ✓ | fixed waitlist tenant |
| inline + aliases (`actions.ts:13-23`) | 8 | `notifications.*`/`pendingActions` none (G6); aliases inherit target | `markAllRead` ✓ | ✓ |

Notes on weaker-but-present gates (not counted as gaps): `finance.postJournal`
needs only `finance.journal:edit`, not `approve`
(`finance.actions.ts:318`); `inventory.postCount` accepts `approve` **or**
`edit` (`inventory.actions.ts:298`); `reports.runScheduled` mutates under
`reports:view`, `toggle/deleteScheduled` under `reports:create`
(`reports.actions.ts:567,578,592`); `sales` gates also pass with a `finance`
grant (`sales.actions.ts:40-43`); `agent.change/publishChange/restoreSpec`
pass with `settings:edit` **or** module `edit`
(`agent.actions.ts:61-64`); `settings.exportAudit` passes with
`settings:view` (`settings.actions.ts:265,286`).

## 2. Gaps

### G1 — HIGH: `onboard.applyPlan` trusts client-supplied tenant/user identity
Public (guest) action: `apps/web/app/api/action/route.ts:11` allow-list,
also `POST /api/agent/apply-plan` with guest ctx. The handler forwards
`input.userId`, `input.ownerUserId`, `input.tenantId`, `input.slug`
(`services/onboarding.actions.ts:41-52`) into the installer, which
(a) reuses any named tenant that has no modules yet and overwrites its
name/settings/installed modules (`packages/agents/src/installer.ts:192-195,236-244`),
and (b) grants **owner** membership to any named existing user
(`installer.ts:279-290`) — with no check that the caller is that user or a
member of that tenant. A guest who learns a draft tenant id / user id
(UUIDs, so not enumerable, but they travel in URLs/responses) can hijack the
draft workspace or attach an arbitrary user as owner. Fix direction: ignore
`tenantId`/`ownerUserId` from input; derive both from the session ctx only,
and require a session for the reuse path.

### G2 — HIGH: `POST /api/agent/transcribe` is unauthenticated and spends the server's Whisper key
`apps/web/app/api/agent/transcribe/route.ts:9-32` never calls `getSession()`;
anyone can POST audio and have it forwarded to `WHISPER_URL` with
`Authorization: Bearer $WHISPER_API_KEY` (`:24-26`). Unlike the other agent
routes it has no 401 gate. (Onboarding voice may need guest access — if so,
rate-limit/size-cap it; currently neither.)

### G3 — MEDIUM: `agent.dismissAction` (+ alias `agent.rejectAction`) has no permission check
`services/agent.actions.ts:299-305`: any authenticated role (viewer, cashier)
can dismiss any pending action card in the tenant. Tenant-scoped and audited,
but approval of the same cards is permission-checked per kind
(`agent.actions.ts:235,255,272,281`) — dismissal should be too. Same class:
the `create_task` branch of `agent.approveAction` (`agent.actions.ts:263-270`)
is the only approve branch with no `can()` check.

### G4 — MEDIUM: `agent.pendingActions` exposes all pending cards to any role
`packages/core/src/actions.ts:15`: no permission check, not filtered by
user — a viewer/cashier sees every pending PO/invoice/journal card payload
in the tenant. Tenant-scoped only.

### G5 — LOW: `agent.chat` (+ `agent.ask`/`assistant.ask`) has no module gate of its own
`services/agent.actions.ts:208-222`. Data tools inside `assistantChat` do gate
per module (`packages/agents/src/assistant.ts:52-53`, FORBIDDEN → refusal
reply), but the fallback reply discloses tenant-wide counts of
products/customers/invoices to any authenticated role
(`assistant.ts:412-415`), and conversation/message rows are written with no
`audit()` row (proposed action cards are audited, `assistant.ts:267`).

### G6 — LOW: `notifications.list` / `notifications.markAllRead` / `agent.importPreview` have no permission check
`actions.ts:13-14`, `agent.actions.ts:334-340`. Notifications are
tenant+user scoped and `markAllRead` is audited, so impact is minimal;
`importPreview` only echoes the caller's own CSV mapping back. Listed for
completeness against the "every action permission-checked" bar.

### G7 — LOW: unaudited mutations — `auth.requestOtp`, `auth.signOut`, `agent.chat` writes
`services/auth.ts:77-88` (OTP insert), `auth.ts:148-160` (session revoke;
`auth.signOut` action at `settings.actions.ts:323`), `agent.actions.ts:213-220`
(conversation/message inserts). AGENTS.md golden rule 6: every mutation
audited. All other mutating actions traced write `audit()`.

### G8 — MEDIUM: API routes gated by session only, no permission check
- `POST /api/import/upload` (`apps/web/app/api/import/upload/route.ts:22-38`):
  any authenticated role can upload ≤20 MB CSV, stored verbatim in `files`
  with tenant scope; no `inventory:create` check (the import action itself
  checks, `packages/agents/src/import.ts:222`), and no audit row.
- `GET /api/specs/[module]` and `GET /api/specs/[module]/versions`
  (`apps/web/app/api/specs/[module]/route.ts:20-23`,
  `.../versions/route.ts:20-29`): any authenticated role reads the full
  module spec and version history. Tenant-scoped; write paths
  (`restore`, `POST versions`) delegate to permission-checked
  `agentRestoreSpec`/`agentPublishChange`. Decide if spec read should need
  `settings:view`.
- `POST /api/agent/import` preview branch (`apps/web/app/api/agent/import/route.ts:23-27`):
  session-gated, preview echoes caller's CSV only — same class as G6.

### G9 — LOW: `store.all`/`store.get` treat empty tenantId as "all tenants"
`packages/core/src/store.ts:13-14`: `tenantId ? filter : unfiltered`. The
guest ctx uses `tenantId:''` (`api/action/route.ts:16`, agent onboard/plan/
apply-plan routes). Today the public actions don't call these helpers with
the guest ctx, so nothing leaks — but any future public action that does
would read cross-tenant. Fail-closed (empty string matches nothing) would
remove the footgun. Related: tenant isolation is application-level `WHERE`
filtering only — CONTRACTS.md accepts this for the embedded store, but it is
weaker than AGENTS.md golden rule 3 (Postgres RLS), which remains unbuilt.

### G10 — LOW: `/api/health` public and discloses model inventory
`apps/web/app/api/health/route.ts:4-10` returns db status, Ollama status and
installed model names unauthenticated. Fine for a health check; trim `models`
if that matters.

## 3. Public surface (by design, verified)

`POST /api/action` allow-list (`route.ts:11`): `auth.signIn`, `auth.signUp`,
`auth.requestOtp`, `auth.verifyOtp`, `waitlist.join`, `onboard.turn`,
`onboard.plan`, `onboard.applyPlan` — all 8 are registered; every other
action 401s without a session, unknown actions 404 (`route.ts:9-13`).
Session tokens never return in action bodies (`settings.actions.ts:317-322`
`stripToken`); cookie is httpOnly (`apps/web/app/api/auth/_lib.ts:5-6`).
Guest ctx is `viewer` with no permissions, so even a public action that
checked permissions would fail closed — except G1, which checks nothing.

## 4. `act()` call-site resolution

60 literal calls, 55 distinct actions, **all registered**. The 5 dynamic
sites and their literal feeds, all registered:

| Dynamic site | Feeds |
|---|---|
| `settings/company/shared.tsx:27` (`useLoad`) | `settings.company/users/roles/branding/modules/integrations/audit/billing` (8 pages) |
| `finance/_components/journals-client.tsx:120` | `finance.saveJournalDraft/submitJournal/approveJournal/postJournal/reverseJournal` (`:298-323`) |
| `finance/_components/close-client.tsx:44` | `finance.lockPeriod/closeTaskUpdate` (`:80,133,148`) |
| `purchasing/client.tsx:47` (`ActionButton`) | `purchasing.approveRequisition/submitPo/approvePo/awardRfq/matchBill/payBills` (page props) |
| `sales/_client.tsx:20` (`run`) | 12 `sales.*` literals (`:114-522`) |

Non-`act()` client calls: `/api/auth/{sign-in,otp,verify,sign-up,sign-out}`,
`/api/agent/chat` (Shell dock), `/api/reports/[key]?format=csv` (export
links) — all exist. Registered-but-never-called-from-web actions are mostly
aliases/read queries (`reports.get`, `reports.catalogue`,
`reports.dashboardMetrics`, `finance.getTrialBalance`,
`inventory.getStockLevels/getReorderSuggestions`, `agent.import`,
`auth.signIn/signUp/requestOtp/verifyOtp/signOut/changeRole/removeUser`,
`settings.inviteUser/updateMembership/updateRolePermissions`,
`purchasing.rejectRequisition/rejectPo`, `agent.dismissAction`,
`agent.ask`, `assistant.ask`, `reports.arAgeing`, `reports.schedule`,
`import.run`) — reachable via `/api/action` regardless; several duplicate a
called action under a second name.

## 5. API route inventory (20) and auth gating

| Route | Methods | Gate |
|---|---|---|
| `/api/action` | POST | session, except 8 public actions (§3) |
| `/api/agent/onboard`, `/api/agent/plan`, `/api/agent/apply-plan` | POST | guest allowed (G1 for apply-plan) |
| `/api/agent/chat` (incl. approve/dismiss card), `/api/agent/change`, `/api/agent/import` | POST | session 401; delegate permission checks (G3/G5/G8 apply) |
| `/api/agent/transcribe` | POST | **none (G2)** |
| `/api/auth/sign-in`, `/sign-up`, `/otp`, `/verify` | POST | public by design |
| `/api/auth/sign-out` | POST | token-scoped, no session needed |
| `/api/auth/invite` | POST | session 401 + `settings:edit` in `inviteUser` |
| `/api/import/upload` | POST | session only (G8) |
| `/api/reports/[key]` | GET | session 401 + `reports:view` in `getReport`; tenant from session, not URL |
| `/api/specs/[module]` | GET | session only (G8) |
| `/api/specs/[module]/versions` | GET/POST | GET session only (G8); POST permission-checked delegate |
| `/api/specs/[module]/restore` | POST | session + permission-checked delegate |
| `/api/health` | GET | public (G10) |

Vs docs/07-api.md + CONTRACTS.md route list: **missing**
`POST /api/agent/actions/:id/approve` (folded into `/api/agent/chat` body
flags), `GET /api/files/:id`, `POST /api/cron/scheduled-reports` (scheduled
reports therefore only run manually via `reports.runScheduled`).
**Extra** vs docs/07 but in CONTRACTS.md: `/api/action`, `/api/auth/*` (6).
No undocumented routes. Note docs/07 also specifies SSE streaming for agent
routes; only `/api/agent/onboard` streams (opt-in), the rest return JSON —
behavioural drift, not an auth gap.

## 6. Page-route inventory vs docs/05 §4

Expected 91 distinct routes in §4 (86 module screens incl. finance/marketing;
POS payment/complete/customer are steps of `/[tenant]/pos/register`, not
routes). Found 90 as literal `page.tsx`; the one literal miss,
`/[tenant]/reports/pnl`, is served by `/[tenant]/reports/[key]`
(`pnl` handled at `reports/[key]/page.tsx:12`), so **0 functionally
missing**. Onboarding steps are served by `/onboarding/[step]`.

20 extra pages not in docs/05 §4: `/[tenant]` (home, in CONTRACTS.md),
`/[tenant]/inventory/counts`, `/[tenant]/inventory/transfers`,
`/[tenant]/pos`, `/[tenant]/pos/shifts`, `/[tenant]/purchasing/receipts`,
`/[tenant]/purchasing/rfqs`, `/[tenant]/reports/[key]`,
`/[tenant]/reports/import`, `/[tenant]/sales/invoices/[id]`,
`/[tenant]/settings/modules/[key]`, `/dev`, `/dev/screens`,
`/dev/screens/[name]`, `/dev/ui` (CONTRACTS.md), `/onboarding`,
`/onboarding/[step]` (CONTRACTS.md), `/sign-in`, `/sign-up`, `/verify`
(CONTRACTS.md). All extras are list/index, auth, dev, or contract routes —
no orphan module screens. (Page-level permission rendering was out of
scope; data mutations all flow through the audited actions above.)

## 7. Summary

The registry is fully wired (115/115 at snapshot time; 119 registered at
the Wave B recheck, no duplicates found then, no dead `act()` calls) and
the core ERP modules are uniformly permission-checked, audited, and
tenant-scoped. At snapshot time the real exposure was at the edges: guest
`onboard.applyPlan` trusting client-supplied identity (G1),
unauthenticated transcribe spending the server key (G2), agent-card
dismissal/listing without permission checks (G3/G4), and session-only
gating on import upload + spec reads (G8). Per the recheck at the top,
G1–G5 and G9 are fixed; G8 (plus low-impact G6/G7 remainders and G10) is
what remains.
