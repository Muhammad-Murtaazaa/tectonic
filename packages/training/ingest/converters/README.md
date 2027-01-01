# Public-dataset converters

One converter per external dataset family, feeding the same ingestion path
as `../convert.ts` (generic external ingestion). Nothing here downloads
anything: converters take already-fetched `rows: any[]` and return
`{ examples: TrainExample[], dropped: Record<string, number> }`
(Online Retail II is the documented exception — seed aggregates, no SFT rows).

```ts
import { convertMassive, capMix } from './index';
const { examples, dropped } = convertMassive(rows, {
  licence: '<licence that permits training use — see rule below>',
  source: 'AmazonScience/massive',   // recorded as meta.source_dataset
  limit: 5000,                       // optional cap on examples emitted
});
```

## Licence-required rule (hard gate)

Every converter **throws before reading any row** when `opts.licence` is
missing, empty, or unknown (`unknown`, `n/a`, `none`, `tbd`, `proprietary`,
… — same set as `../convert.ts` `assertSpec`). `opts.source` is also
required. Every emitted example is tagged
`meta { source_dataset, licence, external: true, converter, source_row }`.

**This folder does not assert any dataset's licence.** Licence verdicts —
which licence governs each dataset and whether it permits training use —
live in `docs/datasets.md`. Do not fetch or merge a dataset until its
verdict is recorded there and the licence string passed here matches it.
The smoke fixtures use `SMOKE-TEST-ONLY (not a licence verdict)` for exactly
this reason.

## Auxiliary rows and the validator

`TrainExample.task` is a closed union (`builder | change | onboarding`), so
auxiliary datasets map onto the nearest task with
`category: "external:<kind>"` and `meta.auxiliary: true`. Auxiliary shapes
(intent/slots, tool calls, OCR bills, Urdu SFT passthrough) do **not** pass
the core `src/validate.ts` `validateExample`; they are validated by
`src/aux-validate.ts` `validateAuxExample` instead (per-aux-task shape,
source+licence tags required, share-alike/blocked licences rejected,
credential-scrub check, length caps) plus `auxLeakageReason` vs the eval
fingerprints and `assertFunctionMixCap` (function mix 5-10% of core
builder+change). `../aux-fetch.ts` is the fetch+merge path for the
licence-clean YES sets in `docs/datasets.md`, writing
`data/auxiliary/*.jsonl` + `manifest.json`. Glaive/ToolACE
when-not-to-call rows use the real ChangeResponse `{kind:"question"}` shape;
PURE rows are `meta.phrasing_only: true`, `meta.gold_patch: false` and must
never be treated as gold patches (PURE is UNCLEAR — not fetched).

## Mix caps

| Stream | Cap | Enforced |
| --- | --- | --- |
| Function-calling (xLAM/Hermes/Glaive/ToolACE) | **5–10% of planned mix, hard** | `capMix(examples, totalPlanned, maxFraction = 0.10)` in `index.ts`; `maxFraction > 0.10` throws |
| RomanUrdu Sentiment (style-reference) | small style slice only (suggest ≤2%) | caller |
| Bitext QA, PURE phrasing, MASSIVE intent | suggest ≤5% each | caller |
| SGD, Urdu SFT, Roman-Urdu-Parl, CORD | size to the task they support; watch English SGD not drowning Urdu onboarding | caller |

`capMix` preserves order and returns at most
`floor(totalPlanned * maxFraction)` examples; shuffle/sample upstream.

## Converters and assumed source schemas

Assumed fields are documented at the top of each file; summary:

| File | Dataset | Assumed row fields | Output |
| --- | --- | --- | --- |
| `sgd.ts` | Schema-Guided Dialogue | `dialogue_id, services[], turns[{speaker, utterance, frames[{service, state{slot_values, requested_slots}}]}]`, optional embedded `schema`/`service_schema` | 1 onboarding example/dialogue; SYSTEM turn → OnboardTurn-style JSON `{reply, language, profile_update, missing_slots, done, slots, service}`; slots mapped generically, `profile_update` only for slot names matching a profile key |
| `massive.ts` | MASSIVE ur-PK | `id, locale, scenario, intent, utt, annot_utt` (`[slot : value]` annotations) | Urdu `{intent, slots, language:"ur"}` JSON; non-ur locale / no Urdu script dropped; numeric ClassLabel intents flagged `meta.intent_is_index` |
| `function-calling.ts` | xLAM / Hermes / Glaive / ToolACE | xLAM `{query, tools, answers}`; Hermes `{system, conversations[{from, value}]}` with `<tool_call>` blocks; Glaive `{system, chat}` with `<functioncall>`; ToolACE `{system, conversations}` with `[Api(arg=…)]` | `{tool_calls:[{name, arguments}]}` JSON; Glaive no-call → change `{kind:"question"}`; unparseable ToolACE args kept as `arguments:{_raw}` + meta flag. Force shape with `opts.sourceKind`, else auto-detected |
| `urdu-sft.ts` | Aya Urdu subset + Urdu-Instruct | `{inputs, targets, language_code?}` or `{instruction, input?, output}` or `{messages}` | messages passthrough verbatim (system prepended only if absent), `language:"ur"`; rows without Urdu script in user + final assistant turns dropped |
| `roman-urdu.ts` | Roman-Urdu-Parl + RomanUrdu Sentiment | pairs `{urdu, roman}` (aliases in file); sentiment `{text, sentiment\|label}` | script conversion both directions (1 example each) as OnboardTurn-style JSON; sentiment → `{sentiment}` JSON, `meta.label:"style-reference"` |
| `cord.ts` | CORD v2 | `{image:{path}\|string, ground_truth: JSON-string {gt_parse:{menu[{nm,cnt,price}], sub_total, total}}}` | bill JSON `{items[{name,qty,price}], subtotal?, tax?, discount?, total, total_numeric?}`; **image path reference only, never embedded/downloaded**; blob-only images dropped |
| `bitext.ts` | Bitext customer support | `{instruction, response, category, intent}` | QA row, assistant OnboardTurn-style JSON with `reply` = response; >1000-char replies dropped |
| `pure.ts` | PURE requirements | `{requirement\|text\|sentence, doc_id?}` or `{doc_id?, requirements[]}` | change phrasing rows `{kind:"question"}` (interrogative/vague) or `{kind:"patch-intent", intent, requirement}`; `meta.phrasing_only:true`, **not gold patches** |
| `taskmaster.ts` | Taskmaster-2 | `{conversation_id, utterances[{speaker, text}], domain?}` | natural dialogue verbatim, trimmed user-first/assistant-last, `meta.dialogue:true` |
| `online-retail.ts` | Online Retail II | `{Invoice\|InvoiceNo, StockCode, Description, Quantity, InvoiceDate, Price\|UnitPrice, "Customer ID"\|CustomerID, Country}` | **not SFT**: returns `{examples: [], dropped, seed: DemoBusinessSeed, meta}` — top customers/products by revenue (`limit` caps each list, default 100), stock seed from net qty sold (labelled `basis:"net_qty_sold"`), summary; cancelled (`C…`) invoices and returns counted separately, excluded from revenue |

`opts.limit` caps examples **emitted** (scanning stops; unscanned rows are
not counted as dropped) except Online Retail, where it caps seed lists and
aggregates always cover all rows. One SGD dialogue / PURE document /
Roman-Urdu pair can emit multiple examples, so `limit` can cut mid-row.

## Fetch commands (do not run until the licence verdict exists)

Rows API (paginated JSON, no bulk download) — replace `<id>/<config>/<split>`:

```bash
curl "https://huggingface.co/api/datasets/<id>/rows?dataset=<id>&config=<config>&split=train&offset=0&length=100"
# metadata / licence card check first:
curl "https://huggingface.co/api/datasets/<id>"
```

Full download, only after `docs/datasets.md` records a training-permitting
verdict for that dataset:

```bash
huggingface-cli download <id> --repo-type dataset --local-dir data/external/<name>
```

Candidate ids to verify against the licence verdicts (ids marked `?` were
not verified when this was written — confirm before use):
`google-research-datasets/dstc8-schema-guided-dialogue` (SGD; schema is a
separate file — embed per-row or join before converting),
`AmazonScience/massive` config `ur-PK`,
`Salesforce/xlam-function-calling-60k`, `NousResearch/hermes-function-calling-v1`,
`glaiveai/glaive-function-calling-v2`, `Team-ACE/ToolACE`,
`CohereForAI/aya_dataset` (filter Urdu), Urdu-Instruct `?`,
Roman-Urdu-Parl `?`, RomanUrdu Sentiment `?`,
`naver-clova-ix/cord-v2`,
`bitext/Bitext-customer-support-llm-chatbot-training-dataset`,
PURE `?` (requirements docs; sentence-split before converting),
Online Retail II `?` (UCI; spreadsheet → rows first).

## Smoke tests

Each file carries inline fixtures and runs standalone — no downloads, no
install, no build:

```bash
cd ~/workspace/tectonic
for f in sgd massive function-calling urdu-sft roman-urdu cord bitext pure online-retail taskmaster; do
  ./node_modules/.bin/tsx packages/training/ingest/converters/$f.ts
done
```

Each prints fixture/example/dropped counts, the first example, and proof
that an unknown licence throws.
