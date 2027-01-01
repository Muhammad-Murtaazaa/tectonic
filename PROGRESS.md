# Tectonic build progress
Updated: 2026-12-25 20:45 PKT — install done (Next 15.5.31, React 19.3), contracts + core/web foundation in. Fanning out 25 streams.
Phase A scaffold: pack copied to repo root, monorepo + contracts + ADRs 9-14 done. Install next, then 24 streams fan out.
Done: scaffold+install+contracts. Left: 25 streams, integration, QA, screenshots, report.
- Stream 1 schemas done (44/44 tests). Stream 2 core engines done (13/13). Package subpath exports fixed by coordinator.
- Streams done so far: 1 schemas 44/44, 2 engines 13/13, 3 SafeApply 27/27, 5 UI primitives, 6 UI data/charts, 9 landing/waitlist, 25 later modules (30 routes). 18 streams still building.
- All 25 streams complete. Phase B integration: registries wired (10 action modules + notifications), core/agents/ui indexes wired, async lock fixed, demo data seeded.

## Phase B/C swarm (Muhammad: full swarm, 50-agent waves)
- Wave A launched: 16 parallel QA/fix agents (onboarding, agents/SafeApply, finance, inventory, sales, purchasing, POS, reports, auth/settings/security, renderer/dev, landing/i18n/a11y, eval, journeys tests, shell/later, API registry audit, db/RLS/isolation).
- Gates so far: typecheck 0 errors, lint green, tests 175/182 (7 journey failures triaged: J1 profile merge, J3 stock setup, J4 purchasing permission, J5 credit-limit on confirm, J6 close-task lock, J7 slowest-paying history, import 498/497).
- Left: Wave A fixes, production build, boot+smoke, Wave B visual/screenshot/polish agents, eval metrics, REPORT.
- Eval full run (deterministic agents): builder F1 1.000, settings 0.938, schema 1.000, traps 60/60 PASS; validChange 5/120 FAIL, questionRate 0.917 FAIL, onboard slots 0.733 FAIL, language 0.963 FAIL, smoke 14/30 FAIL. Root causes sent to A1/A2 fix agents (negation, greeting language flip, non-bale UoM, change grammar periods/settings/rules/list/Urdu).
- A11 landing/i18n/a11y done: 14 defect classes fixed owned; full-tree a11y 85 errors+15 warnings outside ownership (sales 32, purchasing 14, settings, POS) queued for Wave B a11y sweep agents.
- A15 API audit: 115 actions checked, 0 unregistered act() calls, routes 91 expected/0 functionally missing. Security gaps G1/G2 HIGH sent to fix agents; coordinator fixed transcribe auth+size cap, store tenantId='' footgun, pendingActions visibility.
- A14 shell/later done: 36 defects fixed (nav filtering, palette records, dock cards, briefing permission leaks, later-module gating). Later previews now require toggling module on in Settings; dev/screens remains visual harness.
- A6 purchasing done: 12 defect groups fixed, smoke 52/52, GRNI variance split correct.
- A13 journeys: 11/14 pass; remaining J4/J5/J7 product fixes in flight with A6/A5/A2.
- Wave A done 11/16: A3 finance (30 defects fixed, smoke 27/27), A5 sales (~30 fixed, smoke 68/68, J5 credit fixed), A6 purchasing (12 groups, 52/52), A7 POS (24 grouped defects fixed, smoke 38/38, J3 pass; register-warehouse stock resolution), A9 auth/settings/security (48/48 post-fix, privilege-escalation + takeover closed), A11 landing/i18n/a11y, A12 eval, A13 journeys, A14 shell/later, A15 API audit, A16 db/RLS/seed (17 fixed, RLS 94/94, rerun owed).
- A4 inventory done: ~36 defect groups fixed (bale UoM conversion usable, transfer lot-aware pre-check, count double-adjust blocked + GL=stock value, custom-field validation, tax display). Smoke passed, engines 13/13.
- A8 reports/import done: 27 defect groups fixed (ageing credits/as-of, valuation aggregation, ex-tax sales-by, builder drafts excluded, scheduled validation/permissions, import row-key/BOM/delimiter/double-import, CSV injection). Smoke 38/38 + import 5/5; seed BS/TB balance both tenants. Follow-ups sent to A2: importPreview permission, assistant balanceOf creditedMinor.
- A10 renderer/dev done: 86/86 cfg screens SSR clean, 315 blocks 30/30 types, 2,101 cells, gallery 45 components honest count, token parity 45/45, zero hex, contrast >=4.78:1; ~44 fixes (POS cart total tax double-count, drawer focus trap, DataTable keyboard, chart NaN guards, gallery crashes). Live-browser visual still owed in screenshot pass.
- A2 agents/SafeApply done: ~55 grouped defects fixed, agents tests 49/49. Change eval now 120/120 valid + 60/60 traps (was 5/120); J7 slowest-paying fixed with citations; import 497/3 fixed (missing SKU is bad row); G3/G5 + A8/A4 addendum (importPreview gate, balanceOf credits, import warehouse) fixed; publish/restore owner/settings.edit only, SafeApply bypass removed. G4 pendingActions verified already filtered owner/manager/creator in actions.ts. Remaining: customer/supplier CSV import not implemented (explicit error), Ollama model path untested (no model in VM).
- A1 onboarding/builder/installer done: tests 26/26. J1 root cause fixed (stateless onboard.turn now persists conversation profile; aliases; explicit slug creates new tenant). G1 tenant-takeover fixed+tested (client identity stripped, owner only for authenticated ctx user). Eval defects fixed: negation polarity, greeting language flip, non-bale UoMs, fiscal month 3 scripts; expected slots >=0.97, language ~1.00, builder settings ~1.00 (coordinator eval rerun to confirm). Remaining: branding palette/logo device-local (token vs hex decision), guest re-apply suffixed duplicate by design.
- **Wave A complete 16/16.**
- Screenshots: 0 batches ready yet. Blocker: bundled Chromium hard-blocks loopback (ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS); coordinator to try non-loopback IP, then stock Chromium install (serialized) after Wave A. No batch is ready to send Muhammad yet; do not claim otherwise.
- Wave B launched: 12 more agents (B1-B4 a11y sales/purchasing/settings+auth/POS, B5 copy landing+shell, B6 waitlist referral + act() errors, B7 session-token hashing, B8 perf audit doc, B9 docs accuracy, B10 CI, B11 module library QA, B12 schemas parity). Phase B/C agents so far: 16+12=28 of ~50; Wave C (visual/screenshot/journeys/polish, ~22) after Wave A lands + build/boot.
- Wave C: C1 inventory, C2 reports, C3 finance (a11y+visual), C4 later modules, C5 db audit doc, C6 eval audit doc, C7 model-gateway QA, C8 core engines property QA, C9 SafeApply property QA, C10 assistant permission QA, C11 change adversarial traps. Phase B/C agents: 16+12+11=39 of ~50.
- B5 copy done: 34 string fixes (product never says we, em dashes out, agent first-person, verb-first verified, 0 emoji). Coordinator fixed core ROLE_LABELS Storekeeper to match. Module naming vs design catalogue left consistent across streams (coordinator decision if catalogue-exact wanted).
- B8 perf audit done: docs/perf-audit.md, 14 findings (3H/6M/5L), static only, no runtime timings yet. Top: whole-file store save per mutation, full-collection scans/no pagination, 76KB CSS every route, 584KB mascot raw.
- B10 CI done: 8/8 fixed (npm ci, Node 24, read-only token, concurrency/timeout, eval smoke step, temp data file). CI never run yet (no commits/push).
- B1 sales a11y done: checker 39 errors+2 warnings -> 0/0 (Field label association structural fix, drawer modal/focus trap, th scope x77, focus ring). B2 purchasing a11y done: 17 classes fixed (nested main x11, th scope x78, drawer modal, labelled table regions). B7 session hashing done: tokens hashed at rest sha256, legacy self-migrate, OTP attempts persisted, smoke 27/27, no reseed needed for it; coordinator added tokenHash to audit scrub.
- B3 settings/auth a11y done: 19 groups fixed (systemic unlabelled Field, auth form semantics, builder tab pattern). B4 POS a11y done: ~30 groups (sheet focus trap/return, live regions, touch targets, PosNav aria-current). B6 waitlist/act() done: 5/5 (referral attribution+audit, ApiError preserves code/fields, field errors shown). B11 module library done: tests 24/24, 9/9 specs validate, 67 entities/506 fields, later modules now labelled preview in catalogue, workflow dead-ends fixed; seed chart drift + cross-closure refs named for coordinator.
- Left: Wave B/C streams running (C14-C16 visual; C17 settings visual + C18 POS visual launched, Phase B/C 46 of ~50), reseed, serialized gates (lint/typecheck/full tests/eval rerun/build/boot/smoke), screenshot batches + INDEX, C4 later modules done (6 classes: preview titles x30, false aria-current, chip targets, banner overflow, honest fallback/group label; nav preview pill sent to C15, renderer preview mode = C19 launched, Phase B/C 47 of ~50); C5 db audit done (docs/db-audit.md: RLS DDL accurate 94/94 but connected to nothing - no roles/grants/app.tenant_id wiring, SQL unexecuted, compose login mismatch; golden rule 3 not DB-enforced today, service-level isolation is the runtime proof). C6 eval audit done (docs/eval-audit.md: 0/400 hand-written, change coverage hole sales/purchasing/people=0, inflated floors, co-adaptation; headline eval numbers are upper bounds, label honestly in REPORT). C20 RTL audit + C21 journeys second pass launched, Phase B/C 49 of ~50; B9 docs accuracy done (21/21 fixed: commands/env truth, e2e is CDP smoke not Playwright, db:migrate note-only, screenshots empty stated, registry now 119 actions, G1-G5/G9 fixed marked; coordinator added WHISPER_* to .env.example). Remaining code gaps G6/G7/G8/G10 named in api-audit. C7 model-gateway done (10/10 groups, tests 8/8: health never fake-ok, retries/backoff, malformed output, ai_calls redaction, stream honesty; /api/health gateway switch sent to C22, agents.test health expectation updated by coordinator). B12 schemas done (6/6 fixed, tests 54/54: malformed known blocks no longer silently validate, strict unknown keys, money defaults integer minor). C10 assistant QA done (10 groups fixed, smoke 67/67: cashier cost leak closed, POS-into-sales leak, deep secret sanitize, all numeric answers cited, forged ids rejected at propose, phantom cards gone). C21 journeys second pass: **14/14 passed** (was 11/14), no fixture fixes needed. C20 RTL audit done (docs/rtl-audit.md: dictionary 128/128 parity but only 3/128 keys wired, ~1,073 hardcoded English JSX nodes, 81 physical CSS, no Nastaliq font; Urdu toggle mirrors layout, words mostly stay English - label honestly, P0 fixes ranked). C9 SafeApply property QA done (13 groups fixed, probe 63/63, tests 38/38: ghost filter refs, deep trap-key nesting, smuggled rule actions, dry-run tenant sampling, restore/history/custom-data verified). C14 onboarding visual done (18 groups: bare-shell header + light logo swap, lime budget, 2-col modules, heading/label/focus/IME/RTL fixes; 9 design content diffs remain as logic-scope, screenshot verification owed). C11 change adversarial done (72/72 paraphrased traps refuse EN/Roman/Urdu, 27/27 valid patch, mixed valid+invalid no longer silently patches half, validatePatch 17/17 adversarial rejected, eval regression 180/180). C17 settings visual done (14 groups; critical: inputs were 1.06:1 contrast via --paper misuse, now 16.4:1; lime budget, matrix sticky column; coordinator fixed identical sign-in input bug). C18 POS visual done (14 groups: lime budget, light-theme borders, cart/table clipping at 1024, 80mm receipt print single page; 5 structural design deltas named). C16 landing visual done (19/19: lime-on-inverse 1.2:1 contrast fixed, lime budget, gradient removed, light theme + toggles; coordinator fixed pre-existing waitlist/done select() type error). C1 inventory visual/a11y done (~30 fixed: nav aria-current, drawer modal, lime budget, chart spoken summaries, table regions). C2 reports visual/a11y done (24/24: border tokens, lime budget, print dark-theme fix, table captions/scope). C3 finance visual/a11y done (24/24: --paper contrast inversion fixed, JE drawer focus trap, account combobox keyboard pattern, unbalanced live announcement). C12 sales visual done (14/14, a11y re-verified 0/0: lime budget, ISO table dates, money formatting, loading/error states). C13 purchasing visual done (18/18: page container, lime budget, drawer scrim, 1024 table scroll; fmtPKR variable decimals named core follow-up). C15 shell/workspace done (16/16: preview pills in nav/palette/home, skip link, mobile drawer focus, palette/dock/menus keyboard patterns, 1024 rail collapse, RTL logical CSS). C8 core engines done (19 defects fixed, tests 35/35 both TZ: money float drift, numbering corruption/duplicates, permission substring grants, audit deep scrub/snapshot aliasing, reversal/TB/ledger fixes; property tests 200 postings/300 stock ops/100 numbering). C22 API gaps done (9/9: notifications gate, OTP audit, import-upload/spec permission+audit, health via gatewayHealth with no model names unauthenticated; smoke 25/25). Only C19 renderer preview still running; coordinator gates starting. Coordinator gates: lint green; typecheck 8 errors fixed by coordinator, rerun 0 errors; full tests **270/270 passed** (10 files, journeys 14/14, db 15/15); reseed done (data/tectonic.json 2.86MB); eval rerun: builder 120/120 F1 1.0 settings 1.0, change 180/180 valid+traps, onboard slots 0.9807 PASS, language 0.975 FAIL (target 0.98), smoke 26/30 FAIL passRate; dominant miss pos_needed false->true, D1 fix agent launched. C19 renderer preview done (83 inert controls disabled/labelled in later previews, drawer non-modal in preview, 86/86 normal + 30/30 preview SSR clean, lint ok). All Wave A/B/C agents complete; only D1 eval fix running. Production build next. Production build: first failed CSS relative paths (layout ui/renderer, LiveClient onboarding) + client core-barrel fs import in reports _shared; coordinator fixed all, rebuild **succeeded** (Next 15.5.31, shared First Load 103kB). Boot: server on :3000, /api/health honest degraded (db ok, ollama unavailable, deterministic-fallback, no model names unauthenticated), landing 200. HTTP smoke: **96 passed, 0 failed, 10 skipped** (discovered record links), 107 routes. Screenshots: live Chromium loopback block reconfirmed, downloaded Chromium policy-blocked, sandbox Chromium no network; snapshot fallback built (scripts/snapshot-screenshots.mjs: real SSR HTML + hydration via fetch rewrite) - first batch 47/56 SSR-only, sales/settings were loading skeletons, JS mode proven on waitlist/onboarding/sales, full JS batch 56/56 captured; spot-check found settings pages showing Sign-in-first (Lax cookie blocked cross-site POST from file origin), fixed via SameSite=None snapshot cookie, settings recaptured real (company 100KB, users 152KB, audit 137KB), full consistent batch rerunning. Spot-checked landing, workspace, sales dashboard, POS register, light workspace, Urdu RTL workspace (mirrored, English copy as audited): real logged-in screens, agency grade. Screenshot batch ready to relay to Muhammad once rerun INDEX lands: screenshots/ + INDEX.md, method labelled SSR-snapshot+hydration, dock/payment interactions not captured., REPORT.md, local commits. No deploy/push.

## Final: deployed live 2026-12-25
- Gates: lint green, typecheck 0 errors, tests 275/275, eval overall PASS (builder 120/120, change 180/180, onboard 100/100, smoke 30/30).
- Tenant-chip clipping and POS logo fixed; screenshot set 57 labelled PNGs, index ready to relay.
- Live: https://tectonic.omnysync.com/ landing, /onboarding full flow, /sign-in demo (login in README only). PM2 tectonic :3120 + Caddy on OmnySync VPS; neighbours verified unchanged.
- Live onboarding proof: throwaway QA tenant created end to end; demo modules all 200.
- REPORT.md written; local commits made; no push.

## AI training pipeline + datasets v0 (2026-12-25 night)
- 12 parallel streams: generators (builder/onboarding/change), pipeline+leakage, Python/Unsloth scripts + Kaggle/Colab notebooks + Modal app, docs runbook, external ingestion + per-dataset converters, seed list (464), gold set (150 hand-authored), licence verification of all 18 public datasets.
- Dataset v0 generated + validated here: builder 2,000, change 3,000 (apply 1,628 / question 463 / reject 909, 10 trap categories), onboarding 1,700 (61.6% Urdu/Roman), gold 150. 90/10 stratified split, leakage vs frozen eval 0, hash 5d8342bf. Bundle tectonic-datasets-v0.zip (28MB) for Muhammad; generated JSONL gitignored (regenerable via npm run train:data), gold/seeds/DATA_CARD/stats committed.
- Licence flags: SMEDA NO, xLAM skip, PSIC/Roman-Urdu-Parl/PURE unclear, SGD/Urdu-Instruct/Bitext share-alike. Registry: docs/datasets.md.
- Gates: training tests 6/6, gold-validate PASS, py_compile + notebook JSON OK, typecheck 0, lint green. Training itself NOT run (no GPU in VM); accounts are Muhammad's steps in docs/ai-training.md. No deploy/push; live demo untouched.

## Dataset fix round v1-deterministic (2026-12-25 night)
- External review of dataset v0: all claims verified, all fixes implemented
  in 6 parallel streams (FIX-A..F reports in packages/training/).
- v0 DO-NOT-TRAIN; regenerated v1-deterministic seed tectonic-train-v1,
  hash fb4a4f71, builder 2000/change 3000/onboarding 1700/gold 150,
  bundle tectonic-datasets-v1.zip (21MB).
- Change tokens max 5191->1851, 0 over 4096; completion-only loss;
  contrastive pairs; reply language 100%; unsafe labels 0; onboarding
  repeat 93.8%->0; builder free-text, real Urdu, Gulf/neighbourhood/
  payroll/chart fixes; SMEDA seeds retagged; xLAM SKIP.
- Core SafeApply safety fix committed, NOT deployed — ship next deploy.
- Tests 332/332, typecheck 0, lint green, eval frozen PASS.
- Left: human 5% check (sample prepared), teacher GPU pass, supplement
  human review, generic chart templates in modules/installer.

## Dataset v2 + auxiliary merge (2026-12-25 night)
- 8 streams: onboarding grounding, change proposals/fiscal/injection/
  options, builder quality, review sample/pipeline, eval human kit,
  BuilderOutput build-pack sync, external fetch (8 sets, 2,800 rows),
  extra research (25 candidates, 1,496 merged). Aux total 4,296,
  function mix 500/5000 = 10.0% cap.
- v2 seed tectonic-train-v2 hash 60cec8a9 stable x2, counts
  2000/3000/1698 + gold 150, leakage 0, bundle tectonic-datasets-v2.zip.
- Tests 369/369, typecheck 0, lint green, no deploy/push. Core fiscal
  guard + earlier SafeApply fix await next live deploy.

## Dataset v3 cleanup (2026-12-25 night)
- External v2 review: train core + safe auxiliary only. Core: business_name
  optional end-to-end (app gate relaxed, no invented placeholder),
  field-record compatibility map (44.3% incompatible pairs -> 0),
  stock opener 0.59% -> ~0.10% owner turns, trade-name contradictions
  12.3% sampled -> 0.
- Auxiliary: train-ready 1,450 (function 400 = 8.0% single number,
  CORD 300 rebuilt grounded from labelled words, Donut 150, MASSIVE
  200 corrected prompt, Aya 250, Tatoeba 150); excluded 2,699 with
  reasons (Taskmaster/Banking77/CLINC/AI4I/UCI/When2Call/remainders/
  Online Retail demo-only); World Bank 147 -> reference lookup, not SFT.
  OpenAI-generated licence-risk note (Hermes/Glaive/ToolACE).
- Train-ready mixes: builder-model 5,846 (train 5,253/val 593),
  onboard-model 2,293 (train 2,062/val 231); excluded rows in mixes 0.
  Seed tectonic-train-v3 hash f674e0b8 stable x2, core 2000/3000/1693,
  leakage 0, tokens 0 rows >4096, bundle tectonic-datasets-v3.zip.
- Gates: tests 377/377, typecheck 0, lint green, eval PASS
  (generator-copy metric). No deploy/push. Human-only left unchanged:
  80 eval cases, supplement review, 5% check (376-row sample ready),
  GPU pilot run, teacher pass.

## Dataset v3.1 final cleanup (2026-12-26)
- Dropped 81 no-call question-kind rows (function 319 = 6.4%), 22
  ungrounded CORD rows (274 in mix, 100% values in receipt text),
  onboard aux 600 -> 240 (12.4% of onboard train; ablation noted).
- Mixes: builder-model 5,743 (5,161/582), onboard-model 1,933
  (1,737/196); excluded 3,162; leakage 0; tokens 0 >4,096
  (max 1,886/1,998); bundle tectonic-datasets-v3.1.zip.
- Gates: tests 377/377, typecheck 0, lint green. No deploy/push.
  Human-only left unchanged: 80 eval cases, supplement review, 5%
  check, GPU pilot run, teacher pass.
