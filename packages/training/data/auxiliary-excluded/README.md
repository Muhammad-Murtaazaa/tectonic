# Auxiliary data EXCLUDED from training (v3.1, 2026-12-26)

**Nothing in this directory is SFT data. Do not merge it into training
mixes.** These 3,162 rows were fetched in v2 (2026-12-25, licence-clean)
and excluded by the v3/v3.1 auxiliary cleanups. They are kept, with provenance
and reasons, so the decision is auditable and reversible — not because
they are trainable. Every row carries `meta.v3_status="excluded"`,
`meta.training_use="excluded-from-training (v3)"` and
`meta.exclusion_reason`. Per-dataset provenance, counts and reasons:
`manifest.json` in this directory.

| dataset | rows | file | exclusion reason |
| --- | ---: | --- | --- |
| Taskmaster-2 (food-ordering + music) | 300 | `taskmaster-dialogues.jsonl` | false-claim: system prompt frames the dialogues as Tectonic onboarding with a business owner; content does not match |
| Banking77 | 199 | `extra-banking77.jsonl` | generic consumer-banking intent, not SME/ERP language |
| CLINC150/OOS | 200 | `extra-clinc-oos.jsonl` | generic assistant intent/out-of-scope, not SME/ERP language |
| UCI AI4I 2020 maintenance | 200 | `extra-uci-ai4i-maintenance.jsonl` | synthetic predictive-maintenance labels, off-task |
| UCI Wholesale customers | 200 | `extra-uci-wholesale.jsonl` | channel/region prediction from spend, off-task, label-leakage-prone |
| When2Call no-call slice | 100 | `extra-when2call-nocall.jsonl` | mislabelled plain replies; dropped, does **not** count toward function rows |
| MASSIVE ur-PK remainder | 720 | `massive-urdu-remainder.jsonl` | over v3.1 cap (80 train-ready in `../auxiliary/`) |
| Aya Urdu remainder | 400 | `aya-urdu-remainder.jsonl` | over v3.1 cap (100 train-ready; long answers dropped first) |
| Tatoeba en-ur remainder | 240 | `extra-tatoeba-en-ur-remainder.jsonl` | over v3.1 cap (60 train-ready) |
| Online Retail II sample | 500 | `online-retail-invoices.jsonl` (+ `online-retail-seed.json`) | demo-only seed/testing data, never SFT |
| Glaive/ToolACE no-call rows | 81 | `function-calling-nocall.jsonl` | question-kind format, 51/81 contain no question |
| CORD ungrounded rows | 22 | `cord-ungrounded.jsonl` | answer value not in receipt text |
| **Total** | **3,162** | | |

Function-calling rows are **319 total**, all in
`../auxiliary/function-calling.jsonl` (Hermes 150 + Glaive 82 +
ToolACE 87 = 6.4% of core builder+change 5,000). No file here counts
toward that mix — in particular When2Call, whose v2 manifest entry
wrongly counted its 100 rows toward the function cap.

Notes:

- The MASSIVE remainder carries the v3 corrected system prompt (Urdu
  utterance slot extraction), so the v2 false small-business-owner
  framing does not survive anywhere. Taskmaster rows are verbatim: the
  false-claim prompt is the exclusion evidence.
- Online Retail seed aggregates (`online-retail-seed.json`, customer IDs
  anonymised) share the demo-only status.
- Re-including any slice needs a new decision recorded in
  `docs/datasets.md`, a cap/prompt fix where the reason demands one, and
  moving the file back to `../auxiliary/` with manifest updates in both
  places. `aux-fetch.ts` routes Taskmaster/Online Retail here on
  refetch; the other excluded sets are not refetched by it (stream H
  fetch; converters + classification in
  `ingest/converters/extra-auxiliary.ts`).
