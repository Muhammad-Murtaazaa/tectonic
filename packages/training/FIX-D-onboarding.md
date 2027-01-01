# FIX-D — Onboarding dialogue generator

Scope: `packages/training/src/gen-onboarding.ts` (rewritten dialogue engine),
new `packages/training/src/accept-onboarding.test.ts`, this report.
No deploy/push/commit; `data/` was read only for before numbers and was
**not** regenerated.

## What was wrong (verified on `data/raw/onboarding-{train,val}.jsonl`, 1,700 dialogues)

The old generator pre-wrote a shuffled owner script and drove it through the
deterministic `onboardingTurn` extractor. The owner therefore ignored the
agent's question, and the agent re-asked the same missing slot verbatim.

| Metric | Before (1,700 dialogues) |
| --- | --- |
| Dialogues with a consecutive repeat question | 1,594 / 1,700 = **93.8%** |
| Owner turn does not fill the asked slot (proxy: asked `missing_slots[0]` not filled by next turn) | **36.5%** off-topic (reviewer: 38%) |
| Distinct agent questions | **27** (9 per language) |
| Opening/acknowledgement templates | **3 per language** ("Got it." / "Theek hai." / "ٹھیک ہے۔" + facts variant + done line) |
| Distinct confidence values | **4** (0.80, 0.85, 0.90, 0.95) |
| Roman owner tokens: `hai` / `hy` | 4,503 / **0** |
| `nahi` / `nhi`, `karte` / `krte`, `kya` / `kia`, `chahiye` / `chahye` | 1,593/0, 436/0, 0/0, 426/0 |
| English-lexicon share of Roman owner tokens (lexicon in accept test) | 6.8% (reviewer measured 1.6% with a narrower lexicon) |
| Language mix | en 652 / ur 533 / ur-Latn 515 (61.6% Urdu/Roman) |
| Turns per dialogue | 4–8 |

## What changed

The generator is now a genuine slot-filling dialogue loop, still seeded and
deterministic (`rngFor(seed, 'onboarding', i)`, same language distribution
and label rotation, exactly `count` dialogues, zero drops):

- **Asked-slot tracking.** The agent asks one missing slot per turn from a
  question bank of **4 phrasings × 13 slots × 3 languages = 156 questions**.
  A question text is never reused inside a dialogue, and the same slot is
  never asked twice consecutively (guarded in the generator and the test).
  Middle slot blocks are shuffled per dialogue.
- **Owner answers the asked slot.** Fact templates from the old generator are
  now dispatched per slot. ~2.8% of answer turns are a realistic deflection
  ("yeh partner se confirm karna padega…"); the agent acknowledges, moves to
  another slot, and revisits the deflected slot at least two questions later
  with a different phrasing. Owners also volunteer extra facts, answer
  tersely ("Haan ji, bilkul.", "12 log."), hedge ("lagbhag…"), correct
  themselves ("Nahi nahi, 15 nahi hain…", "ek jagah nahi hai, 2 jagahen
  hain"), and ask questions back (price, mobile, data safety…), which the
  agent answers briefly before its next question.
- **Openings.** 12 acknowledgements per language, dealt without replacement
  inside a dialogue, plus 4 move-on lines and 6 closing lines per language.
- **Confidence calibrated by clarity.** Clear 0.90–0.985, volunteered
  0.88–0.98, corrected 0.82–0.94, terse 0.78–0.90, hedged 0.58–0.78, typo'd
  answers shifted down; continuous jitter, rounded to 3 decimals.
  `profile_update` carries exactly the gold fields the owner stated that
  turn (no extractor guessing).
- **Realistic Roman Urdu.** Probabilistic spelling variants on owner turns
  (hai→hy, nahi→nhi, karte→krte, kya→kia, chahiye→chahye, theek→thk,
  dukaan→dukan, bohat→boht, …), English noun swaps (dukaan→shop,
  tankhwah→salary, mulazim→staff, gahak→customer, …) and code-mixed system
  wishes ("System mein daily sales ki report chahiye mujhe."), plus ~8% of
  owner turns carrying one typo.
- **Language switching.** ~12% of dialogues switch owner language mid-way
  (ur-Latn→en, en→ur-Latn, ur→ur-Latn/en); the agent's reply text, question
  and acknowledgement follow the owner's current language from that turn on.
- **Alignment metadata.** `raw.alignment[]` records per turn: `asked_slot`,
  `answered_slots`, `on_topic`, deflection/question-back/correction/typo
  flags, clarity, owner/agent language, the question asked, opening and
  confidence. `meta` carries dialogue-level rates. SFT row shape unchanged.

## After numbers (seed `tectonic-train-v0`, generated in-memory)

| Metric | 400 sample (accept test) | 1,700 (pipeline count) |
| --- | --- | --- |
| Kept / dropped / schema-invalid (`validateExample`) | 400 / 0 / 0 | 1,700 / 0 / 0 |
| Language mix | en 147 / ur 126 / ur-Latn 127 (63% Urdu/Roman) | en 652 / ur 533 / ur-Latn 515 (61.6%) |
| Consecutive repeat questions (text or slot) | **0** | **0** |
| On-topic owner answers (alignment) | **97.9%** (2,651/2,708) | **97.9%** (11,366/11,612) |
| Distinct questions | **155** | **156** (all bank phrasings) |
| Distinct openings | **66** | 66 |
| Distinct confidence values | **387** | 422 |
| Confidence means: clear / volunteered / corrected / terse / hedged | .940 / .926 / .881 / .841 / .673 | .939 / .927 / .878 / .837 / .675 |
| Roman owner tokens, English-lexicon share | 19,725 tokens, **12.5%** | 78,540 tokens, **12.4%** |
| `hai`/`hy`, `nahi`/`nhi`, `karte`/`krte`, `kya`/`kia`, `chahiye`/`chahye` | 1055/266, 329/155, 66/53, 40/16, 194/123 | 4237/1087, 1287/677, 278/189, 102/74, 750/473 |
| Dialogues with correction / question-back / typo / deflection | 27.8% / 45.8% / 44.8% / 14.0% | 31.2% / 47.7% / 48.6% / 13.5% |
| Language-switched dialogues | 47 (11.8%) | 205 (12.1%) |
| Turns per dialogue | 5–11, median 7–8 | 5–12, median 8 |

## Tests

`accept-onboarding.test.ts` (12 tests, all passing) encodes the criteria on
the 400-dialogue sample: no consecutive repeat (text or slot) and no
question reuse in a dialogue, on-topic ≥95% with deflections present but
<5% and always revisited, ≥100 distinct questions (≥30/language), ≥20
openings, ≥20 confidence values with hedged < terse < clear means, Roman
variant counts >0 with standard spellings still dominant, English mix
10–25%, typo/correction/question-back/switch presence rates, agent language
== owner language with matching reply script, schema validity, gold
type/city/staff match, determinism.

Existing `training.test.ts`: onboarding-relevant tests pass (validate 100%,
language distribution, leakage). One unrelated failure at time of writing in
the change stream (`mixed_delete_system_field` category not in
`TRAP_CATEGORIES`) — sibling work in flight, not touched here.

## Pipeline / neighbouring-code needs (not edited — disjoint ownership)

1. **`validate.ts` blocks truthful per-turn language.** It requires every
   assistant turn's `language` to equal the example language, so on switched
   dialogues (~12%) the generator currently pins `turn.language` to the
   dialogue's starting language while the reply text,
   `profile_update.language` and `raw.alignment` carry the true current
   language. Fix: allow `turn.language !== ex.language`, validate reply
   script against `turn.language`, keep `ex.language` as starting/dominant
   language for stratification. Then the generator change is one line
   (`language: lang` in the assistant turn).
2. **`validate.ts` script discipline** forbids any Arabic script in en /
   ur-Latn user turns, so switches *into* Urdu script (ur-Latn→ur) cannot
   be represented; the generator avoids them. Per-turn script checks (as in
   1) would allow them.
3. **Regenerate `data/`** through the pipeline when the fix round lands:
   counts stay 1,700 kept, but every onboarding row, hash, stats and the
   data card change; `raw/*.jsonl` rows grow (alignment metadata), SFT row
   shape is unchanged. Leakage/dedupe behaviour is unchanged (scripts are
   all new; leakage test passes).
4. **System prompt wording** (`prompts.ts`, not mine): "after 8 turns,
   done=true" vs dialogues now running 5–12 turns (median 8). Align the
   prompt with the data or vice versa.
5. **Deterministic product agent** (`packages/agents/src/onboarding.ts`,
   not mine) still asks one fixed question per slot/language and repeats it
   when unanswered, and its extractor/language detector do not know the
   Roman variants (`nhi` is not a negator there, `hy`/`kia` are not markers)
   — real owner text like the training data can flip boolean slots. It
   should get the same asked-slot tracking, question variety and variant
   normalisation the training data now teaches.
