# Auxiliary external datasets — TRAIN-READY only (v3.1, 2026-12-26)

This directory holds **only** the v3.1 train-ready auxiliary rows (987 in files; 983 kept in mixes after dedupe).
Everything else fetched in v2 was moved out:

- `../auxiliary-excluded/` — 3,162 rows excluded from training, with a
  per-dataset reason in its `manifest.json` (Taskmaster false-claim,
  Banking77, CLINC, AI4I, UCI Wholesale, When2Call mislabelled, the
  MASSIVE/Aya/Tatoeba over-cap remainders, Online Retail demo-only).
- `../reference/` — World Bank WDI Pakistan (147 rows), a lookup source
  for the assistant tool, **never SFT**.

Former `manifest-extra.json` / `README-extra.md` are merged into
`manifest.json` here (train-ready extra slices) and
`../auxiliary-excluded/manifest.json` (excluded extra slices).

## Train-ready slices

| dataset | licence | rows | file |
| --- | --- | ---: | --- |
| Hermes function-calling v1 (json-mode) | Apache-2.0 | 150 | `function-calling.jsonl` |
| Glaive function-calling v2 | Apache-2.0 | 82 | `function-calling.jsonl` |
| ToolACE | Apache-2.0 | 87 | `function-calling.jsonl` |
| MASSIVE ur-PK (Urdu utterance slot extraction) | CC-BY-4.0 | 80 | `massive-urdu.jsonl` |
| Aya dataset — Urdu subset | Apache-2.0 | 100 | `aya-urdu.jsonl` |
| CORD v2 receipts (labelled-word text/JSON) | CC-BY-4.0 | 278 | `cord-bills.jsonl` |
| Tatoeba en-ur (OPUS) | CC BY 2.0 FR | 60 | `extra-tatoeba-en-ur.jsonl` |
| Synthetic invoices (Donut) | MIT | 150 | `extra-invoices-donut.jsonl` |
| **Total** | | **987** | |

Function-calling rows total **319** (Hermes 150 + Glaive 82 + ToolACE
87) = 6.4% of core builder+change 5,000 (hard band 5-10% = 250-500,
enforced by `assertFunctionMixCap`). That is the **only** function count:
When2Call's 100 rows and the 81 Glaive/ToolACE no-call question-kind
rows are excluded and do not count.

**OpenAI-generated note:** Hermes, Glaive and ToolACE rows are wholly or
partly generated with OpenAI models. Their Apache-2.0 dataset licences
are real, but OpenAI's terms restrict using OpenAI outputs to develop
competing models; that residual terms risk is recorded and accepted as a
posture decision for this capped 319-row slice, not cleared by the
Apache licence alone. See `docs/datasets.md` (v3.1 auxiliary
classification).

## v3.1 changes vs v3

- **No-call rows dropped:** 81 Glaive (48) / ToolACE (33) rows in the
  change-agent `{"kind":"question"}` format (51 with no question at all)
  moved to `../auxiliary-excluded/function-calling-nocall.jsonl`.
- **CORD value grounding:** 22 rows whose answer values are not in the
  receipt text (word-order/bad source) excluded; 278 remain, 274 kept
  in mix after dedupe, 100% of kept answer values in input text.
- **Onboard aux cut 600 -> 240** (MASSIVE 80, Aya 100 — long answers
  >1000 chars dropped first — Tatoeba 60): ~12% of onboard train
  (was 26%). Report onboard eval with/without this slice (ablation).

## v3 changes vs v2 (historical)

- **CORD rebuilt grounded:** v2 user turns were `{"image_ref": ...}` only,
  so the assistant JSON was ungrounded. Ground truth was re-fetched
  2026-12-25 (train shards 00000+00001, `ground_truth` column projection
  via hyparquet range requests, no images); the user turn is now receipt
  text rebuilt from `valid_line` labelled words grouped by `row_id` and
  sorted by quad position. 0 image_ref-only rows; `source_ref` remains in
  meta/raw for provenance. Assistant JSON unchanged (`gt_parse`).
- **MASSIVE capped 800 -> 200** (even-stride slice) and its system prompt
  corrected: Urdu utterance intent/slot extraction over general
  assistant utterances — the v2 prompt falsely framed them as coming
  from a small-business owner. The excluded 600-row remainder carries
  the corrected prompt too.
- **Aya capped 500 -> 250** (even-stride slice), **Tatoeba 300 -> 150**
  (pair-preserving: 75 en-to-ur + 75 ur-to-en). Remainders are in
  `../auxiliary-excluded/`.
- Every row carries `meta.v3_status="train-ready"` plus source, licence,
  `aux_task`, `source_url`, revision and `training_use` tags. Rows are
  credential-scrubbed, eval-leakage-checked and deduped vs core at fetch
  time (see `manifest.json` for fetched/kept/dropped per dataset).
- Rows validate via `src/aux-validate.ts` under their `aux_task` shapes
  (`function-calling`, `onboarding-aux`, `urdu-sft`, `bill-reading`,
  `translation`, `invoice-extraction`).

Share-alike sets (SGD, Urdu-Instruct, Bitext) and blocked/unclear sets
(SMEDA, xLAM, PSIC, Roman-Urdu-Parl, PURE) were **not** fetched.

## Attribution

- **Hermes** (https://huggingface.co/datasets/NousResearch/hermes-function-calling-v1, revision `dae3e1d28cfbcf4b915c04ea1e072030529b4bda`): NousResearch, Apache-2.0. JSON-mode configs only; the glaive config is not used (Glaive v2 sampled directly, avoiding overlap).
- **Glaive v2** (https://huggingface.co/datasets/glaiveai/glaive-function-calling-v2, revision `e7f4b6456019f5d8bcb991ef0dd67d8ff23221ac`): Glaive AI, Apache-2.0 (HF metadata; README empty — see `docs/datasets.md` #9).
- **ToolACE** (https://huggingface.co/datasets/Team-ACE/ToolACE, revision `6bda777c88d21e5a204703c1ee45597a8fa4f734`): Team-ACE, Apache-2.0. Cite arXiv:2409.00920. Synthetic credential-like values scrubbed.
- **MASSIVE ur-PK** (https://huggingface.co/datasets/AmazonScience/massive, revision `ff6bd8e4b27c3543e4f8fe2108f32bb95a6f8740`): Amazon, CC BY 4.0. Cite FitzGerald et al. 2022. Text MASSIVE only — not Speech-MASSIVE (CC BY-NC-SA).
- **Aya Urdu** (https://huggingface.co/datasets/CohereLabs/aya_dataset, revision `f9ea04583f02a8f86404ff6c58bf75fe637df8a2`): Cohere Labs, Apache-2.0. Cite Singh et al. 2024, arXiv:2402.06619. Dataset only — Aya models are CC-BY-NC and were not used.
- **CORD v2** (https://huggingface.co/datasets/naver-clova-ix/cord-v2, revision `7f0115a4b758a71d6473b8d085751692da2fef98`): NAVER Clova, CC BY 4.0. Cite Park et al. 2019. Labelled-word text/JSON only; no images.
- **Tatoeba en-ur** (https://opus.nlpl.eu/datasets/Tatoeba?pair=en&ur, OPUS v2023-04-12): Tatoeba contributors via OPUS, CC BY 2.0 FR (sentence-level authors are not in the OPUS package).
- **Synthetic invoices** (https://huggingface.co/datasets/katanaml-org/invoices-donut-data-v1, revision `d2cde298e79c`): katanaml-org, MIT. Seller/client/tax-id/IBAN header fields removed before emit.

## Re-running

```bash
npx tsx packages/training/ingest/aux-fetch.ts
# CORD ground-truth column projection needs hyparquet (optional, not in
# package.json): npm i --no-save hyparquet   (or HYPARQUET_MODULE=/path)
```

`aux-fetch.ts` now reproduces the v3 classification for the sources it
fetches: train-ready caps (function 319, MASSIVE 80, Aya 100, CORD 278
grounded), Taskmaster/Online Retail routed to `../auxiliary-excluded/`,
and manifest/README generation that preserves entries for sources a
partial run did not fetch. The extra slices (Tatoeba, Donut, and the
excluded Banking77/CLINC/When2Call/Wholesale/AI4I/World Bank sets) were
fetched by stream H, not `aux-fetch.ts`; their converters and v3
classification live in `ingest/converters/extra-auxiliary.ts`. A full
refetch was **not** rerun for v3 — rows are the v2 fetched rows, sliced,
relabelled and (CORD/MASSIVE) rebuilt as above, so a refetch may return
different rows at the same caps.
