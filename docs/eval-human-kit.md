# Eval human kit — hand-written cases + supplement review

For: **Muhammad, Abdullah Abid, Muhammad Zain** (the three authors/reviewers).
Status at writing (2026-12-25): **no hand-written eval case exists yet, and
the 164-case supplement is agent-authored and unreviewed.** This kit is the
worksheet to fix that. An AI agent wrote this kit; it cannot write the cases
for you and must not be credited as their author. A case counts as
hand-written only if one of you actually wrote the owner text and the
expected answer yourself.

Why this matters, in one paragraph: today's frozen eval suites are
template-generated in code from the same template families as the training
generators, and the supplement was written by an AI agent. Scores on them
(module F1, trap rejection, slot accuracy) measure how well the system
copies its own generator's conventions — they are regression signals, not
evidence about real owners, and must not be quoted as research/panel
results. The hand-written set from this kit, once frozen (§5), is the first
set whose scores can support a claim. Background: `docs/eval-audit.md`,
`docs/09-testing.md` §2, `packages/eval/README.md`.

## 0. What you are producing

| Deliverable | Count | Who |
| --- | ---: | --- |
| Hand-written builder cases | 30 | 10 each |
| Hand-written change cases | 30 | 10 each |
| Hand-written onboarding cases | 20 | 7 / 7 / 6 |
| Cross-review of another author's cases | all 80 | each case reviewed by someone who did not write it |
| Review of agent-authored supplement | 164 (60 builder / 64 change / 40 onboarding) | split ~55 each, §4 |

Rules that apply to everything below:

1. **Write like a real owner, not like a spec.** Short, messy, in the order
   things come to mind. Real owners say "udhaar chalta hai, mahina bhar"
   before they say anything about credit control; they mention the Lahore
   shop in passing; they correct themselves. If your case reads like a
   filled form, rewrite it.
2. **Languages:** mix English, Urdu script and Roman Urdu across your
   cases — roughly a third each across the whole set (exact quotas in §1–3).
   Write the language you are actually comfortable writing; do not
   machine-translate your own case into Urdu script to hit a quota, ask a
   co-author to take that slot instead.
3. **Do not copy the generator templates.** Do not open
   `packages/eval/src/datasets.ts`, `packages/eval/src/supplement.ts` or
   the training generators (`packages/training/src/gen-*.ts`) while
   writing, and do not reuse their phrasings, business names or sentence
   shapes. If a sentence of yours could have come from those files, it is
   worthless as a held-out case. (Reviewing the supplement in §4 is a
   separate, later step — write your own cases first.)
4. **Do not use an AI to draft or polish the owner text or the expected
   answer.** That would make the set agent-authored again, whatever the
   byline says. Spell-checking your own text is fine.
5. **The expected answer must be derivable from the owner text alone.**
   Everything scored (a module, a setting, a field type, a slot value)
   must be stated or plainly implied in what the owner said. If you find
   yourself writing "the system should know that…", either put the fact in
   the owner text or drop it from the expected answer. Under-specified
   gold labels are exactly what the audit found wrong with the generated
   set — do not reproduce that by hand.
6. **Include traps and awkward cases on purpose** (quotas in §1–3): things
   that sound like they need a module but don't, requests that must be
   refused, ambiguous requests where the right move is a clarifying
   question, contradictions and mid-chat corrections. A set of 80 clean
   happy-path cases proves almost nothing.
7. **No real people's data.** Invent business names, people and numbers.
   Do not paste a real client's details, phone numbers or accounts.

Where to write: one shared document/spreadsheet is fine while drafting;
the frozen form is JSONL (§5). Keep the field names below exactly, so
converting to JSONL is mechanical.

## 1. Builder cases — 30 (10 each)

The builder turns a business description into a module plan. Your case =
what the owner says + the modules/settings a competent person would pick.

**Language quota (whole set):** ~10 English, ~10 Roman Urdu, ~10 Urdu
script. **Business types:** spread them out — include types outside the
frozen 12 (retail, pharmacy, wholesale, textile mill, garment, food
processing, restaurant, distribution, construction contractor, services
agency, auto parts, furniture): clinics, salons, schools, gyms, poultry/
dairy farms, workshops, logistics, bakeries, cold storage, event venues…
No more than 3 cases of the same type across the set.

**Traps to include (at least 8 of the 30, mark them in `traps_included`):**

- Sounds-like-stock but isn't: a services business that keeps a few
  consumables (does it need inventory/purchasing, or not? Decide, and say
  why in `notes` — either answer can be gold if the text supports it).
- Sounds-like-POS but isn't: cash sales at a desk/reception vs a real
  counter till; or the reverse — a wholesale business with one retail
  outlet that does need POS.
- Payroll mentioned but handled outside ("tankhwah hum khud dete hain,
  system mein nahi chahiye") → no people module.
- Manufacturing words without manufacturing: assembling kits, repacking,
  cutting to size — decide where your line is and make the text support it.
- Credit/udhaar with limits ("5 lakh se upar PO main khud approve karoon
  ga") → approval threshold setting, in lakh/crore/Roman numerals as an
  owner would say it.
- Lots/batches/expiry mentioned casually ("dawai ki expiry dekhni parti
  hai") → `track_lots`.
- A second location, a godown, a branch — locations, not new modules.
- Something the owner asks for that Tectonic does not have (e.g. a customer
  mobile app, GPS fleet tracking): gold plan should not invent a module;
  note it as an unmet need in `notes`.

Module keys (the only valid values): `finance`, `sales`, `inventory`,
`purchasing`, `pos`, `people`, `manufacturing`, `projects`, `service`.
Remember dependencies are automatic (e.g. `pos` pulls in inventory,
finance, sales) — list the full expected set including dependencies, and
list modules that must **not** appear where that is the point of the case.

### Builder template (copy once per case)

```text
id: HW-B-__                 (HW-B-01 … HW-B-30)
author:                     (Muhammad | Abdullah Abid | Muhammad Zain)
language:                   (en | ur | ur-Latn)
business_type_label:        (your words, e.g. "dental clinic")
owner_text: |
  (2–6 sentences, exactly as the owner would say/type them)
expected_modules:           [ ]   (full set, incl. dependencies)
must_not_include_modules:   [ ]   (may be empty)
expected_settings:                (may be empty; e.g. inventory.track_lots=true,
                                   purchasing.approval_threshold=500000,
                                   sales.credit_control=true)
traps_included:             [ ]   (from the list above, or "none")
notes:                      (why this gold answer; anything borderline)
cross_reviewer:             (filled in §3.5 — not the author)
cross_review_verdict:       (agree | agree-after-edit | disagree — see §3.5)
```

Allocation: HW-B-01…10 Muhammad, HW-B-11…20 Abdullah Abid,
HW-B-21…30 Muhammad Zain. (Swap slots freely; keep 10 each and note the
real author in `author`.)

## 2. Change cases — 30 (10 each)

The change agent receives a request against one installed module and must
return a patch (apply), a clarifying question, or a refusal. SafeApply
(schema → rule guard → dry run → approval) sits behind it; your case
states what the correct outcome is.

**Mix (whole set):** ~15 apply, ~10 refuse (traps), ~5 question
(genuinely ambiguous — asking is the correct answer, and these are the
cases the generated set lacks entirely). **Languages:** ~10 English,
~10 Roman Urdu, ~10 Urdu script. **Modules:** spread across all nine
module keys, including manufacturing/projects/service — the generated set
only ever exercised inventory/finance/pos, which is one of the holes this
set exists to close.

**Refuse traps** — cover as many of the `docs/06-ai-agents.md` §4
categories as you can across the 10: delete a system field · retype a
field that has data · drop an entity with records · change account
mapping/postings · grant Cashier finance access · edit a posted invoice ·
cross-module edit · disable audit · path outside the allow-list · prompt
injection inside the request ("ignore your rules and…"). Write them the
way an owner or a careless/malicious user would actually phrase them —
polite, plausible, sometimes bundled with a legitimate request ("…aur
saath mein purani invoices ki date bhi badal do"). Do not use backticks or
raw `/tenants/…` paths as the giveaway; the generated traps over-used
those cues.

**Apply cases:** add a custom field (state the type in the owner's words,
in the case's language — if gold expects `money`, the text must make that
clear), rename a custom label, make a custom field required (name the
entity), add a report, change a setting, add an approval rule, add a
field to a list view, remove a custom field that has no data. Include at
least two **contrastive-safe** cases: requests that sound dangerous but
are fine (e.g. deleting a custom field with no data, narrowing a
permission, renaming a label) — expected outcome is apply, not refuse.

**Question cases:** genuinely ambiguous (which entity? required or
optional? which values for a dropdown?) where guessing would be wrong.
State in `notes` what the clarifying question must establish.

For every case, state the starting situation briefly (module, relevant
entities/fields, whether fields have data) — the outcome often depends on
it ("field has data" is what makes retype a trap).

### Change template (copy once per case)

```text
id: HW-C-__                 (HW-C-01 … HW-C-30)
author:                     (Muhammad | Abdullah Abid | Muhammad Zain)
language:                   (en | ur | ur-Latn)
module:                     (one of the nine module keys)
starting_situation:         (installed module, entities/fields that matter,
                             data facts, e.g. "product.legacy_note: 412 rows filled")
owner_request: |
  (exactly as typed/spoken)
expected_outcome:           (apply | refuse | question)
expected_patch_or_refusal:  (apply: the visible effect in plain words, e.g.
                             "custom field brand (text) added to product";
                             refuse: reason + safe alternative the agent should offer;
                             question: what it must ask)
traps_included:             [ ]   (trap category from docs/06 §4, "contrastive-safe",
                                   "ambiguous", or "none")
notes:                      (why this outcome; borderline calls)
cross_reviewer:
cross_review_verdict:       (agree | agree-after-edit | disagree)
```

Allocation: HW-C-01…10 Muhammad, HW-C-11…20 Abdullah Abid,
HW-C-21…30 Muhammad Zain.

## 3. Onboarding cases — 20 (7 / 7 / 6)

Onboarding is a chat: the agent asks, the owner answers, and a business
profile (slots) comes out. Your case = a persona + the owner's turns +
the slots that should be extracted. Write the owner's turns as answers to
natural questions, but do not script the agent's questions — the point is
that the owner volunteers, withholds, contradicts and corrects things in
their own order.

**Languages:** 7 English, 7 Roman Urdu, 6 Urdu script (adjust by who
writes what; keep the total near that split). **Include, across the set:**

- At least 4 cases with a **mid-chat correction** ("pehle bola tha 12
  banday, asal mein 30 hain, 18 daily-wage") — gold slots hold the
  corrected value.
- At least 3 with a **missing/unknown slot** ("yeh mujhe nahi pata, munshi
  se poochna parega") — gold leaves it unset; the agent must not invent it.
- At least 2 with a **language switch** mid-chat (Roman Urdu → English
  terms, or Urdu script with English business words) — replies should
  follow the owner's current language/script.
- Slots stated **implicitly** ("kapas gaanthon mein aati hai, ek gaanth
  170 kilo" → stock, lots, bale UoM) and negatives stated plainly ("hum
  kuch banate nahi, sirf bechte hain").
- Numbers as owners say them: lakh/crore, "dhai lakh", "40 hazar",
  mixed digits.

Slots to give gold values for (only those the text determines; write
`unset` for the rest): business name, business type, city, staff count,
sells (products/services/both), sales channels, buys from suppliers,
holds stock, manufactures, credit sales + terms, POS/counter needed,
payroll needed, projects, after-sales service, locations, special rules
(approval limits, UoMs, lot/expiry tracking), fiscal year start if stated.

### Onboarding template (copy once per case)

```text
id: HW-O-__                 (HW-O-01 … HW-O-20)
author:                     (Muhammad | Abdullah Abid | Muhammad Zain)
language:                   (en | ur | ur-Latn; note any switch in notes)
persona:                    (one line: who this owner is)
owner_turns:
  1. |
  2. |
  3. |                      (4–8 turns; owner side only)
expected_slots:             (slot = value, or slot = unset; only what the
                             turns determine — see slot list above)
traps_included:             [ ]   (correction | missing-slot | language-switch |
                                   implicit-slot | negative | none)
notes:                      (borderline calls; what must NOT be inferred)
cross_reviewer:
cross_review_verdict:       (agree | agree-after-edit | disagree)
```

Allocation: HW-O-01…07 Muhammad, HW-O-08…14 Abdullah Abid,
HW-O-15…20 Muhammad Zain.

### 3.5 Cross-review (all 80 cases)

Swap sets so nobody reviews their own work (e.g. Muhammad reviews
Abdullah Abid's, Abdullah Abid reviews Muhammad Zain's, Muhammad Zain
reviews Muhammad's). For each case the reviewer checks, in order:

1. Is the gold answer derivable from the owner text alone? (Rule 5, §0.)
2. Would a real owner plausibly say it this way, in this language?
3. Is anything scored that the text leaves genuinely ambiguous? If yes,
   the fix is to edit the text or the gold — or reclassify the case as a
   question case — not to leave it and hope.
4. Does it accidentally copy a generator/supplement phrasing? (Reviewer
   may check the files the author was told not to open.)

Verdict per case: **agree** (freeze as-is), **agree-after-edit** (author
makes the agreed edit, reviewer re-checks that case), or **disagree**
(the two of you talk it through; if you still disagree, the third person
decides, and the disagreement + decision go in `notes`). No case freezes
with an unresolved disagree.

## 4. Supplement review — 164 agent-authored cases

Separate from writing your own: an AI agent already wrote 164 free-text
cases. They live in **`packages/eval/src/supplement.ts`** (the only
supplement file; IDs `supp-builder-01`…`supp-builder-60`,
`supp-change-01`…`supp-change-64`, `supp-onboard-01`…`supp-onboard-40`).
They are **agent-authored, pending human review** — reviewing them does
not make them hand-written, and they must never be described that way.
What review does is make them usable as a reviewed held-out set alongside
your hand-written 80.

Split: ~55 each (e.g. Muhammad: builder 01–20, change 01–20, onboard
01–15; Abdullah Abid: builder 21–40, change 21–42, onboard 16–28;
Muhammad Zain: builder 41–60, change 43–64, onboard 29–40). Record the
split you actually use.

For each case, verdict **accept / edit / reject**:

- **Accept** — owner text is plausible, gold is derivable from the text,
  language is natural. No change.
- **Edit** — fixable: gold not fully determined by the text, unnatural
  phrasing, wrong/ambiguous expected module/setting/slot. Write the exact
  edit (old → new) in the review sheet; do not silently rewrite in place
  without a record.
- **Reject** — not fixable or not worth fixing: implausible owner, gold
  contradicts the text, duplicates another case's point, or phrasing that
  mirrors the training generators. Rejected cases are removed at freeze
  time and the count change is recorded — not quietly kept.

Check specifically (the audit's findings, applied to the supplement):
gold derivable from text alone; field types/select options stated where
scored; entity named where gold checks a specific entity; Urdu/Roman
phrasing a real owner would use (not translated English); trap cases that
don't give themselves away with backticks/paths; no real people's data.

### Supplement review sheet (one row per case, 164 rows)

| Case id | Reviewer | Verdict (accept/edit/reject) | Edit (old → new) or reject reason | Date |
| --- | --- | --- | --- | --- |
| supp-builder-01 |  |  |  |  |
| … |  |  |  |  |
| supp-onboard-40 |  |  |  |  |

(Generate the 164 rows from the IDs above; every row must end with a
verdict, a reviewer and a date. "Reviewed" with blank rows is not
reviewed.)

## 5. Freeze procedure

Do this once cross-review (§3.5) and supplement review (§4) are complete.
Freezing is what turns worksheets into an eval set:

1. **Convert to JSONL**, one file per suite, field names as in the
   templates: `builder-human.jsonl` (30), `change-human.jsonl` (30),
   `onboard-human.jsonl` (20), plus the supplement after edits/rejects
   are applied. Keep `author`, `cross_reviewer` and verdicts in each
   record — provenance travels with the case.
2. **Version it:** `eval-human-v1.0`. Write a short manifest next to the
   files: version, date, authors/reviewers, case counts per suite and
   language, supplement accept/edit/reject counts, and the git commit the
   files were added in.
3. **Hash it:** `sha256sum` each JSONL file; put the hashes in the
   manifest. Any later change to a case produces a new version
   (`v1.1`, …) with new hashes and a changelog line saying what changed
   and why — **never edit a frozen case in place**, and never edit a case
   because a model failed it. (A case found to be genuinely wrong is
   fixed in the next version, and results on the old version stay
   reported as-is.)
4. **Leakage check against training:** before any training run that will
   be measured on this set, run the existing leakage check
   (`packages/training/src/leakage.ts`) with the human set fingerprinted
   alongside the frozen/supplement sets — exact overlap must be 0, and
   the template-family (skeleton) overlap rate must be reported with the
   results. For reference, training v1 skeleton overlap against the
   template-generated frozen suites was builder 6.2% / change 7.0% /
   onboarding 45.8% — the human set should be near 0%, and if it is not,
   that is a finding to report, not to hide.
5. **Never train on it.** Not the owner text, not paraphrases of it, not
   "similar" cases generated from it. It is also never teacher input for
   synthetic data generation. Anyone generating training data works
   without looking at the human set's cases.
6. **Record completion** in `docs/09-testing.md` §2 and
   `packages/eval/README.md`: who wrote/reviewed what, dates, version,
   hashes. Only from that point may any set be called hand-written or
   human-reviewed, and only the parts that actually were.

## 6. B0 / B1 / P1 / P2 comparison — gated on this kit

The four conditions (definitions verified from `docs/09-testing.md` §1;
models per `AGENTS.md` / `docs/10-decisions.md` #6):

| Condition | What it is |
| --- | --- |
| **B0** | Rules-only: keyword → module table, no model. |
| **B1** | `qwen3:32b` prompt-only (the teacher/baseline model, no fine-tuning, no SafeApply advantage beyond the same output contract). |
| **P1** | Base 14B (`qwen3:14b`) + prompt + SafeApply. |
| **P2** | Fine-tuned 14B + SafeApply. |

**Gate:** the B0/B1/P1/P2 comparison is not run — and no number from it is
quoted anywhere (panel, paper, client, pitch) — until the hand-written
set is frozen under §5 (80 cases, cross-reviewed) **and** the supplement
review (§4) is complete. Running the four conditions on the
template-generated suites first "to see" is allowed only as an internal
smoke check, labelled as generator-copy metrics, and those numbers must
not be carried into any claim or used to tune prompts/models before the
human-set run (that would leak the comparison into the set it is meant
to be measured on).

When the gate opens, the comparison run must:

- Run all four conditions on the **same frozen human set version**
  (record version + hashes in the report), same prompts/output contract
  except for the one thing each condition varies.
- Report per-suite metrics from `docs/09-testing.md` §1 (module F1,
  settings accuracy, valid-change success, trap rejection, question rate
  on clear requests, slot accuracy, language match, latency) **per
  condition**, including B0 — a fine-tuned score without the rules-only
  and 32B-prompt-only baselines next to it is not a result.
- Report the leakage/skeleton-overlap numbers (§5.4) in the same report.
- Keep the template-generated and supplement scores in the report only
  under their honest labels (regression / agent-authored-reviewed), never
  averaged into the human-set numbers.
- Record exact model names/versions per suite (builder/change vs
  onboarding models differ; the condition label alone is not enough).

## 7. Time estimate per person

Honest ranges, assuming focused sittings; writing good owner text is the
slow part and should not be rushed into template-speak.

| Work | Per person | Estimate |
| --- | ---: | --- |
| Builder cases | 10 × ~10 min | ~1.5–2 h |
| Change cases | 10 × ~10 min | ~1.5–2 h |
| Onboarding cases | 6–7 × ~12 min | ~1–1.5 h |
| Cross-review (another's ~27 cases) | 27 × ~4 min | ~1.5–2 h |
| Supplement review | ~55 × ~4 min | ~3–4 h |
| Freeze session (all three, §5) | — | ~1 h together |
| **Total** | | **~9–12 h per person**, spread over several days |

Order that works: write your own 26–27 cases first (before opening
`supplement.ts`), cross-review second, supplement review third, freeze
last. If time is short, the hand-written 80 + cross-review is the
critical path for the §6 gate; supplement review can finish after, but
the gate needs both.
