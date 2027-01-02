# Tectonic performance audit (static, Wave B / B8)

Date: 2026-12-25. Scope: read-only static audit of `apps/web`, `packages/*`,
`design/`, and the on-disk data file size. **No runtime timings were measured**
(no install/build/dev server run, per coordinator rules; the coordinator boots
and measures later). Every number below is a count or byte size taken from the
tree at audit time, while other Wave B streams were still landing, so counts
may drift slightly. Bundle sizes are *source* sizes, not gzipped client JS;
treat them as relative risk, not payload proof.

## Inventory (quantified)

| Metric | Count |
|---|---|
| Routes: `page.tsx` | 102 |
| Routes: API `route.ts` | 20 |
| Layouts | 5 |
| `.tsx` / `.ts` / `.css` files (excl. `node_modules`, `.next`, `_pack_extract` duplicates where noted) | 151 / 105 / 18 |
| `"use client"` files | 46 of 151 `.tsx` (30%) |
| Pages that are themselves client components | 15 of 102 |
| `loading.tsx` / `error.tsx` / `not-found.tsx` | 0 / 0 / 0 |
| `force-dynamic` declarations | 51 files |
| `next/dynamic` / `React.lazy` / `Suspense` files | 0 / 1 / 2 |
| `generateStaticParams` / `revalidate` / React `cache()` | 0 / 0 / 0 |
| Scan calls (`.filter/.find/.map/.reduce/.sort/.some/.every/.forEach`) inside `page.tsx` files | 412 across 55 of 102 pages |
| `store.all('<collection>')` calls in `apps/web` | 60 |
| Barrel imports `@tectonic/<pkg>` (no subpath) | 52 imports in 51 files (vs 29 subpath imports) |
| Files importing `lucide-react` (named imports) | 22 |
| Raw `<img>` tags / `next/image` files | 29 tags in 19 files / 0 |
| `next/font` / webfont `@font-face` in app CSS | 0 / 0 (system stack from tokens, by contract) |
| Data file `data/tectonic.json` | 2,853,625 bytes (~2.7 MiB), 71 collections, 5,063 records |
| Largest collections | journalLines 1,440; stockMoves 655; journalEntries 595; posOrders/posOrderLines/posPayments 276 each |
| `design/screens.json` | 351 KB, 91 screens |
| Public brand assets | mascot.png 584 KB; app-icon.png 5 KB; logo-dark/light.svg 2 KB each |
| Global CSS pulled by root layout | globals.css 0.7 KB + ui.css chain (primitives.css 22 KB + data.css 27 KB) + renderer.css 22 KB + tokens.css 4 KB ≈ 76 KB uncompressed on every route |

Largest page/component sources (client-relevant first): `sales/_client.tsx`
36 KB/637 lines, `inventory/_client.tsx` 31 KB/472, `onboarding/OnboardingClient.tsx`
30 KB/386, `components/Shell.tsx` 30 KB/609 (client, on every tenant route),
`pos/RegisterClient.tsx` 28 KB/480, `purchasing/client.tsx` 26 KB/464,
landing `app/page.tsx` 26 KB/523 (client), `finance/_components/journals-client.tsx`
23 KB/439, `settings/modules/[key]/builder/BuilderClient.tsx` 18 KB/228.
Largest library sources: `packages/ui/src/data.tsx` 57 KB/1,415 lines and
`primitives.tsx` 26 KB/859 (both `"use client"` at file level),
`packages/renderer/src/Block.tsx` 44 KB/1,295 (`"use client"`).
Largest server-only sources (not client bundle, but compile/cold-start weight):
`core/src/seed.ts` 63 KB, `core/src/services/sales.actions.ts` 57 KB,
`purchasing.actions.ts` 48 KB, `reports.actions.ts` 46 KB, `agents/src/onboarding.ts` 41 KB.

## Findings by severity

### High (3)

**H1. Whole-store JSON persistence is O(total data) per mutation, synchronously.**
`packages/core/src/store.ts` (25 lines): `save()` runs
`fs.writeFileSync(tmp, JSON.stringify(this.data))` + rename on every
`withLock` mutation, and `load()` is a synchronous `readFileSync` + `JSON.parse`
of the whole file at first `getStore()`. At today's 2.7 MiB / 5,063 records
that is a ~2.7 MiB stringify+write blocking the Node event loop per action
(POST `/api/action`, every agent apply, every POS sale). Cost grows linearly
with *all tenants'* history, not with the change; journalLines (1,440) and
stockMoves (655) are append-only and will dominate. This is the single
biggest scaling cliff in the app and also serializes all writes behind one
mutex. Fine for demo scale; the Postgres/RLS design in AGENTS.md is the fix,
or as an interim: debounce/coalesce saves, write async, and snapshot only on
interval + shutdown (accepting the durability trade-off explicitly).

**H2. Full-collection scans with no indexes, repeated per page render.**
`Store.all(c, tenantId)` filters the entire collection (all tenants) on every
call; `get/must` linear-search by id. `apps/web` calls `.all()` 60 times, and
55 of 102 pages contain 412 scan calls in total. Worst pages by scan calls:
sales dashboard 30, finance dashboard 22, POS day-end 22, inventory dashboard
22, tenant home 20, customer detail 18. POS day-end alone calls `.all()` on 7
collections, POS register 6, finance dashboard 5. There is no per-tenant
index, no memoization (`cache()` count 0), and `force-dynamic` on 51 files
means none of this is cached between requests. At demo scale (largest
collection 1,440 rows) this is sub-millisecond-to-milliseconds; at 100k
journal lines every dashboard becomes a multi-collection full scan per hit,
multiplied by concurrent users on one event loop already blocked by H1 saves.

**H3. Nested-scan (N+1-shaped) joins in list pages.**
Verified example: `sales/customers/page.tsx` maps over customers and, per
customer, filters all invoices and all orders (plus `outstandingOf` /
`exposureOf` rescans) — O(customers × (invoices + orders)). Similar shape in
`inventory/counts/page.tsx` (per-count `countLines(id)` + filter + reduce
inside the row map) and, by heuristic scan, many `_data.ts`/`_server.ts`
helpers that resolve names per row (`whName`, `userName`, product lookups).
The fix is mechanical and cheap: build `Map` indexes once per render
(several pages already do this correctly, e.g. POS day-end's
`journalNumberOf` map and tenant home's `onHand` map — copy that pattern).

### Medium (6)

**M1. Client boundary is wide at the top, fine at the leaves.**
46 `"use client"` files; 15 pages are wholly client (landing, sign-in/up,
verify, waitlist ×2, 8 settings pages, dev/ui). Settings pages being client
means their data arrives via fetch-after-hydration (loading states are
hand-rolled; there are 0 `loading.tsx` files anywhere, so server pages show
nothing until the full render completes). `Shell.tsx` (30 KB source, client)
wraps every tenant route, so its JS + lucide icons are in every app page's
bundle. Leaf interactive components (`_client.tsx` pattern in
sales/inventory/purchasing/finance) are the right shape; the cost is the
monoliths: sales `_client.tsx` 36 KB and inventory `_client.tsx` 31 KB ship
every drawer/form for the module to every page in that module (7 importers
each), with 0 `next/dynamic` splits anywhere in the repo.

**M2. Renderer + screens.json: 351 KB JSON imported by 7 files, 34 preview routes.**
`design/screens.json` (351 KB, 91 screens) is imported by the 4 module
`_preview.tsx` files (people/manufacturing/projects/service) and 3 dev pages;
34 files import a `_preview`. Because the import is the whole JSON, each
preview route's server bundle carries all 91 screens, and the rendered
`ScreenCfg` is serialized to the client `Block`/`Page`/`Cell` components
(all `"use client"`, Block.tsx 44 KB source). These are render-only modules,
so the cost is real user-facing JS/HTML for placeholder screens. Split
screens.json per module (or load one screen server-side by key and pass only
that cfg), and consider rendering preview blocks server-side where the block
is not interactive.

**M3. Barrel imports defeat tree-shaking confidence; `transpilePackages` on all 9 packages.**
52 barrel imports vs 29 subpath imports. `@tectonic/core`'s index re-exports
store (node:fs), posting, stock, safe-apply, registry, plan — any client file
importing a value from the barrel risks pulling server code into the client
graph (currently only one client file touches core, `reports/ExportButtons.tsx`,
and it is `import type`, which is safe). `@tectonic/ui` index does
`export *` from primitives + data (both client, 83 KB combined source); only
`dev/ui` imports it today, so production pages hand-roll UI instead — meaning
the 49 KB of ui CSS in the root layout (M5) is mostly dead weight on real
routes. `next.config.mjs` transpiles all 9 workspace packages and sets no
`optimizePackageImports` (lucide-react in 22 files is the candidate; named
imports usually tree-shake, but with transpiled source + barrels it should be
verified in the coordinator's build output, not assumed).

**M4. No pagination/virtualization anywhere.**
`pageSize`/`pagination`/`virtual` occurrences: 0/0/0. 35 pages render a
`.map(` with no `slice(0, …)` cap in the file; list pages (invoices, orders,
movements, journals, audit, POS orders) render every matching row into HTML
and, where a client table is used, into serialized props. `slice(0, n)` caps
exist in 42 spots in pages (dashboards mostly — good), but the long-tail
lists are unbounded. First real tenant with a year of invoices/journal lines
gets multi-MB HTML and slow hydration. Add server-side limit+offset (or
cursor) to list queries and render at most ~100 rows by default.

**M5. Global CSS ~76 KB uncompressed on every route, including marketing/auth.**
Root layout imports globals + ui.css (primitives 22 KB + data 27 KB) +
renderer.css (22 KB) + tokens (4 KB) for *all* routes, while route CSS
(landing 26 KB, finance 10 KB, shell module 9 KB, sales/pos/inventory/reports
5–7 KB each) is correctly scoped per segment. Since real pages barely use
`@tectonic/ui` components (1 importer, dev only) and only preview routes use
the renderer, most routes pay for both libraries' CSS. Move ui/renderer CSS
imports into the segments that use them (`[tenant]` layout / preview routes /
dev), keeping tokens+globals at root.

**M6. Images: 584 KB mascot served raw at 32–340 px, no `next/image`, some missing dimensions.** *Mascot part resolved 2027-01-01 (ADR 15): every `mascot.png` is now the `Blobby` component; no image download.*
29 raw `<img>` tags, 0 `next/image`. `mascot.png` (584 KB) is referenced in
13 places including `Shell.tsx` at 32×32 on every tenant page, landing at
56×56 and 340×340, onboarding, waitlist. Every tenant page therefore
downloads a 584 KB PNG for a 32 px avatar (browser-cached after first load,
but first paint of the app shell pays it). Several `<img>` lack width/height
(Shell app-icon, onboarding/preview mascots) → layout shift risk. Fix: ship
resized variants (e.g. 64/128/680 px, WebP) or use `next/image`; add
dimensions everywhere. Logos are 2 KB SVGs — fine. Fonts are a non-issue:
system stack, no webfont fetch, per contract.

### Low (5)

**L1. Landing page is a 26 KB client component** (`app/page.tsx`, 523 lines,
lucide + landing.css 26 KB) — the most-visited, most cacheable page ships
the most JS. Split static sections to server components; keep only the
interactive islands client. Same pattern, smaller, for waitlist/auth pages.

**L2. No streaming/loading UI:** 0 `loading.tsx`, `Suspense` in 2 files.
With `force-dynamic` dashboards doing multi-collection scans (H2), perceived
latency is all-or-nothing. Adding `loading.tsx` per module segment is cheap
and also gives the coordinator a visible signal during boot checks.

**L3. Dev routes ship in the same build:** `/dev`, `/dev/ui` (client, imports
whole `@tectonic/ui` via `import * as`), `/dev/screens/[name]` (imports
renderer + screens.json). Harmless if unreachable in prod, but they inflate
build time and, if deployed, expose the full screen catalogue. Gate behind
`NODE_ENV !== 'production'` or a flag.

**L4. Duplicate pack tree:** `_pack_extract/` duplicates `design/`
(screens.json 351 KB, bundle.css 43 KB, index.d.ts 17 KB). Not imported by
the app (imports resolve to `design/…`), so runtime cost is zero; cost is
repo/build-context size and grep noise. Delete or gitignore once the pack is
fully absorbed.

**L5. Agent/service modules are large single files** (sales.actions 57 KB,
purchasing 48 KB, reports 46 KB, onboarding agent 41 KB, change agent 40 KB,
assistant 35 KB, safe-apply 35 KB). Server-only, so no client cost; the risk
is cold-start parse time for API routes that import the action registry
(all actions in one graph via `actions.ts`) and reviewability. Split by
entity when touched; measure route cold start at boot before optimizing.

## What is already good (keep)

- Leaf-level client components (`_client.tsx` beside server pages) in the
  five real modules; server pages do data shaping, clients do interaction.
- Only one client file imports from core, and it is type-only.
- Named lucide imports everywhere (no `import * as icons`); the only
  namespace imports are React and the two dev pages.
- Dashboard `slice(0, n)` caps (42 in pages) and several `Map`-index joins.
- No webfont loading, SVG logos, route-scoped CSS for modules, no heavy
  third-party deps (root deps: next, react, zod, lucide-react only).
- Atomic tmp+rename save (correctness) even though the write itself is H1.

## Ranked fixes (impact / effort)

| # | Fix | Impact | Effort | Addresses |
|---|---|---|---|---|
| 1 | Debounce/async store saves (coalesce writes, `fs.promises`, flush on shutdown); plan Postgres migration as the real fix | High — removes event-loop block per mutation | S (interim) / L (Postgres) | H1 |
| 2 | Per-tenant + by-id in-memory indexes in Store (`Map<tenantId, Map<id, rec>>` per collection), maintained on insert/remove; `all()`/`get()` become O(tenant) / O(1) | High — every page | M | H2, H3 |
| 3 | Replace nested filter-in-map joins with one-pass `Map` indexes (customers, counts, name resolvers in `_data.ts`) | High on list pages | S | H3 |
| 4 | Server-side pagination (default limit 100) on invoices/orders/journals/movements/audit/POS orders + row-count display | High at real data volume | M | M4, H2 |
| 5 | Resize mascot (64/128/680 WebP) or `next/image`; add width/height to all `<img>` | Medium — 584 KB off first app paint | S | M6 |
| 6 | Move ui.css/renderer.css out of root layout into segments that use them | Medium — ~71 KB CSS off most routes | S | M5, M3 |
| 7 | Split `screens.json` per module / pass single-screen cfg; server-render non-interactive preview blocks | Medium on 34 preview routes | M | M2 |
| 8 | `next/dynamic` for module drawers/forms inside sales/inventory `_client.tsx` monoliths; split Shell palette | Medium JS per module page | M | M1 |
| 9 | Convert settings pages to server components + client islands (kill fetch-after-hydration); add `loading.tsx` per segment | Medium perceived latency | M | M1, L2 |
| 10 | Landing page server/static split; gate `/dev/*` in production; delete `_pack_extract/` | Low–medium | S | L1, L3, L4 |
| 11 | Prefer subpath imports over `@tectonic/*` barrels in client-reachable code; add `optimizePackageImports: ['lucide-react']` and verify in build output | Low until verified | S | M3 |

## Suggested boot-time measurements for the coordinator

1. `next build` route table: First Load JS per route — check `/[tenant]/*`
   (Shell + module client), `/` (landing), preview routes (renderer +
   screens.json), `/dev/ui`.
2. Time POST `/api/action` (a POS sale and a journal post) against the
   current 2.7 MiB data file; repeat after artificially inflating
   journalLines ×10 to expose H1/H2 slope.
3. Dashboard TTFB for sales/finance/POS day-end at current data size.
4. Confirm lucide tree-shaking in the client bundle (search build output for
   unused icon names) before/after `optimizePackageImports`.
