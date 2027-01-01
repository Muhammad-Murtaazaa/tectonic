# Urdu RTL static audit (Wave C, agent C20)

Date: 2026-12-25. Scope: `apps/web` (190 `.ts/.tsx/.css` files),
`packages/ui` (7 files), `packages/renderer` (7 files), plus
`apps/web/lib/i18n.ts`, `apps/web/components/LocaleToggle.tsx`,
`apps/web/app/layout.tsx`, `design/system/tokens.css` and
`packages/core/src/money.ts` where they decide RTL behaviour.
Spec: `docs/05-screens-and-ui.md` §7 — copy via message files, Urdu sets
`dir="rtl"`, logical CSS properties everywhere, numbers and document IDs
stay LTR via `<bdi>`, Noto Nastaliq Urdu body font in `ur` locale only.

**Method and honesty note:** this is a static audit only — regex counts and
code reading. **No live RTL browser check ran**: no page was rendered in
Urdu, no screenshots taken, no build/typecheck run. Counts are regex
heuristics (inline styles included; a few `left:`/`right:` hits may be
non-layout object keys), so treat them as magnitudes and hotspot pointers,
not exact defect counts. Flex/grid layouts flip automatically under
`dir="rtl"`, so a large share of the shell will mirror for free; what
breaks is enumerated below. Nothing was edited except this file; shell and
locale files were owned by running agents at audit time, so findings may
already be partly addressed by the time this is read — re-grep before
acting.

## Headline

The dictionary is complete and clean; almost nothing consumes it. Switching
to Urdu today flips `dir` and mirrors the layout, but the words stay
English. That ordering — mirror first, translate later — is the single
biggest RTL risk, ahead of any CSS property.

## 1. Dictionary parity (`apps/web/lib/i18n.ts`)

| Check | Result |
| --- | --- |
| Keys EN / UR | **128 / 128** (shell 31, nav 32, onboarding 21, common 44) |
| Missing in UR / extra in UR | 0 / 0 |
| Identical EN=UR values (untranslated fallback smell) | 0 |
| UR values with no Arabic-script characters | 0 |
| UR values containing Latin letters (outside `{placeholders}`) | 0 |
| `{placeholder}` sets differing EN vs UR | 0 |

Parity is also type-enforced (`const ur: Messages`), so a future missing
key is a compile error, not a silent fallback. `t()` falls back
locale → English → key itself, which is the right failure mode (visible,
not blank). Transliterated business terms (ٹیکٹونک، ورک اسپیس، انوائسنگ)
are a deliberate, documented choice in the file header and read naturally
for Pakistani SME users.

### But consumption is near zero

- Only **2 files import i18n at all**: `LocaleToggle.tsx` (uses it) and
  `Shell.tsx` (renders the toggle, re-exports `applyLocale`).
- Keys actually reachable through `t()`: **3 of 128**
  (`shell.language`, `shell.english`, `shell.urdu`, all inside the toggle).
  The other 125 keys — all of nav, onboarding and common — are dead copy
  until wired.
- `apps/web/components/nav.ts` hardcodes every module label, blurb and
  sub-item in English, duplicating `nav.*` keys that already exist.
- Hardcoded copy heuristic across `apps/web` `.tsx`: **~1,073 JSX text
  nodes in 89 files** (top: inventory client 71, landing 64, purchasing
  client 56, onboarding client 44, sales client 40), plus **180**
  `aria-label="…"`, **65** `placeholder="…"` and **65** `title="…"` English
  literals. Screen-reader and placeholder copy will stay English in Urdu
  mode even after visible labels are wired, unless swept too.

## 2. `dir` / `lang` handling in the root layout

What exists, and works statically:

- Pre-paint inline script in `layout.tsx` reads `tectonic-locale` and sets
  `lang="ur" dir="rtl"` before first paint — no mirrored-flash for Urdu.
- `applyLocale()` persists and sets both attributes immediately;
  `LocaleToggle` then reloads so server-rendered copy re-renders. The
  toggle itself is well built: `paddingInline`, `lang` per option, Urdu
  option always labelled اردو, `aria-pressed`.
- Chat surfaces use `dir="auto"` correctly (10 sites: onboarding composer/
  messages/chips/facts, module-builder chat/diff) — user-typed Urdu renders
  RTL inside an English UI and vice versa. This is the best RTL pattern in
  the codebase; copy it.

Gaps:

1. **SSR always renders `<html lang="en">` with no `dir`.** Locale lives
   only in `localStorage`: no cookie, so the server cannot render Urdu
   copy, set `dir` in markup, or localise metadata (`<title>`/description
   stay English). First paint for a new device / cleared storage is
   English LTR; `suppressHydrationWarning` papers over the attribute swap.
2. **`user.locale` is ignored.** The user record carries a locale field
   (CONTRACTS.md entity conventions) but nothing reads it — a user who set
   Urdu on one device gets English on another, and sign-in cannot restore
   their language.
3. **English never sets `dir="ltr"` explicitly** (script only acts for
   `ur`). Implicit LTR is correct for `<html>`, but any future nested
   `dir` inheritance or embedded-widget case will want the explicit value.
4. Reload-on-switch is acceptable but means locale is effectively a
   full-page setting; there is no per-component locale context, so wiring
   the 125 dead keys into server components needs the cookie from (1)
   first, or every consumer becomes a client component reading storage
   after mount (flash of English).

## 3. Physical vs logical CSS

Counts of physical-direction declarations (regex, CSS + inline styles):

| Property group | apps/web | packages/ui | packages/renderer |
| --- | ---: | ---: | ---: |
| `margin-left/right` | 9 | 7 | 0 |
| `padding-left/right` | 2 | 8 | 0 |
| `border-left/right` | 6 | 0 | 0 |
| `left:` / `right:` positioning | 5 | 6 | 0 |
| `text-align: left/right` | 34 | 4 | 0 |
| **Physical total** | **56** | **25** | **0** |
| Logical `*-inline*` (margin/padding/inset) | 41 | 8 | 5 |
| `text-align: start/end` | 14 | 1 | 7 |
| `[dir="rtl"]` override rules | 8 | 2 | 0 |
| `float/clear: left/right` | 0 | 0 | 0 |

Reading of the table:

- **`packages/renderer` is exemplary: 0 physical, 12 logical.** Rendered
  module screens will mirror correctly as-is.
- **`packages/ui` is split**: `primitives.css` is mostly logical (8) and
  even handles the switch knob (`translateX(-16px)` under RTL) and
  RTL arrow-key direction in `primitives.tsx`; **`data.css` holds all 25
  physical declarations** — table header `text-align: left`, task/product
  `padding-right: 32–76px` reserving space for absolutely-positioned
  `right:` buttons, timeline rail `left: 13.5px`, stage connector
  `left: 28px; right: 4px`, `margin-left: auto` spacers. In RTL these keep
  reserving space on the wrong side: text will run under badges/buttons,
  and the timeline rail stays on the left while its content flips.
- **`apps/web` hotspots**: `shell.module.css` (7× `text-align: left` on
  full-width nav/menu/palette buttons — labels will hug the left edge in
  RTL instead of the start edge; sidebar border and mobile
  `translateX(±105%)` are already RTL-corrected, good), `finance.css`
  (6 text-align + border/padding/positioning), `inventory.css` (4),
  `purchasing/ui.tsx` (3 inline), `sales.css` (2). The finance accounts
  client has 5 inline physical margins/paddings (tree indentation — in RTL
  the account tree will indent from the wrong side).
- ~12 asymmetric 4-value `margin/padding` shorthands across the three
  areas (8 web, 1 ui, 3 renderer) also encode a physical side and need
  `padding-inline` splits; the regex cannot tell symmetric from
  asymmetric reliably, so verify each.
- Only **10 `[dir="rtl"]` rules exist in total** (landing 4, shell 3,
  onboarding switch 1, ui switch 1, +1). Everything else relies on logical
  properties or auto-flipping flex/grid — which is the right strategy,
  provided the 81 physical declarations above are converted rather than
  overridden one by one.
- Numeric-column `text-align: right` (9 in web, 1 in ui) should become
  `text-align: end`: in RTL the inline-end is the left edge, keeping
  figures aligned to the column edge nearest the next column, consistent
  with how the mirrored table reads. Decide once, apply everywhere.

## 4. Numbers, dates, currency in RTL

- **`<bdi>` usage: 0 in markup** (1 mention, in the i18n header comment).
  Spec §7 requires numbers/document IDs to stay LTR via `<bdi>`; today an
  invoice number, NTN, phone or SKU embedded in an Urdu sentence is at the
  mercy of the bidi algorithm (trailing punctuation and `-` segments in
  `INV-2026-0001` can reorder visually). Same for `unicode-bidi`: 0 uses.
- **Currency**: `fmtMoney` (`packages/core/src/money.ts`) hardcodes
  `toLocaleString('en-PK')` and a `PKR ` prefix; **123 call sites** in
  apps/web + 4 in renderer, plus local re-implementations
  (`PKR ${…toLocaleString('en-PK')}` in tenant home, inventory, reports).
  In Urdu mode amounts still read `PKR 12,400` in Latin digits. That may
  be the right product choice — Pakistani business documents overwhelmingly
  use Western digits — but it is currently an accident, not a decision,
  and the un-isolated `PKR` prefix can jump sides of the number inside
  Urdu text. Negative amounts (`-PKR …`) and parenthesised negatives in
  tables need the same isolation.
- **Dates**: hardcoded `en-GB`/`en-PK` everywhere — 39 `toLocale*` calls
  in apps/web, 2 in renderer helpers (`en-US` there, inconsistent),
  exactly 1 `Intl.DateTimeFormat`, 0 `Intl.NumberFormat`. Month names stay
  English (`02 Nov 2026`) in Urdu mode. AGENTS.md mandates that format on
  records; whether Urdu mode shows نومبر or keeps Nov is a product
  decision to record, not leave to whichever helper a page imported.
- **Inputs**: 52 `type="tel|email|number|date"` inputs, none with
  `dir="ltr"`/`dir="auto"` found in the sweep. Phone/email/NTN/SKU fields
  inside an RTL form should be explicitly LTR (or `dir="auto"` for
  free-text names/addresses) so caret movement and placeholder alignment
  behave.

## 5. Font and typography (spec gap)

- §7 requires **Noto Nastaliq Urdu** for body text in `ur` only. It appears
  **nowhere**: `--font-sans` is `"Instrument Sans", "Helvetica Neue",
  Arial, system-ui` with no Urdu fallback, and there are **0
  `:lang(ur)` / `[lang="ur"]` rules** in apps/web, packages or tokens.
  Urdu will render in whatever the OS substitutes (often a Naskh font on
  Windows/Android, Nastaliq-ish on some systems) — inconsistent, and not
  the designed look.
- Current type scale is tight for Nastaliq: body 14px/20px line-height
  will clip Nastaliq ascenders/descenders, which need roughly 1.9–2.2×
  line-height. A `ur` override (font-family + line-height bump, maybe
  +1px size) is required before Urdu screens can be judged visually.
- **12 `letter-spacing` declarations** (tokens type classes, ui
  primitives, shell). Letter-spacing disconnects Arabic-script letter
  joins; any tracked micro/label style applied to Urdu text will render
  broken, separated letters. Needs a `:lang(ur) { letter-spacing: 0 }`
  reset at minimum. (Uppercase transforms, if any are added later, are
  harmless to Urdu but should be checked in the same sweep.)

## 6. Icon mirroring

- **46 directional-icon references** (30 apps/web, 16 packages/ui):
  `ChevronLeft/Right`, `ArrowLeft/Right`, `ArrowUpRight`, `PanelLeft`,
  etc. Mirroring in place today: landing page flips CTA/back arrows via
  `[dir="rtl"] … svg { transform: scaleX(-1) }` (the only `scaleX(-1)` in
  the codebase, 3 selectors). Shell, onboarding, builder, waitlist and ui
  pagination/stepper chevrons do **not** mirror — "next" will point left
  in English and still left in Urdu, i.e. backwards for RTL readers.
- Already correct and worth keeping: switch knobs (ui + onboarding),
  mobile sidebar slide direction, RTL arrow-key handling in ui primitives,
  sidebar border side, nav sub-item indent (`padding` flipped in shell).
- Do **not** mirror: charts (axes/time direction — decide explicitly and
  document; most RTL products keep time left→right in charts), play/media,
  checkmarks, search, clock/history, quantity `+`/`−` steppers, POS cart.
  A single `.rtl-flip` utility class (or `data-flip` on the icon
  component) applied to the directional set beats per-screen `[dir]`
  selectors.

## Ranked fixes

**P0 — without these, Urdu mode is a mirrored English UI**

1. Wire the dictionary: shell nav (`nav.ts` labels/blurbs → `nav.*` keys),
   shell chrome (`shell.*`), onboarding (`onboarding.*`), common actions
   (`common.*`) — 125 dead keys. Then sweep the ~1,073 hardcoded JSX
   strings module by module, including `aria-label`/`placeholder`/`title`
   (310 literals), or Urdu mode remains mixed-language.
2. Server-visible locale: set a `tectonic-locale` cookie in
   `applyLocale`, read it in `layout.tsx` to render `<html lang dir>`
   correctly on the server, seed it from `user.locale` at sign-in. This
   unblocks server-component translation without client flash.
3. Urdu typography: add Noto Nastaliq Urdu (self-hosted, no build-time
   Google fetch per CONTRACTS), `:lang(ur)` font + line-height overrides,
   `letter-spacing: 0` reset. Verify no clipping at 14px body.

**P1 — layout correctness under `dir="rtl"`**

4. Convert the 81 physical declarations to logical properties, in hotspot
   order: `packages/ui/src/data.css` (25), `shell.module.css` text-align
   (7), `finance.css`, `inventory.css`, purchasing/sales CSS, finance
   accounts tree indent. Add a lint/grep gate banning
   `margin-left|padding-right|text-align: left` etc. in ui/renderer/web
   CSS so it stays converted (renderer already proves 0 is achievable).
5. Bidi isolation: wrap document numbers, amounts, phone/NTN/SKU in
   `<bdi>` (a small `Num`/`Id` component in ui, used by renderer cells
   and money formatting) — spec §7, currently 0 uses.
6. Icon mirroring: one flip utility for chevrons/arrows/panel icons
   (46 references), explicit no-flip list for charts/media/steppers.

**P2 — polish and decisions to record**

7. Decide and document: Western vs Urdu digits, `PKR` prefix vs روپے,
   English vs Urdu month names; then parameterise `fmtMoney`/date helpers
   by locale (one helper, delete local re-implementations; fix renderer
   `en-US` inconsistency) instead of hardcoding `en-PK`/`en-GB`.
8. `dir="ltr"` on tel/email/number/NTN/SKU inputs, `dir="auto"` on
   free-text name/address/search inputs (extend the onboarding/builder
   chat pattern).
9. Explicit `dir="ltr"` for English in layout script; localised metadata
   once cookie locale exists.
10. Tests: dictionary parity test (belt-and-braces over the type check),
    physical-CSS grep gate, and — the missing piece from this audit — a
    real Urdu browser pass (Playwright screenshots at 1440/1024/mobile
    for shell, one table-heavy module, POS, onboarding) before Urdu is
    claimed as supported.

## What is already good (keep)

128/128 key parity with type enforcement and zero untranslated strings;
pre-paint `dir` (no mirror flash); toggle UX (اردو always findable,
logical padding); `dir="auto"` chat pattern; renderer at 0 physical
declarations; switch/sidebar/keyboard RTL details handled; no floats
anywhere. The foundation is sound — it is consumption, typography and the
`data.css`/module-CSS physical residue that stand between this and a real
Urdu UI.
