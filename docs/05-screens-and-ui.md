# Screens and UI

Everything visual comes from `design/`. This doc tells you how to turn those files into React.

## 1. Sources of truth

| What | Where | Use it for |
| --- | --- | --- |
| Design rules, voice, patterns | `design/system/README.md` | Read fully before any UI work |
| Tokens | `design/system/tokens.css` (+ `tokens.json`) | Import once in `app/layout.tsx`; use `var(--…)` only |
| Components (reference implementation) | `design/system/components/bundle.js` + `bundle.css`, types in `index.d.ts`, one README per component | Port each to `packages/ui/src/<Name>.tsx` with the same props |
| Module screens (86) | `design/screens/*.dc.html` and the extracted configs in `design/screens.json` | Layout, copy and sample data of every page |
| Block renderer (reference) | `design/screens/P_Block.dc.html`, `P_Page.dc.html`, `App_Sidebar.dc.html`, `App_Topbar.dc.html` | Exactly how each block and cell format looks |
| Finance & GL | `design/screens-extra/finance/*` (+ `states/`) | Hand-built pages incl. empty, loading, error, drawer, combobox states |
| Landing + waitlist | `design/screens-extra/landing/*` | Marketing pages |
| Brand | `design/brand/` | Logo (dark/light SVG+PNG), app icon. The mascot is the `Blobby` component in `packages/ui` (agent card, agent dock, onboarding, empty states); see `/dev/blobby` |

`.dc.html` files are design-canvas files: the markup between `<template>` tags is the page; the `<script>` holds the screen's `cfg`. They need the canvas runtime to render, so **read them as source**, and use `screens.json` (already extracted) for data. To see them rendered, open the canvas links in `design/README.md`.

## 2. Build order for the UI

1. `tokens.css` + fonts (Instrument Sans, Geist Mono — via `next/font/google`). Theme switch = `data-theme="dark|light"` on `<html>`, stored per user.
2. Port the primitive components: Icon, Button, IconButton, Chip, StatusPill, Avatar, AvatarStack, TextField, Select, SearchField, Checkbox, Switch, Tabs, Panel, SectionHeader, PageHeader.
3. Data components: DataTable, KpiCard, Stat, LineChart, BarChart, BreakdownBar, Sparkline, HeatMeter, ProgressBar, StageTracker, ActivityFeed, Totals.
4. Workspace components: SideRail, TopBar, ModuleCard, ModuleGrid, BoardColumn, LeadCard, TaskCard, WorkItemCard, RecordHeader, ActionBar.
5. Agent components: AgentMessage, AgentComposer (+ the agent card with the mascot).
6. POS components: ProductTile, CartLine, QuantityStepper.
7. `packages/renderer`: `<Page cfg>` and `<Block b>` — a faithful port of `P_Page` / `P_Block`. Add a dev route `/dev/screens/[name]` that renders any entry of `screens.json` with its sample data. **This route is the visual test harness**: compare each to the canvas in both themes.
8. Then real pages per milestone, replacing sample data with service data but keeping the same blocks.

Charts: implement LineChart/BarChart as plain SVG components as in the bundle (no chart library needed). Tables: virtualise above 200 rows (TanStack Virtual).

## 3. Block catalogue (ScreenCfg → components)

| Block `type` | Renders with | Props used in the designs |
| --- | --- | --- |
| `kpis` | KpiCard ×n in a grid | `items` |
| `line` | Panel + LineChart | `chartSub`, `chartTitle`, `fmt`, `h`, `labels`, `series`, `sub`, `title` |
| `bar` | Panel + BarChart | `chartSub`, `chartTitle`, `fmt`, `h`, `highlight`, `labels`, `series`, `stacked`, `target`, `targetLabel` |
| `breakdown` | Panel + BreakdownBar | `chartTitle`, `fmt`, `items`, `total` |
| `table` | Panel + DataTable (chips → Chip row, tools → SearchField + filter Chips, bulk → ActionBar) | `bare`, `bulk`, `bulkActions`, `chips`, `cols`, `foot`, `link`, `rows`, `sub`, `title`, `tools` |
| `lines` | Editable line-items table + Totals (quotes, POs, transfers, receipts) | `bare`, `cols`, `link`, `minW`, `rows`, `sub`, `title`, `total`, `totals` |
| `board` | BoardColumn ×n with LeadCard / WorkItemCard | `bare`, `columns` |
| `record` | RecordHeader | `icon`, `id`, `meta`, `recTitle`, `status`, `tone` |
| `stages` | StageTracker | `steps` |
| `tabs` | Tabs | `items`, `value` |
| `feed` | Panel + ActivityFeed | `items`, `title` |
| `alert` | Alert (tone `agent` = lime agent card with mascot) | `alertTitle`, `text`, `tone` |
| `note` | Panel with muted text | `text`, `title` |
| `fields` | Form grid of TextField / Select / Switch (field kinds below) | `bare`, `colsN`, `items`, `title` |
| `list` | Panel + list rows (icon, title, sub, right value) | `bare`, `items`, `link`, `sub`, `title` |
| `cards` | Grid of ModuleCard-style cards | `bare`, `items`, `min`, `title` |
| `gantt` | Gantt (custom, SVG/CSS grid) | `cols`, `head`, `labelW`, `rows`, `sub`, `title`, `today` |
| `chat` | AgentMessage thread + AgentComposer (steps, cards inside messages) | `composer`, `msgs`, `title` |
| `products` | ProductTile grid | `bare`, `items` |
| `cart` | CartLine list + QuantityStepper + Totals | `items`, `link`, `sub`, `title`, `total`, `totals` |
| `stat` | Stat | `statLabel`, `statSub`, `title`, `tone`, `value` |
| `progress` | Panel + ProgressBar list | `items`, `sub`, `title` |
| `kv` | Panel + key/value rows | `bare`, `items`, `link`, `sub`, `title` |
| `nav` | Vertical nav list | `items`, `title` |
| `toggles` | List of Switch rows with icon + reason | `items`, `title` |
| `choices` | Selectable option cards (radio) | `items` |
| `palette` | Colour swatch picker (branding) | `sub`, `swatches`, `title` |
| `hero` | Big headline block (onboarding/landing) | `actions`, `big`, `eyebrow`, `heroTitle`, `input`, `left`, `mark`, `text` |
| `actions` | Button row | `items`, `justify` |
| `agent` | Agent card: AgentMessage with actions (Blobby) | `actions`, `agentTitle`, `mood`, `size`, `text`, `who` |
### Table cell formats (DataTable)

| Cell value | Meaning |
| --- | --- |
| `"text"` | Plain text. Numbers right-aligned when the column has `a: "right"`. Values in parentheses `(12,400)` are negative → `--danger-text` |
| `{ t, s, b, c, mono, muted }` | Title + subline; `b` bold, `mono` Geist Mono (document numbers) |
| `{ p, tone, i }` | StatusPill with tone and optional icon |
| `{ m, s }` | Mono value + subline (e.g. document IDs) |
| `{ who, s, agent }` | Avatar + name; `agent: true` = agent avatar (lime) |
| `{ pct, l, tone }` | Inline ProgressBar |
| `{ i, t, c }` | Icon + text |
| `{ chk }` / `{ sw }` | Checkbox / Switch |
| `{ heat, tone }` | HeatMeter (1–5) |
| row `{ c: [...], sel, hover, total, strong, tone }` | Row wrapper: selected, hover demo, totals row, strong, tinted |
| row `{ group, sub }` | Group header row |

Columns: `{ l: label, w: CSS grid width, a: 'right'|'center', sort: true }`.

### Field kinds (`fields` block items `{ l, v, k, e, h, pre, span, mono }`)

`k`: `text` (default), `combo` (searchable select), `date`, `search`, `locked` (read-only with lock icon), `money` (prefix `PKR`, right-aligned, mono digits), `file`, `area` (textarea), `switch`. `e` = error text (danger), `h` = hint, `pre` = prefix, `span` = grid columns to span, `mono` = mono value.

### Tones

`positive, caution, warning, danger, lime, tint, neutral, none, inverse` (+ `agent` for alerts). Map to the `--{tone}-fill` / `--{tone}-text` tokens; never hex.

## 4. Screen index (86 module screens)

Routes are App Router paths under `apps/web/app`. Blocks list what each page is made of; port in the milestone shown.

### Inventory — milestone M4

| Screen file | Title | Route | Shell | Blocks | Drawer |
| --- | --- | --- | --- | --- | --- |
| `Inventory_01_Dashboard` | Inventory dashboard | `/[tenant]/inventory` | app | agent, bar, breakdown, kpis, list, table |  |
| `Inventory_02_Products` | Products | `/[tenant]/inventory/products` | app | table |  |
| `Inventory_03_Product` | Product record | `/[tenant]/inventory/products/[id]` | app | alert, kpis, kv, line, progress, table |  |
| `Inventory_04_StockLevels` | Stock levels by location | `/[tenant]/inventory/stock` | app | alert, stat, table |  |
| `Inventory_05_Movements` | Stock movements | `/[tenant]/inventory/movements` | app | table |  |
| `Inventory_06_Transfer` | New stock transfer drawer | `/[tenant]/inventory/transfers/new` | app | alert, fields, kv, lines, table | yes |
| `Inventory_07_StockCount` | Stock count | `/[tenant]/inventory/counts/[id]` | app | progress, stat, table |  |
| `Inventory_08_Reorder` | Reorder suggestions | `/[tenant]/inventory/reorder` | app | alert, table |  |

### Manufacturing — milestone Later

| Screen file | Title | Route | Shell | Blocks | Drawer |
| --- | --- | --- | --- | --- | --- |
| `Manufacturing_01_Dashboard` | Production dashboard | `/[tenant]/manufacturing` | app | agent, bar, kpis, list, progress, table |  |
| `Manufacturing_02_WorkOrders` | Work orders board | `/[tenant]/manufacturing/work-orders` | app | board |  |
| `Manufacturing_03_WorkOrder` | Work order record | `/[tenant]/manufacturing/work-orders/[id]` | app | alert, feed, kv, lines, stages, stat, table |  |
| `Manufacturing_04_BOM` | Bill of materials | `/[tenant]/manufacturing/boms/[id]` | app | alert, breakdown, lines, stat |  |
| `Manufacturing_05_Planning` | Production planning | `/[tenant]/manufacturing/planning` | app | alert, gantt, kpis |  |
| `Manufacturing_06_Quality` | Quality inspections | `/[tenant]/manufacturing/quality` | app | kpis, table |  |
| `Manufacturing_07_Inspection` | Inspection drawer | `/[tenant]/manufacturing/quality/[id]` | app | alert, fields, lines, table | yes |
| `Manufacturing_08_Maintenance` | Maintenance | `/[tenant]/manufacturing/maintenance` | app | kpis, kv, list, table |  |

### Onboarding — milestone M3

| Screen file | Title | Route | Shell | Blocks | Drawer |
| --- | --- | --- | --- | --- | --- |
| `Onboarding_01_Welcome` | Welcome | `/onboarding/welcome` | bare | cards, hero |  |
| `Onboarding_02_BusinessType` | Business type | `/onboarding/business-type` | bare | actions, cards, hero |  |
| `Onboarding_03_Questions` | Quick questions | `/onboarding/questions` | bare | actions, choices, hero |  |
| `Onboarding_04_Modules` | Recommended modules | `/onboarding/modules` | bare | actions, alert, hero, toggles |  |
| `Onboarding_05_Describe` | Describe your business | `/onboarding/describe` | bare | actions, chat, hero |  |
| `Onboarding_06_FollowUp` | Follow-up questions | `/onboarding/follow-up` | bare | actions, alert, choices, hero |  |
| `Onboarding_07_Building` | Building your system | `/onboarding/building` | bare | alert, chat, hero, progress |  |
| `Onboarding_08_Branding` | Branding | `/onboarding/branding` | bare | actions, fields, hero, kv, palette |  |
| `Onboarding_09_Live` | Your system is live | `/[tenant]/onboarding/live` | app | agent, cards, list, progress |  |
| `Onboarding_10_ModuleBuilder` | AI module builder | `/[tenant]/settings/modules/[key]/builder` | app | bar, chat, table, tabs |  |

### POS — milestone M7

| Screen file | Title | Route | Shell | Blocks | Drawer |
| --- | --- | --- | --- | --- | --- |
| `POS_01_Register` | Register | `/[tenant]/pos/register` | pos | actions, cart, products, tabs |  |
| `POS_02_Payment` | Payment | `/[tenant]/pos/register (payment step)` | pos | cards, cart, fields, kv, products, stat, tabs | yes |
| `POS_03_Complete` | Sale complete | `/[tenant]/pos/register (complete step)` | pos | alert, hero, kv, lines |  |
| `POS_04_Customer` | Customer lookup | `/[tenant]/pos/register (customer sheet)` | pos | cart, fields, list, note, products, tabs | yes |
| `POS_05_Orders` | Orders history | `/[tenant]/pos/orders` | app | table |  |
| `POS_06_ShiftClose` | Close shift | `/[tenant]/pos/shifts/[id]/close` | app | alert, fields, kv, lines, table | yes |
| `POS_07_DayEnd` | Day-end report | `/[tenant]/pos/day-end` | app | agent, bar, breakdown, kpis, table |  |

### People — milestone Later

| Screen file | Title | Route | Shell | Blocks | Drawer |
| --- | --- | --- | --- | --- | --- |
| `People_01_Dashboard` | People dashboard | `/[tenant]/people` | app | agent, bar, breakdown, feed, kpis, list |  |
| `People_02_Directory` | Directory | `/[tenant]/people/directory` | app | table |  |
| `People_03_Employee` | Employee profile | `/[tenant]/people/[id]` | app | bar, kv, list, progress |  |
| `People_04_Attendance` | Attendance | `/[tenant]/people/attendance` | app | kpis, table |  |
| `People_05_Leave` | Leave approval | `/[tenant]/people/leave` | app | alert, fields, kv, table | yes |
| `People_06_Payroll` | Payroll run | `/[tenant]/people/payroll` | app | kpis, kv, list, stages, table |  |
| `People_07_Payslip` | Payslip | `/[tenant]/people/payroll/[run]/[emp]` | app | kv, lines, stat |  |
| `People_08_Recruiting` | Recruiting | `/[tenant]/people/recruiting` | app | alert, board |  |

### Projects — milestone Later

| Screen file | Title | Route | Shell | Blocks | Drawer |
| --- | --- | --- | --- | --- | --- |
| `Projects_01_Portfolio` | Project portfolio | `/[tenant]/projects` | app | agent, kpis, table |  |
| `Projects_02_Overview` | Project overview | `/[tenant]/projects/[id]` | app | bar, feed, kpis, list, stages |  |
| `Projects_03_Tasks` | Tasks board | `/[tenant]/projects/tasks` | app | board |  |
| `Projects_04_Timeline` | Project timeline | `/[tenant]/projects/timeline` | app | alert, gantt, list |  |
| `Projects_05_Timesheets` | Timesheets | `/[tenant]/projects/timesheets` | app | alert, progress, table |  |
| `Projects_06_Billing` | Project billing | `/[tenant]/projects/billing` | app | kpis, table |  |
| `Projects_07_Resources` | Resource planning | `/[tenant]/projects/resources` | app | alert, table |  |

### Purchasing — milestone M6

| Screen file | Title | Route | Shell | Blocks | Drawer |
| --- | --- | --- | --- | --- | --- |
| `Purchasing_01_Dashboard` | Purchasing dashboard | `/[tenant]/purchasing` | app | agent, bar, breakdown, kpis, list, table |  |
| `Purchasing_02_Requisitions` | Purchase requisitions | `/[tenant]/purchasing/requisitions` | app | table |  |
| `Purchasing_03_RFQ` | RFQ comparison | `/[tenant]/purchasing/rfqs/[id]/compare` | app | alert, feed, fields, kv, table |  |
| `Purchasing_04_Orders` | Purchase orders | `/[tenant]/purchasing/orders` | app | table |  |
| `Purchasing_05_PO` | Purchase order record | `/[tenant]/purchasing/orders/[id]` | app | alert, feed, kv, lines, stages, table |  |
| `Purchasing_06_Receive` | Receive goods | `/[tenant]/purchasing/receipts/[id]` | app | alert, fields, lines, table | yes |
| `Purchasing_07_Bills` | Supplier bills | `/[tenant]/purchasing/bills` | app | alert, table |  |
| `Purchasing_08_Suppliers` | Suppliers | `/[tenant]/purchasing/suppliers` | app | table |  |

### Reports — milestone M8

| Screen file | Title | Route | Shell | Blocks | Drawer |
| --- | --- | --- | --- | --- | --- |
| `Reports_01_Catalogue` | Report catalogue | `/[tenant]/reports` | app | actions, cards, list |  |
| `Reports_02_PnL` | Profit and loss report | `/[tenant]/reports/pnl` | app | alert, kv, lines |  |
| `Reports_03_Ask` | Ask a question | `/[tenant]/reports/ask` | app | bar, chat, table |  |
| `Reports_04_Builder` | Report builder | `/[tenant]/reports/builder` | app | bar, fields, list, nav, table |  |
| `Reports_05_Scheduled` | Scheduled reports | `/[tenant]/reports/scheduled` | app | alert, table |  |
| `Reports_06_Dashboard` | Dashboard builder | `/[tenant]/reports/dashboards/[id]` | app | agent, cards, kpis, line, note |  |

### Sales — milestone M5

| Screen file | Title | Route | Shell | Blocks | Drawer |
| --- | --- | --- | --- | --- | --- |
| `Sales_01_Dashboard` | Sales dashboard | `/[tenant]/sales` | app | agent, bar, breakdown, kpis, list, table |  |
| `Sales_02_Pipeline` | Sales pipeline | `/[tenant]/sales/pipeline` | app | board |  |
| `Sales_03_Deal` | Deal record | `/[tenant]/sales/deals/[id]` | app | alert, feed, kv, lines, list, progress, record, stages |  |
| `Sales_04_Customers` | Customers | `/[tenant]/sales/customers` | app | table |  |
| `Sales_05_Customer` | Customer record | `/[tenant]/sales/customers/[id]` | app | alert, bar, feed, kpis, kv, table |  |
| `Sales_06_Orders` | Quotes and orders | `/[tenant]/sales/orders` | app | table |  |
| `Sales_07_Quote` | Quote editor | `/[tenant]/sales/quotes/[id]` | app | alert, fields, kv, lines, stages |  |
| `Sales_08_Invoices` | Invoices | `/[tenant]/sales/invoices` | app | kpis, table |  |
| `Sales_09_NewInvoice` | New invoice drawer | `/[tenant]/sales/invoices/new` | app | alert, fields, lines, table | yes |

### Service — milestone Later

| Screen file | Title | Route | Shell | Blocks | Drawer |
| --- | --- | --- | --- | --- | --- |
| `Service_01_Dashboard` | Service desk dashboard | `/[tenant]/service` | app | agent, breakdown, kpis, line, list, table |  |
| `Service_02_Tickets` | Ticket inbox | `/[tenant]/service/tickets` | app | table |  |
| `Service_03_Ticket` | Ticket record | `/[tenant]/service/tickets/[id]` | app | chat, fields, kv |  |
| `Service_04_FieldVisits` | Field visits | `/[tenant]/service/visits` | app | gantt, table |  |
| `Service_05_Assets` | Assets and warranty | `/[tenant]/service/assets` | app | table |  |
| `Service_06_SLA` | SLA policies | `/[tenant]/service/sla` | app | note, table, toggles |  |
| `Service_07_Knowledge` | Knowledge base | `/[tenant]/service/kb` | app | cards, hero, list |  |

### Settings — milestone M2

| Screen file | Title | Route | Shell | Blocks | Drawer |
| --- | --- | --- | --- | --- | --- |
| `Settings_01_Company` | Company profile | `/[tenant]/settings/company` | app | fields, kv, list |  |
| `Settings_02_Users` | Users and roles | `/[tenant]/settings/users` | app | table |  |
| `Settings_03_Permissions` | Role permissions | `/[tenant]/settings/roles` | app | alert, table |  |
| `Settings_04_Branding` | Branding | `/[tenant]/settings/branding` | app | fields, kv, note, palette |  |
| `Settings_05_Modules` | Modules | `/[tenant]/settings/modules` | app | toggles |  |
| `Settings_06_Integrations` | Integrations | `/[tenant]/settings/integrations` | app | cards |  |
| `Settings_07_Audit` | Audit log | `/[tenant]/settings/audit` | app | table |  |
| `Settings_08_Billing` | Billing and plan | `/[tenant]/settings/billing` | app | alert, kv, progress, stat, table |  |

### Finance & GL — milestone M4 (hand-built templates, not cfg)

| File | Route | Notes |
| --- | --- | --- |
| `finance/GL_Dashboard` | `/[tenant]/finance` | Cash, AR, AP, P&L trend, agent briefing |
| `finance/GL_Accounts` | `/[tenant]/finance/accounts` | Tree table of the chart of accounts; states: `Accounts_Empty_Dark`, `Accounts_Loading_Dark`, `Accounts_Error_Dark`, `Accounts_Drawer_Dark` |
| `finance/GL_AccountDrawer` | drawer on accounts | Create/edit account |
| `finance/GL_Journals` | `/[tenant]/finance/journals` | Status chips Draft / Pending approval / Posted / Reversed; journal types GJ PAY AR AP BANK |
| `finance/GL_JEDrawer` | drawer on journals | New entry: line grid, account combobox (`JEDrawer_Combobox_Dark`), unbalanced error (`JEDrawer_Error_Dark`) |
| `finance/GL_TrialBalance` | `/[tenant]/finance/trial-balance` | Drill-down opens `GL_LedgerDrawer` |
| `finance/GL_PeriodClose` | `/[tenant]/finance/close` | Checklist; `GL_TaskDrawer`, `Close_Drawer_Dark` |
| `finance/GL_Sidebar`, `GL_Topbar` | — | Same shell as `App_Sidebar` / `App_Topbar`; use the app shell |

### Marketing — milestone M9

`landing/Main` → `/`, `landing/states/Landing_Mobile` (responsive reference), `landing/Waitlist` → `/waitlist`, `landing/Waitlist_Confirmed` → `/waitlist/done`, `landing/Art_Rocks` (hero illustration).

## 5. App shell

- **Sidebar** (`App_Sidebar`): logo, workspace switcher, module groups with items exactly as listed in the design (Sales & CRM, Point of sale, Inventory, Purchasing, Manufacturing, Finance, People, Projects, Service desk, Reports, Settings). Show only installed modules the user may view. Rail collapses to icons (`--rail-width`).
- **Topbar** (`App_Topbar`): breadcrumb, global search (⌘K command palette: records, screens, "Ask the agent…"), notifications, theme toggle, user menu.
- **Agent dock**: a right-hand panel (or ⌘J) available on every app page with AgentComposer; context = current page + selected records.
- **Quick links** above the module groups: Home and **Approvals** (`/[tenant]/approvals`), with a live count of everything waiting on a person: agent drafts, purchase orders, requisitions and journals. Approve with A, reject with R, move with J/K. Decisions are optimistic and audited.
- **Lists** use `DataGrid` (`apps/web/components/DataGrid.tsx`): search (`/`), filter chips with counts, sortable sticky headers, column picker, row density, CSV export, saved views per member (`views.*` actions, `savedViews` collection), bulk select (click, shift-click range, X) with a bulk bar (export, copy, domain actions such as *Send reminders* or *Approve*), inline editing on double-click or E (optimistic, with an Undo toast) and J/K/Enter row navigation. Columns are plain data, so server pages describe the grid and pass serializable rows. In use on customers, invoices, products, stock levels, purchase orders and suppliers.
- **Activity timeline** (`ActivityTimeline`) on customer, invoice, product and PO records: who changed which field, from what to what, read from the audit log by `audit.forRecord` and filtered by the member's module permissions.
- **Keyboard layer**: `?` opens the shortcuts sheet; G then a letter jumps (G C customers, G I invoices, G A approvals …); N opens the page's "New" action. Toasts (`lib/toast.ts`) confirm every change and carry Undo where it applies.
- **Charts**: Bklit charts through `components/charts.tsx` (`TrendChart`, `BarsChart`, `ShareDonut`, `Spark`, `StageFunnel`). Server pages pass plain rows; charts render on the client with a same-shape shimmer first. Home has a Business pulse row (12-week sparklines) and a 30-day sales trend; Sales, Finance and Inventory dashboards use animated area, bar and donut charts with tooltips.
- **Documents & letterhead** (Settings → Documents): layout (modern, classic, bold, minimal), brand colour, font, paper (A4, Letter, A5), margins, logo position, header details, line columns, per-document titles, terms, bank details, signature line, PAID/DRAFT stamp; live A4 preview. Invoices, quotes and POs print from `/print/[tenant]/[type]/[id]` (Print, or PDF via the browser's Save as PDF).
- **Row ⋯ menus** on every DataGrid: Open, Open in new tab, Copy link plus per-list actions (Print, Download PDF, Send reminder, Approve, Email, Call, New invoice for this customer). Press . on a highlighted row. Lists print with the ⎙ button.
- **Appearance** (account menu or Ctrl+K): theme, accent colour (six presets or any colour), sidebar (expanded, icons only, auto-hide that slides out on hover), density, corners, text size, motion. Saved per member and applied before first paint.
- **Form fields** (Settings → Form fields): hide, rename or require fields on the customer and product forms; the server enforces required fields. Each form links to its settings.
- **Help** (? in the top bar or F1): a guide for the current screen, search across all guides, Ask Blobby, tour and shortcuts.
- **Setup guide** on Home: a progress ring and steps checked against real data (team invited, customers, products, first invoice, tour taken, agent tried, dashboard customized, a page pinned). Collapse or dismiss it; "Show setup guide" in the account menu brings it back.
- **Product tour**: a spotlight walkthrough with Blobby over the sidebar, search, pins, approvals, agent mode and the dashboard. Starts from the setup guide, the account menu or the palette; arrow keys and Esc work.
- **Since you were last here**: a strip on Home summarising what teammates and the agent did since your previous session, plus unread mentions (`digest.sinceLastVisit`).
- **Pins and recents**: star any page in the breadcrumb to pin it to the sidebar; pins and recent pages lead the Ctrl+K palette, which also runs actions (New invoice, New customer, New product, New purchase order, Customize dashboard, agent mode, theme, tour).
- **Comments**: every record thread (`ActivityTimeline`) takes comments with @mentions; mentioned people get a notification linking back to the record.
- **Live updates**: every 30 s while the tab is visible (and on returning to it), new approvals and notifications show as toasts and update the badges.
- **Home dashboard** (`components/dashboard/`): a wall of widgets (KPIs with sparklines, sales running total with 7D/30D/90D, invoiced vs collected, pipeline, top customers owing, collection-rate gauge, revenue vs expenses, stock by category, stock flow, waiting-on-you). Customize mode: drag to reorder, S/M/L sizes, arrow buttons for keyboard users, remove with Undo, add from a widget picker, reset. Saved per member through `views.save` (list `dashboard.home`); only widgets for modules the member may view are offered (`lib/dashboard-layout.ts`, data from `lib/dashboard-data.ts`).
- **Toasts**: Sileo, bottom-right, always called through `lib/toast.ts` (`toast`, `toast.success`, `toast.error`, `toast.promise`). Approvals and bulk actions use `toast.promise`, so one toast morphs from working to done or failed.
- **Motion**: pages ease in on navigation, KPI figures count up once (skipped for reduced motion), popovers and the bulk bar rise in, and every workspace route shows a skeleton while it renders.
- Shells: `app` (sidebar + topbar), `bare` (onboarding: centred column, step + progress from `bare.step/pct`), `pos` (full-screen register, no sidebar).

## 6. States every page must have

Default, loading (skeletons shaped like the content — see `Accounts_Loading_Dark`), empty (mascot + one sentence + one primary action — see `Accounts_Empty_Dark`), error (Alert with retry — `Accounts_Error_Dark`), no-permission ("You don't have access to Finance. Ask Ayesha for access."), and drawer/validation states where the page has forms.

## 7. Localisation and RTL

All copy via `next-intl` message files (`en.json`, `ur.json`). Urdu sets `dir="rtl"` and uses logical CSS properties (`margin-inline-start`, etc.) everywhere; numbers and document IDs stay LTR (`<bdi>`). Urdu font: Noto Nastaliq Urdu for body text in `ur` locale only.
