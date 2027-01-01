# Reference data — lookup only, never SFT (v3, 2026-12-25)

`worldbank-wdi-pakistan.jsonl` (147 rows) is a **lookup reference** for
the assistant tool, not training data. Do not merge it into any SFT
mix: Pakistan economy indicator values are facts the assistant should
retrieve and cite at answer time, not memorise from training rows that
go stale.

- Source: World Bank World Development Indicators, Pakistan, 18
  SME-relevant indicators x 2016-2024 via API v2 (API lastupdated
  2026-12-16), fetched 2026-12-25; null values dropped (162 fetched,
  147 kept). Indicator list and licence evidence: `docs/datasets.md`
  H8; provenance was preserved from the former
  `auxiliary/manifest-extra.json`.
- Licence: CC BY 4.0 (World Bank Dataset Terms). Attribution: "The
  World Bank: World Development Indicators". Some third-party WDI
  indicators carry separate terms — none of the 18 chosen are
  SIPRI/military series; recheck per-indicator metadata before adding
  more.
- Row shape: TrainExample-shaped JSONL (question -> JSON reply with the
  exact API `value`, indicator and year), tagged
  `meta.v3_status="reference"`,
  `meta.training_use="reference-lookup-only (never SFT)"`,
  `meta.aux_task="reference-lookup"`. The shape is kept so a lookup tool
  can index it directly; the tags are the guardrail.
- sha256: `f9c9fae5a7ab74ca0d21e32ba878c767d48486deb74fb1c7fa0b92d2882ef2b1`
- Values are historical (2016-2024) and will date; refresh from the
  World Bank API rather than editing rows by hand.
