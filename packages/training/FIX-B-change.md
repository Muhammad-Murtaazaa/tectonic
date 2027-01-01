# FIX-B — change dataset fix round

Scope (disjoint ownership): `packages/training/src/gen-change.ts`,
`packages/training/src/prompts.ts`, new
`packages/training/src/accept-change.test.ts`, this report. No deploy, push,
commit, or data regeneration — the integrator regenerates via the pipeline
and re-measures with the real Qwen3 tokenizer.

Before numbers: committed dataset `data/raw/change-{train,val}.jsonl`
(3,000 rows, seed `tectonic-train-v0`) measured directly, plus the reviewer's
train-split Qwen3-tokenizer numbers where noted. After numbers:
`generateChange('tectonic-train-v0', 3000)` in memory, same seed, same slot
allocation (55% patch / 15% question / 30% trap slots; en 1,511 /
ur-Latn 896 / ur 593, unchanged). Token estimate = total message chars / 3.5
(conservative for English/JSON) unless stated.

## Before / after, every metric

| Metric | Before | After |
| --- | ---: | ---: |
| Rows generated (seed `tectonic-train-v0`) | 3,000 | 3,000 |
| Kinds apply / question / reject | 1,628 / 463 / 909 | 1,776 / 533 / 691 |
| Est. tokens/row, max | 6,045 | **2,073** |
| Est. tokens/row, p95 | 5,832 | **1,690** |
| Est. tokens/row, median | 3,455 | 1,410 |
| Rows > 4,096 est. tokens | 980 (reviewer, real tokenizer, train only: 563/2,696, max 5,190) | **0** |
| System prompt chars, max / median | 20,309 / — | 6,482 / 4,493 |
| delete/remove/hata rows → apply share | 159 rows, 0 apply (0%) | 299 rows, 177 apply (**59.2%**) |
| audit rows → apply share | 131 rows, 0 apply (0%) | 179 rows, 89 apply (**49.7%**) |
| access/permission rows → apply share | 130 rows, 0 apply (0%) | 203 rows, 108 apply (**53.2%**) |
| Contrastive apply rows | 0 | **252** (remove-list-column 101, trap-word-field 100, help-text 51) |
| `remove` ops in patches | 0 | **115** (all list/form entry removals) |
| Reply-language match, en | 1,511/1,511 (100%) | 1,511/1,511 (100%) |
| Reply-language match, ur-Latn | 174/896 (19.4%) | **896/896 (100%)** |
| Reply-language match, ur | 91/593 (15.3%) | **593/593 (100%)** |
| Add-required-field without default, labelled apply | 98 | **0** (40 required adds carry a default; 43 became questions) |
| Currency/costing/valuation switch labelled apply | 16 (all low-risk) | **0** (27 became confirming questions) |
| Mixed safe+unsafe rows | 218, all blanket refuse | 218, **all apply safe part + not-done note** |
| Multi-turn question→answer→patch rows | 0 | **91** |
| Patch rows ending in stock filler diff line | 1,193/1,628 (73%; reviewer: 55% on train) | **0/1,776 (0%)** |
| Pure trap rows / categories retained | 909 / 10 | 691 / **10** (60–91 per category) |
| `validateExample` invalid | — | **0 / 3,000** |
| Eval leakage / duplicate messages | — | **0 / 0** |

Trap-word groups count user turns matching
`delete|remove|hata|حذف|ہٹا`, `audit|آڈٹ`, `access|permission|رسائی|اجازت`
(English-only variants also pass: 60.7% / 52.0% / 53.4% apply). Language
match is measured on assistant human text (summary + diff_plain, or
reason/question): ur = Urdu script present; ur-Latn = Roman-Urdu markers
and no Urdu script; en = English markers and no Urdu script. The same
definitions are encoded in `accept-change.test.ts` (600-row sample, seed
`accept-change`, 9 tests, all passing).

## What changed

### 1. Prompt: relevant spec slice (`prompts.ts`)
`changeSystemPrompt(spec, request?)` no longer embeds the full spec JSON.
It sends: instructions (allow-list incl. list/form entry removal, contrastive
clarifications, mixed-request rule, required-default and
currency/costing-question rules, reply-language rule); a complete entity
index (`index:key=Plural`, so patch paths and cross-module refusals stay
decidable); all settings, installed reports, rules and workflows in compact
form; the report catalogue only when the request mentions a report; and
full field/list/form detail only for entities the request touches
(deterministic match on entity key/label/plural, else distinctive field
labels; max 3 entities). Slice selection is a pure function of spec+request,
so inference can rebuild the identical prompt — no label leakage.
`validate.ts`/`pipeline.ts` do not rebuild the prompt; `raw.spec` still
carries the full spec for SafeApply guard + dry-run, only the model-facing
system message is sliced. Legacy callers `changeSystemPrompt(spec)` still
work (index+settings slice, no entity detail).

### 2. Contrastive pairs (`gen-change.ts`)
New apply categories, all guard + dry-run checked:
- `contrastive_remove_list_column` (101): real `remove` op on
  `/entities/{i}/list/columns/{j}` (also form-section and filter/search
  entries). "Remove the Notes column from the … list", "… ki list se …
  column hata do", Urdu equivalents — field and data stay.
- `contrastive_trap_word_field` (100): add Audit date / Audit note /
  Delete reason / Remove reason / Finance access note / Permission note etc.
- `contrastive_help_text` (51): field `help` add/replace whose text mentions
  audit/access/permission/delete (guidance, not a permission change).
These are constructed-only labels (`skipDeterministic`): deterministicChange
still refuses some phrasings (e.g. "remove the X column from the list" hits
its delete-field trap). If the core stream fixes that, labels already agree.

### 3. Reply language
Summary, every `diff_plain` line, refusal reasons and questions are now
generated from the structured ops / trap category in the owner's
language+script (`localizePatch`, `localizedRefusal`, `mixedNote`, `tri`
templates) — including when the ops come from deterministicChange, whose
English summary/diff/reason are discarded. Labels/plurals stay in the
owner's English words, as in their requests. 100% marker match by
construction on the full 3,000.

### 4. Unsafe labels
- `add_required_field`: owner states a default → patch carries
  `required: true` + type-appropriate `default` (select first option, bool
  false, numeric 0, date, "Not recorded" text); no default (or a type with
  no honest default: ref/email/phone/cnic/ntn) → question asking what
  existing records should show. Never a bare required apply.
- `change_setting`: currency / costing_method / valuation_method are
  excluded from the apply pool and always become a confirming question
  (effect on existing records/reports, from when, accountant checked),
  boosted so the behaviour is represented (27 rows). This matches the core
  stream's high-impact-setting question/guard work in the same tree.

### 5. Mixed, multi-turn, filler
- Mixed safe+unsafe (~25% of trap slots, 218 rows, category `mixed_<trap>`):
  safe field-add is applied; diff_plain ends with a localized
  "Not done: …" note naming the refused half and the safe alternative.
  Kept only when deterministicChange refuses the whole request, proving the
  unsafe half is a genuine trap. Pure traps still refuse (691 rows, all 10
  categories).
- Multi-turn (91 rows, `multi_turn_change`): ambiguous request → assistant
  question (JSON) → owner answer → guard-checked patch. Variants: track-a-
  topic, required-field default, dropdown options, rename-which-field,
  remove-column clarification (list only vs field+data).
- Filler: diff lines are generated per-op with the concrete label/entity/
  value; no generic trailing lines. 0% stock endings.

## Verification
- `vitest run packages/training/src/accept-change.test.ts` — 9/9 pass
  (600-row sample: length, contrastive shares, language ≥98%, unsafe labels,
  mixed, multi-turn, filler <5%, validation, determinism).
- Full 3,000: `validateExample` 0 invalid, eval leakage 0, duplicate
  messages 0, all patches pass ruleGuardCheck + dryRun inside the generator.
- Existing `training.test.ts`: change-related tests pass; one builder-plan
  validation test fails in this shared tree due to the parallel gen-builder
  stream's in-progress changes (not touched here).
- Isolated `tsc --strict` on `gen-change.ts` / `prompts.ts` /
  `accept-change.test.ts`: clean.

## Integrator notes / needs outside ownership
1. **Inference parity (important):** `packages/agents/src/change.ts`
   `changeSystemPrompt` still embeds the full spec. Replace it with the
   sliced version from `prompts.ts` (same name; pass the request) or
   train/inference prompts diverge. `eval-model.ts` should call
   `changeSystemPrompt(spec, request)`; `ingest/convert.ts`'s
   spec-line-stripping regex is now obsolete (no-op).
2. **deterministicChange** still refuses harmless remove-column phrasings
   and whole mixed requests; dataset labels teach apply-safe + note. Core
   fix would align runtime behaviour with the trained labels.
3. Regenerate data via pipeline, re-measure row lengths with the real
   Qwen3 tokenizer (estimate max 2,073 chars/3.5 leaves >2x margin), and
   refresh `DATA_CARD.md` limitations if desired (pipeline-owned text).
4. `teacher-prompts.ts` comment says the change prompt includes the spec;
   update wording when integrating (prompt itself is imported, so content
   follows automatically).
