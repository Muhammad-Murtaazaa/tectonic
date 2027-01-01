# FIX-A — core guard / dry-run / risk classification

Scope owned: `packages/core/src/safe-apply.ts`, `packages/core/src/safe-apply.test.ts`,
`packages/agents/src/change.ts` (risk classification only), this report.
No deploy, no push, no commit. Base commit 79e0b70.

## Claims verified (before fix)

Reproduced against the pre-fix code with a finance spec whose usage showed
1,806 existing invoice records:

- Add required field, no default: `ruleGuardCheck(...)` → `[]`,
  `dryRun(..., { usage })` → `ok: true`. **Claim (a) confirmed.**
- `replace /settings/currency PKR→AED` and
  `replace /settings/valuation_method fifo→standard`: guard → `[]`;
  agent `deterministicChange("Set currency to AED")` → patch, `risk: "low"`,
  diff claiming "existing records are unchanged". **Claim (b) confirmed.**

## Root causes

(a) Three stacked holes, not one:

1. Training validation calls `dryRun(patch, spec, { usage })` with no
   store/ctx (`packages/training/src/gen-change.ts`, `validate.ts`), and the
   dry run only sampled records when a store+ctx were present — usage was
   ignored entirely on that path.
2. The guard's add-field path never consulted usage at all. Usage is keyed
   per existing field, and a brand-new field has no entry, so the entity's
   record count was never derived (it is available from sibling fields'
   totals). The `required: true` toggle path had `TRAP_REQUIRED_WITH_NULLS`;
   the add path had nothing.
3. On the live path, spec entity tables are snake_case (`sales_orders`,
   `custom_records`, `journal_entries`) while store collections are
   camelCase (`salesOrders`, …). `fieldUsage` and the dry-run sampler read
   `store.data[e.table]` verbatim, silently sampling **zero rows** for those
   entities — so even propose/commit could pass a required-field add over
   existing records for most non-`products`/`invoices`-style tables.
   Also, a required field *with* a default failed the store dry run
   (default was not treated as backfill), the inverse bug.

(b) Settings replace in the guard only checked existence + value kind.
`currency`/`base_currency`/`valuation_method`/`costing_method` were ordinary
settings, and the agent's generic setting grammar labelled every setting
change low-risk. `validatePatch` (model patches) had no check either.

## Fixes

### `packages/core/src/safe-apply.ts`

- `entityRecordCount(usage, ent)`: entity record total inferred from sibling
  fields' usage totals. Add-field path: `required: true` + no usable
  default + records > 0 → `TRAP_REQUIRED_WITH_NULLS` with the record count
  and the safe alternatives (optional, or default to backfill). Same code as
  the existing required-toggle trap.
- Required-toggle path: a usable default now satisfies the trap (backfill);
  a field added earlier in the same patch (add optional → make required)
  counts every existing record as a null. Clearing a required field's
  default over existing nulls (add required+default → null the default)
  also traps. Usable default = not `undefined`/`null`/`''` (0/false count).
- `rowsForEntity(store, tenantId, e)`: resolves snake_case spec table to the
  camelCase store collection; `customRecords` rows scoped by entity marker.
  Used by both `fieldUsage` and the dry-run sampler.
- Dry run: required-without-default is checked over **all** records, not
  just the 200-row sample (type checks stay sampled); a usable default
  backfills, so required+default passes. Usage-only dry runs now fail via
  the guard, which is what training validation exercises.
- `HIGH_IMPACT_SETTING` / `isHighImpactSetting` (exported): keys ending in
  `currency`/`base_currency`, or `(stock_|inventory_)?(valuation|costing)(_method)?`.
  Settings replace that actually changes such a key →
  `TRAP_CURRENCY_CHANGE` / `TRAP_COSTING_CHANGE` with a migration/accountant
  explanation. Same-value replace still passes.

### `packages/agents/src/change.ts` (risk classification only)

- Same `HIGH_IMPACT_SETTING` pattern (duplicated deliberately to avoid an
  agents→core runtime import; cross-referenced in both files — keep in sync).
- `settingPatch`: high-impact change → `question`, never a patch.
- `deterministicChange`: early question gate for phrasings the setting
  grammar misses ("switch currency to USD", "currency AED kar do",
  "valuation method should be standard"). Adding a currency *field* is not
  caught. Same-value requests fall through to the existing "already X" reply.
- `validatePatch`: model patches changing a high-impact setting are rejected
  (proposeChange then falls back to the deterministic question).
- Required-field add: risk `low` → `medium`, and the diff no longer claims
  "Existing records keep working" — it says existing records start empty and
  a default/backfill is needed if any exist. The agent cannot see record
  counts; the core guard/dry run makes the final call.

## Behaviour after fix

| Case | Before | After |
|---|---|---|
| Add required, no default, 1,806 records (usage) | guard `[]`, dry-run ok | `TRAP_REQUIRED_WITH_NULLS`, dry-run fails |
| Add required + default, records exist | store dry-run failed | passes (default = backfill) |
| Add required, no default, empty table | passed | passes |
| Make field required over nulls | trap | trap (unchanged); with default set first, passes |
| Add optional → required in one patch | passed | trap |
| Currency PKR→AED / base_currency→USD | low-risk patch | guard refuses; agent asks question |
| Valuation/costing method change | low-risk patch | guard refuses; agent asks question |
| Label rename / ordinary setting | low-risk patch | unchanged |

## Tests

New `describe` block in `safe-apply.test.ts` (12 tests): all rows of the
table above, both two-step bypasses, snake_case-table store resolution,
agent question classification (5 phrasings), `validatePatch` rejection,
required-add medium risk + honest diff, harmless label/setting still pass.
One pre-existing test expectation updated: the store required-field case is
now caught by the guard (`TRAP_REQUIRED_WITH_NULLS`) before record sampling
(`DRY_RUN_RECORDS`) — same rejection, earlier.

- `npx vitest run packages/core packages/agents` → 165/165
- Full suite `npx vitest run` → **293/293** (11 files, incl. training:
  regenerated examples still validate 100% — the generator retries/skips
  candidates the guard now rejects)
- `npx tsc --noEmit` → clean
- `npm run eval -- --suite change` → PASS (trapRejection 60/60,
  validChangeSuccess 1, questionRateOnClear 0)

## Notes for other owners / integrator

- **Dataset files still contain the bad examples.** The generator will now
  reject/skip them on regeneration (training tests prove regenerated data
  validates), but `packages/training/data/**` was not touched here —
  regenerate or filter before training. The 98 required-field and 14
  currency/costing examples should disappear or be relabelled
  question/refuse on regeneration; verify counts after regen.
- **Default = backfill is an assumption now encoded in guard+dry run.**
  Nothing in `commitPatch`/`commitSpec` writes the default into existing
  records; readers/forms must treat `field.default` as the value for
  records missing it. If that is not true in the renderer/services, either
  add backfill-on-publish or tighten the guard to refuse required adds
  outright. Flagged, not changed (outside owned files).
- Guard can only trap the required-add when record counts are known (usage
  supplied, or store+ctx via propose/commit/dry run). A bare
  `ruleGuardCheck(patch, spec)` with neither still passes it — by design,
  it has no data; all production/training callers supply one or the other.
- `fiscal_year_start_month` changes are similarly high-impact but were out
  of scope; consider adding to `HIGH_IMPACT_SETTING` in a follow-up.
- Parallel agents were editing `packages/training/src/*` and
  `packages/eval/src/*` concurrently; those diffs are not part of FIX-A.

## Deploy recommendation (flag only — not deployed)

**Yes, deploy this to the live demo later, with the next regular deploy.**
It is a safety fix on the live propose/commit path (hole 3 above means the
demo could publish a required field over existing sales orders / journal
entries today, and a currency switch as a low-risk patch). Risk of the fix
itself is low: full suite + change eval green, behaviour only tightens
refusals/questions, and the one loosening (required+default now passes) is
the documented backfill path. No data migration needed. Verify after deploy
with one required-field proposal on an entity with records (expect refusal
with count) and one currency-change request (expect a question).
