# Accessibility and localisation

Target: **WCAG 2.2 AA** (PRD NFR6: keyboard navigation, visible focus ring,
screen-reader labels, charts with hidden data tables). This file is the
working checklist and the honest status. It is owned by stream 24
(Urdu RTL + a11y); update the status column as streams land fixes, do not
mark anything done without the check named beside it.

## Tooling

- `node scripts/a11y-check.mjs` — static heuristics over `apps/web`,
  `packages/ui`, `packages/renderer`: `img` without `alt`, `button` /
  `IconButton` without an accessible name, `input` / `select` / `textarea`
  without a label, hex colour literals in ui/renderer (errors, exit 1);
  positive `tabIndex`, clickable `div`/`span` and `aria-label` on a
  role-less `div`/`span` (warnings; `--strict`
  fails on them, `--json` for CI). Spread props are trusted (a primitive's
  `alt`/`aria-label`/`id` may arrive from its caller), so this catches
  authoring misses, not runtime DOM. It does not replace a keyboard pass
  or a screen-reader pass.
- Snapshot run (2026-12-25, Wave B docs recheck; supersedes the Phase B
  QA A11 snapshot of 201 files / 85 errors / 15 warnings): 202 files,
  45 errors (43 unlabelled inputs/selects/textareas, 2 unnamed buttons)
  and 13 warnings (8 clickable-div, 5 aria-label-no-role).
  Breakdown by area (errors + warnings): `apps/web/app/[tenant]` 49,
  renderer 3, ui 3, Shell 2, onboarding 1. These belong to their owning
  streams; re-run the script rather than trusting this snapshot.
- Landing/waitlist (QA A11): skip link to `#main`, visually-hidden (not
  `hidden`) email/referral labels, waitlist errors wired with
  `aria-describedby` + focus to first invalid field, copy-link result in
  a `role="status"` region, decorative icons `aria-hidden`, RTL arrow
  mirroring, `scroll-margin-top` under the sticky nav.

## WCAG 2.2 AA checklist status

Status key: Done = verified in code · Partial = mechanism exists, coverage
unproven · Gap = known missing · Check = needs the named manual pass.

| Criterion | Status | Notes / how to verify |
| --- | --- | --- |
| 1.1.1 Non-text content | Partial | `a11y-check` img-alt rule; decorative images need `alt=""`, product photos a real description. Icons are decorative beside text or named via `IconButton` aria-label. |
| 1.3.1 Info and relationships | Partial | Shell now renders `nav aria-label="Main navigation"` and `main` (hardcoded English label, not the `shell.mainNavigation` key); the shell skip link is still missing (2.4.1). Labels are per-screen work. Form labels via ui `TextField`/`Select` (`label` prop renders `label htmlFor`). |
| 1.3.2 Meaningful sequence | Check | DOM order must match visual order, including RTL. Verify per screen with CSS off / tab order. |
| 1.3.3 Sensory characteristics | Partial | Status is never colour alone: `StatusPill` carries the word, deltas carry sign + word (design README). Keep it that way in new blocks. |
| 1.4.1 Use of colour | Partial | As above; chart series keep legend + end labels, identity never colour alone. |
| 1.4.3 Contrast (minimum) 4.5:1 | Partial | Token pairs are documented to pass on their named grounds in both themes (design README). Rule: never `ink-subtle` on `surface-strong`/`surface-muted`. Needs a measured pass over rendered screens, both themes. |
| 1.4.4 Resize text 200% | Check | Type scale is px-based tokens; verify no clipping at 200% zoom on shell, POS, onboarding. |
| 1.4.10 Reflow (320px) | Check | Tables/boards scroll sideways by design; page itself must not. Verify at 320px and 1024px. |
| 1.4.11 Non-text contrast 3:1 | Partial | Control borders use `line-strong`; focus ring is 2px lime (dark) / near-black (light) on a 2px canvas gap (`--focus-ring`). |
| 1.4.12 Text spacing | Check | Urdu Nastaliq needs taller line-height (see RTL notes); verify no clipped descenders when the font lands. |
| 2.1.1 Keyboard | Partial | Everything interactive must be a real `button`/`a`/input. Clickable-div warnings open (above). POS keyboard map below is implemented in `RegisterClient.tsx`. |
| 2.1.2 No keyboard trap | Check | Palette, agent dock, drawers and modals must release focus on Esc and return it to the opener. Verify each overlay. |
| 2.4.1 Bypass blocks | Partial | Landing has a skip link to `#main`; the app shell does not — copy exists (`shell.skipToContent`), shell stream to render it as first focusable element targeting its `main` (which also needs an `id`). |
| 2.4.3 Focus order | Partial | Natural DOM order; `a11y-check` flags positive `tabIndex`. Drawer/modal focus management is per-component (2.1.2). |
| 2.4.6 Headings and labels | Partial | One `h1` per screen (module title), section titles as headings, verb-first button labels (design README). |
| 2.4.7 Focus visible | Done (mechanism) | Global `:focus-visible { box-shadow: var(--focus-ring) }` in `apps/web/app/globals.css`; ring follows element radius, never removed. Screens must not override it away. |
| 2.4.11 Focus not obscured (2.2) | Check | Sticky topbar / bottom `ActionBar` must not cover the focused element; needs `scroll-margin` on focusables if it does. |
| 2.5.3 Label in name | Partial | Accessible name must contain the visible label; watch icon buttons with visible text and the locale toggle (visible EN/اردو, names English/اردو). |
| 2.5.8 Target size minimum 24px (2.2) | Partial | Controls are 32/40/48px (`control-sm/md/lg`). Chips, table row actions and notch icon buttons (32px) meet 24px; verify dense table actions. |
| 3.1.1 Language of page | Done (mechanism) | `layout.tsx` pre-paint sets `<html lang/dir>` from `tectonic-locale`; `LocaleToggle` persists and reloads. Inline language switches carry `lang` (toggle buttons). |
| 3.1.2 Language of parts | Partial | Urdu strings inside English UI (and vice versa) need `lang="ur"`/`lang="en"` on the element. |
| 3.2.3 Consistent navigation | Partial | One shell, installed+permitted modules only; nav order stable per tenant. |
| 3.3.1 Error identification | Partial | Field errors: `danger-text` border + message + alert icon, message says what is wrong and how to fix it. Wire `aria-describedby` + `aria-invalid` in form screens. |
| 3.3.2 Labels or instructions | Partial | Labels are nouns without colons; hints say what the value is for. Placeholder is never the label (`a11y-check` enforces). |
| 4.1.2 Name, role, value | Partial | Native elements first. Custom toggles/choices/tabs need role + `aria-pressed`/`aria-selected`/`aria-checked` kept in sync (locale toggle uses `aria-pressed`). |
| 4.1.3 Status messages | Partial | Many module screens now use `role="status"`/`role="alert"`/`aria-live="polite"` (settings, reports, inventory, finance, builder); coverage is per-screen and the shell dock/toasts are not yet covered. |

Reduced motion: `prefers-reduced-motion` disables transitions/animations
globally (`globals.css`) and stops the agent spark/loader (ui CSS). Done.

Charts: ui `LineChart`/`BarChart` render a visually-hidden data table
(`HiddenDataTable`, `tt-sr`) and the renderer chart blocks use those
components, so line/bar charts are covered in code. `Sparkline` takes a
`label`; `BreakdownBar` has no hidden table yet — treat breakdown/sparkline
data access as Partial until checked with a screen reader.

## Keyboard map

Implemented in code (manual keyboard pass still owed, 2.1.2/2.4.3):
**Ctrl/⌘K** toggles the command palette and **Ctrl/⌘J** toggles the agent
dock (`apps/web/components/Shell.tsx`); palette **↑/↓** move, **Enter**
opens, **Esc** closes palette/dock/menus. POS register
(`RegisterClient.tsx`): `/` focuses product search, Enter in search adds
an exact barcode/SKU match (or the single remaining match), **F2** goes to
payment and again completes the sale from the payment step, **Esc** closes
the sheet / returns from payment to sale.

| Keys | Action | Source |
| --- | --- | --- |
| Ctrl/⌘K | Toggle command palette | implemented, Shell.tsx |
| Ctrl/⌘J | Toggle agent dock | docs/05 §5; implemented, Shell.tsx |
| `/` (POS register) | Focus product search | docs/08; implemented |
| Enter (POS search) | Add exact/single match to cart | docs/08; implemented |
| F2 (POS register) | Go to payment; again to complete sale | docs/08; implemented |
| Esc | Close palette / dock / drawer / modal, return focus | close implemented; focus return unverified |
| Tab / Shift+Tab | Move through controls in DOM order, ring always visible | WCAG 2.1.1/2.4.7 |

POS keys must not fire while typing in a field (except Esc/F2), and F2
needs `preventDefault` so it never renames anything in the browser chrome
context. Document any new shortcut here and in the palette footer.

## Focus ring

`--focus-ring` (tokens): 2px `canvas` gap, then 2px solid lime in dark,
near-black in light, following the element's radius. Applied globally on
`:focus-visible`. Never `outline: none` without the ring, never remove it
for mouse users either — `:focus-visible` already handles that split.

## Localisation and RTL

- Copy lives in `apps/web/lib/i18n.ts`: nested `en`/`ur` dictionaries
  (shell, nav, onboarding, common) with `t(locale, key, vars)`. docs/05 §7
  names next-intl `en.json`/`ur.json`; CONTRACTS.md forbids new
  dependencies, so the shape is kept identical and can be lifted into JSON
  unchanged if next-intl is adopted. The `ur: Messages` type makes a
  missing Urdu key a compile error.
- Locale persists in localStorage `tectonic-locale` (`en`|`ur`).
  `LocaleToggle` (topbar, shell stream integrates) sets it, applies
  `<html lang/dir>`, and reloads so server-rendered copy switches too.
  `layout.tsx` reads it pre-paint, so there is no LTR flash.
- Urdu sets `dir="rtl"`. Use logical CSS properties everywhere
  (`margin-inline-start`, `padding-inline`, `inset-inline-start`,
  `text-align: start`) — physical `left`/`right` breaks mirroring. The
  sidebar, notch and dock mirror with direction; directional icons
  (back/forward arrows) must flip, brand/logo and charts must not.
- Numbers, money, dates and document IDs (`INV-2026-0001`) stay LTR:
  wrap in `<bdi>` (or `dir="ltr"` spans) inside Urdu text so bidi
  reordering cannot scramble them. Quantities keep their unit.
- Font: docs/05 §7 wants Noto Nastaliq Urdu for body text in `ur` only.
  Not yet wired (no webfont fetch at build per CONTRACTS.md; system
  fallback stack today). When added: `html[lang="ur"]` font stack plus
  increased line-height — Nastaliq clips at the 14/20 body leading.
- Roman Urdu is an input language (onboarding/agent), not a UI locale.
  The agent answers in the language the user wrote in.
- New copy: add the key to both dictionaries in the same change. Urdu
  register matches English: plain, verb-first buttons, no exclamation
  marks, no emoji. Terms businesses already use in English (POS, CRM,
  invoice) stay transliterated.

## Known gaps (ranked)

1. Skip link in the app shell (landing has one) + shell live regions
   (2.4.1, 4.1.3); shell landmarks exist but the nav label is hardcoded
   English (1.3.1).
2. Keyboard map (⌘K/⌘J, POS `/`/Enter/F2) is implemented but has had no
   manual keyboard pass; overlay focus return unverified (gap 9).
3. Breakdown/sparkline chart data access (line/bar hidden tables done).
4. Noto Nastaliq Urdu font + Urdu line-height not wired (docs/05 §7).
5. Landing/waitlist copy is hardcoded English with no LocaleToggle, so a
   stored `ur` locale mirrors those pages RTL while the copy stays
   English (numbers/prices also lack `<bdi>`). Needs `landing.*` keys in
   both dictionaries plus the toggle in the marketing nav.
6. Module-screen copy is not yet in the dictionaries; only shell/nav/
   onboarding/common are translated, so Urdu mode will mix languages
   until screens migrate key by key.
7. No measured contrast pass, 200% zoom / 320px reflow pass, or
   screen-reader pass (NVDA/VoiceOver) has been run yet.
8. Open `a11y-check` findings in module screens (unlabelled inputs,
   unnamed buttons, clickable divs) — see snapshot above.
9. Overlay focus trap/return (palette, dock, drawers) unverified.
