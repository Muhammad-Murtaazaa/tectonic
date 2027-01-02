# Decisions log (ADRs)

Add an entry whenever you choose between options or resolve a conflict between docs and designs. Format: number, date, decision, why, alternatives.

| # | Date | Decision | Why | Alternatives considered |
| --- | --- | --- | --- | --- |
| 1 | 2026-12-25 | Compose ERPs from tested modules described as JSON specs; never generate code at runtime | Correctness, testability, safe changes | LLM code generation (Power Apps Copilot style) |
| 2 | 2026-12-25 | AI changes are RFC 6902 JSON Patches through SafeApply (schema → rule guard → dry run → owner approval) | Small, checkable, reversible | Model returns whole spec; model writes SQL |
| 3 | 2026-12-25 | Custom fields in a `custom jsonb` column; custom entities in `custom_records` | No runtime DDL; easy restore | ALTER TABLE per change |
| 4 | 2026-12-25 | Shared DB + Postgres RLS per tenant; dedicated DB for Enterprise | Cheap, strong isolation enforced by DB | Schema per tenant |
| 5 | 2026-12-25 | Self-hosted models via Ollama with JSON-schema `format` | Data privacy, cost, Urdu fine-tuning, guaranteed valid JSON | Hosted APIs |
| 6 | 2026-12-25 | Qwen3-14B for builder/change/assistant, Gemma 4 E4B for onboarding, Qwen3-32B as teacher/B1 | Fits one 24 GB GPU together; Gemma strong multilingual chat at small size | Single 32B model for everything (too slow) |
| 7 | 2026-12-25 | Drizzle ORM, pg-boss, Auth.js | SQL-first & RLS-friendly, no extra infra | Prisma, Redis/BullMQ, Clerk |
| 8 | 2026-12-25 | Moving weighted average costing in MVP | Simple, common for Pakistani SMEs | FIFO (later) |
| 9 | 2026-12-25 | npm workspaces for this build (pnpm-workspace.yaml kept) | No pnpm/corepack binary in build VM; npm workspaces run identical layout | Block build on tooling |
| 10 | 2026-12-25 | Embedded JSON store runtime + Postgres/Drizzle/RLS schema shipped | No docker/Postgres in VM; demo must run tonight; tenant isolation proven at service level, RLS coverage parsed from migrations | Fake DB claims; block on infra |
| 11 | 2026-12-25 | Deterministic fallback agents + real Ollama gateway | No GPU/Ollama in VM; product must work end to end; env switches to qwen3:14b/gemma4:e4b where present; health reports degraded honestly | Stub AI screens |
| 12 | 2026-12-25 | Custom email+OTP+credentials auth in core (sessions httpOnly) | Auth.js beta risk in one-night build; same UX/permissions model; swap later behind session interface | Auth.js v5 beta |
| 13 | 2026-12-25 | System font fallback stack from tokens, no build-time Google Fonts fetch | Build must not hang/fail offline; tokens already define fallbacks | next/font/google |
| 14 | 2026-12-25 | Money as integer minor units (paisa) in core | numeric(18,2) discipline without float drift in TS | Float rupees |
| 15 | 2027-01-01 | The mascot is Blobby, a React component in `packages/ui` (`Blobby`, `BlobbyIcon`), not `mascot.png` | The PNG was missing from the repo (broken images in 13 places) and weighed 584 KB for a 32 px avatar (perf-audit M6). Blobby is code, about 15 KB, shows the agent's state (16 moods, e.g. working while a tool runs) and respects reduced motion. His art colours are `--blobby-*` tokens, the same in both themes, so the no-hex rule holds | Ship resized PNG/WebP variants; Lottie animation (new dependency, no mood control) |
| 16 | 2027-01-02 | One declarative `DataGrid` for every list, with saved views stored server-side (`savedViews` collection, per member) and inline edits that call the same audited actions as the forms | Server components can't pass render functions to a client table, so columns are data (type, link template, edit action). Reusing the existing actions means inline edits get the same validation, permissions and audit rows as the drawers; undo is simply the same action with the old value | A table library such as TanStack Table (new dependency, render functions don't cross the server/client boundary); views in localStorage (lost across devices, not shareable later) |
| 17 | 2027-01-02 | Charts use Bklit (`@bklit/ui`, pinned to 0.1.0-beta.1) behind our own wrappers in `apps/web/components/charts.tsx`; toasts use Sileo behind `lib/toast.ts` | Animated, accessible d3 + Motion charts without adding Tailwind (the npm build ships plain CSS, themed through `--chart-*` tokens). Sileo gives spring-animated SVG toasts and promise toasts that morph from working to done. The wrappers mean a beta API change touches one file, and pages never import either library | Bklit's copy-paste registry (needs Tailwind); Recharts; keeping hand-drawn SVG bars; Sonner |
