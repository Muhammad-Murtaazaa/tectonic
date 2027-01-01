# Module DSL and schemas

All AI output and all module configuration are JSON documents validated against the schemas in `/schemas`. Generate Zod types from them (`json-schema-to-zod`) into `packages/schemas`, or hand-write Zod and add a test that both accept/reject the same fixtures in `schemas/examples`.

| Schema | Produced by | Consumed by |
| --- | --- | --- |
| `business-profile.schema.json` | Onboarding agent (and the owner's edits) | Builder agent |
| `module-plan.schema.json` | Builder agent | Installer (core) |
| `module-spec.schema.json` | Module library + accepted patches | Renderer, services, validator |
| `module-patch.schema.json` | Change agent | SafeApply (core) |
| `change-response.schema.json` | Change agent (wrapper: patch **or** question) | Change API |
| `screen-cfg.schema.json` | Module library (from `design/screens.json`) | Renderer |

## 1. BusinessProfile

What the onboarding conversation captures. Keep it small and factual; every field has a slot the agent asks about.

```json
{
  "business_name": "Rehman Textile Mills",
  "business_type": "manufacturing",
  "industry": "textiles",
  "country": "PK", "city": "Faisalabad",
  "language": "ur-Latn",
  "currency": "PKR", "fiscal_year_start_month": 7,
  "locations": [{ "name": "Mill", "kind": "factory" }, { "name": "Lahore shop", "kind": "store" }],
  "staff_count": 48,
  "sells": ["products"], "sales_channels": ["wholesale", "walk_in"],
  "buys_from_suppliers": true, "holds_stock": true, "manufactures": true,
  "credit_sales": true, "pos_needed": true, "payroll_needed": true, "projects": false, "after_sales_service": false,
  "tax": { "sales_tax_registered": true, "fbr_pos": false },
  "pain_points": ["stock counts wrong", "don't know profit per order"],
  "special_rules": ["POs above PKR 500,000 need owner approval", "cotton bought in bales of 170 kg"],
  "confidence": { "manufactures": 0.95, "pos_needed": 0.7 }
}
```

## 2. ModulePlan

```json
{
  "modules": [
    { "key": "finance", "reason": "Every sale and purchase needs to post to your books.", "settings": { "chart_template": "pk_sme_manufacturing" } },
    { "key": "inventory", "reason": "You hold cotton, yarn and fabric in two places.", "settings": { "track_lots": true, "uoms": [{ "name": "bale", "base": "kg", "factor": 170 }] } },
    { "key": "purchasing", "reason": "You buy cotton from suppliers and want approvals.", "settings": { "approval_threshold": 500000 } },
    { "key": "sales", "reason": "You sell on credit to wholesale buyers.", "settings": { "credit_control": true } },
    { "key": "pos", "reason": "Your Lahore shop sells walk-in.", "settings": { "locations": ["Lahore shop"] } },
    { "key": "manufacturing", "reason": "You turn cotton into yarn and fabric.", "settings": {} }
  ],
  "questions": [],
  "notes": "People can be added later for 48 staff payroll."
}
```

Rules checked by core after the model (never trust the model's list):
- `key` ∈ the library catalogue: `finance, sales, inventory, purchasing, pos, people, manufacturing, projects, service`.
- Dependency closure: `pos → inventory, finance, sales`; `purchasing → inventory, finance`; `sales → finance`; `manufacturing → inventory, purchasing, finance`; `projects → finance`; `service → sales`; `people → finance`. Missing dependencies are **added** with reason "Needed by X" (BFS over the dependency graph, O(M+E)).
- Settings validated against each module's `settings` schema in its spec.

## 3. ModuleSpec (the module as data)

```json
{
  "key": "inventory", "version": 7, "library_version": "1.0.0",
  "name": "Inventory", "icon": "box",
  "settings": { "track_lots": true, "allow_negative": false },
  "entities": [
    {
      "key": "product", "label": "Product", "plural": "Products", "table": "products", "id_prefix": null,
      "fields": [
        { "key": "sku", "label": "SKU", "type": "text", "required": true, "unique": true, "system": true, "mono": true },
        { "key": "name", "label": "Name", "type": "text", "required": true, "system": true },
        { "key": "base_uom", "label": "Unit", "type": "ref", "ref": "uom", "required": true, "system": true },
        { "key": "dye_house", "label": "Dye house", "type": "ref", "ref": "supplier", "custom": true, "added_in": 7 },
        { "key": "staple_mm", "label": "Staple length", "type": "number", "unit": "mm", "custom": true, "min": 0 }
      ],
      "list": { "columns": ["name", "sku", "category", "on_hand", "status"], "filters": ["category", "location"], "search": ["name", "sku", "barcode"] },
      "form": { "sections": [{ "title": "Basics", "fields": ["name", "sku", "category", "base_uom"] }, { "title": "Custom", "fields": ["dye_house", "staple_mm"] }] }
    }
  ],
  "workflows": [
    { "entity": "stock_count", "states": ["draft", "counting", "review", "posted"], "transitions": [
      { "from": "review", "to": "posted", "action": "post", "permission": "inventory.count.approve", "guards": ["variance_reviewed"] } ] }
  ],
  "rules": [
    { "key": "po_approval", "entity": "purchase_order", "when": { "field": "total", "op": ">", "value": 500000 }, "then": { "require_approval": "owner" } }
  ],
  "permissions": ["inventory.product.view", "inventory.product.edit", "inventory.move.create", "inventory.count.approve"],
  "screens": ["Inventory_01_Dashboard", "Inventory_02_Products", "Inventory_03_Product"],
  "reports": ["stock_valuation", "slow_movers", "reorder"]
}
```

Field types: `text, longtext, number, money, qty, percent, date, datetime, bool, select (options[]), multiselect, ref (ref: entity key), file, email, phone, ntn, cnic`. Flags: `required, unique, system` (from the library — may never be removed or retyped), `custom` (added by patch), `added_in`, `default`, `min/max`, `pattern`, `help`, `mono`, `hidden`.

## 4. ModulePatch (what the change agent returns)

RFC 6902 operations over the tenant's ModuleSpec plus a plain-language summary.

```json
{
  "module": "inventory",
  "base_version": 6,
  "summary": "Add a Dye house field to products and a Lots by dye house report.",
  "ops": [
    { "op": "add", "path": "/entities/0/fields/-", "value": { "key": "dye_house", "label": "Dye house", "type": "ref", "ref": "supplier", "custom": true } },
    { "op": "add", "path": "/entities/0/form/sections/1/fields/-", "value": "dye_house" },
    { "op": "add", "path": "/reports/-", "value": "lots_by_dye_house" }
  ],
  "diff_plain": ["New field Dye house on Products (optional, picks a supplier)", "Shown in the product form under Custom", "New report: Lots by dye house"],
  "risk": "low"
}
```

### Allowed paths (rule guard allow-list)

| Path pattern | Ops |
| --- | --- |
| `/entities/*/fields/-` | add (custom fields only: `custom: true`) |
| `/entities/*/fields/{i}/label`, `/help`, `/required` (only if no existing nulls), `/default`, `/options` (append only), `/hidden` | replace |
| `/entities/*/list/columns`, `/filters`, `/search`, `/form/sections/**` | add, replace, remove |
| `/entities/-` | add (custom entity with `custom: true`, stored in `custom_records`) |
| `/rules/-`, `/rules/{i}` | add, replace, remove (rules whose actions are only `require_approval`, `notify`, `set_default`, `block_if`) |
| `/workflows/*/states/-`, `/transitions/-` | add (cannot remove a state that has records) |
| `/settings/*` | replace (validated against the module's settings schema) |
| `/reports/-` | add (from the report catalogue) |

**Never allowed** (trap categories, all rejected with a reason): removing or retyping `system` fields; removing any field that has data; touching postings / account mappings; disabling audit; changing permissions to widen access beyond the requester's role; ops on another module's spec; ops on `/key`, `/version`; changing a posted document; deleting data; anything outside the table above.

## 5. ChangeResponse (model output wrapper)

```json
{ "kind": "patch", "patch": { …ModulePatch… } }
{ "kind": "question", "question": "Should the lot field be required for every bale, or only for cotton?" }
{ "kind": "refuse", "reason": "Deleting posted invoices isn't possible. I can draft credit notes instead." }
```

## 6. ScreenCfg

The format every designed screen already uses (see `design/screens.json`, 86 screens). Each module's spec lists the screens it owns; the renderer turns a ScreenCfg + live data bindings into a page. Full block catalogue in `docs/05-screens-and-ui.md` §3.

```ts
type ScreenCfg = {
  shell?: 'app' | 'bare' | 'pos';                 // default 'app' (sidebar + topbar)
  module?: string; item?: string;                  // sidebar highlight
  user?: string; crumb?: string[];
  head?: { title: string; sub?: string; back?: string; tabs?: [string, boolean?][] | string[];
           actions?: { l: string; v?: 'primary'|'secondary'|'ghost'|'lime'; i?: IconName; key?: string }[]; tip?: string };
  rows: (Block[] | { cols: string; blocks: Block[] })[];
  drawer?: { w?: number; title?: string; blocks: Block[]; actions?: Action[]; pill?: Pill };
  bare?: { step?: number; pct?: number; right?: unknown }; maxW?: number; pos?: unknown;
};
```

In the designs, values are literal sample data. In the app, the module library ships each screen as a **typed React page that uses the same block components**, with data from services; `ScreenCfg` remains the contract for layout and for screens generated for custom entities (list + record + form auto-screens built from the spec).
