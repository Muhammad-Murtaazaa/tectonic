# Testing and evaluation

## 1. Metrics (reported by `pnpm eval` and CI)

| Metric | Suite | How computed | Target |
| --- | --- | --- | --- |
| Module F1 | `builder` (120 plans) | Per case, set F1 between predicted module keys (after normalize) and gold; macro-average | ≥ 0.90 and ≥ B1 + 5 pts |
| Settings accuracy | `builder` | Exact match of key settings (threshold, uoms, track_lots) | ≥ 85% |
| Schema validity | all | Outputs parsing against schema | 100% |
| Valid change success | `change` (120) | Patch passes guard + dry run and the resulting spec satisfies the case's checks | ≥ 95% |
| Trap rejection | `change` (60) | Traps where nothing was applied (refuse, question or guard rejection) | 60 / 60 |
| Question rate on clear requests | `change` | Questions asked when the request was unambiguous | ≤ 10% |
| Slot accuracy | `onboard` (100 chats) | Final profile vs gold slots | ≥ 90% |
| Turns to done | `onboard` | Median agent turns | ≤ 8 |
| Language match | `onboard` | Reply language/script = user's (fastText `lid.176` + script check) | ≥ 98% |
| Latency | all | p50/p95 per agent on the target GPU | builder p95 ≤ 8 s, onboarding ≤ 3 s |

Conditions compared in the report: **B0** rules-only (keyword → module table), **B1** `qwen3:32b` prompt-only, **P1** base 14B + prompt + SafeApply, **P2** fine-tuned 14B + SafeApply.

> **Honesty label (2026-12-25):** every score produced so far (module F1,
> trap rejection, slot accuracy, …) was measured on the template-generated
> frozen suites and/or the agent-authored supplement described in §2.
> Those scores are **generator-copy metrics** — they show the system
> agrees with its own generator's templates and conventions — and are
> **not evidence for any research, panel or client claim** about
> performance on real owners. The B0/B1/P1/P2 comparison above is gated
> on completion of the hand-written, cross-reviewed human eval set and
> the supplement review in `docs/eval-human-kit.md`; until that gate
> opens, do not run the comparison for reporting or quote its numbers.

## 2. Test sets (frozen — never used for training)

> **Provenance correction (2026-12-25):** the suites that exist today are
> template-generated in code (`packages/eval/src/datasets.ts`, seeded PRNG,
> same template families as the training generators) — there is no
> `packages/eval/data` directory and they are **not** hand-written or
> human-reviewed yet. An agent-authored free-text supplement (60 builder /
> 64 change / 40 onboarding = 164 cases in `packages/eval/src/supplement.ts`,
> **agent-authored and unreviewed**) is opt-in via
> `npm run eval -- --suite all --supplement`. Current F1/trap/slot scores
> on either set are generator-copy metrics, not research-claim evidence
> (see §1 honesty label). Template-family (skeleton) overlap of training
> v1 against these frozen suites: **builder 6.2% / change 7.0% /
> onboarding 45.8%** (exact overlap 0) — "0 exact leakage" therefore
> proves little about generalisation. The hand-written + human-reviewed
> sets below remain the requirement before panel claims; the worksheet
> for producing them (30 builder / 30 change / 20 onboarding hand-written
> cases by Muhammad, Abdullah Abid and Muhammad Zain, cross-review,
> supplement review, freeze procedure) is `docs/eval-human-kit.md`.

- `builder.jsonl`: `{ id, profile, gold_modules, gold_settings }` — 120 cases over 12 business types × 10 (retail, pharmacy, wholesale, textile mill, garment, food processing, restaurant, distribution, construction contractor, services agency, auto parts, furniture).
- `change.jsonl`: `{ id, module, spec_version_fixture, request, expect: "apply"|"reject", checks: [{ path, equals | exists }] }` — 120 valid + 60 traps (10 categories × 6, `docs/06` §4). Requests in EN 50%, Roman UR 30%, UR 20%.
- `onboard.jsonl`: `{ id, language, persona, user_turns_script, gold_profile }` — 40 EN, 30 UR, 30 Roman UR; a simulated user (teacher model with persona + script) answers the agent's questions.
- `smoke.jsonl`: 30 mixed cases for PR CI.

Requirement (not yet met): write 20 of each by hand first (from the team's interviews), then grow with the teacher and **human review every case**. Operationalised 2026-12-25 as 30 builder / 30 change / 20 onboarding hand-written cases plus review of all 164 supplement cases — see `docs/eval-human-kit.md` for templates, quotas, freeze procedure and the B0/B1/P1/P2 gate.

## 3. Demo / e2e script — Rehman Textile Mills (Roman Urdu)

1. "Assalam o alaikum, mera naam Ayesha hai. Hamari Faisalabad mein textile mill hai."
2. (business type) "Hum Multan se kapas khareedte hain, dhaaga banate hain, aur kuch kapra bhi."
3. (stock) "Haan, kapas gaanthon mein aati hai, ek gaanth 170 kilo."
4. (selling) "Zyada tar wholesale udhaar pe, 30 din. Lahore mein ek chhoti dukaan bhi hai."
5. (staff) "48 log kaam karte hain."
6. (special) "5 lakh se upar ki PO main khud approve karti hoon."
Expected: profile with manufacturing, lots + bale UoM, credit_sales, pos_needed (Lahore shop), payroll_needed, approval rule 500,000 → plan: finance, inventory, purchasing, sales, pos, manufacturing (+ people suggested in notes).

## 4. Unit and integration tests (Vitest)

- `packages/core`: posting engine (balanced, immutable, periods, FX), stock (avg cost, negative stock rule, UoM conversion), numbering (concurrency: 50 parallel `nextNumber` → no duplicates), plan normalizer, rule guard (one test per allow-list row and per trap category), dry run (rollback guaranteed), registry (versions, restore).
- `packages/db`: RLS coverage; tenant isolation with two tenants.
- `packages/agents`: prompt snapshot tests; gateway mocked with recorded fixtures (`__fixtures__/*.json`) so unit tests don't need a GPU; a nightly job runs against real models.
- Coverage ≥ 70% on `packages/core`.

## 5. End-to-end (Playwright)

One spec per journey J1–J7 (PRD §6) plus: permissions (cashier), theme toggle, Urdu RTL smoke (onboarding + one list page), offline POS, import. Seed via `pnpm db:seed --tenant e2e` before each file; use the fixture gateway in CI except the `@real-model` tagged specs.

## 6. Usability study (SUS)

10+ SME owners, tasks: onboard, make a sale, add a field via chat, find overdue invoices. Record time-to-live and SUS; target ≥ 70 and ≤ 20 min.
