# Gold builder set — `gold-builder.jsonl`

150 builder examples: an owner describes their business in their own words
(English, Roman Urdu or Urdu script), and the assistant reply is
`{"profile": <extracted BusinessProfile>, "plan": <ModulePlan>}` JSON.
This is the gold set — written by judgement, sector by sector, in the style
of real Pakistani SME businesses (bazaars, mandis, udhaar, karigars, bahi
khata) — as distinct from the synthetic generator streams
(`src/gen-builder.ts` etc.) and from the frozen eval sets in
`packages/eval`, which were not copied; leakage against eval is checked by
the validator.

**Provenance (honest label): agent-authored, pending human review.**
These rows were written by an AI agent on 2026-12-25 and converted to
format v2 in the FIX-C round; they have NOT been reviewed by Pakistani SME
owners or a second annotator. Every row carries
`meta: { gold: true, source: "agent-authored-2026-12-25",
authored_by: "agent", review_status: "pending-human-review",
format_version: 2 }`, plus a `meta.judgement_note` on 18 borderline rows
explaining the call. Treat "gold" as "best current judgement labels", not
human-verified ground truth, until that review happens.

## Format

One `TrainExample` per line (`src/types.ts`):

- `id`: `gold-builder-001` … `gold-builder-150`, in file order, grouped by sector.
- `task: "builder"`, `language: "en" | "ur" | "ur-Latn"`, `category`: business-type label.
- `messages`: system = the free-text builder prompt
  (`BUILDER_FREETEXT_SYSTEM_PROMPT` in `src/gen-builder.ts`; `src/prompts.ts`
  must adopt it verbatim as `BUILDER_SYSTEM_PROMPT`),
  user = the owner's description (2–5 natural sentences with city, staff,
  stock, credit, counter, approvals, units),
  assistant = `{"profile": ..., "plan": ...}` JSON — extracted profile
  first (intermediate target), then the plan. Reasons, questions and notes
  are in the owner's language/script.
- `raw.input`: `{ description, profile }` — the description plus the
  `BusinessProfile` extracted from it. `raw.output`: `{ profile, plan }`,
  mirroring the assistant message. `raw.assumptions`: explicit defaults.
- **Business name rule:** `profile.business_name` is a name only when the
  owner actually gave it in the description (full or recognisable partial
  name: 69 rows). Otherwise it is a plain descriptor such as
  `unnamed retail business in Lahore` / `Lahore ka retail karobar (naam
  nahi bataya)` (81 rows) — never an invented proper name, and plan reasons
  do not use one either.
- **Chart rule:** finance `chart_template` follows sector: manufacturing
  trades `pk_sme_manufacturing`, retail/pharmacy/restaurant
  `pk_sme_retail`, wholesale/distribution `pk_sme_trading`, services
  `generic_services`, construction `generic_construction`, dairy/farm
  `generic_agriculture` (the modules package ships only the three PK
  templates; generic ids are documented placeholders, never trading).

Plans always include `finance`, satisfy the dependency closure in
`packages/core/src/plan.ts` (so `normalizePlan` is a no-op on them), give
one reason sentence per module using the owner's own details, and fill
settings from the description: `approval_threshold`/`approval_role`
(19 plans), inventory `uoms` (30 plans — bale 170 kg, carton, dozen-style
packs, sack/bag 50 kg, crate, roll, drum, tin, bundle), `track_lots`
(49 plans), sales `credit_control`/`credit_terms_days`, POS `locations`
and `fbr_pos`, finance `chart_template`/currency/fiscal month, people
`payroll`/`staff_count`.

## Coverage

Languages: **en 75 (50%) · ur-Latn 45 (30%) · ur 30 (20%)**.
17 business types, 21 cities, staff counts 2–200, 78 multi-location
businesses, plan sizes 2–7 modules (mode 5).

| Category | n | Category | n |
|---|---:|---|---:|
| retail | 14 | auto_parts | 9 |
| services | 12 | furniture | 8 |
| wholesale | 12 | clinic | 6 |
| distribution | 10 | dairy | 6 |
| food | 10 | logistics | 6 |
| pharmacy | 10 | salon | 5 |
| textile | 10 | school | 5 |
| construction | 9 | garment | 9 |
| restaurant | 9 | **total** | **150** |

Module frequency: finance 150, sales 150, inventory 142, purchasing 141,
pos 70, people 55, manufacturing 27, projects 17, service 9.

Edge cases deliberately included:

- **Services-only, no stock** (8 plans without inventory): software agency,
  tax consultancy, law chamber, education consultancy, labour-only mason,
  travel agency, physiotherapy, coaching academy — finance/sales (+
  people/projects) only; POS is omitted where its closure would force
  inventory onto a business that stocks nothing.
- **POS-only small shops**: counter register plans where closure correctly
  adds inventory/finance/sales around the till.
- **Payroll explicit vs not**: `people` appears only where salaries,
  attendance, commission or piece-rates are actually asked for (55 plans);
  large headcount alone does not force it, and 6 plans carry a clarifying
  question instead of guessing.
- **Projects** outside construction: catering events, interiors, solar
  installs, shipments, student cases, court cases (17 plans).
- **After-sales** (9 service plans): warranty visits, repair job cards,
  battery/serial claims, chair warranty, solar service.
- **Approval thresholds** stated in lakh in the owner's words, converted
  to PKR settings (19 plans); **lot/batch tracking** for pharmacy expiry,
  textile shades, food batches, serialised units; **multi-location**
  shop + godown / branch + warehouse stock; **credit terms** from 15 to
  90 days; outsourced production (boutique, pret, kids furniture) with
  **no manufacturing** despite a manufacturing-adjacent trade.

## Manufacturing rule (applied consistently, FIX-C)

`manufactures: true` + the `manufacturing` module iff the business itself
transforms inputs into a distinct saleable product **and** at least one of:
(a) production for wholesale / distributors / other outlets / export;
(b) a dedicated production premises (factory / karkhana / mill / plant /
workshop) with 10+ production staff; (c) repeat batch production needing
BOM / work-order / batch costing beyond daily own-counter fresh
preparation. Documented exceptions (transform, but no module, judgement
note on the row): single-workshop job-work to customer order (radiator
making + repair, gold-builder-113; household carpentry, 121; made-to-measure
tailoring, 054), own-counter fresh preparation (bakery kitchen, 058;
in-shop yogurt, 150), and fully outsourced making (049, 118, 119).
Worked examples: biscuit maker for distributors (063) = manufacturing;
mithai karkhana with 12 staff batch-producing for shop + wedding orders
(061) = manufacturing; radiator workshop (113) = exception above.

## Method

Group-authored by sector with distinct voices — each description, module
choice and reason written for that business, not one template with slots
swapped. The deterministic `buildPlan` (`packages/agents/src/builder.ts`)
was read for comparison only; gold is independent judgement. In the event
only 2 of 150 module sets differ from `buildPlan` on the inferred profile
(a two-person kiryana buying daily for cash omits purchasing; a travel
agency omits purchasing so inventory is not dragged in), and both carry a
`judgement_note`, as do 12 further borderline calls that agree with
`buildPlan` for non-obvious reasons (outsourced stitching, in-shop yogurt,
event-as-project, and similar).

## How gold is used

- **SFT upweight**: mix into builder training at a higher sampling weight
  than synthetic rows (exact factor is a training-run decision), because
  these are the rows whose labels are trusted by construction.
- **Human-check reference**: the standard a reviewer compares synthetic
  labels and model outputs against — reasons, settings and edge-case calls
  here are what "correct" looks like.
- **Never eval**: gold must not be folded into the frozen eval sets, and
  eval profiles/requests must not be folded into gold; the leakage check
  guards the second direction.

## Validate

```sh
npx tsx packages/training/src/gold-validate.ts
```

Checks count = 150, sequential ids, `BusinessProfile` + `ModulePlan`
schemas, finance always present, dependency closure, `normalizePlan`
no-op, system prompt verbatim, user/raw/assistant agreement,
language/script sanity (Urdu script present for `ur`, absent for
`en`/`ur-Latn`), dedupe of descriptions and profiles, and leakage vs the
frozen eval sets via `src/leakage.ts`. Prints coverage stats; exits 1 on
any failure.

**FIX-C integrator note:** format v2 changes four validator expectations
(`meta.source`, system prompt text, `raw.output` is `{profile, plan}`, and
the shared `validateExample` plan/assistant agreement). Exact patches are
listed in `packages/training/FIX-C-builder.md`; until they land,
`gold-validate.ts` reports exactly those 4 error types x150 and nothing
else. `src/accept-builder.test.ts` validates the v2 format meanwhile.

## Honest limits

- Agent-authored set: written by an AI agent, not collected from owner
  interviews and not yet reviewed by Pakistani SME owners or a second
  annotator (`review_status: pending-human-review` on every row). Treat
  borderline calls (the 18 `judgement_note` rows) as review prompts, not
  settled policy.
- Reasons, questions and notes follow the owner's language/script
  (translated in the FIX-C round for the 75 Urdu/Roman Urdu rows); the
  translations are agent-written and part of the pending human review.
- Profiles are inferred from the descriptions by the same author, so
  profile/plan consistency is partly by construction; real onboarding
  profiles will be noisier and sometimes contradictory.
- Coverage is broad but shallow per trade (5–14 per type) and skews to
  Punjab/Sindh cities; KP/Balochistan/Gilgit-Baltistan trades, Gulf
  businesses, and very informal micro-businesses are under-represented.
- Settings follow the conventions already in `buildPlan` (chart templates,
  `allow_negative: false`, owner approval role); gold does not independently
  validate those conventions.
