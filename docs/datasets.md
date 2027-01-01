# Tectonic datasets registry — 18 public datasets, licences verified

Date checked: **2026-12-25**. Strategy (Muhammad): no public dataset maps a
business description to the right ERP modules, so the main training data is
built by us (gold set + synthetic, see `packages/training/data/DATA_CARD.md`);
these 18 public datasets only support. Every licence below was verified at
the official / Hugging Face / GitHub source — not taken on faith. Verdict =
may Tectonic use it for **commercial training** on the evidence found.
This is licence verification, not legal advice. No large datasets were
downloaded; metadata/viewer samples only. No Maps/OLX/Daraz scraping.

> **Correction (2026-12-25 review): not all 18 allow commercial use.**
> Any earlier summary saying these datasets "all allow commercial use"
> (or equivalent) is wrong and must not be repeated. On the evidence
> below: SMEDA (#2) is **NO** without written permission; xLAM (#7) is
> **SKIP** (conflicting CC-BY metadata vs "research purposes only",
> gated); PSIC (#1), Roman-Urdu-Parl (#13) and PURE (#18) are
> **UNCLEAR — do not rely**; SGD (#4), Urdu-Instruct (#12) and Bitext
> (#17) are share-alike. The rest are YES with the stated caveats.
> SMEDA-derived seed entries in `packages/training/data/seeds/` are
> being retagged by another stream to remove any implication of SMEDA
> licence or endorsement; until that lands, treat `SMEDA-prefeasibility`
> provenance tags as a label to fix, not a right to use the studies.
>
> Eval honesty pointer: the frozen eval suites are template-generated and
> the 164-case supplement (`packages/eval/src/supplement.ts`) is
> agent-authored and unreviewed; current scores are generator-copy
> metrics, not research-claim evidence. Hand-written cases, supplement
> review, freeze procedure and the B0/B1/P1/P2 gate:
> `docs/eval-human-kit.md`.

## Datasets tab correction (paste-ready)

Muhammad: replace the corresponding lines in your Datasets tab with
these two corrected lines (xLAM line + licence line):

```text
xLAM function-calling 60k — SKIP for commercial training: HF metadata says CC-BY but the official card says "research purposes only" and access is gated; do not download or train on it unless Salesforce clarifies in writing that CC-BY governs. Hermes/Glaive/ToolACE cover the function/JSON mix instead.
Licences: NOT all datasets allow commercial use. SMEDA = NO without written permission; xLAM = SKIP (conflicting terms); PSIC, Roman-Urdu-Parl and PURE = UNCLEAR, do not rely; SGD, Urdu-Instruct and Bitext = share-alike, keep derived sets segregated. See docs/datasets.md verdict table before using any of them.
```

## Master verdict table

| # | Dataset | Job | Licence | Commercial use |
|---|---|---|---|---|
| 1 | PSIC 2010 (PBS) | Business-type seeds | PBS open-govt policy, unnamed, not attached to document | **UNCLEAR** (policy leans yes; get PBS written confirmation) |
| 2 | SMEDA pre-feasibility studies | Business-type seeds | None granted; copyright asserted | **NO** without SMEDA written permission |
| 3 | tracki/companies-dataset | Company seeds (light) | MIT (HF card metadata only, weak provenance) | **YES**, with caveat + trademark-collision warning |
| 4 | Schema-Guided Dialogue (SGD) | Onboarding dialogue | CC BY-SA 4.0 | **YES, share-alike** — keep derived set segregated |
| 5 | Taskmaster-2 | Onboarding dialogue | CC BY 4.0 | **YES** |
| 6 | MASSIVE ur-PK | Urdu intents/slots | CC BY 4.0 (not Speech-MASSIVE, which is NC) | **YES** |
| 7 | xLAM function-calling 60k | Builder JSON mix | CC-BY metadata vs card "research purposes only", gated | **SKIP — do not use** unless Salesforce clarifies in writing |
| 8 | Hermes function-calling / JSON-mode | Builder JSON mix | Apache-2.0 | **YES** |
| 9 | Glaive function-calling v2 | Builder JSON mix (when-not-to-call) | Apache-2.0 (metadata only) | **YES** |
| 10 | ToolACE | Builder JSON mix | Apache-2.0 (metadata only; scrub synthetic credentials) | **YES** |
| 11 | Aya dataset, Urdu subset | Urdu SFT | Apache-2.0, commercial explicitly allowed | **YES** (Aya *models* are CC-BY-NC — never generate data with them) |
| 12 | Urdu-Instruct 51.7k (`large-traversaal/urdu-instruct`) | Urdu SFT | CC BY-SA 4.0, GPT-4o-generated | **YES, share-alike** — posture decision needed; never train on its test split |
| 13 | Roman-Urdu-Parl 6.4M pairs | Roman Urdu conversion | Apache tag only on a non-author mirror; no original-author licence found | **UNCLEAR — do not rely** without author permission |
| 14 | RomanUrdu Sentiment Corpus 134k | Roman Urdu style | Apache-2.0 explicit commercial, contradictory ethics text | **YES** (author confirmation recommended; sibling 99k set is CC BY-NC — do not confuse) |
| 15 | Online Retail II (UCI 502) | Demo-business seed data | CC BY 4.0 | **YES** |
| 16 | CORD v2 receipts | Bill-photo OCR | CC BY 4.0 | **YES** |
| 17 | Bitext customer support 26.9k | Assistant QA | CDLA-Sharing-1.0 | **YES, share-alike** if publishing enhanced data |
| 18 | PURE requirements docs | Change-request phrasing | Indexed CC BY but record disclaims licence knowledge | **UNCLEAR** — study phrasing only, author originals |

**AVOID:** `alpaca_urdu_taco` (CC BY-NC, machine-translated Urdu), ERUPD
(no dataset licence), scraped Google Maps / OLX / Daraz listings (ToS).

## Decisions for Muhammad

1. **xLAM (#7): SKIP.** Do not download, accept the gate, or train on it. Hermes/Glaive/ToolACE cover the
   function/JSON mix. Only revisit with Salesforce written clarification.
2. **Share-alike posture (SGD #4, Urdu-Instruct #12, Bitext #17):** internal
   training only vs publishing adapted data/model under the same licence.
   Until decided, keep derived sets segregated and licence-tagged.
3. **Written permissions if wanted:** SMEDA (#2), PBS for PSIC (#1),
   Roman-Urdu-Parl authors (#13), PURE (#18). None of these block v0 —
   seeds/gold/synthetic are already built without them. Note: the gold set is agent-authored pending human review, and SMEDA-tagged seed entries are being retagged (see correction banner).

## How external data enters training

Converters live in `packages/training/ingest/converters/` (one per job
above), licence field required before any fetch, function/JSON mix hard-capped
at 5–10%. See `packages/training/ingest/README.md` and
`docs/ai-training.md` §9 for what to give us per new dataset (name/link,
licence, language, size).

## Download / merge status (2026-12-25, stream G)

Muhammad approved fetching the YES-verdict sets. Bounded samples were
fetched and merged into `packages/training/data/auxiliary/` by
`packages/training/ingest/aux-fetch.ts`; full provenance (source URL,
revision, licence, fetched/kept/dropped by reason, attribution) is in
`packages/training/data/auxiliary/manifest.json` + `README.md`. Rows are
source+licence tagged, credential-scrubbed, validated by
`packages/training/src/aux-validate.ts`, eval-leakage-checked and deduped
vs core. Core synthetic/gold counts are unchanged.

| # | Dataset | Licence | Fetched | Kept | Where |
|---|---|---|---:|---:|---|
| 8 | Hermes json-mode configs | Apache-2.0 | 200 | 150 | `auxiliary/function-calling.jsonl` |
| 9 | Glaive v2 | Apache-2.0 | 300 | 82 | `auxiliary/function-calling.jsonl` |
| 10 | ToolACE (credentials scrubbed: 2 rows) | Apache-2.0 | 200 | 87 | `auxiliary/function-calling.jsonl` |
| 6 | MASSIVE ur-PK (train partition) | CC BY 4.0 | 1,100 | 80 train-ready (720 excluded) | `auxiliary/massive-urdu.jsonl` |
| 5 | Taskmaster-2 (food-ordering + music) | CC BY 4.0 | 300 | 0 — excluded (false-claim) | `auxiliary-excluded/taskmaster-dialogues.jsonl` |
| 11 | Aya Urdu subset (654 Urdu rows total) | Apache-2.0 | 600 | 100 train-ready (400 excluded) | `auxiliary/aya-urdu.jsonl` |
| 16 | CORD v2 (labelled-word text/JSON, no images) | CC BY 4.0 | 400 | 278, rebuilt grounded (22 ungrounded excluded) | `auxiliary/cord-bills.jsonl` |
| 15 | Online Retail II (sampled windows, aggregated) | CC BY 4.0 | 15,400 lines | 0 — excluded, demo-only | `auxiliary-excluded/online-retail-invoices.jsonl` (+ seed aggregates) |

Function/JSON mix total **319 rows = 6.4% of core builder+change 5,000**
(hard band 5–10% = 250–500, enforced in code). Hermes' glaive config was
skipped to avoid Hermes/Glaive overlap; user-query dedupe also applied.
Aya *models* were not used (dataset only). Online Retail II rows are
demo/testing only, not SFT, and now live in `auxiliary-excluded/`.
Counts above are the v3.1 classification (next section), superseding the
v2 kept counts (MASSIVE 800, Taskmaster 300, Aya 500, Retail 500 in
`auxiliary/`). **Not fetched:** share-alike SGD (#4),
Urdu-Instruct (#12), Bitext (#17); blocked/unclear SMEDA (#2), xLAM (#7),
PSIC (#1), Roman-Urdu-Parl (#13), PURE (#18) — verdicts unchanged.
Per-dataset "Sample status: metadata only / not downloaded" notes below
describe the original licence check and are superseded by this section
for the eight sets above.

## v3.1 auxiliary classification (2026-12-26)

Dataset v3 cleanup of everything fetched in v2 (4,296 rows), plus the
v3.1 final cleanup: 81 no-call question-kind rows and 22 ungrounded
CORD rows excluded, onboard auxiliary trimmed 600 -> 240 (~12% of
onboard train; report onboard eval with/without it — ablation). Train-ready
rows are the only auxiliary SFT data; excluded rows are kept with
reasons for audit, reference rows are lookup-only. Manifests:
`packages/training/data/auxiliary/manifest.json` (train-ready, former
`manifest-extra.json` merged in),
`packages/training/data/auxiliary-excluded/manifest.json` (excluded,
per-dataset rows + reason), `packages/training/data/reference/README.md`.

**Train-ready — `data/auxiliary/`, 987 rows in files (983 kept in mixes)**

| Dataset | Rows | Note |
| --- | ---: | --- |
| Hermes json-mode / Glaive v2 / ToolACE | 150 / 82 / 87 = **319** | The **only** function-calling count anywhere: 6.4% of core builder+change 5,000; 81 no-call rows excluded |
| Aya Urdu slice | 100 | Capped 500 -> 250 (v3) -> 100 (v3.1, long answers dropped first) |
| Tatoeba en-ur slice | 60 | Capped 300 -> 150 (v3) -> 60 (v3.1) |
| Donut synthetic invoices | 150 | All v2 rows |
| CORD v2 receipts | 278 | **Rebuilt grounded** (below); 22 value-ungrounded excluded in v3.1 |
| MASSIVE ur-PK slice | 80 | Capped 800 -> 200 (v3) -> 80 (v3.1); corrected prompt (below) |

**Excluded from training — `data/auxiliary-excluded/`, 3,162 rows**

| Dataset | Rows | Reason |
| --- | ---: | --- |
| Taskmaster-2 | 300 | False-claim: prompt frames food-ordering/music dialogues as Tectonic onboarding with a business owner |
| Banking77 | 199 | Generic consumer-banking intent, not SME/ERP language |
| CLINC150/OOS | 200 | Generic assistant intent/out-of-scope, not SME/ERP language |
| UCI AI4I maintenance | 200 | Synthetic predictive-maintenance labels, off-task |
| UCI Wholesale | 200 | Channel/region prediction from spend, off-task, label-leakage-prone |
| When2Call no-call | 100 | Mislabelled plain replies; dropped, does **not** count toward function rows |
| MASSIVE remainder | 720 | Over the 80 cap |
| Aya remainder | 400 | Over the 100 cap |
| Tatoeba remainder | 240 | Over the 60 cap |
| Glaive/ToolACE no-call | 81 | Question-kind format, 51/81 no question |
| CORD ungrounded | 22 | Answer value not in receipt text |
| Online Retail II (+ seed) | 500 | Demo-only seed/testing data, never SFT |

**Reference — `data/reference/`, 147 rows:** World Bank WDI Pakistan is a
lookup source for the assistant tool (retrieve and cite at answer time),
never SFT.

**OpenAI-generated note (Hermes / Glaive / ToolACE):** these rows are
wholly or partly generated with OpenAI models. Their Apache-2.0 dataset
licences are real, but OpenAI's terms restrict using OpenAI outputs to
develop competing models. That residual terms risk is recorded here and
accepted as a posture decision for this capped 319-row slice; it is not
cleared by the Apache licence alone. (Also noted in #8/#9/#10 below and
in the auxiliary manifest.)

**CORD rebuild:** v2 user turns were `{"image_ref": …}` only, leaving
the assistant bill JSON ungrounded. Ground truth was re-fetched
2026-12-25 (train shards 00000+00001, `ground_truth` column projection
via hyparquet range requests, no images); user turns are now receipt
text rebuilt from `valid_line` labelled words grouped by `row_id` and
sorted by quad position. 0 image_ref-only rows in train-ready; assistant
JSON unchanged (`gt_parse`).

**MASSIVE prompt correction:** the v2 system prompt claimed utterances
came "from a small-business owner"; MASSIVE is general assistant speech
(alarms, weather, lights, calendar). The prompt now describes Urdu
utterance intent/slot extraction, in both the train-ready slice and the
excluded remainder.

Regeneration: `ingest/aux-fetch.ts` reproduces this classification for
its sources (caps, prompts, CORD grounding, excluded routing, manifest
generation preserving stream-H entries); extra-slice converters and
classification live in `ingest/converters/extra-auxiliary.ts`
(`EXTRA_AUX_V3`). A full refetch was not rerun for v3 — rows are the v2
fetched rows sliced, relabelled and rebuilt as above.

---

Date checked: **2026-12-25**. Verified by web search plus opening the official /
Hugging Face / GitHub pages listed per dataset. No large datasets were downloaded;
no Maps/OLX/Daraz scraping; nothing deployed or pushed.

Verdict = may Tectonic use it for **commercial training** (training models / building
seed data for a commercial product), on the evidence found at the official source?

## ⚠️ Flags — read first

> **SMEDA pre-feasibility studies: NO.** No open licence is granted anywhere on
> smeda.org. The official Disclaimer asserts copyright exclusively owned by SMEDA
> and calls gathering site content without lawful authority illegal (quote in §2).
> Do **not** train on, bulk-download, or redistribute SMEDA studies for Tectonic
> without prior written permission from SMEDA. Free-to-download ≠ free-to-reuse.
>
> **PSIC 2010: UNCLEAR (leaning yes).** PBS's Data Dissemination policy says Tier 1
> code lists carry an open licence permitting commercial reuse with attribution, but
> no named licence text is attached to the PSIC document itself and the site footer
> says "All Rights Reserved". Use with attribution; get written confirmation from
> PBS before relying on it commercially at scale (see §1).
>
> **Schema-Guided Dialogue: YES, but share-alike.** CC BY-SA 4.0 allows commercial
> use, but adapted material must be shared under the same licence. Keep any
> SGD-derived training set segregated and licence-tagged; do not merge it into a
> proprietary dataset you intend to keep closed (see §4).
>
> **tracki/companies-dataset: YES on its declared MIT tag, weak provenance.** The
> MIT claim is only in the Hugging Face card metadata — there is no LICENSE file in
> the repo and no named copyright holder. Low legal risk, but record the caveat and
> the trademark-collision warning (see §3).

## Verdict table

| # | Dataset | Licence (as stated at source) | Commercial training | Attribution / share-alike | Gated |
|---|---|---|---|---|---|
| 1 | PSIC 2010 (PBS) | PBS open government licence per Data Dissemination policy (unnamed, not attached to document) | **UNCLEAR** (policy says yes) | Attribution required | No |
| 2 | SMEDA pre-feasibility studies | None granted; SMEDA copyright asserted | **NO** (without written permission) | n/a — no reuse right | No (public PDFs) |
| 3 | tracki/companies-dataset | MIT (HF card metadata only) | **YES** | Keep copyright/permission notice | No |
| 4 | Schema-Guided Dialogue (Google) | CC BY-SA 4.0 | **YES** | Attribution + **share-alike** | No |
| 5 | Taskmaster-2 (Google) | CC BY 4.0 | **YES** | Attribution | No |
| 6 | MASSIVE ur-PK (Amazon) | CC BY 4.0 | **YES** | Attribution | No |

---

## 1. PSIC 2010 — Pakistan Standard Industrial Classification (PBS)

- **Official source:**
  - Index page: https://www.pbs.gov.pk/classifications/ — lists "Pakistan Standard
    Industrial Classification (All Economic Activities) 2010 … PSIC Rev. 4".
  - Document (4-digit): https://www.pbs.gov.pk/wp-content/uploads/2020/07/Industry-Classiciation-4-digits.pdf
    (URL spelling is PBS's own.)
  - Licence policy: https://www.pbs.gov.pk/data-dissemination/
- **Licence / verdict: UNCLEAR (leaning YES).** Evidence, PBS Data Dissemination
  policy (official page, opened 2026-12-25):
  - Tier 1 "Open Aggregate" explicitly includes "Tables, indicators, publications,
    metadata, **code lists**, non-confidential APIs" — PSIC is a code list.
  - "Tier 1/2 products and Public Use Files carry a standard open government licence
    **permitting copying, adaptation and commercial/non-commercial reuse with
    attribution**."
  - Counter-signals: the policy says such material "shall **normally** be released …
    under an open license" (policy intent, not a licence deed), no named licence
    (e.g. CC BY) or licence text is linked from the PSIC PDF or classifications
    page, and the site footer reads "Pakistan Bureau of Statistics © 2026. All
    Rights Reserved". The policy page also carries no visible effective date.
  - Practical reading: commercial reuse with attribution is very likely intended,
    but the instrument is not pinned to this document. Before commercial reliance,
    email PBS (address on classifications page: pbs@pbs.gov.pk) for confirmation and
    file the reply here.
- **Size / structure:** 21 sections (A–U), 88 divisions, 238 groups, 419 classes at
  4 digits (identical to UN ISIC Rev. 4 to class level; PSIC extends to 5+ digit
  subclasses in the full classification). The linked PBS PDF is the 4-digit list.
- **Languages:** English.
- **Job in Tectonic:** business seeds / onboarding — canonical Pakistani business-type
  taxonomy: map an owner's description ("kirana store", "textile mill") to a PSIC
  code, then to module presets; also a controlled vocabulary for synthetic profile
  generation so seeds cover real sectors instead of template favourites.
- **Download method:** direct PDF download from pbs.gov.pk (no login). Parse to
  CSV/JSON locally once permission/attribution is settled.
- **Sample status:** metadata + document text preview fetched via browser (not saved
  to repo). No bulk download made.
- **Restrictions:** attribution to PBS; no share-alike stated; not gated. Note ISIC
  Rev. 4 has been superseded internationally by Rev. 5 — PSIC 2010 remains the
  Pakistan standard on the PBS page.

## 2. SMEDA pre-feasibility studies (smeda.org) — ⚠️ NO

- **Official source:**
  - Category example (Services, 44 studies listed when opened):
    https://www.smeda.org/index.php?option=com_phocadownload&view=category&id=147:services&Itemid=308
  - Terms of Use: https://www.smeda.org/index.php?option=com_content&view=article&id=178:terms-of-use&Itemid=203&catid=52
  - Disclaimer: https://www.smeda.org/index.php?option=com_content&view=article&id=117:disclaimer&Itemid=202&catid=52
- **Licence / verdict: NO — no licence granted; commercial training not permitted
  without written permission.** Evidence:
  - Disclaimer (official, opened 2026-12-25): "The banners and all the content
    appearing on the SMEDA website are **protected under the copyright law**, and all
    the rights, titles, and interests … are **exclusively owned by SMEDA**… Any
    attempt … to access, gather, or take control of … the information, content, or
    data appearing or placed on the SMEDA website shall be **illegal, without lawful
    authority**…"
  - Terms of Use contain only liability disclaimers and "used for lawful purposes
    only" / no interference with site purpose — **no reuse, copying, adaptation, or
    commercial-use grant** of any kind.
  - Individual studies carry a liability DISCLAIMER (figures approximate; do your own
    due diligence) — again, no licence. (Seen in search-indexed text of official
    PDFs; PDFs themselves not downloaded.)
  - "Free of cost" download for entrepreneurs (SMEDA's stated purpose) is an access
    offer for business planning, not a copyright licence. A non-official site
    (projects.powerlunch.pk) purporting to state SMEDA terms with a non-commercial
    clause was found in search and **disregarded** — it is not smeda.org.
- **Size:** 400+ studies across 20+ sector categories (per SMEDA-linked reporting /
  tender notices found in search; Services category alone listed 44 when opened).
  Each is a PDF with project brief, capacity, machinery, staffing, costs, financials.
- **Languages:** English (some Urdu translations have existed historically; not
  verified on the current site in this check).
- **Job in Tectonic (intended, now blocked):** business seeds — real Pakistani SME
  archetypes (capital, staff, machinery, process) to ground synthetic business
  profiles and onboarding questions. **Blocked pending written SMEDA permission.**
  Lawful alternatives: write our own archetypes informed by general knowledge, or
  request a licence/partnership from SMEDA in writing.
- **Download method:** public per-study PDF download via Phoca Download categories,
  no login — but see licence verdict; do not bulk-harvest.
- **Sample status:** metadata only (category + Terms + Disclaimer pages opened).
  No study PDFs downloaded.
- **Restrictions:** full copyright asserted; no attribution/share-alike route because
  no reuse right is offered; not gated technically, restricted legally.

## 3. tracki/companies-dataset (Hugging Face)

- **Official source:**
  - Repo files: https://huggingface.co/datasets/tracki/companies-dataset/tree/main
  - Card/README: https://huggingface.co/datasets/tracki/companies-dataset/blob/main/README.md
  - Viewer: https://huggingface.co/datasets/tracki/companies-dataset/viewer
- **Licence / verdict: YES (declared MIT), with provenance caveat.** Evidence: card
  YAML metadata states `license: mit` (the only occurrence of "license" in the
  README). The repo file list (28 entries, opened 2026-12-25) contains **no LICENSE
  file** and the card names no copyright holder, so the MIT grant rests solely on
  the uploader's metadata tag. MIT itself permits commercial use, copying,
  modification and distribution provided the copyright/permission notice is kept.
  Tags include `synthetic-data` and `educational-project` (a tag, not a licence
  restriction).
- **Size:** 10,196 rows × 18 columns; `companies_final.parquet` 1.3 MB /
  `companies_final.csv` 3.5 MB. Fully synthetic: content fields written by
  Qwen2.5-3B-Instruct, names/taglines regenerated by Qwen2.5-0.5B-Instruct,
  validated/deduped (card's own account).
- **Languages:** English (`language: en`).
- **Job in Tectonic:** business seeds (weak fit) — synthetic company-profile shapes
  (industry, business/revenue model, target customer) for builder-model variety.
  Caveats from the card itself: 99.0% HQ USA, 87.3% B2B, 97.3% Cloud, distribution
  collapse, and **real trademark collisions** (10 exact matches incl. Asana, Figma,
  Slack, Zoom with fabricated figures). Filter names, never present rows as real
  companies, and do not expect Pakistani SME coverage.
- **Download method:** HF `datasets` load (config `default`, train split =
  companies_final.parquet) or direct file download; not gated.
- **Sample status:** metadata only (card + file list opened; rows seen only as
  search-result snippets). Nothing downloaded.
- **Restrictions:** MIT notice retention; no share-alike; not gated. Trademark risk
  is in the data, not the licence.

## 4. Schema-Guided Dialogue — SGD (Google)

- **Official source:**
  - GitHub (archived, canonical): https://github.com/google-research-datasets/dstc8-schema-guided-dialogue
  - Hugging Face mirror: https://huggingface.co/datasets/google-research-datasets/schema_guided_dstc8
- **Licence / verdict: YES, share-alike.** Evidence: repo README "License" section —
  "The SGD and SGD-X datasets are released under **CC BY-SA 4.0** license. For the
  full license, see LICENSE.txt" (LICENSE.txt present in repo root; GitHub also
  classifies the repo CC-BY-SA-4.0). HF card repeats: "The dataset is released under
  CC BY-SA 4.0 license." CC BY-SA 4.0 permits commercial use and adaptation with
  attribution, provided adapted material is shared under the same licence.
- **Size:** 20k+ annotated multi-domain task-oriented dialogues, 20 domains
  (banks, events, media, calendar, travel, weather…), with schemas (intents/slots),
  dialogue state, service calls/results; train/dev/test splits, plus SGD-X schema
  variants. (Older HF card says 18k/17 domains — the GitHub README is current.)
- **Languages:** English.
- **Job in Tectonic:** onboarding — teach the onboarding/assistant model schema-guided
  slot filling: ask for missing required slots, confirm before transactional calls,
  track state across turns. Closest public analogue to BusinessProfile collection.
  Keep derived data in a separate CC BY-SA-tagged shard.
- **Download method:** git clone of the GitHub repo (JSON in train/dev/test) or HF
  datasets load; not gated.
- **Sample status:** metadata only (repo page/README opened). Nothing downloaded.
- **Restrictions:** attribution + citation of Rastogi et al. 2020 (and Lee et al.
  2022 for SGD-X) as requested in README; **share-alike on adapted material**;
  provided "AS IS" without warranty; not gated.

## 5. Taskmaster-2 (Google)

- **Official source:**
  - README (licence + data): https://github.com/google-research-datasets/Taskmaster/blob/master/TM-2-2020/README.md
  - Hugging Face: https://huggingface.co/datasets/google-research-datasets/taskmaster2/tree/main
- **Licence / verdict: YES.** Evidence: README "COPYRIGHT NOTICE" — "This is the work
  of Bill Byrne, Karthik Krishnamoorthi, Saravanan Ganesh, Amit Dubey, Kyu-Young Kim
  and Andy Cedilnik from Google LLC, made available under the **Creative Commons
  Attribution 4.0 License**" with link to the licence. CC BY 4.0 permits commercial
  use and adaptation with attribution; no share-alike.
- **Size:** 17,289 dialogues, 7 domains (restaurants 3,276; food ordering 1,050;
  movies 3,047; hotels 2,355; flights 2,481; music 1,602; sports 3,478), one JSON
  file per domain, Wizard-of-Oz spoken dialogues transcribed, with segment
  annotations.
- **Languages:** English.
- **Job in Tectonic:** onboarding — natural, disfluent, search/recommendation-style
  user phrasing and clarification behaviour, to stop the onboarding model sounding
  like a form. Domain content (flights/movies) is off-topic; use for dialogue
  mechanics, not business facts.
- **Download method:** git clone (TM-2-2020/data/*.json) or HF datasets load; not gated.
- **Sample status:** metadata only (README opened). Nothing downloaded.
- **Restrictions:** attribution to the named authors/Google LLC; no share-alike;
  not gated.

## 6. MASSIVE ur-PK (Amazon)

- **Official source:**
  - Amazon Science announcement: https://www.amazon.science/blog/amazon-releases-51-language-dataset-for-language-understanding
  - Hugging Face card: https://huggingface.co/datasets/AmazonScience/massive/raw/main/README.md
  - Loader with embedded licence text: https://huggingface.co/datasets/AmazonScience/massive/blob/main/massive.py
- **Licence / verdict: YES.** Evidence: Amazon Science — "**MASSIVE is licensed under
  the CC BY 4.0 license**, encouraging its broadest possible use across academia and
  industry." HF card metadata: `license: cc-by-4.0`; the loader embeds the full CC BY
  4.0 text headed "Copyright Amazon.com Inc. or its affiliates." CC BY 4.0 permits
  commercial use/adaptation with attribution; no share-alike.
  - ⚠️ Do not confuse with **Speech-MASSIVE** (audio extension), which is
    CC BY-NC-SA 4.0 — non-commercial. This registry entry is text MASSIVE only.
- **Size:** 1M+ parallel utterances, 51 languages in v1.0 (52 in v1.1, ca-ES added),
  **19,521 utterances per language** — so ur-PK ≈ 19.5k Urdu utterances with intent
  (60 intents) and slot (55 slot types) annotations, 18 domains.
- **Languages:** 51–52 locales incl. **ur-PK (Urdu, Pakistan)** and en-US; parallel
  across languages (same utterance, professionally localised from SLURP).
- **Job in Tectonic:** onboarding (Urdu) — real Urdu-script intent/slot examples to
  strengthen Urdu understanding and EN↔UR parallel pairs for language-match training.
  Single-shot assistant commands, not multi-turn onboarding; adapt, don't copy raw
  into dialogue SFT without restructuring.
- **Download method:** HF datasets load with config `ur-PK` (locale subset, served
  from v1.1) or the S3 tarball named in the loader
  (amazon-massive-dataset-1.1.tar.gz — large; prefer the single-locale HF config).
  Not gated.
- **Sample status:** metadata only (announcement, card, loader opened). Nothing
  downloaded.
- **Restrictions:** attribution to Amazon / FitzGerald et al. 2022; no share-alike;
  not gated.

---

## Method and limits

- Each verdict rests on text opened at the official/HF/GitHub source on 2026-12-25,
  quoted or paraphrased above with its location (card metadata, README licence
  section, LICENSE.txt presence, official Terms/Disclaimer/policy pages).
- This is licence verification, not legal advice. PSIC (unnamed policy licence) and
  SMEDA (no licence) both need a written answer from the owner before commercial
  reliance; SGD's share-alike needs a data-segregation decision before mixing.
- Sample status for all six: **metadata only**, except PSIC where the PDF text was
  previewed in-browser. No dataset files were saved into the repo in this check.

---

Licence verification 2/3. **Date checked: 2026-12-25.**
Method: web search, then opening the official Hugging Face dataset pages (and, where the
card was silent, the publisher's paper). Commercial-use claims were not taken on faith.
No dataset was downloaded (no large downloads in this pass); "sample status" below means
rows inspected in the Hugging Face dataset viewer / card example only.
This is a provenance record, not legal advice. Re-check each card immediately before any
download or training run, and pin the exact revision used.

## Verdict table

| # | Dataset | Licence (evidence) | Commercial use | Gated? | Tectonic job |
|---|---|---|---|---|---|
| 7 | Salesforce/xlam-function-calling-60k | CC-BY-4.0 metadata **but** card says "research purposes only" | **UNCLEAR — treat as NO** ⚠️ | **Yes — Muhammad action** | Builder JSON/function mix, capped 5–10% — **exclude until clarified** |
| 8 | NousResearch/hermes-function-calling-v1 | Apache-2.0 (HF metadata) | **YES** | No | Builder JSON/function mix, capped 5–10% (JSON-mode configs most relevant) |
| 9 | glaiveai/glaive-function-calling-v2 | Apache-2.0 (HF metadata tag; README empty) | **YES** (metadata-only evidence) | No | Builder JSON/function mix, capped 5–10%, heavily deduped/sampled |
| 10 | Team-ACE/ToolACE | Apache-2.0 (HF metadata tag; no licence section/file) | **YES** (metadata-only evidence) | No | Builder JSON/function mix, capped 5–10%, format conversion required |
| 11 | CohereLabs/aya_dataset (Urdu subset) | Apache-2.0, card explicitly allows commercial | **YES** (dataset only — **not** Aya models) | No | Urdu SFT (onboarding), filter `language_code = urd` |
| 12 | large-traversaal/urdu-instruct | CC BY-SA 4.0 (paper Appendix E; card silent) | **YES, conditional** — share-alike ⚠️ | No | Urdu SFT (onboarding), train split only |

**Flagged NOT safely commercial — SKIP:** #7 xLAM (conflicting terms). **Conditional/copyleft:** #12.
**Do not confuse:** Aya *models* (aya-23, aya-expanse, aya-vision) are CC-BY-NC — non-commercial.
That restriction does **not** apply to the Aya *Dataset* (#11), which is Apache-2.0.

---

## 7. xLAM function-calling 60k (Salesforce / APIGen)

- **Exact source:** https://huggingface.co/datasets/Salesforce/xlam-function-calling-60k
- **Licence + verdict: SKIP — do not use for commercial Tectonic training.** (Terms conflict; unclear means no.)
  - Evidence for CC-BY-4.0: HF card metadata declares CC-BY-4.0 (consistently reported by
    downstream cards/audits citing the card, e.g. source-redistribution audits recording
    "HF card declares CC-BY-4.0; upstream access is gated", revision
    `26d14ebfe18b1f7b524bd39b404b50af5dc97866`). CC-BY-4.0 by itself permits commercial use
    with attribution.
  - Evidence against: the official card's Ethical Considerations section, read directly on
    the HF page on 2026-12-25, states: *"This release is for research purposes only in
    support of an academic paper."* That notice conflicts with a plain CC-BY grant.
  - The sibling xLAM **models** are separately CC-BY-NC-4.0 / research-only — do not use
    those weights commercially either; but the dataset conflict stands on its own.
  - **Action:** exclude from any commercial mix unless Salesforce clarifies in writing that
    CC-BY-4.0 governs and the research-only notice is not a use restriction. Do not rely on
    mirrors (e.g. argilla/apigen-function-calling) to launder the terms — provenance follows
    the data.
- **Size:** 60,000 rows; 3,673 executable APIs across 21 categories; verified by format
  checking, function execution, and semantic verification; human eval on 600 samples >95%
  correct (card). First 33,659 rows generated by DeepSeek-V2-Chat, remainder by
  Mixtral-8x22B-Instruct (card) — record generator provenance if ever used.
- **Languages:** English.
- **Job:** builder JSON/function mix, capped 5–10% — **only if** the licence conflict is
  resolved. Quality is high (execution-verified), which is exactly why the flag matters.
- **Gated/access: YES — Muhammad action.** HF page banner: "Acknowledge to follow
  corresponding license and cite APIGen to access the repository"; login + accept conditions
  required before files are accessible. Only Muhammad should click through that agreement,
  and only if we decide to pursue clarification/use.
- **Download/sample status:** not downloaded; card + worked example inspected only (viewer
  is behind the gate).
- **Restrictions:** attribution + APIGen citation (arXiv:2406.18518) under CC-BY; research-only
  notice (above); Salesforce AUP/AI AUP referenced on card.

## 8. Hermes function-calling / JSON-mode (NousResearch)

- **Exact source:** https://huggingface.co/datasets/NousResearch/hermes-function-calling-v1
- **Licence + verdict: Apache-2.0 — commercial YES.**
  - Evidence: HF repository metadata declares `license:apache-2.0` (confirmed via the
    repo's own discussion noting the metadata declaration, and multiple downstream cards
    citing "source license (from dataset card metadata): apache-2.0"). The card text itself
    has no separate licence section, and there is no LICENSE file in the repo — keep the
    Apache-2.0 notice/attribution in Tectonic's data card to be safe.
- **Size:** 11,578 rows across 5 configs: `func_calling_singleturn` 1,893; `func_calling`
  (multi-turn) 1,893; `glaive_func_calling` 5,209; `json_mode_agentic` 1,342;
  `json_mode_singleturn` 1,241. ShareGPT-style `conversations` + `tools`.
- **Languages:** English (synthetic; generation led by @interstellarninja with NousResearch).
- **Job:** builder JSON/function mix, capped 5–10%. The two `json_mode_*` configs are the
  most directly relevant to Tectonic's schema-faithful JSON output (ModulePlan/ModulePatch);
  function-calling configs teach `<tool_call>` wrapping, which must be reformatted to
  Tectonic's output contract, not trained verbatim.
- **Overlap warning:** `glaive_func_calling` is an updated/cleaned Glaive 5k subset — if
  Glaive v2 (#9) is also used, dedupe across the two or drop one source for that slice.
- **Gated/access:** No. Viewer and files publicly accessible.
- **Download/sample status:** not downloaded; viewer rows + card examples (incl. JSON-mode
  schema examples) inspected.
- **Restrictions:** Apache-2.0 notice retention; no share-alike, no non-commercial clause. **OpenAI-generated:** rows are partly OpenAI-model-generated — see the OpenAI-generated note in "v3 auxiliary classification" above (Apache licence real; OpenAI output terms risk accepted for the capped slice).

## 9. Glaive function-calling v2

- **Exact source:** https://huggingface.co/datasets/glaiveai/glaive-function-calling-v2
- **Licence + verdict: Apache-2.0 — commercial YES, on metadata evidence only.**
  - Evidence: HF metadata tags on the repo include `license:apache-2.0`, `language:en`,
    `size_categories:100k<n<1m`. The official page states **"README.md exists but content
    is empty"** — there is no card text, licence section, or provenance statement to read.
  - Caveat: at least one downstream dataset card lists Glaive v2 as CC-BY-4.0, which
    conflicts with the repo's own Apache-2.0 tag. The repo tag is the primary source and
    Apache-2.0 is the consistent reading across most downstream users, but record the
    discrepancy and re-check the tag at download time. Either licence permits commercial
    use with attribution, so the verdict does not flip — only the attribution obligation does.
- **Size:** 112,960 rows (`system` + `chat` flat-text format, `<functioncall> {...}` calls).
- **Languages:** English.
- **Job:** builder JSON/function mix, capped 5–10% — sample a small deduped slice only.
  Known heavy duplication/near-duplication and many no-function general-chat rows; naive
  random splits leak. Dedupe by query, validate gold calls against their schemas, and
  reformat out of the flat-text `<functioncall>` convention before training.
- **Gated/access:** No.
- **Download/sample status:** not downloaded; viewer rows inspected (call, no-call/refusal,
  and clarification patterns all present).
- **Restrictions:** Apache-2.0 notice retention (or CC-BY attribution if that reading is
  adopted — satisfying both is trivial: attribute Glaive AI in the data card).
  **OpenAI-generated:** Glaive v2 was generated with OpenAI models — see the
  OpenAI-generated note in "v3 auxiliary classification" above.

## 10. ToolACE

- **Exact source:** https://huggingface.co/datasets/Team-ACE/ToolACE
- **Licence + verdict: Apache-2.0 — commercial YES, on metadata evidence only.**
  - Evidence: HF metadata declares `apache-2.0` (README tag evidence at revision
    `6bda777c88d21e5a204703c1ee45597a8fa4f734`; not gated). The card text itself contains
    no licence section, and there is no top-level LICENSE file in the repo — same
    notice-retention precaution as #8/#9.
- **Size:** 11,300 multi-turn tool-use dialogues; API pool of 26,507 APIs; dual-layer
  (rule-based + model-based) verification (card; paper arXiv:2409.00920).
- **Languages:** English.
- **Job:** builder JSON/function mix, capped 5–10%. Calls use bracket/Pythonic notation
  (e.g. `[GetListings(sort="NEWEST", city="Cape Coral")]`), **not** JSON — a conversion
  step to Tectonic's JSON contract is mandatory; do not train the raw format. Includes
  missing-parameter / no-suitable-function patterns useful for trap/clarification behaviour.
  Note some rows contain synthetic credential-like strings (API keys/cookies in dialogue) —
  scrub before training so the model never learns to echo secrets.
- **Gated/access:** No.
- **Download/sample status:** not downloaded; viewer rows inspected.
- **Restrictions:** Apache-2.0 notice retention; cite the ToolACE paper. **OpenAI-generated:** ToolACE dialogues were generated with OpenAI models — see the OpenAI-generated note in "v3 auxiliary classification" above.

## 11. Aya dataset — Urdu subset (Cohere For AI / Cohere Labs)

- **Exact source:** https://huggingface.co/datasets/CohereLabs/aya_dataset
  (formerly published under CohereForAI; CohereLabs is the current org on the live page).
- **Licence + verdict: Apache-2.0 — commercial YES for the dataset.**
  - Evidence, read directly on the official card (2026-12-25), Licensing Information:
    *"This dataset can be used for any purpose, whether academic or commercial, under the
    terms of the Apache 2.0 License."* The Aya paper likewise states the Aya Dataset,
    Collection, and Evaluation Suite were open-sourced under permissive Apache-2.0.
  - **The known Aya restrictions apply to the models, not this dataset:** aya-23 /
    aya-expanse / aya-vision weights are CC-BY-NC (plus Cohere's Acceptable Use Policy,
    which also bars generating synthetic data for commercial purposes from those models).
    **Do not** use Aya model weights, and do not generate Tectonic training data with an
    Aya model, for commercial purposes. Training *on* `aya_dataset` rows is a different,
    permitted act.
  - **Aya Collection warning:** the separate 513M-instance `aya_collection` (incl. its
    language-split version, where Urdu `urd` totals 4,458,081 templated/translated rows)
    carries a headline Apache-2.0 but is built by templating/translating many upstream
    datasets with their own terms. This registry entry covers **`aya_dataset` only**.
    Do not pull Collection Urdu rows under this verdict without a separate per-source
    provenance check.
- **Size:** 204k human-annotated prompt–completion pairs (train 202,364; test 1,750 across
  7 languages, Urdu not in test), 65 languages (71 incl. dialects/scripts). Urdu (`urd`,
  listed as mid-resource) is included, but **the card does not state the Urdu row count** —
  it must be counted by filtering `language_code = urd` after download; do not budget a
  number before that count exists. Fields: `inputs`, `targets`, `language`,
  `language_code`, `annotation_type` (original-annotations / re-annotations), `user_id`.
- **Languages:** 65; Urdu subset is Urdu script. No Roman Urdu expected — Tectonic's
  Roman Urdu coverage must come from its own synthetic/onboarding data.
- **Job:** Urdu SFT (onboarding model language/instruction quality), Urdu rows only.
  Quality-filter: card's Known Limitations cite uneven annotator distribution, possible
  toxic/offensive residue, mislabeled language assignments, and news-domain skew.
  Exclude the demographics config entirely (annotator data — no training value, privacy risk).
  Re-annotations are human edits of open-source NLP datasets; original-annotations are
  annotator-written — prefer original-annotations if filtering is needed.
- **Gated/access:** No. Viewer publicly accessible; Urdu rows visible in viewer.
- **Download/sample status:** not downloaded; viewer rows (incl. an Urdu row) + full card
  inspected.
- **Restrictions:** Apache-2.0 notice/attribution (cite Singh et al. 2024, arXiv:2402.06619).
  No non-commercial or share-alike clause on the dataset.

## 12. Urdu-Instruct 51.7k — exact dataset identified

- **Exact source:** https://huggingface.co/datasets/large-traversaal/urdu-instruct
  (Traversaal.AI Research Team, Alif-1.0-8B-Instruct project; paper arXiv:2510.09051).
  This is the 51.7k dataset: **51,686 train + 1,084 test** examples.
- **Licence + verdict: CC BY-SA 4.0 — commercial YES, conditional (share-alike).** ⚠️
  - Evidence: the HF card text itself has **no licence section** (read in full 2026-12-25).
    The publisher's paper, Appendix E (License), states: *"The Urdu-Instruct dataset is
    released under the Creative Commons Attribution–ShareAlike 4.0 International
    (CC BY-SA 4.0) License, which allows use, modification, and redistribution with
    attribution, provided derivative works are shared under the same license."*
    Downstream model cards consistently cite the dataset as `cc-by-sa-4.0`. (The Alif
    *code* is MIT and the Alif *model* derives from Llama-3.1 — neither licence is the
    dataset's; do not substitute them.)
  - What share-alike means here: commercial training use is allowed, but adapted material
    that is redistributed (e.g. a published Tectonic training mix containing transformed
    Urdu-Instruct rows) must be licensed CC BY-SA 4.0 with attribution. Whether SA reaches
    trained model weights is legally unsettled — **decision needed from Muhammad** before
    any public release of a model/mix trained on it; internal/commercial deployment without
    redistributing the data is the low-risk path. Keep these rows separately tagged in the
    mix so they can be removed or re-licensed cleanly.
  - Provenance note: generated with GPT-4o (modified self-instruct). Record that in the
    data card; the dataset's own CC BY-SA grant is what we rely on.
- **Size/categories:** train 51,686 — Translation 10,001; Reasoning 9,590; Ethics 9,002;
  QA 8,177; Generation 5,907; Classification 4,662; Sentiment Analysis 4,347. Test 1,084
  (~150/task) is an evaluation set — **never train on the test split**.
- **Languages:** Urdu–English bilingual; predominantly Urdu script, with English instructions
  (translation/classification) and occasional Roman Urdu. Directly relevant to onboarding,
  but general-domain (ethics/QA/generation), not ERP/business dialogue — mix, don't rely alone.
  Spot-check quality: synthetic GPT-4o Urdu contains factual/reasoning errors visible even
  in viewer samples; filter before SFT.
- **Job:** Urdu SFT (onboarding), train split only, sampled/filtered — 51.7k general rows
  would swamp Tectonic's onboarding set if taken whole.
- **Gated/access:** No. Viewer publicly accessible.
- **Download/sample status:** not downloaded; viewer rows across categories + full card
  inspected.
- **Restrictions:** CC BY-SA 4.0 attribution + share-alike (above); cite Shafique et al. 2025.

---

## Muhammad actions arising from Part 2

1. **xLAM (#7):** only if we want it — log in to Hugging Face and accept the gated
   conditions, **and** get Salesforce's written clarification on research-only vs CC-BY-4.0
   before any commercial training. Recommendation: skip it; #8/#9/#10 cover the
   function/JSON mix without the conflict.
2. **Urdu-Instruct (#12):** decide the share-alike posture (internal-only use vs public
   model/mix release under CC BY-SA for the adapted portion) before training on it.
3. No other click-throughs: #8, #9, #10, #11, #12 are ungated.

---

Date checked: **2026-12-25**. Method: web search, then opening the official /
Hugging Face / UCI / Zenodo / arXiv pages themselves. Commercial-use claims were
not taken on faith: where a mirror's licence tag could not be traced to the
original rights holder, the verdict is UNCLEAR, not YES.
No large downloads were made (Roman-Urdu-Parl, Online Retail II: metadata /
file-listing / viewer sample only). No deploy/push.

## Verdict table

| # | Dataset | Licence (as evidenced) | Commercial use | Job in Tectonic |
|---|---------|------------------------|----------------|-----------------|
| 13 | Roman-Urdu-Parl | `apache-2.0` on a third-party split mirror only; no licence from original authors found | **UNCLEAR — do not rely** | Roman Urdu ↔ Urdu conversion |
| 14 | RomanUrdu-NLP-Sentiment-Corpus (134k) | Apache-2.0 stated on the author's own card | **YES** (with attribution; see contradiction flag) | Roman Urdu style / slang robustness |
| 15 | Online Retail II (UCI 502) | CC BY 4.0 | **YES** (attribution) | Demo seed (sales/invoice data) |
| 16 | CORD v2 receipts (NAVER Clova) | CC BY 4.0 | **YES** (attribution) | Bill / receipt OCR |
| 17 | Bitext customer support (26.9k) | CDLA-Sharing-1.0 | **YES** (share-alike if publishing enhanced data) | Assistant QA / intent phrasing |
| 18 | PURE requirements documents | Zenodo record indexed as CC BY, but underlying documents' IP explicitly unknown | **UNCLEAR — do not rely** | Change / requirements phrasing |
| AVOID | alpaca_urdu_taco | CC BY-NC (card text) | **NO** | — |
| AVOID | ERUPD | No dataset licence found (paper is CC BY 4.0; that does not licence the dataset) | **UNCLEAR/NO — avoid** | — |

**Flagged NOT (clearly) commercial: 13, 18, alpaca_urdu_taco (NO), ERUPD.**

---

## 13. Roman-Urdu-Parl (6.4M pairs)

- **Source (exact, from search/opened):**
  https://huggingface.co/datasets/Mavkif/Roman-Urdu-Parl-split/tree/main
  (README: https://huggingface.co/datasets/Mavkif/Roman-Urdu-Parl-split/blob/main/README.md)
- **Size:** 6,365,808 parallel rows (1,087,220 unique Urdu sentences;
  3,999,102 unique Roman-Urdu sentences; 4,003,784 unique pairs).
  Mirror file listing: `train_set.csv` 1.11 GB, test 1.8 MB, validation 1.7 MB,
  small test/validation ~436/431 KB.
- **Languages:** Urdu (Nastaliq) ↔ Roman Urdu (Latin script), transliteration pairs.
- **Licence evidence:** The mirror README front-matter says `license: apache-2.0`.
  But the same README says: "This dataset is just another version of
  Roman-Urdu-Parl dataset split into train, validation and test set" and
  "I wouldnt call myself the author of this dataset … I just had to work on
  this data, so I created the splits properly." I.e. the Apache-2.0 tag was
  applied by a non-author re-uploader. The original work is Alam & Hussain,
  *Roman-Urdu-Parl: Roman-Urdu and Urdu Parallel Corpus for Urdu Language
  Understanding*, ACM Trans. Asian Low-Resour. Lang. Inf. Process. 21(1), 2022
  (DOI 10.1145/3464424 per search result); the paper text found carries ACM
  copyright / personal-or-classroom-use wording for the paper, and no dataset
  licence from the original authors was found in search. A downstream model
  card repeating "Roman-Urdu-Parl | Apache-2.0" traces back to the same mirror
  tag, so it is not independent evidence.
- **Verdict: UNCLEAR.** Do not train a commercial Tectonic model on it, and do
  not redistribute it, until written permission / an original-author licence
  is obtained. A mirror cannot grant rights it does not hold.
- **Job (if cleared):** Roman Urdu conversion (transliteration both ways),
  spelling-variation robustness.
- **Download/sample status:** NOT downloaded. Metadata + file listing only.
- **Fetch command (only after rights are cleared; big — 1.11 GB train file):**
  ```bash
  # small files first for inspection
  huggingface-cli download Mavkif/Roman-Urdu-Parl-split small_test_set.csv small_validation_set.csv --repo-type dataset
  # full train split (1.11 GB) — do not run until licence is confirmed
  huggingface-cli download Mavkif/Roman-Urdu-Parl-split train_set.csv --repo-type dataset
  ```
- **Restrictions:** Provenance is scraped/crowd-sourced web text per the paper;
  underlying text rights are a further unknown. Known quality issues in
  transliteration variants should be expected.

## 14. RomanUrdu Sentiment Corpus (134k)

- **Source (exact):** https://huggingface.co/datasets/Khubaib01/RomanUrdu-NLP-Sentiment-Corpus
- **Size:** 134,052 labelled samples (109,409 unique messages); labels
  Positive 28% / Neutral 32% / Negative 40%; columns `message`, `label`.
- **Languages:** Roman Urdu, incl. English code-mixing, slang, abbreviations,
  misspellings.
- **Licence evidence:** Author's own card, "License" section: "This dataset is
  released under the **Apache License 2.0**. You are free to: Use, Modify,
  Distribute, Train models, **Use commercially** — With proper attribution."
  Design goals also state "Open-source accessibility under Apache 2.0".
- **Verdict: YES** (Apache-2.0, attribution / licence-notice duties apply).
- **Flags / restrictions:**
  - The same card's "Ethical Considerations" says "Dataset intended for
    research and educational purposes only" — this contradicts the licence
    section. The licence grant is the operative text, but record the
    contradiction and, before shipping a paid product trained on it, get the
    author's written confirmation to remove doubt.
  - Collected from "chats and social media platforms" / "public sources and
    chat-style corpora", LLM-assisted labelling + human validation; card says
    anonymized, no personal identifiers. Provenance consent is asserted, not
    independently verifiable.
  - Do not confuse with the sibling `Khubaib01/roman-urdu-sentiment-embeddings`
    (99k), which is **CC BY-NC 4.0 — non-commercial**. Only the 134k corpus
    above is Apache-2.0.
- **Job:** Roman Urdu style/slang robustness for the assistant (understanding
  informal user phrasing); sentiment is secondary.
- **Download/sample status:** Card/metadata read only; not downloaded.
  Fetch when needed: `huggingface-cli download Khubaib01/RomanUrdu-NLP-Sentiment-Corpus --repo-type dataset`

## 15. Online Retail II (UCI, ~1M rows)

- **Source (exact):** https://archive.ics.uci.edu/dataset/502/online+retail+ii
  (UCI dataset 502; citation on the page: Chen, D. (2012). *Online Retail II*
  [Dataset]. UCI Machine Learning Repository. https://doi.org/10.24432/C5CG6D)
- **Size:** 1,067,371 instances (invoice **lines**, not 1M distinct invoices);
  file `online_retail_II.xlsx`, 43.5 MB. UK non-store online retailer,
  01/12/2009–09/12/2011, gift-ware, many wholesale customers. Fields:
  InvoiceNo (leading "c" = cancellation), StockCode, Description, Quantity,
  InvoiceDate, UnitPrice (£), CustomerID, Country. Missing values: yes.
- **Languages:** English product descriptions; numeric/transactional otherwise.
- **Licence evidence:** CC BY 4.0 for this UCI dataset (stated in search
  results citing the UCI page, e.g. "Licence: Creative Commons Attribution
  4.0 International (CC BY 4.0). You may share and adapt the data, also
  commercially, as long as you give credit…"). Note: the fetched UCI page text
  truncated before its licence footer, so re-confirm the footer on the live
  page at download time and keep a screenshot/copy with the attribution.
- **Verdict: YES** (CC BY 4.0 — commercial use, adaptation and redistribution
  allowed with credit, licence link, and indication of changes).
- **Job:** Demo seed for Sales/Inventory/POS modules (realistic invoices,
  customers, cancellations) — reshape to PKR/demo tenant, do not present as
  Pakistani data.
- **Download/sample status:** NOT downloaded. Metadata only.
- **Fetch command (exact, from the UCI page):**
  ```bash
  pip install ucimlrepo
  python -c "from ucimlrepo import fetch_ucirepo; d = fetch_ucirepo(id=502); print(d.metadata)"
  ```
  Or download `online_retail_II.xlsx` (43.5 MB) from the dataset page.
- **Restrictions:** Attribution required. Real (pseudonymous) CustomerIDs —
  keep them pseudonymous, do not attempt re-identification. 2009–2011 UK
  prices/assortment are dated; cancellations/negative quantities need cleaning.

## 16. CORD v2 receipts (NAVER Clova)

- **Source (exact):** https://huggingface.co/datasets/naver-clova-ix/cord-v2/tree/main
  (upstream homepage per search: https://github.com/clovaai/cord)
- **Size:** 1,000 receipt images with annotations (800 train / 100 validation /
  100 test, per multiple downstream cards citing the official splits).
- **Languages:** Indonesian receipts (Latin script), shops/restaurants/cafés.
- **Licence evidence:** HF card metadata `license: cc-by-4.0` (README is a
  27-byte "Add license info" file; the tag is what search/downstream cards
  quote), and the upstream repo states "This work is licensed under a
  Creative Commons Attribution 4.0 International License" (quoted in search
  results from https://github.com/clovaai/cord). Multiple independent
  downstream datasets list cord_v2 as CC-BY-4.0 and commercial-filter-safe.
- **Verdict: YES** (CC BY 4.0, attribution to NAVER Clova / Park et al. 2019,
  indicate changes).
- **Job:** Bill/receipt OCR — line items, quantities, prices, subtotal/tax/total
  extraction into purchase/expense entry. Indonesian layout/language means it
  is a starting point, not a substitute for Pakistani bill samples.
- **Download/sample status:** File listing read only; not downloaded
  (parquet splits are large). Fetch: `huggingface-cli download naver-clova-ix/cord-v2 --repo-type dataset`
  or stream a split via `datasets` with `streaming=True` for a sample.
- **Restrictions:** Attribution. Receipts are real purchases (shop names/card
  numbers blurred by creators per downstream notes) — do not attempt
  re-identification. Cite: Park et al., *CORD: A Consolidated Receipt Dataset
  for Post-OCR Parsing* (2019).

## 17. Bitext customer support (26.9k)

- **Source (exact):** https://huggingface.co/datasets/bitext/Bitext-customer-support-llm-chatbot-training-dataset
  (licence text: https://cdla.dev/sharing-1-0/)
- **Size:** 26,872 question/answer pairs, 27 intents in 10 categories,
  30 entity/slot types, ~3.57M tokens. Fields: `flags`, `instruction`,
  `category`, `intent`, `response`. Viewer sample inspected on the card.
- **Languages:** English (with colloquial/typo/offensive-register variations
  tagged in `flags`).
- **Licence evidence:** Card metadata `license: cdla-sharing-1.0` (confirmed in
  search results for the original and mirrors). CDLA-Sharing-1.0 §2.1 grants a
  worldwide, non-exclusive right to use and publish the data; §3.3 forbids
  adding restrictions "including by adding any restriction on commercial or
  non-commercial Use". No commercial-use ban exists in the agreement.
- **Verdict: YES** for commercial use/training, **with share-alike**:
  if Tectonic *publishes* the data or enhanced data (cleaned/relabeled/
  augmented versions), it must be under unmodified CDLA-Sharing-1.0, with
  changed files marked and provider credit kept. Internal use and
  computational-use results (model behaviour/outputs containing no more than
  a de minimis portion of the data) carry no such duty (§3.5 in summaries of
  the text — verify against the licence text before relying).
- **Job:** Assistant QA / intent phrasing (order, invoice, payment, refund,
  account intents map well to ERP support questions); English only, so pair
  with Roman Urdu data for local phrasing.
- **Download/sample status:** Viewer sample only; not downloaded.
  Fetch: `huggingface-cli download bitext/Bitext-customer-support-llm-chatbot-training-dataset --repo-type dataset`
- **Restrictions:** Hybrid synthetic data (natural-text seeds expanded by
  NLG, linguist-curated) — phrasing is generated, placeholders like
  `{{Order Number}}` need handling; do not redistribute a modified copy
  under Tectonic's own terms.

## 18. PURE requirements documents

- **Source (exact):** https://zenodo.org/records/7118517
  (Version 2.0, published 2018-09-12; Ferrari, Spagnolo & Gnesi, ISTI-CNR)
- **Size:** 79 publicly available natural-language requirements documents,
  34,268 sentences; all documents in PDF, subset of 19 in XML + `.xsd` schema.
  Files: `requirements.zip` 33.6 MB, `requirements-xml.zip` 378.7 KB.
- **Languages:** English (requirements jargon).
- **Licence evidence:** OpenAIRE indexes the record as "License: CC BY", and
  Zenodo defaults to CC-BY — but the record's own description, opened and
  read, says: "The dataset has been created by gathering data from web
  sources and **we are not aware of license agreements or intellectual
  property rights on the requirements**… In case of copyright infringement,
  please contact the dataset curator … to discuss the possibility of removal
  of that dataset." The fetched Zenodo page did not expose a rights field
  confirming CC BY for the underlying documents.
- **Verdict: UNCLEAR.** A CC BY tag on a collection whose contents' rights are
  explicitly unknown does not clear commercial use of the documents' text.
  Do not train on / redistribute the document text commercially. Using it
  privately to study requirements *structure/phrasing patterns* and writing
  original Tectonic examples is the safe route.
- **Job (safe form):** Change/requirements phrasing reference — document
  structure, ambiguity/categorisation patterns for the change-request agent,
  with original examples authored in-house.
- **Download/sample status:** Record/metadata read only; not downloaded.
- **Restrictions:** Third-party copyright risk sits with the user; curator
  offers removal on complaint, which is not a licence.

---

## AVOID list

### alpaca_urdu_taco — NO (non-commercial)

- **Source (exact):** https://huggingface.co/datasets/saillab/alpaca_urdu_taco
- Card text opened and read: "**Copyright and Intended Use** This dataset has
  been released under **CC BY-NC, intended for academic and research purposes
  only**. Please review the licenses and terms and conditions of Alpaca-52K,
  Dolly-15K, and Google Cloud Translation before using this dataset for any
  purpose other than research." It is Alpaca-52K translated with Google
  Translate (Urdu/English instruction data, 10K–100K size category).
- **Verdict: NO commercial use.** Do not use for Tectonic training, demos
  shipped to clients, or redistribution. (Upstream Alpaca itself is likewise
  CC BY-NC 4.0 / research-only.)

### ERUPD — licence absence confirmed, avoid

- **Source (exact):** http://arxiv.org/abs/2412.17562
  (Furqan, Bin Khaja & Habeeb, submitted 23 Dec 2024; 75,146 English ↔
  Roman Urdu sentence pairs, synthetic prompt-engineered + WhatsApp-group
  conversational data + a Kaggle Roman Urdu sentiment set)
- **Evidence:** The arXiv page shows a CC BY 4.0 licence icon — that licences
  the **paper**, not the dataset. Search found no dataset repository
  (GitHub/HF/Kaggle) for ERUPD and no dataset licence statement; the HF paper
  page lists "Datasets citing this paper: 0 / No dataset linking this paper".
  A third-party catalog repeating "LICENSE CC BY" is describing the arXiv
  paper record, not a dataset grant.
- **Verdict: UNCLEAR/NO — avoid.** No licence = no permission for commercial
  training or redistribution, and there is not even a canonical download to
  pin. Revisit only if the authors publish the dataset with an explicit
  licence.

---

## Additional candidates (v2 research)

Date checked: **2026-12-25** (stream H). Scope: datasets beyond the 18 above
and beyond stream G's eight (Hermes, Glaive, ToolACE, MASSIVE ur-PK,
Taskmaster-2, Aya Urdu, CORD, Online Retail II — none duplicated here).
Existence + licence verified at the Hugging Face / official source (HF API
card metadata, UCI dataset pages, OPUS, World Bank terms, GitHub licence
endpoint). This is licence verification, not legal advice.

**Fetched in v2, classified in v3:** only the licence-clean permissive
rows marked below were fetched (1,496 rows). v3 status per dataset is in
the table: Tatoeba 150 + Donut 150 are train-ready in
`packages/training/data/auxiliary/`; Banking77/CLINC/When2Call/
Wholesale/AI4I and the Tatoeba remainder are excluded in
`data/auxiliary-excluded/`; World Bank WDI is reference-only in
`data/reference/`. Sampling, scrub, dedupe/leakage counts and attribution
are preserved in the two manifests there (former `README-extra.md` +
`manifest-extra.json` merged into them). Share-alike / NC /
no-licence / unclear candidates below are **registry-only pending
Muhammad's decision** and were not fetched beyond metadata.

| # | Dataset | Job | Licence (evidence) | Commercial use | Status |
|---|---|---|---|---|---|
| H1 | Banking77 (`PolyAI/banking77`) | Banking intent | CC BY 4.0 (HF card `license: cc-by-4.0`) | **YES** | EXCLUDED v3 — 199 in `auxiliary-excluded/` |
| H2 | CLINC150/OOS (`clinc/clinc_oos`, plus) | Intent + out-of-scope | CC BY 3.0 (HF card `license: cc-by-3.0`) | **YES** | EXCLUDED v3 — 200 in `auxiliary-excluded/` |
| H3 | Tatoeba en-ur (OPUS v2023-04-12) | EN↔Urdu translation | CC BY 2.0 FR (OPUS page "License CC BY 2.0 FR"; LICENSE in package) | **YES** | TRAIN-READY v3 — 150 (+150 excluded remainder) |
| H4 | Synthetic invoices (`katanaml-org/invoices-donut-data-v1`) | Invoice extraction | MIT (HF card `license: mit`) | **YES** | TRAIN-READY v3 — 150 |
| H5 | When2Call (`nvidia/When2Call`, no-call rows) | When-not-to-call | CC BY 4.0 (HF card) | **YES** | EXCLUDED v3 — 100, mislabelled, not function rows |
| H6 | UCI Wholesale customers (292) | Distributor customer profiles | CC BY 4.0 (UCI page, quoted below) | **YES** | EXCLUDED v3 — 200 in `auxiliary-excluded/` |
| H7 | UCI AI4I 2020 Predictive Maintenance (601) | Manufacturing records | CC BY 4.0 (UCI page) | **YES** | EXCLUDED v3 — 200 in `auxiliary-excluded/` |
| H8 | World Bank WDI, Pakistan | Pakistan economy facts | CC BY 4.0 (World Bank terms, quoted below) | **YES** | REFERENCE v3 — 147 in `data/reference/`, never SFT |
| H9 | ABCD (`asappresearch/abcd`, GitHub) | Support dialogue + actions | MIT (GitHub licence endpoint: MIT) | **YES** | Reserve — not merged (PII scrub risk) |
| H10 | MultiWOZ 2.2 (`pfb30/multi_woz_v22` / GitHub) | Slot-filling dialogue | Apache-2.0 HF card vs MIT GitHub repo — both permissive | **YES** | Reserve — viewer unavailable |
| H11 | Taskmaster-1 (`google-research-datasets/taskmaster1`) | WoZ dialogue | CC BY 4.0 (HF card) | **YES** | Reserve — near-duplicate job vs Taskmaster-2 |
| H12 | OpenAssistant OASST2 (`OpenAssistant/oasst2`) | Conversational SFT | Apache-2.0 (HF card) | **YES** | Reserve — Urdu train rows = 0 (checked) |
| H13 | UltraChat 200k (`HuggingFaceH4/ultrachat_200k`) | Generic dialogue | MIT (HF card) | **YES** | Reserve — generic, synthetic |
| H14 | IndicAlign (`ai4bharat/indic-align`, incl. ur) | Urdu instruction | CC BY 4.0 card, but components include Dolly-T (CC BY-SA upstream), ShareGPT prompts, Llama-2/Mistral outputs, IndicTrans2 MT | **UNCLEAR at component level** | Registry — do not merge without component audit |
| H15 | FLORES-200 (`facebook/flores`, urd) | Urdu translation eval-quality pairs | CC BY-SA 4.0 (HF card), gated=auto | **YES, share-alike** | Registry — pending share-alike posture |
| H16 | Dolly 15k (`databricks/databricks-dolly-15k`) | Instruction EN | CC BY-SA 3.0 (HF card) | **YES, share-alike** | Registry — pending share-alike posture |
| H17 | BFCL (`gorilla-llm/Berkeley-Function-Calling-Leaderboard`) | Function-calling **benchmark** | Apache-2.0 (HF card) | Licence yes, **training NO** | Eval-only — never train (benchmark contamination) |
| H18 | APIGen-MT-5k (`Salesforce/APIGen-MT-5k`) | Multi-turn function calling | CC BY-NC 4.0 (HF card) | **NO** | Registry — non-commercial |
| H19 | FUNSD (forms) | Form/invoice understanding | Non-commercial research/education at origin; HF mirrors variously claim Apache/CC BY/none | **NO** | Registry — mirror tags do not override origin terms |
| H20 | SROIE receipts (`darentang/sroie`) | Receipt OCR | No licence on HF card | **UNCLEAR** | Registry — no licence = no merge |
| H21 | DocVQA (`lmms-lab-encoder/DocVQA` mirror) | Document QA | Mirror claims Apache-2.0; underlying documents are third-party scans, origin terms not verified clean | **UNCLEAR** | Registry — do not rely on mirror tag |
| H22 | XL-Sum Urdu (`csebuetnlp/xlsum`) | Urdu summarisation | CC BY-NC-SA 4.0 (HF card) | **NO** | Registry — non-commercial + share-alike |
| H23 | Olist Brazilian e-commerce | Retail transactions | CC BY-NC-SA 4.0 (Kaggle source; HF mirrors mostly unlicensed) | **NO** | Registry — non-commercial + share-alike |
| H24 | Roman Urdu sets on HF (e.g. `community-datasets/roman_urdu`, `theusamaaslam/urdu-callsqa-roman` gated) | Roman Urdu dialogue/style | No licence found on any checked Roman Urdu dataset | **UNCLEAR** | Registry — still no licence-clean Roman Urdu source |
| H25 | OpenHermes-2.5 / financial-qa-10K / mychen76 invoices OCR | Instruction / finance QA / OCR | No licence on HF cards | **UNCLEAR** | Registry — no licence = no merge |

### Per-candidate notes (merged)

- **H1 Banking77** — 10,003 train / 77 intents, EN, crowdsourced consumer
  banking queries. Fetched 199 (round-robin by intent; 1 exact duplicate
  dropped in dedupe). Risk: consumer-banking phrasing, not SME-owner
  language; teaches intent shape only.
- **H2 CLINC-OOS** — plus config 15,250 train, 150 intents + `oos`, EN.
  Fetched 200 round-robin including out-of-scope rows. v3: excluded (generic intent).
  Risk: assistant-domain intents; value is mainly the oos/refusal signal.
- **H3 Tatoeba en-ur** — OPUS package v2023-04-12, 1,670 pairs (OPUS lists
  1,666–1,742 across versions). Licence evidence: OPUS Tatoeba page
  "License CC BY 2.0 FR"; Tatoeba terms: "using, reusing, modifying and
  distributing the sentence is only allowed if the name of the author is
  cited" — sentence-level authors are not in the OPUS Moses package, so
  attribution in the manifest is to Tatoeba contributors via OPUS; if
  per-author attribution is required, re-fetch from Tatoeba detailed
  downloads before publishing derived data. Merged 300, alternating
  direction. Risk: general-domain, contributor quality varies.
- **H4 Synthetic invoices** — 425 train, Donut-format ground truth.
  Header contains synthetic seller/client names+addresses, tax ids and an
  IBAN; all removed structurally, only invoice_no/date/items/summary kept.
  Input is derived bill text, not OCR output — no layout/OCR noise.
- **H5 When2Call** — 15,000 train_sft; only plain-reply (no tool call) rows
  fetched, 100. **v3: excluded as mislabelled** — plain replies are not
  when-not-to-call evidence, and these rows do not count toward the
  function/JSON mix (319 total, Hermes/Glaive/ToolACE only).
  Risk: apologetic refusal style.
- **H6 UCI Wholesale customers** — 440 clients of one distributor, annual
  spend in 6 categories + channel (Horeca/Retail) + region labels. Licence
  evidence (UCI page): "This dataset is licensed under a Creative Commons
  Attribution 4.0 International (CC BY 4.0) license. This allows for the
  sharing and adaptation of the datasets for any purpose, provided that the
  appropriate credit is given." Attribution: Cardoso (2013), DOI
  10.24432/C5030X. Channel/region are labels predicted from spend.
- **H7 UCI AI4I 2020** — 10,000 synthetic machine runs, failure label + 5
  failure modes, CC BY 4.0, DOI 10.24432/C5HS5C. UCI states the data is
  synthetic because real predictive-maintenance data is hard to publish.
  Fetched stratified 50 failure + 150 non-failure (oversampled failures). v3: excluded (off-task).
- **H8 World Bank WDI Pakistan** — 18 SME-relevant indicators × 2016–2024
  via API v2, 147 non-null values. Licence evidence (World Bank summary
  terms): "you are free to copy, distribute, adapt, display or include the
  data in other products for commercial or noncommercial purposes at no
  cost under a Creative Commons Attribution 4.0 International License",
  with attribution "The World Bank: World Development Indicators", no
  endorsement implied, plus the Bank's mediation/arbitration addition.
  Some third-party indicators carry separate terms — none of the 18 chosen
  are SIPRI/military series; recheck per-indicator metadata before adding
  more. Values are historical and will date.

### Per-candidate notes (reserve / registry)

- **H9 ABCD** — 10,042 support dialogues with agent actions, MIT on GitHub
  (`asappresearch/abcd`). Not merged: full data is a 37 MB gz whose
  scenarios/dialogues embed synthetic names, emails, phones, addresses and
  order ids; reliable scrubbing of names inside dialogue text is not
  assured, and Bitext/Taskmaster-2 already cover support dialogue. Revisit
  only with a name-scrub pass + spot-check.
- **H10 MultiWOZ 2.2** — ~10k slot-filling dialogues, EN travel/booking.
  HF `pfb30/multi_woz_v22` card says Apache-2.0, GitHub repo licence is
  MIT; both permissive, but the datasets-server viewer returns 404 (script
  dataset) and the repo is ~126 MB. SGD/Taskmaster already cover the job.
- **H11 Taskmaster-1** — CC BY 4.0 WoZ dialogues; distinct from
  Taskmaster-2 but same job; viewer also unavailable. Reserve only.
- **H12 OASST2** — Apache-2.0, but a datasets-server filter for
  `lang='ur'` on train returned **0 rows**; no Urdu value, generic EN only.
- **H13 UltraChat 200k** — MIT, GPT-generated generic dialogue; low ERP
  relevance, synthetic-style risk. Reserve.
- **H14 IndicAlign** — card CC BY 4.0 and Urdu included, ~74.7M pairs, but
  it pools Dolly-T (Dolly is CC BY-SA 3.0 upstream), ShareGPT first prompts
  with Llama-2-70B-Chat responses, OpenAssistant-T, IndoWordNet dictionary
  pairs and IndicTrans2 machine translation. A single CC BY tag does not
  clear every component; do not merge without a per-component audit and
  Muhammad's decision. MT Urdu quality risk on top.
- **H15/H16 FLORES-200 / Dolly** — share-alike; same posture decision as
  SGD/Urdu-Instruct/Bitext above. FLORES is also an evaluation set in MT
  research — training on it would contaminate any FLORES-based Urdu eval.
- **H17 BFCL** — Apache-2.0 but it is a leaderboard benchmark; training on
  it is contamination regardless of licence. Eval-only.
- **H18/H22/H23 APIGen-MT / XL-Sum / Olist** — non-commercial terms;
  registry only. Olist HF mirrors mostly carry no licence at all, which
  does not improve on the Kaggle CC BY-NC-SA source terms.
- **H19 FUNSD** — origin licence is non-commercial research/educational
  use (199 forms sampled from RVL-CDIP); HF mirrors claiming Apache-2.0 /
  CC BY 4.0 / nothing cannot relicense it. NO for commercial training.
- **H20/H21/H25 SROIE / DocVQA mirror / unlicensed HF sets** — no licence
  or unverified mirror tag over third-party documents. No licence = no
  merge, per the hard gate in `packages/training/ingest/README.md`.
- **H24 Roman Urdu** — HF search (2026-12-25) found no Roman Urdu dataset
  with a stated licence: top results are unlicensed or gated with no
  licence (`community-datasets/roman_urdu`,
  `theusamaaslam/urdu-callsqa-roman`, `Mavkif/Roman-Urdu-Parl-split`, …).
  Roman Urdu remains the thinnest licence-clean area; options are author
  permission requests or more in-house synthetic data.
- **Requirements/change phrasing:** HF search for requirements-engineering
  datasets returned no usable licensed set in this pass; PURE (§18, unclear)
  remains the only candidate and stays phrasing-study-only.
