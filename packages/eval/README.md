# @tectonic/eval — provenance first

## What these sets actually are (read before quoting a score)

| Set | Cases | Provenance |
| --- | ---: | --- |
| Frozen builder / change / onboard / smoke (`src/datasets.ts`) | 120 / 120+60 / 100 / 30 | **Template-generated** in code from a seeded PRNG: 12 business-type templates, fixed onboarding script shapes, fixed change-request templates. **Not hand-written, not human-reviewed**, despite `docs/09-testing.md` §2 requiring both. |
| Supplement (`src/supplement.ts`) | 60 builder / 64 change (36 apply incl. contrastive-safe, 28 traps) / 40 onboard | **Agent-authored** 2026-12-25 in varied free-text style, **pending human review**. Not hand-written either. |

The frozen suites share template families with the training generators
(`packages/training/src/gen-*.ts`), so "0 exact overlap" against them
proves little: measured template-family (skeleton) overlap of training
v0 vs the frozen suites is builder 2.1%, change 3.7%, **onboarding
50.2%** (sentence-level skeletons, names/numbers/cities/slots stripped;
`packages/training/src/leakage.ts`). The supplement was written to be
phrasing-distinct; v0 skeleton overlap against it is builder 0.4%,
change 3.5%, onboarding 0%.

## Running

```bash
npm run eval -- --suite all              # frozen template suites only
npm run eval -- --suite all --supplement # + agent-authored supplement
```

The supplement is opt-in (`runEval(..., { includeSupplement: true })`)
and the report header records provenance and whether it was included.
Smoke is unchanged either way. Supplement scores are **not** a promotion
gate until a human has reviewed every supplement case; after review,
freeze it (new seed/version, never edit cases in place) and make it one.

## Rules

- Never train on any eval case, frozen or supplement. `leakage.ts`
  fingerprints both, exact and skeleton.
- Builder supplement cases carry a free-text `description`; the
  deterministic adapter scores the structured `profile`, so description
  quality is only measured by a model adapter that reads it.
- When human review happens, record reviewer + date here and in
  `docs/09-testing.md`, and only then may any set be called
  "human-reviewed". Until then, do not describe these sets as
  hand-written or human-reviewed anywhere.
