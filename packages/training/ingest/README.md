# External dataset ingestion

The path external datasets travel into Tectonic training data. Built ahead of
time so that when Muhammad names a dataset, merging it needs no rework: write
one config JSON, run one command, read one report.

Nothing external is trusted. Every converted row passes the **same gates** as
the synthetic v0 data (`packages/training/src/`): schema validation, plan
closure, the SafeApply rule guard + dry run for patches, dedupe by messages
hash, and the leakage check against the frozen eval sets. Rows that fail are
dropped and counted by reason in the report — never repaired silently, never
trained on. **Eval data is never trained on** (leakage drops are final).

## Licence rules (hard gate)

- `licence` in the config is **required** and must permit training use.
  Missing, empty, or `unknown` (also `n/a`, `none`, `tbd`, `proprietary`, …)
  throws before any row is fetched or read; the CLI exits 1.
- **Unknown licence = not merged.** No exceptions, no "probably fine".
- Naming a licence is a human claim that it permits training (and, where
  relevant, commercial/derivative use and any attribution duties). The code
  cannot judge that; the person adding the dataset confirms it and records
  the licence string, which is stamped into every row's `meta.licence` and
  the report, so provenance survives merging.
- For Hugging Face sources the card licence (`cardData.license`) is fetched
  and cross-checked: if the card declares a licence the config does not
  mention, or declares none, the run prints and records a **warning** for a
  human to reconcile. Neither side is silently overridden.
- Gated/private HF datasets need Muhammad's own token: set `HF_TOKEN` in the
  environment at runtime. It is read at fetch time, sent only to
  huggingface.co, and never stored, logged, or written to any report. Accept
  the dataset's terms on huggingface.co first. Public datasets need no token.

## What to give per dataset

For each dataset Muhammad wants used (also in `docs/ai-training.md` §9):

1. **Name / link** — dataset name and URL, or the Hugging Face id (`org/name`).
2. **Licence** — exact licence, confirmed to permit training use.
3. **Language(s)** — English / Urdu script / Roman Urdu, per row if mixed.
4. **Size** — row count (and whether to cap with `limit`).
5. **What it's for** — which task it feeds (`builder`, `change`, or
   `onboarding`) and what gap it fills.
6. If known: the columns and what they contain (else we inspect a sample).

## Config format

One JSON file per dataset (`ExternalDatasetSpec` in `convert.ts`; filled
example in `example.config.json`):

```json
{
  "name": "Human dataset name",
  "licence": "Apache-2.0",
  "task": "builder",
  "language": "en",
  "source": { "kind": "hf", "hfId": "org/name", "config": "default",
              "split": "train", "limit": 2000 },
  "mapping": { "mode": "builder", "profile": "business_profile",
               "plan": "module_plan", "category": "business_type" },
  "allowUnverifiablePatches": false,
  "notes": "What this dataset is for"
}
```

- `source.kind`: `jsonl` | `csv` (with `path`, resolved against the working
  directory, then the config file's directory) or `hf` (with `hfId`,
  optional `config`/`split`/`limit`; default limit 10000 rows, paginated
  100/request via the datasets-server rows API).
- `language`: fixed `en` | `ur` | `ur-Latn` for all rows, **or** the name of
  a per-row language column (aliases like `urdu`, `roman urdu` accepted).
  Falls back to `mapping.language`, the profile/turn language, then `en`.
- `mapping`: column names (dotted paths like `meta.category` work).
  `category` column optional; else `row.category`, else `"external"`.

### Mapping modes

`mapping.mode` picks the conversion; omitted, it is inferred from the mapped
columns. Assistant content must end up as JSON matching the task schema —
that is what validation enforces.

| Mode | Columns | Notes |
| --- | --- | --- |
| `messages` | `messages` | Already chat-format `[{role, content}]` (array or JSON string; `human`/`gpt` role aliases and content-parts accepted). System turn prepended if absent. |
| `instruction` | `instruction`, `output`, optional `system` | Without a system column, the task's default system prompt from `../src/prompts` is used (inference parity). |
| `builder` | `profile`, `plan` | BusinessProfile JSON + ModulePlan JSON (objects or JSON strings; `{profile:…}`/`{plan:…}` wrappers unwrapped). Plan must satisfy closure + normalizer no-op, same as synthetic data. |
| `change` | `request`, `response`, optional `spec`, `usage`, `expect`, `module` | See unverifiable patches below. `expect` (`apply`/`question`/`reject`) derived from response kind when absent. |
| `onboarding` | `dialogue`, or `userTurns` + `assistantTurns`, optional `finalProfile` | Turns must pair up and end on an assistant turn; each assistant turn must be a valid OnboardTurn in the row's language/script. |

### Unverifiable patches (change task)

A patch example is only trainable if SafeApply accepts it against the exact
module spec (+ usage facts) it was produced from. External change data often
has no spec column. Such patches are:

- tagged `meta.guard_checked: false` and **counted separately** in the
  report (`unverifiable_patches`),
- **dropped by default** (`unverifiable_patch` in `dropped_filter`) —
  safety first,
- kept only with `"allowUnverifiablePatches": true` in the config (or the
  CLI flag), still schema-checked for everything else, still tagged.

Question/refuse rows need no spec and are always schema-checked.

## Run it

From the repo root:

```bash
# Convert + filter + split only (writes packages/training/ingest/out/)
npx tsx packages/training/ingest/cli.ts --config path/to/spec.json

# Also merge kept rows into the SFT files the trainers read
npx tsx packages/training/ingest/cli.ts --config path/to/spec.json \
  --merge-into packages/training/data/sft
```

Outputs in `--out DIR` (default `packages/training/ingest/out/`):

- `<slug>-train.jsonl`, `<slug>-val.jsonl` — 90/10 seeded stratified split
  (category|language, deterministic, no `Math.random`), full `TrainExample`
  rows including `raw` and `meta` provenance. Ids are
  `ext-<slug>-000001`, numbered by source row.
- `<slug>-report.json` — licence, source, warnings, attempted / converted /
  kept counts, drop reasons for both stages, unverifiable-patch counts, and
  merge results when merged. No timestamps; same input, same report.

`--merge-into` appends by task — `builder`/`change` →
`builder-model-{train,val}.jsonl`, `onboarding` →
`onboard-model-{train,val}.jsonl` — in the SFT row shape
`{id, task, language, category, messages}` plus `meta`
(`source_dataset`, `licence`, `external`, `guard_checked` where relevant),
so source tagging is preserved. Rows whose messages already exist in the
target files are skipped, so re-running a merge does not duplicate data.
Merged counts are printed and recorded in the report.

Exit codes: `1` on missing/unknown licence, unreadable config/source, HF
fetch/licence-check failure, or **zero kept rows** (report still written;
previous ingest outputs are not clobbered with empty files).

## Workflow when a dataset is named

1. Record name/link or HF id, licence (confirmed to permit training),
   language(s), size, and intended task — see "What to give" above.
2. Inspect a small sample (`limit` on HF, head of the file locally) to pick
   the mapping mode and column names.
3. Write the config, run **without** `--merge-into`, read the report:
   kept vs dropped by reason, licence warnings, unverifiable patches.
   A high invalid rate usually means a mapping or schema-shape mismatch —
   fix the mapping, not the validator.
4. Spot-check a few kept rows by eye (language/script quality, JSON shape).
5. Re-run with `--merge-into packages/training/data/sft`, confirm merged
   counts, and note the dataset + licence in the data card for the next
   training run.
6. Retrain and pass the eval gate (`docs/ai-training.md` §6) before any
   model switch. Ingestion alone changes nothing live.

## Programmatic interface (`convert.ts`)

- `assertSpec(spec)` — licence/task/source gate; throws.
- `convertRows(spec, rows)` → `{examples, attempted, dropped, unverifiablePatches}`
  — structural conversion only; not yet trainable.
- `filterExamples(examples, {allowUnverifiablePatches?, fingerprints?, seenHashes?})`
  → `{kept, attempted, dropped, unverifiablePatchesKept}` — the gates.
- `parseCsv(text)`, `parseJsonl(text)`, `loadFileRows(spec, baseDir?)` —
  dependency-free readers. CSV: quoted fields with commas/newlines/`""`
  escapes, CRLF, BOM; ragged rows throw. JSONL: one object per line (a
  single JSON array file is also accepted).
- `fetchHfRows(spec, fetchFn?)` → `{rows, warnings, apiLicence, totalAvailable}`
  — licence check + paginated rows fetch.
- `splitTrainVal(examples, seed)`, `messagesHash(messages)`, `slugify(name)`,
  `defaultSystemPrompt(task, spec?)`.

## Auxiliary licence-clean fetch (stream G + v3 classification, 2026-12-25)

`aux-fetch.ts` fetches bounded samples of the YES-verdict datasets in
`docs/datasets.md` and routes them by v3 status: **train-ready** ->
`packages/training/data/auxiliary/` (function-calling 400 = Hermes 150 +
Glaive 130 + ToolACE 120, the only function count; MASSIVE ur-PK 200 with
the corrected Urdu-utterance-slot-extraction prompt; Aya Urdu 250; CORD
300 with user turns rebuilt from `valid_line` labelled words, never
image_ref-only), **excluded** -> `data/auxiliary-excluded/` (Taskmaster-2
false-claim, Online Retail II demo-only), each with a manifest (source
URL, revision, licence, fetched/kept/dropped, attribution, exclusion
reasons). Extra stream-H slices (Tatoeba/Donut train-ready;
Banking77/CLINC/AI4I/Wholesale/When2Call excluded; World Bank WDI
reference-only in `data/reference/`, never SFT) are not fetched by
`aux-fetch.ts`; their converters and v3 classification live in
`converters/extra-auxiliary.ts` (`EXTRA_AUX_V3`), and manifest generation
preserves their entries across partial runs. Share-alike and
blocked/unclear sets are never fetched. Rows pass credential scrubbing,
`src/aux-validate.ts`, eval-leakage and dedupe vs core; the function/JSON
mix is hard-capped at 5-10% of core builder+change. CORD ground-truth
column projection needs the optional `hyparquet` package
(`npm i --no-save hyparquet`, or `HYPARQUET_MODULE`); without it the
script falls back to the CORD validation rows API and says so in the
manifest. A full refetch was not rerun for v3: on-disk rows are the v2
fetched rows sliced/relabelled/rebuilt per `docs/datasets.md` (v3
auxiliary classification).

```bash
npx tsx packages/training/ingest/aux-fetch.ts            # all eight sources
npx tsx packages/training/ingest/aux-fetch.ts --only=aya # subset (manifest entries for other sources preserved)
```
