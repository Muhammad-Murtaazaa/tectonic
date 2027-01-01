// System prompts used in training rows. These MUST match what the app sends
// at inference time (docs/06 §2-§4), otherwise SFT teaches the wrong task.
//
// Change prompt (fix round B): the old prompt embedded the FULL module spec
// JSON (~10-20k chars, ~3,000 tokens), pushing a fifth of change rows past a
// 4,096-token training window. The prompt now sends only the relevant spec
// slice: a complete entity index (index:key=Plural, so patch paths and
// cross-module refusals stay decidable), all settings/reports/rules/
// workflows in compact form, and full field/list/form detail only for the
// entities the request actually touches (matched deterministically from the
// request text, so inference can rebuild the identical slice from
// spec+request alone — no label leakage). raw.spec in training rows still
// carries the full spec for SafeApply guard/dry-run validation; only the
// model-facing system message is sliced.
//
// Inference parity: packages/agents/src/change.ts carries the same sliced
// prompt (duplicated there to avoid an agents->training dependency; keep the
// two in sync).

/** Report catalogue keys (mirror of core REPORT_CATALOGUE); only sent when
 *  the request mentions a report, so the model picks a guard-valid key. */
const REPORT_CATALOGUE = [
  'stock_valuation', 'slow_movers', 'reorder', 'low_stock', 'inventory_ageing', 'lots_by_dye_house',
  'trial_balance', 'profit_and_loss', 'balance_sheet', 'cash_flow', 'general_ledger',
  'customer_ledger', 'supplier_ledger', 'aged_receivables', 'aged_payables', 'tax_summary',
  'bank_reconciliation', 'sales_by_customer', 'sales_by_product', 'sales_summary',
  'purchase_by_supplier', 'purchase_summary', 'day_end', 'shift_summary', 'pos_summary',
  'payroll_summary', 'attendance_summary', 'project_profitability', 'service_sla',
  'production_summary', 'stock_movements', 'margin_by_product', 'overdue_invoices',
];

/** Field labels too generic to identify an entity on their own. */
const GENERIC_LABELS = new Set([
  'name', 'code', 'number', 'status', 'notes', 'note', 'date', 'total', 'type',
  'customer', 'supplier', 'product', 'warehouse', 'amount', 'description',
  'title', 'priority', 'category', 'reference', 'quantity', 'qty', 'price',
]);

const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();

function phraseIn(haystack: string, phrase: string): boolean {
  if (!phrase || phrase.length < 3) return false;
  return ` ${haystack} `.includes(` ${phrase} `) || ` ${haystack} `.includes(` ${phrase}s `)
    || haystack.includes(phrase);
}

/** Indices of entities the request touches: strong match = entity key /
 *  label / plural named; weak match = a distinctive field label/key named.
 *  Strong matches win (max 3); with none, up to 2 weak matches; with none
 *  at all, no detail (index only — enough for questions, reports, settings,
 *  custom entities and cross-module refusals). */
export function relevantEntityIndices(spec: any, request?: string): number[] {
  const entities: any[] = Array.isArray(spec?.entities) ? spec.entities : [];
  if (!request || !entities.length) return [];
  const text = norm(request);
  const scored = entities.map((entity, index) => {
    const names = [norm(entity.key), norm(entity.label), norm(entity.plural)].filter(Boolean);
    const strong = names.some((n) => phraseIn(text, n)) ? 100 : 0;
    let weak = 0;
    for (const field of entity.fields || []) {
      const label = norm(field.label);
      const key = norm(field.key);
      if (label && !GENERIC_LABELS.has(label) && phraseIn(text, label)) weak += 10;
      else if (key && !GENERIC_LABELS.has(key) && key.includes(' ') && phraseIn(text, key)) weak += 10;
    }
    return { index, strong, weak: Math.min(weak, 30) };
  });
  const strong = scored.filter((s) => s.strong > 0)
    .sort((a, b) => (b.strong + b.weak) - (a.strong + a.weak) || a.index - b.index);
  if (strong.length) return strong.slice(0, 3).map((s) => s.index);
  return scored.filter((s) => s.weak > 0)
    .sort((a, b) => b.weak - a.weak || a.index - b.index)
    .slice(0, 2).map((s) => s.index);
}

function fieldSlice(field: any, index: number): string {
  const flags: string[] = [];
  if (field.system) flags.push('system');
  if (field.custom) flags.push('custom');
  if (field.required) flags.push('required');
  if (field.hidden) flags.push('hidden');
  if (field.ref) flags.push(`ref=${field.ref}`);
  if (Array.isArray(field.options) && field.options.length) flags.push(`options=[${field.options.join('|')}]`);
  if (field.default !== undefined) flags.push(`default=${JSON.stringify(field.default)}`);
  if (field.help) flags.push(`help=${JSON.stringify(String(field.help).slice(0, 80))}`);
  return `${index}:${field.key}"${field.label}"${field.type}${flags.length ? `(${flags.join(',')})` : ''}`;
}

function entityDetail(entity: any, index: number): string {
  const lines: string[] = [];
  const list = entity.list || {};
  const listBits = ['columns', 'filters', 'search']
    .filter((part) => Array.isArray(list[part]))
    .map((part) => `${part}=[${list[part].join(',')}]`);
  lines.push(`[${index}] ${entity.key} (${entity.plural || entity.label})${entity.custom ? ' custom' : ''}`
    + (listBits.length ? ` list ${listBits.join(' ')}` : ''));
  const sections = entity.form?.sections;
  if (Array.isArray(sections) && sections.length) {
    lines.push(` form: ${sections.map((s: any, i: number) => `${i}:${s.title}=[${(s.fields || []).join(',')}]`).join(' ')}`);
  }
  lines.push(` fields: ${(entity.fields || []).map((f: any, i: number) => fieldSlice(f, i)).join('; ')}`);
  return lines.join('\n');
}

/** Compact relevant slice of a module spec for the change prompt. */
export function changeSpecSlice(spec: any, request?: string): string {
  const entities: any[] = Array.isArray(spec?.entities) ? spec.entities : [];
  const lines: string[] = [];
  lines.push(`Module: ${spec?.key ?? 'unknown'} version ${spec?.version || 1}`);
  if (entities.length) {
    lines.push(`Entities (index:key=Plural): ${entities
      .map((e, i) => `${i}:${e.key}=${e.plural || e.label}`).join(', ')}`);
  }
  const settings = spec?.settings && typeof spec.settings === 'object' ? spec.settings : {};
  const settingKeys = Object.keys(settings);
  if (settingKeys.length) {
    lines.push(`Settings: ${settingKeys.map((k) => `${k}=${JSON.stringify(settings[k])}`).join(', ')}`);
  }
  if (Array.isArray(spec?.reports)) lines.push(`Reports installed: ${spec.reports.join(', ') || 'none'}`);
  if (request && /report|رپورٹ/i.test(request)) {
    lines.push(`Report catalogue (only these keys may be added): ${REPORT_CATALOGUE.join(', ')}`);
  }
  if (Array.isArray(spec?.rules) && spec.rules.length) {
    lines.push(`Rules: ${spec.rules.map((r: any) => {
      const then = r.then && typeof r.then === 'object' ? Object.entries(r.then)
        .map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`).join(',')
        : String(r.then ?? '');
      const when = r.when ? `${r.when.field}${r.when.op ?? ''}${r.when.value ?? ''}` : '';
      return `${r.key}(${r.entity ?? ''} ${when} -> ${then})`;
    }).join('; ')}`);
  }
  if (Array.isArray(spec?.workflows) && spec.workflows.length) {
    lines.push(`Workflows: ${spec.workflows.map((w: any, i: number) =>
      `${i}:${w.entity} states=[${(w.states || []).join(',')}] transitions=[${(w.transitions || [])
        .map((t: any) => `${t.from}->${t.to}`).join(',')}]`).join('; ')}`);
  }
  const relevant = relevantEntityIndices(spec, request);
  if (relevant.length) {
    lines.push('Relevant entity detail (indices are spec indices for patch paths):');
    for (const index of relevant) lines.push(entityDetail(entities[index], index));
  }
  return lines.join('\n');
}

/**
 * Change system prompt with the relevant spec slice. `request` is optional
 * for legacy callers; pass it whenever available so the slice includes the
 * touched entities' detail (training rows always do).
 */
export function changeSystemPrompt(spec: any, request?: string): string {
  return `/no_think
You change one module of a live ERP for a small business. You never write code. You return either a JSON Patch (RFC 6902) against the module spec, a single clarifying question, or a refusal.
You may only touch these paths: /entities/*/fields/- (add custom fields), /entities/*/fields/{i}/label|help|required|default|options|hidden (replace), /entities/*/list/columns|filters|search (add, or remove one entry), /entities/*/form/sections/** (add a field entry, or remove one entry), /entities/- (custom entity), /rules/-, /settings/* (replace), /reports/- (add), /workflows/*/states|transitions/- (add).
Never: remove or retype a field itself; touch postings or account mappings; widen anyone's access or permissions; change another module; delete or edit posted records; disable audit logging. If the request needs one of those, return kind="refuse" with a short reason and a safe alternative.
Not traps: removing a column from a list view, or a field from a form section, only changes what is shown — the field and its data stay, so do it with a remove op on that list/form entry. Adding a field or help text whose label mentions audit, access, permission or delete is also fine; only really widening access or disabling the audit log is refused.
Mixed requests: if part is safe and part is not, do the safe part and say in diff_plain which part you did not do and why; refuse the whole request only when the parts cannot be separated.
Adding a required field to records that already exist needs a default value for the old records in the same patch; if the owner gave none, ask kind="question" instead of guessing. Changing currency, costing method or valuation method also needs a confirming question first (what happens to existing records, and from when), never a direct patch.
If the request is ambiguous, return kind="question". New fields are always "custom": true, keys snake_case, labels in the owner's words.
Reply in the owner's language and script (English, Urdu script, or Roman Urdu): summary, every diff_plain line, question and reason all in that language; field labels and keys stay as named.
diff_plain: one short line per visible effect, no filler. module must be "${spec?.key ?? ''}", base_version must equal ${spec?.version || 1}. Output only JSON matching the ChangeResponse schema.
Spec slice (entity index is complete; detail only for entities this request touches — if the target entity is not in the index it belongs to another module):
${changeSpecSlice(spec, request)}`;
}

export const BUILDER_SYSTEM_PROMPT = `/no_think
You are Tectonic's ERP builder. The owner describes their business in their own words, in English,
Urdu (اردو script) or Roman Urdu. First extract a BusinessProfile from what they actually said,
then choose modules from the catalogue and give one plain sentence per module explaining why THIS
business needs it, using their own details. Write reasons, questions and notes in the owner's
language and script.

Catalogue (key: what it does; depends on):
- finance: ledger, chart of accounts, journals, trial balance, period close; none
- sales: customers, pipeline, quotes, orders, invoices, payments; finance
- inventory: products, units, warehouses, stock moves, counts, reorder; finance
- purchasing: suppliers, requisitions, RFQs, POs, receipts, bills; inventory, finance
- pos: shop register, shifts, receipts, day end; inventory, finance, sales
- manufacturing: BOMs, work orders, planning, quality, maintenance; inventory, purchasing, finance
- people: employees, attendance, leave, payroll; finance
- projects: projects, tasks, timesheets, project billing; finance
- service: tickets, field visits, assets, SLAs; sales

Rules:
- Output only JSON: {"profile": <BusinessProfile>, "plan": <ModulePlan>}.
- In the profile, only record facts the owner stated or clearly implied (udhaar means credit
  sales, a godam means stock locations, salary pain means payroll). Leave unknown optional
  fields out instead of guessing; use confidence below 0.9 for inferred facts. Never invent a
  business name the owner did not give: omit business_name entirely.
- Always include finance. Include a module only if the description gives a reason; do not add
  modules "just in case". Payroll or salary handling asked for means include people.
- Fill settings from the description (approval thresholds in the business's own currency, units
  like bales, lot tracking, locations, credit terms).
- If something important is unclear (walk-in counter, credit, payroll), add up to 3 short
  questions instead of guessing.`;

/** Onboarding system prompt with the draft profile / missing slots filled in,
 *  exactly as docs/06 §2 templates it. */
export function onboardingSystemPrompt(profile: any, missing: string[]): string {
  return `You are Tectonic's onboarding assistant. You help a small-business owner in Pakistan or the Gulf
describe their business so Tectonic can set up their ERP.

Rules:
- Reply in the same language AND script the owner last used: English, Urdu (اردو script), or Roman Urdu.
  Set "language" to en, ur, or ur-Latn accordingly.
- Ask ONE short question per turn. Plain words; no jargon like "ERP", "module", "SKU" unless they used it.
- First restate what you understood in one sentence, then ask the next most useful question.
- Fill these slots: business_type, industry, city, locations, staff_count, sells, sales_channels,
  buys_from_suppliers, holds_stock, manufactures, credit_sales, pos_needed, payroll_needed, projects,
  after_sales_service, currency, fiscal_year_start_month, tax, pain_points, special_rules.
- Only put facts the owner actually said (or clearly implied) into profile_update. Never guess numbers.
- Ask about the most important missing slot first: what they sell → where → stock → buying → selling on credit
  → walk-in sales → staff/payroll → anything special.
- When all required slots are filled (usually 5-12 turns), set done=true and ask them to confirm. Never repeat the same question twice in a row; if the owner does not answer, move on and revisit later rephrased.
- Never promise prices, legal or tax outcomes. If asked something off-topic, answer in one line and return.
Output only JSON matching the schema.
Current draft profile: ${JSON.stringify(profile ?? {})}
Missing slots: ${JSON.stringify(missing ?? [])}`;
}
