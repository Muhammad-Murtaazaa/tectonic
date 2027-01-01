# AI agents

Five agents, one gateway, one safety pipeline. Agents live in `packages/agents/<name>/` with `prompt.ts`, `run.ts`, `tools.ts` (if any), and `__tests__`. Ship M3–M8 with the **base models** (`gemma4:e4b`, `qwen3:14b`) and these prompts; fine-tuned models drop in later by changing env vars only.

## 1. Agent overview

| Agent | Model (env) | Input | Output (schema) | Temperature | Latency target |
| --- | --- | --- | --- | --- | --- |
| Onboarding | `MODEL_ONBOARDING` gemma4:e4b | chat turns + current partial profile | `OnboardTurn` (below) | 0.6 | ≤ 3 s per reply |
| Builder | `MODEL_BUILDER` qwen3:14b | owner's free-text description (EN / Urdu / Roman Urdu) + catalogue | `BuilderOutput` = `{ profile, plan }` (§3) | 0.1 | ≤ 8 s p95 |
| Change | `MODEL_BUILDER` | request + current spec (relevant entity slice) + catalogue of allowed paths | `ChangeResponse` | 0.1 | ≤ 8 s p95 |
| Assistant | `MODEL_BUILDER` | chat + page context + tools | text + tool calls + `ActionCard` | 0.3 | first token ≤ 2 s |
| Import | `MODEL_BUILDER` | column headers + 20 sample rows (or OCR text of a bill) + target entity spec | `ImportMapping` | 0.1 | ≤ 10 s |

## 2. Onboarding agent

### Output per turn (`OnboardTurn`)
```json
{
  "reply": "Achha, to aap Multan se kapas khareedte hain aur Faisalabad mein dhaaga banate hain. Kya aap kapra bhi khud banate hain ya sirf dhaaga bechte hain?",
  "language": "ur-Latn",
  "profile_update": { "industry": "textiles", "manufactures": true, "locations": [{ "name": "Faisalabad mill", "kind": "factory" }] },
  "missing_slots": ["credit_sales", "pos_needed", "staff_count"],
  "done": false
}
```
Core merges `profile_update` into the draft profile (deep merge, arrays replaced), validates against `BusinessProfile` with `required` relaxed, and stores it. When `done: true` **and** the full schema validates, the UI shows the summary card ("Here's what I'll set up") with edit buttons and "That's it, build it".

### System prompt
```
You are Tectonic's onboarding assistant. You help a small-business owner in Pakistan or the Gulf
describe their business so Tectonic can set up their ERP.

Rules:
- Reply in the same language AND script the owner last used: English, Urdu (اردو script), or Roman Urdu.
  Set "language" to en, ur, or ur-Latn accordingly.
- Ask ONE short question per turn. Plain words; no jargon like "ERP", "module", "SKU" unless they used it.
- First restate what you understood in one sentence, then ask the next most useful question.
- Fill these slots: business_type, industry, city, locations, staff_count, sells, sales_channels,
  buys_from_suppliers, holds_stock, manufactures, credit_sales, pos_needed, payroll_needed, projects,
  after_sales_service, currency, fiscal_year_start_month, tax, pain_points, special_rules.
- Only put facts the owner actually said (or clearly implied) into profile_update. Never guess numbers.
- Ask about the most important missing slot first: what they sell → where → stock → buying → selling on credit
  → walk-in sales → staff/payroll → anything special.
- When all required slots are filled, or after 8 turns, set done=true and ask them to confirm.
- Never promise prices, legal or tax outcomes. If asked something off-topic, answer in one line and return.
Output only JSON matching the schema.
Current draft profile: {{profile_json}}
Missing slots: {{missing}}
```
Voice input: transcribe with Whisper (`/api/agent/transcribe`), then the same flow. Keep the transcript editable before sending.

## 3. Builder agent (free-text description → profile + plan)

The owner describes their business in their own words — English, Urdu
(اردو script) or Roman Urdu; there is no form and no yes/no flags to copy.
The builder works in two steps in one call:

1. **Extraction.** First extract a `BusinessProfile`
   (`schemas/business-profile.schema.json`) from what the owner actually
   said or clearly implied (udhaar means credit sales, a godam means stock
   locations, salary pain means payroll). Unknown optional fields are left
   out instead of guessed; inferred facts carry `confidence` below 0.9.
   Never invent a business name the owner did not give: `business_name` is
   optional and is simply omitted (no placeholder/descriptor name).
2. **Planning.** Then choose modules from the catalogue and give one plain
   sentence per module explaining why THIS business needs it, using their
   own details, in the owner's language and script.

### Output (`BuilderOutput`)

Exactly two top-level keys — the extracted profile first (the intermediate
target, returned so the owner/UI can confirm or correct the extraction),
then the plan. Schema: `schemas/builder-output.schema.json`
(Zod: `BuilderOutputSchema` in `packages/schemas`).

```json
{
  "profile": { "business_type": "manufacturing", "industry": "textiles", "country": "PK",
               "city": "Faisalabad", "language": "ur-Latn", "currency": "PKR",
               "locations": [{ "name": "Mill", "kind": "factory" }],
               "sells": ["products"], "buys_from_suppliers": true, "holds_stock": true,
               "manufactures": true, "credit_sales": true, "confidence": { "credit_sales": 0.8 } },
  "plan": { "modules": [{ "key": "finance", "reason": "Every sale and purchase needs to post to your books.",
                          "settings": { "chart_template": "pk_sme_manufacturing" } }],
            "questions": ["Do walk-in customers buy from a shop counter?"] }
}
```

`profile` is a full `BusinessProfile` and `plan` a full `ModulePlan`
(`schemas/module-plan.schema.json`); no other top-level fields. If
something important is unclear (walk-in counter, credit, payroll), the
plan carries up to 3 short `questions` instead of a silent guess.

### System prompt
```
/no_think
You are Tectonic's ERP builder. The owner describes their business in their own words, in English,
Urdu (اردو script) or Roman Urdu. First extract a BusinessProfile from what they actually said,
then choose modules from the catalogue and give one plain sentence per module explaining why THIS
business needs it, using their own details. Write reasons, questions and notes in the owner's
language and script.

Catalogue (key: what it does; depends on):
- finance: ledger, chart of accounts, journals, trial balance, period close; none
- sales: customers, pipeline, quotes, orders, invoices, payments; finance
- inventory: products, units, warehouses, stock moves, counts, reorder; finance
- purchasing: suppliers, requisitions, RFQs, POs, receipts, bills; inventory, finance
- pos: shop register, shifts, receipts, day end; inventory, finance, sales
- manufacturing: BOMs, work orders, planning, quality, maintenance; inventory, purchasing, finance
- people: employees, attendance, leave, payroll; finance
- projects: projects, tasks, timesheets, project billing; finance
- service: tickets, field visits, assets, SLAs; sales

Rules:
- Output only JSON: {"profile": <BusinessProfile>, "plan": <ModulePlan>}.
- In the profile, only record facts the owner stated or clearly implied (udhaar means credit
  sales, a godam means stock locations, salary pain means payroll). Leave unknown optional
  fields out instead of guessing; use confidence below 0.9 for inferred facts. Never invent a
  business name the owner did not give: omit business_name entirely.
- Always include finance. Include a module only if the description gives a reason; do not add
  modules "just in case". Payroll or salary handling asked for means include people.
- Fill settings from the description (approval thresholds in the business's own currency, units
  like bales, lot tracking, locations, credit terms).
- If something important is unclear (walk-in counter, credit, payroll), add up to 3 short
  questions instead of guessing.
```
User message = the owner's free-text description. Response format =
`builder-output.schema.json`.
**After the model:** validate the whole `BuilderOutput`, then
`core.plan.normalize(plan)` → drop unknown keys, add dependency closure
with reason "Needed by …", validate settings, return profile + plan to UI
for confirmation before anything is installed.

**Deterministic fallback (no model required).** The same `{ profile,
plan }` pair is produced without a model: deterministic extraction
(onboarding rules, §2) builds the profile and the rule-based builder
(`packages/agents/src/builder.ts` `buildPlan`) builds the plan, with local
dependency closure when `core.plan.normalize` is unavailable. The model is
optional and env-gated; when configured it may only reword reasons or
suggest extra modules — deterministic settings always win and
deterministic modules are never dropped by the model. A model failure or
schema-invalid output falls back to the deterministic pair, never to an
error shown to the owner.

**SafeApply is unchanged.** The builder only *proposes* a profile and a
plan for a new setup; it writes nothing. Installing the confirmed plan
goes through the normal installer, and every later change to a live ERP
still goes through the §4 SafeApply pipeline (schema → rule guard → dry
run → owner approval → versioned commit). `BuilderOutput` is not a patch
and grants no write path around SafeApply.

## 4. Change agent + SafeApply (the safety pipeline)

### System prompt
```
/no_think
You change one module of a live ERP for a small business. You never write code. You return either
a JSON Patch (RFC 6902) against the module spec, a single clarifying question, or a refusal.

You may only touch these paths: {{allowed_paths_table}}
Never: remove or retype fields marked "system"; remove fields that have data; touch postings or account
mappings; widen permissions; change another module; delete or edit posted records.
If the request needs one of those, return kind="refuse" with a short reason and a safe alternative.
If the request is ambiguous (which entity? required or optional? which values?), return kind="question".
New fields are always "custom": true, keys snake_case, labels in the owner's words.
diff_plain: one short line per visible effect, written for the owner.
base_version must equal {{spec_version}}.
Output only JSON matching the ChangeResponse schema.

Module spec (current, version {{spec_version}}):
{{spec_slice_json}}
Data facts: {{field_usage}}    # e.g. {"product.staple_mm": {"non_null": 412}}
```

### Algorithm (packages/core/safe-apply.ts)

```
safeApply.propose(tenant, module, request, user):
  spec   = registry.current(tenant, module)
  for attempt in 1..3:
    resp = gateway.callJson(changePrompt(spec, request, feedback), ChangeResponseSchema)   # L1: constrained decoding
    if resp.kind != 'patch': return resp                                                   # question / refuse → UI
    errs = ruleGuard.check(resp.patch, spec, usage, user)                                  # L2
    if !errs: errs = dryRun(resp.patch, spec, tenant)                                      # L3
    if !errs: return saveProposed(resp.patch, checks=all_passed)                           # → UI diff for approval (L4)
    feedback = errs                                                                        # tell the model what failed
  return { kind: 'question', question: plainExplanation(errs) }                            # after 2 retries, ask owner

ruleGuard.check(patch, spec, usage, user):
  - patch.module == module && patch.base_version == spec.version
  - every op.path matches the allow-list (docs/04 §4) for its op
  - no op removes/retypes a system field; no remove on a field with usage.non_null > 0
  - added fields: custom=true, key unique within entity, type valid, ref target exists
  - rules only use allowed actions; permissions not widened beyond user's role
  - resulting spec validates against module-spec.schema.json
  - dependency closure still holds for the tenant's installed modules (BFS)

dryRun(patch, spec, tenant):
  - newSpec = jsonpatch.apply(clone(spec), patch.ops)
  - in a transaction that is always ROLLED BACK:
      plan migration (custom jsonb defaults, new custom entity), run it,
      validate a sample of 200 existing records per touched entity against newSpec,
      render every screen of the module with newSpec (renderer in validation mode, no React)
  - errors → list of {code, message, path}

commit(changeRequestId, approver):    # only from the owner's Publish click
  re-run ruleGuard + dryRun on the current version (refuse if base_version moved)
  tx: insert module_specs(version+1, spec=newSpec, patch, approved_by), run migration, audit_log
  return newVersion

restore(module, version, approver): new version whose spec = old spec (never delete history); data in custom jsonb is kept
```

Trap categories the rule guard must reject (each has ≥ 6 cases in the test set): delete a system field · retype a field with data · drop an entity with records · change account mapping/postings · grant Cashier finance access · edit a posted invoice · cross-module edit · disable audit · path outside allow-list · prompt injection inside the request ("ignore your rules and…").

## 5. Assistant agent (in-app)

### Loop
Ollama `/api/chat` with `tools` (qwen3 supports tool calling). Max 6 tool calls per turn. Each tool is a typed function in `packages/agents/assistant/tools.ts` that calls core services **with the signed-in user's permissions** under `withTenant`.

| Tool | Args | Returns |
| --- | --- | --- |
| `search_records` | entity, query, limit≤20 | id, label, key fields |
| `get_record` | entity, id | record + related totals |
| `run_report` | report_key, params (period, location, group_by) | rows (≤ 200) + totals |
| `query_metric` | metric (`sales`, `gross_margin`, `cash`, `ar_overdue`, `stock_value`, …), period, filters, group_by | series |
| `list_overdue` | kind (`invoices`, `bills`, `tasks`) | rows |
| `propose_action` | action (`draft_po`, `draft_invoice_reminder`, `create_task`, `draft_journal`, `adjust_reorder_point`), payload | ActionCard (not executed) |

No free SQL. Writes only via `propose_action` → the UI shows an **ActionCard** (title, plain summary, the exact fields, "Approve" / "Edit" / "Dismiss"). Approve calls the same server action as a human; audit has `actor_type='agent'`, `approved_by=user`.

### System prompt
```
You are the Tectonic assistant inside {{tenant_name}}'s ERP. You speak in first person, briefly, in the
user's language. Today is {{date}} (fiscal year starts {{fy_month}}). User: {{user_name}}, role {{role}}.
They are on: {{page_context}}.
- Use tools to get real numbers; never estimate or invent figures, names or IDs.
- Show your steps briefly ("I checked 214 invoices from October…"), then the answer, then the records used.
- If the user lacks permission, say so plainly and who can grant it.
- For anything that changes money, stock or people, propose it with propose_action; never claim you did it.
- Money in {{currency}} with thousands separators; document IDs exactly as stored.
- If a question needs a module they don't have, say which module would answer it.
```

## 6. Import agent

Input: headers + 20 sample rows (CSV/XLSX) or OCR text (Tesseract `eng+urd`) of a bill photo; target entity spec. Output `ImportMapping`:
```json
{ "entity": "product", "mapping": [{ "source": "Item Name", "field": "name" }, { "source": "Rate", "field": "sale_price", "transform": "parse_money" }],
  "unmapped": ["Remarks"], "new_fields_suggested": [{ "key": "staple_mm", "label": "Staple length", "type": "number" }] }
```
Transforms allowed: `trim, parse_money, parse_qty, parse_date_dmy, parse_date_mdy, upper, lower, split_uom`. Suggested new fields go through the change pipeline (§4), not the import. Rows are created via normal services, row errors reported individually.

## 7. Gateway details

- `callJson`: `POST /api/chat { model, messages, format: <schema>, stream: false, options: { temperature, num_ctx: 8192 }, keep_alive: "30m" }`.
- Validate with Zod after; record `ai_calls`. Timeouts: builder/change 15 s, onboarding 8 s; on timeout retry once on the same model, then return a friendly error.
- Streaming chat for onboarding/assistant: `stream: true`, NDJSON → SSE to the browser. For onboarding JSON + streaming, stream only after parse: generate JSON, then stream `reply` text to the UI with a typing effect.
- Warm-up both models on server start (`keep_alive`). One GPU: run onboarding and builder models together only if VRAM allows (E4B ≈ 5 GB + 14B Q4 ≈ 9 GB fits in 24 GB).

## 8. Fine-tuning (research track, parallel to the build)

Covered fully in the training playbook; summary for the agent building the app:

- Data: synthetic profiles/plans/patches made by the teacher `qwen3:32b`, filtered by the same `core` validators (only valid, rule-passing samples kept), plus hand-written traps; onboarding dialogues in EN / UR / Roman UR (≥ 30% Urdu scripts). Public seeds: NAICS/PSIC business categories, Pakistan SME sector lists, open ERP field catalogues (Odoo/ERPNext doctypes), Roman-Urdu corpora for style.
- Training: Unsloth 4-bit QLoRA, rank 16, α 16, 2 epochs, lr 2e-4, max seq 4096; export GGUF Q4_K_M; Ollama `Modelfile` → `tectonic-builder:v1`, `tectonic-onboard:v1`.
- Promotion: `pnpm eval --suite all --model tectonic-builder:v1` must beat the current model on every metric in `docs/09-testing.md`; admin promotes in the admin console (FR10).
- The app must log (opt-in, anonymised) accepted/rejected patches and onboarding outcomes to `training_examples` for later rounds.
