Tectonic is a modular, AI-built ERP for every kind of business — from sales and point of sale to purchasing, inventory, manufacturing, finance, people and operations. A customer describes how their business works — "we rent out 40 forklifts and service them every 90 days" — and Tectonic assembles the modules, tables and screens for it in seconds. An agent lives inside every system it builds: it answers questions about the data and can do anything a user can do. Every screen this system produces must feel like one product, whether a designer drew it or the agent generated it.

## Principles

- **Black canvas, one lime.** The UI is near-black and greyscale; `lime` is the only brand colour and it marks the single most important thing on screen — the action, the live item, the agent.
- **Pills you tap, cards you read.** Anything in a row that you press is a pill (`radius-full`). Anything you read is a soft card (`radius-lg`) or container (`radius-xl`).
- **The notch.** Cards that open into a record carry a circular bite out of their top-right corner, with the open arrow sitting in it. It is the system's signature; don't use it decoratively.
- **Flat, layered by tone.** Depth comes from stepping through `canvas` → `surface` → `surface-raised` → `surface-strong`, not from shadows. Only floating sheets cast `shadow-float`.
- **One kit for every module.** Sales, inventory, production, payroll — every module is built from the same parts. The agent generates screens from this kit too, so a module it builds looks like one a designer drew.

## Modules

Tectonic covers the whole business, organised into six suites. Each module has a fixed name and icon (see `ModuleGrid`); modules are never colour-coded.

| Suite | Modules |
| --- | --- |
| Sales & customers | CRM, Sales, Point of sale, Subscriptions |
| Supply chain | Purchasing, Inventory, Logistics, Supplier portal |
| Manufacturing | Production, Bill of materials, Quality, Maintenance |
| Finance | Accounting, Invoicing, Expenses, Budgets |
| People | Employees, Payroll, Attendance, Recruiting |
| Operations | Projects, Helpdesk, Assets, Documents |

Anything else is an **agent-built module**: the customer describes it, the agent builds it, and it joins the suite it belongs to.

**Every module is assembled from the same five screen patterns:**

1. **Workspace** — `PageHeader` with `Stat`s, then `SectionHeader` + card rows (`LeadCard`, `TaskCard`, `ModuleCard`). *See the Work Space screen.*
2. **List** — `SectionHeader` + `DataTable` with `StatusPill`s. Customers, items, invoices, employees, assets.
3. **Board** — `Tabs` + `BoardColumn`s of `WorkItemCard`s. Sales pipeline, production schedule, recruiting, helpdesk. *See the Production screen.*
4. **Record** — `RecordHeader` + `StageTracker` + `Tabs` + forms (`TextField`, `Select`, `Switch`) + `ActivityFeed`. One invoice, one work order, one employee.
5. **Dashboard** — `KpiCard`s, then `LineChart` / `BarChart` / `BreakdownBar`, then a `DataTable`. *See the Finance screen.*

Transactional screens (POS, receiving, time clock) add a cart or form panel on the right and an `ActionBar` at the bottom. *See the POS screen.*

**Document IDs** follow `PREFIX-YEAR-NUMBER` in `mono`: `SO-` sales order, `INV-` invoice, `PO-` purchase order, `GRN-` goods received, `WO-` work order, `BOM-` bill of materials, `EMP-` employee, `TK-` ticket, `AST-` asset.

**Lifecycles** shown in `StageTracker`: Sales — Quotation → Sales order → Delivery → Invoice → Paid. Purchasing — Request → PO → Received → Billed → Paid. Production — Planned → Materials → Production → Quality check → Done. Hiring — Applied → Screen → Interview → Offer → Hired.

## Content fundamentals

**Voice.** Plain, quick and concrete — a capable operations colleague, not a chatbot. Short sentences. No exclamation marks, no hype ("supercharge", "magic"), no emoji in the product UI.

**Casing.**
- Module titles in caps, set in `display`: WORK SPACE, POS, PRODUCTION, FINANCE. One or two words.
- Section titles and headings in Title Case: "New Leads", "Current Cart". Module names exactly as the catalogue writes them: "Bill of materials", "Point of sale".
- Everything else — buttons, pills, labels, helper text, agent replies — sentence case: "Print receipt", "Hot prospect", "Unit price".
- Chips are labels and may be Title Case: "Hot Clients", "Due Today".

**Buttons** are verb-first and name the outcome: "Charge $7.02", "New work order", "Record output", "Draft PO". Never "Submit", "OK" or "Click here".

**Numbers.** Tabular figures everywhere (`tt-num`). Prices with symbol and two decimals ("$1.50"); deal and invoice totals in whole units ("$30,000"); compact on charts and KPIs ("$301K", "1.2M"). Quantities carry their unit ("1,200 pcs", "1.8 t"). Dates "28 Mar · 10:30" in cards, "02 Nov 2026" on records, ISO `2026-08-27` in tables. Deltas are signed: "+6.0%", "-2 pts".

**Forms.** Labels are nouns without colons ("Unit price"). Hints say what the value is for. Errors say what's wrong and how to fix it: "Quantity must be at least 1."

**The agent** speaks in first person, past tense for what it did and present for what it sees, with real names and counts:
- "I set up a Fleet module with 40 forklifts."
- "Steel coil runs out Thursday. WO-0147 needs 1.8 t; 0.9 t is in stock."
- Not: "Sure! I'd be happy to help you with that 😊"

It always shows its work as steps ("Created table Forklifts · 8 fields"), never changes data without saying so (`ActivityFeed`), proposes rather than acts when money, stock or people are involved (an `Alert` with tone `agent` and one action), and ends with one clear next action. It is named "Tectonic Agent" and marked with the lime `spark`.

**People** are "you" in the UI ("Your Schedule", "Your Day Tasks"); the product never says "we".

## Visual foundations

### Colour

Two complete themes. **Dark** is primary — the product's identity. **Light** is the same system for bright rooms, shop floors, front desks and print: every token has a light value, so set `data-theme="light"` on any ancestor and nothing else changes. The *Light & dark swatches* card shows both side by side with their values; the *Light* screens show the product in it. Never hard-code a hex.

- **Grounds:** `canvas` (page, outlined cards) → `surface` (tables, panels, charts) → `surface-raised` (tiles, inputs, bottom bar, board cards) → `surface-strong` (table header, hover) → `surface-muted` (inactive task cards).
- **Text:** `ink` for primary, `ink-muted` for secondary, `ink-subtle` for tertiary metadata — each token's note lists the grounds it passes 4.5:1 on, in both themes. Never put `ink-subtle` on `surface-strong` or `surface-muted`.
- **Lines:** `line` for hairlines and card outlines; `line-strong` for any border that defines a control (chips, inputs, outline buttons, the icon-button ring).
- **Inverse:** `inverse` is the contrast pill — the top bar, the selected chip or tab, the "+ New task" button, the active rail item. It is light in Dark and near-black in Light. `paper` is the floating contrast sheet (Summary, agent results) with `paper-sunken` boxes inside. Text on any of these is `on-inverse` / `on-inverse-muted`.
- **Lime:** `lime` as a fill with `on-lime` text — identical in both themes; `lime-soft` for the pale live-meeting pill; `lime-text` when lime has to be text or an icon (it darkens to `#3a7008` in Light so it stays readable); `lime-tint` behind lime text.
- **Status:** four tones, each a `-fill` with its `-text`: `positive` (good, done), `caution` (in progress), `warning` (needs attention), `danger` (blocked, lost, destructive). The word always carries the meaning; colour only reinforces it.
- **Heat:** `heat-1`…`heat-5` only inside `HeatMeter`.

Lime budget: one primary button, one active card per row, the agent mark. If three lime things compete on a screen, two of them are wrong.

### Charts

Charts are quiet: the data is the only loud thing.

- **Series colours** are `chart-1`…`chart-6`, always assigned in that order and never re-ranked: lime, blue, magenta, amber, violet, orange. The order is validated as a set for colour-blind separation and contrast on `surface` in both themes — don't reorder or add hues. A 7th series folds into "Other". Scatter-type charts (every pair compared) use at most the first three.
- In Light, `chart-3` and `chart-4` sit under 3:1 on white, so every chart keeps its legend and labels — identity is never colour alone.
- **Marks:** lines 2px with round joins; end dots 4px radius with a 2px surface ring; columns at most 24px wide, 4px rounded at the data end and square at the baseline; 2px gaps between stacked segments and grouped bars; area fills as a 12% wash, single series only.
- **Chrome:** `chart-grid` hairlines (solid, never dashed), `chart-axis` baseline and crosshair, ticks in `ink-subtle` 11px, compact numbers (0 / 500 / 1K). A dashed `ink-muted` line is reserved for targets.
- **Labels:** a legend for two or more series, and the series name at each line's end (≤4 series). Single-series bars show their value on the cap; label selectively — never a number on every point. Text uses text tokens, never the series colour.
- **Story:** to make one bar the point, pass `highlight` — the rest go `chart-muted`.
- **One y-axis.** Never a dual axis; two units means two charts.
- **Interaction:** every chart has a hover tooltip (crosshair for lines, band for bars) and renders a hidden data table for screen readers.
- **Forms:** trend → `LineChart`; compare → `BarChart`; part of a whole → `BreakdownBar` (never a pie); against a goal → `ProgressBar`; headline → `KpiCard` with `Sparkline`. Status colours (`positive`, `warning`, `danger`) appear in charts only as deltas and progress tones, with a word or sign beside them.

### Type

Instrument Sans for everything, Geist Mono for codes. Both are hosted on Google Fonts and `components/bundle.css` loads them; there are no self-hosted font files yet.

| Style | Size / line | Use |
| --- | --- | --- |
| `display` | 48/52 · 500 | Module title, once per screen |
| `metric` | 44/44 · 500 | KPI numbers in page headers, big totals |
| `title` | 28/34 · 500 | Section titles, record titles |
| `heading` | 20/26 · 500 | Panel headings, module card names |
| `body` / `body-strong` | 14/20 · 400 / 600 | Working text; names, prices |
| `label` | 13/16 · 500 | Buttons, chips, tabs, field labels, column headers |
| `caption` | 12/16 · 400 | Roles, units, timestamps, hints |
| `micro` | 10/12 · 600 | Counters and delta badges only |
| `mono` | 13/20 · 400 | Document IDs, SKUs, schema fields |

Large sizes are tight (negative tracking on `display`, `metric`, `title`). Never set body copy below 12px.

### Space and layout

4px base: `space-1` … `space-12`. Every screen is the same shell:

1. `TopBar` full width, `space-4` from the edges.
2. Below it, a grid with `space-4` gutters: `SideRail` (`rail-width`, 72px) · main column · an optional 340px side column for the paper panel, the cart, a chart or the agent.
3. The main column stacks `PageHeader`, then blocks of `SectionHeader` + content, `space-6` apart.
4. Card rows and boards scroll sideways; product grids are 4–5 columns and KPI rows 4 columns, with `space-3` gaps.
5. Forms are two columns with `space-4` rows and `space-6` columns.
6. A bottom `ActionBar` only on transactional screens.

Control heights: `control-sm` 32 (card arrows, chips, tabs), `control-md` 40 (buttons, fields, rail items), `control-lg` 48 (search, Charge, composer).

### Shape

`radius-xs` 4 (checkboxes, delta badges) · `radius-sm` 8 (thumbnails, icon tiles) · `radius-md` 12 (fields, rectangular buttons, module icons) · `radius-lg` 16 (cards, tiles, alerts) · `radius-xl` 24 (tables, panels, board columns, chart cards) · `radius-full` (pills, discs, avatars, the top bar, tabs).

**The notch** (`tt-notch`) cuts a circle of radius `notch` (22px) centred 16px in from the top-right corner, leaving a 6px clear ring around a 32px `IconButton`. Two buttons (remind + open on a task card) use the double notch (`tt-notch--2`). The notch is for cards that open a record — leads, tasks, modules. Never on containers, tiles, board cards or panels.

### Elevation, borders, states

- Flat by default. `shadow-float` only for floating sheets (the call + Summary panel, the agent sheet, menus, chart tooltips).
- Outlined cards are `line` on `canvas`; filled cards (tasks, tiles) have no border.
- Hover: outline and ghost controls fill with `surface-strong`; lime fills lighten to `lime-soft`; inverse fills dim slightly; cards and fields strengthen their border.
- Selected: chips, tabs and rail items take `inverse` (or `lime` in task-focused modules); table rows take `lime-tint`.
- Error: field border and message in `danger-text`, with the alert icon.
- Disabled: 40% opacity, no hover.
- **Focus:** every interactive element shows `focus-ring` on keyboard focus — a 2px `canvas` gap, then 2px solid lime (Dark) or near-black (Light), following the element's radius. Never remove it.

### Motion

Quick and quiet: 150ms colour and background transitions; a 1px press on buttons; progress fills ease over 300ms. The only looping motion is the agent working — the `spark` disc pulses and the `loader` spins — and both stop under `prefers-reduced-motion`.

### Imagery

People are photos in circles (`Avatar`); initials are the fallback. Products are cut-outs on transparent backgrounds, shown `contain` on `surface-raised`. No stock illustrations, no 3D blobs, no gradients.

## Iconography

Thin line icons on a 24px grid at 1.5px stroke with round caps — the outline style of the screens — via `Icon` (`Icon.names` lists the set, including one icon per module). Icons sit inside circular buttons more often than alone. `arrow-up-right` always means "open the record"; `arrow-left` always means "back"; `spark` (filled) is reserved for the agent. The set is drawn for this system in a Lucide-compatible style; if you need an icon it doesn't have, take it from Lucide at stroke 1.5 rather than mixing in another family. No emoji as icons.

## Logo

There is no logo file yet. Until one exists, set the name "Tectonic" in Instrument Sans 500 with tight tracking (as on the cover) and don't draw a mark.

## Components

All components are React (18) and live on `window.Tectonic`. They read every colour, size and radius from the tokens, so a theme switch (`data-theme="dark" | "light"` on any ancestor) restyles them.

- **Shell:** `TopBar`, `SideRail`, `PageHeader`, `SectionHeader`, `Tabs`, `Panel`, `ActionBar`, `RecordHeader`.
- **Actions and inputs:** `Button`, `IconButton`, `Chip`, `SearchField`, `TextField`, `Select`, `Checkbox`, `Switch`, `QuantityStepper`.
- **Records:** `DataTable`, `StageTracker`, `ActivityFeed`, `Alert`, `StatusPill`, `HeatMeter`, `Stat`, `Totals`, `Avatar`, `AvatarStack`, `Icon`.
- **Cards and boards:** `LeadCard`, `TaskCard`, `WorkItemCard`, `BoardColumn`, `ProductTile`, `CartLine`.
- **Charts:** `KpiCard`, `LineChart`, `BarChart`, `BreakdownBar`, `ProgressBar`, `Sparkline` (and the `compact(n)` number formatter).
- **Agent and modules:** `AgentComposer`, `AgentMessage`, `ModuleCard`, `ModuleGrid` (and the `AgentMark` disc they share).

The **Screens** cards show the shell assembled — Work Space, POS, Production (board), Finance (dashboard, in Light), Work Space and POS again in Light, and the light & dark swatches. Start any new module from the screen pattern it matches.

### Intentional additions

Beyond what the three sample screens draw:

- The agent and module pieces (`AgentComposer`, `AgentMessage`, `ModuleCard`, `ModuleGrid`) — the core of the product.
- Forms, records, boards and charts — needed for the full module range (manufacturing, finance, people) the samples didn't cover. They use only the existing palette, pills, cards and radii.
- The Light theme, the `warning` tone, the chart palette and `focus-ring` — needed for a complete, accessible system.
