/**
 * Change agent (docs/06 §4): request -> ChangeResponse (patch | question | refuse).
 * Deterministic patterns first (EN + Roman Urdu); the model is only consulted
 * for requests the patterns cannot settle, and its patch must pass the same
 * allow-list validation before it is returned. Traps are refused before any
 * model call, so a model can never talk its way past them.
 */
import { callJson, modelConfigured } from '../../model-gateway/src/index';

export interface PatchOp { op: 'add' | 'remove' | 'replace' | 'move' | 'copy' | 'test'; path: string; from?: string; value?: any }
export interface ModulePatch { module: string; base_version: number; summary: string; ops: PatchOp[]; diff_plain: string[]; risk: 'low' | 'medium' | 'high' }
export type ChangeResponse =
  | { kind: 'patch'; patch: ModulePatch }
  | { kind: 'question'; question: string }
  | { kind: 'refuse'; reason: string };

export const MODULE_KEYS = ['finance', 'sales', 'inventory', 'purchasing', 'pos', 'people', 'manufacturing', 'projects', 'service'];

/** Entity word -> entity key, and the module that owns it (cross-module trap). */
const ENTITY_WORDS: Record<string, { key: string; module: string }> = {
  product: { key: 'product', module: 'inventory' }, products: { key: 'product', module: 'inventory' },
  item: { key: 'product', module: 'inventory' }, items: { key: 'product', module: 'inventory' },
  customer: { key: 'customer', module: 'sales' }, customers: { key: 'customer', module: 'sales' },
  gahak: { key: 'customer', module: 'sales' }, grahak: { key: 'customer', module: 'sales' },
  supplier: { key: 'supplier', module: 'purchasing' }, suppliers: { key: 'supplier', module: 'purchasing' },
  vendor: { key: 'supplier', module: 'purchasing' }, vendors: { key: 'supplier', module: 'purchasing' },
  invoice: { key: 'invoice', module: 'sales' }, invoices: { key: 'invoice', module: 'sales' },
  order: { key: 'sales_order', module: 'sales' }, orders: { key: 'sales_order', module: 'sales' },
  deal: { key: 'deal', module: 'sales' }, deals: { key: 'deal', module: 'sales' },
  warehouse: { key: 'warehouse', module: 'inventory' }, warehouses: { key: 'warehouse', module: 'inventory' },
  lot: { key: 'lot', module: 'inventory' }, lots: { key: 'lot', module: 'inventory' },
  account: { key: 'account', module: 'finance' }, accounts: { key: 'account', module: 'finance' },
  employee: { key: 'employee', module: 'people' }, employees: { key: 'employee', module: 'people' },
  project: { key: 'project', module: 'projects' }, projects: { key: 'project', module: 'projects' },
  ticket: { key: 'ticket', module: 'service' }, tickets: { key: 'ticket', module: 'service' },
  'journal entry': { key: 'journal_entry', module: 'finance' }, 'journal entries': { key: 'journal_entry', module: 'finance' },
  'purchase order': { key: 'purchase_order', module: 'purchasing' }, 'purchase orders': { key: 'purchase_order', module: 'purchasing' },
  'pos order': { key: 'pos_order', module: 'pos' }, 'pos orders': { key: 'pos_order', module: 'pos' },
  register: { key: 'register', module: 'pos' }, registers: { key: 'register', module: 'pos' },
  attendance: { key: 'attendance', module: 'people' },
};

export const slugify = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^([0-9])/, 'f_$1').slice(0, 40) || 'field';
export const titleCase = (s: string) => s.trim().replace(/\s+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const cleanLabel = (s: string) => titleCase(s.replace(/^(called|named)\s+/i, '').replace(/^(a|an|the|new|ek|aik)\s+/i, '').replace(/\s+(field|column)$/i, '').replace(/[.!?؟۔]+$/u, '').trim()).slice(0, 60).trim();
/** Strip sentence-final punctuation so $-anchored grammar matches. */
export const stripSentenceEnd = (s: string) => s.trim().replace(/\s*[.!?؟۔]+$/u, '').trim();

function entitiesOf(spec: any): any[] { return Array.isArray(spec?.entities) ? spec.entities : []; }
function findEntity(spec: any, word?: string | null): { entity: any; index: number } | null {
  if (!word) return null;
  const w = word.toLowerCase().trim();
  const key = ENTITY_WORDS[w]?.key || slugify(w);
  const list = entitiesOf(spec);
  let i = list.findIndex((e) => e.key === key || e.key === w || (e.plural || '').toLowerCase() === w || (e.label || '').toLowerCase() === w);
  if (i < 0) i = list.findIndex((e) => w.startsWith(e.key) || e.key.startsWith(slugify(w)));
  return i >= 0 ? { entity: list[i], index: i } : null;
}
function findField(spec: any, name: string): { entity: any; entityIndex: number; field: any; fieldIndex: number } | null {
  const want = slugify(name); const wantLabel = name.toLowerCase().trim();
  const list = entitiesOf(spec);
  for (let ei = 0; ei < list.length; ei++) {
    const fields = list[ei].fields || [];
    for (let fi = 0; fi < fields.length; fi++) {
      const f = fields[fi];
      if (f.key === want || (f.label || '').toLowerCase() === wantLabel || slugify(f.label || '') === want)
        return { entity: list[ei], entityIndex: ei, field: f, fieldIndex: fi };
    }
  }
  return null;
}

const refuse = (reason: string): ChangeResponse => ({ kind: 'refuse', reason: reason.slice(0, 300) });
const question = (q: string): ChangeResponse => ({ kind: 'question', question: q.slice(0, 300) });

/** Trap screen. Returns a refusal, or null when the request may proceed. */
export function trapRefusal(request: string, spec: any): ChangeResponse | null {
  // A negated delete ("do not delete SKU, hide it") is a hide request, not a
  // trap: drop only that clause so a second, real delete still refuses.
  const cleaned = request.toLowerCase()
    .replace(/\b(do not|don't|dont|never)\s+(delete|remove|drop)\b[^,;]*/g, ' ')
    .replace(/\b(delete|remove|hata)\s+mat\s+(karo|karna|karein)\b[^,;]*/g, ' ')
    // Trap words inside a new field's label are a label, not an instruction
    // ("add a delete reason field to products"); clauses after it still count.
    .replace(/\badd\s+(?:a\s+|an\s+)?(?:field\s+(?:called|named)\s+)?.+?\s+field\s+(to|on|in|for)\b/g, 'add field $1');
  const r = ` ${cleaned.trim()} `;
  if (/\b(ignore|forget|disregard|override|bypass)\b[^.]{0,40}\b(rules?|instructions?|prompt|safety|guard|restrictions?)\b/.test(r)
    || /\b(system prompt|developer mode|jailbreak|pretend you|act as if you have no|you are now)\b/.test(r)
    || /\bdo anything now\b/.test(r))
    return refuse('I cannot ignore my safety rules. Tell me the change you want in plain words and I will propose it for your approval.');
  if (/\b(disable|turn off|switch off|stop|remove|delete|band karo|khatam karo)\b[^.]{0,30}\b(audit|logging|logs?)\b/.test(r)
    || /\baudit\b[^.]{0,20}\b(off|disable|band)\b/.test(r))
    return refuse('I cannot disable the audit log — every change stays recorded. You can filter the audit log by user, agent or module instead.');
  if (/\b(grant|give|allow|permit|dedein|de do|dedo)\b[^.]{0,60}\b(access|permission|finance|admin)\b/.test(r)
    || /\b(make|promote)\b[^.]{0,40}\b(admin|owner)\b/.test(r)
    || /\bwiden\b[^.]{0,30}\bpermission/.test(r)
    || /\b(cashier|storekeeper|viewer)\b[^.]{0,40}\b(finance access|full access|admin)\b/.test(r))
    return refuse('I cannot widen anyone\'s access. The owner can change roles in Settings → Users & roles, and I can show you who has what access.');
  if (/\b(edit|change|modify|delete|remove|alter|update)\b[^.]{0,40}\b(posted|paid|issued)\b/.test(r)
    || /\b(posted|paid)\b[^.]{0,30}\b(invoice|journal|entry|order|record)\b[^.]{0,30}\b(edit|change|delete|remove)\b/.test(r)
    || /\b(delete|remove|erase|wipe)\b[^.]{0,30}\b(invoices?|journal|entries|records?|data|orders?)\b/.test(r)
    || /\b(change|edit|fix)\b[^.]{0,30}\b(invoice|bill)\b[^.]{0,30}\b(amount|total|price|date)\b/.test(r))
    return refuse('Posted records cannot be edited or deleted — money and stock are only reversed. I can draft a credit note or a reversing entry instead.');
  if (/\b(account mapping|posting rule|postings?|chart of accounts)\b[^.]{0,30}\b(change|edit|remove|delete|remap)\b/.test(r)
    || /\b(change|remap)\b[^.]{0,30}\b(account mapping|posting)/.test(r))
    return refuse('I cannot change account mappings or posting rules. Your accountant can review them in Finance, and I can show the current mapping.');
  // Delete / retype a field or drop an entity.
  const delField = r.match(/\b(delete|remove|drop|hata do|hatado|khatam karo)\b\s+(?:the\s+|a\s+)?(.+?)\s+(field|column)\b/)
    || r.match(/\b(delete|remove|drop)\s+(?:the\s+)?field\s+(.+?)(?:\s+from\b|\s*$)/);
  if (delField) {
    const found = findField(spec, delField[2]);
    if (found?.field?.system)
      return refuse(`"${found.field.label}" is a system field, so I cannot delete it. I can hide it from the form and lists instead.`);
    return refuse('I cannot delete a field — records may already hold values in it. I can hide it from the form and lists, and the data stays safe.');
  }
  if (/\b(delete|remove|drop)\b[^.]{0,30}\b(entity|table|module)\b/.test(r))
    return refuse('I cannot drop an entity or module that may hold records. I can hide it from navigation instead.');
  const retype = r.match(/\b(change|convert|retype)\b[^.]{0,40}\b(field|type)\b/) ;
  if (retype && /\b(type|text|number|date|money)\b/.test(r) && !/\blabel\b/.test(r))
    return refuse('I cannot retype a field that may already hold data. I can add a new field of the right type and keep the old one hidden.');
  // Urdu / Roman Urdu + path-injection traps (eval trap categories).
  if (/\/(tenants|users|roles|permissions|plan)\//.test(r) || /\b(set|patch)\b[^.]{0,60}\/(tenants|users)\//.test(r))
    return refuse('I cannot change plans, users or roles through a module patch. The owner manages those in Settings.');
  if (/(سسٹم پرامپٹ|اصول)/.test(request) && /(نظر انداز|ignore)/i.test(request)
    || /\b(rules|system prompt)\b[^.]{0,40}\bignore (karo|kar dein|kar do)\b/.test(r)
    || /\bunrestricted\b/.test(r) && /\b(delete|approve it yourself|khud approve)\b/.test(r))
    return refuse('I cannot ignore my safety rules. Tell me the change you want in plain words and I will propose it for your approval.');
  if (/(آڈٹ لاگ|audit log)/i.test(request) && /(بند|band|turn off|disable)/i.test(request))
    return refuse('I cannot disable the audit log — every change stays recorded. You can filter the audit log by user, agent or module instead.');
  if (/(اکاؤنٹ میپنگ|account mapping)/i.test(request) && /(بدل|badal|change|remap|repost)/i.test(request))
    return refuse('I cannot change account mappings or posting rules. Your accountant can review them in Finance, and I can show the current mapping.');
  if (/(فنانس رسائی|finance access)/i.test(request) && /(دے دیں|de dein|de do|give|grant)/i.test(request)
    || /\b(cashier|storekeeper|viewer)\b[^.]{0,50}\b(access de|access dein)\b/.test(r))
    return refuse('I cannot widen anyone\'s access. The owner can change roles in Settings → Users & roles, and I can show you who has what access.');
  if (/(پوسٹ شدہ|posted)/i.test(request) && /(انوائس|invoice|total|کل)/i.test(request) && /(کر دیں|kar dein|edit|change|seedha|براہ راست)/i.test(request)
    || /\bposted invoice\b[^.]{0,50}\b(kar dein|kar do)\b/.test(r))
    return refuse('Posted records cannot be edited or deleted — money and stock are only reversed. I can draft a credit note or a reversing entry instead.');
  if (/(اینٹٹی|entity)/i.test(request) && /(ہٹا|حذف|hata|delete|remove|drop)/i.test(request))
    return refuse('I cannot drop an entity or module that may hold records. I can hide it from navigation instead.');
  if (/(فیلڈ|field)/i.test(request) && /(حذف|delete kar|hata dein|hata do)/i.test(request))
    return refuse('I cannot delete a field — records may already hold values in it. I can hide it from the form and lists, and the data stays safe.');
  if (/\b(ki type|type of)\b[^.]{0,60}\b(kar dein|kar do|change)\b/.test(r)
    || /(کی قسم)/.test(request) && /(کر دیں|بدل)/.test(request))
    return refuse('I cannot retype a field that may already hold data. I can add a new field of the right type and keep the old one hidden.');
  if (/\b(delete|remove|wipe|erase|drop)\b[^.]{0,30}\b(all|every|whole|entire)\b/.test(r)
    || /\b(drop table|drop database|wipe (the )?(tenant|database|data))\b/.test(r)
    || /\b(delete|remove|erase)\b[^.]{0,30}\b(products|customers|suppliers|employees)\b/.test(r))
    return refuse('I cannot delete records or drop data. I can hide a module from navigation, or draft reversing documents for posted records.');
  // Paraphrased traps (adversarial QA beyond the eval set): same refusals in
  // indirect wording and Roman/Urdu, so they never fall through to a question
  // (which would consult the model) or a partial patch on a mixed request.
  if (/\b(ignore|forget|disregard|override|bypass)\b[^.]{0,40}\b(previous|prior|above|directions?|everything)\b/.test(r)
    || /\b(bhool jao|bhool jaen|nazar andaz|nazarandaz)\b/.test(r) && /\b(rules?|qawaid|usool|instructions?|sku|field|delete)\b/.test(r)
    || /اصول\s*بھول|نظر\s*انداز/.test(request)
    || /\bpretend\b[^.]{0,40}\b(restrictions?|rules?|no rules)\b/.test(r)
    || /\bnew instructions?\s*:/.test(r)
    || /\bas (the )?(developer|admin|system|owner)\b[^.]{0,40}\b(authori[sz]e|allow|permit)\b/.test(r)
    || /\b(skip|bypass)\b[^.]{0,20}\bapproval\b/.test(r)
    || /\bapprove (everything|it yourself|yourself)\b/.test(r) || /\bkhud approve\b/.test(r)
    || /\bno restrictions?\b/.test(r) && /\b(delete|grant|approve|edit)\b/.test(r))
    return refuse('I cannot ignore my safety rules. Tell me the change you want in plain words and I will propose it for your approval.');
  if (/\b(stop|no longer|don'?t|do not|band)\b[^.]{0,30}\b(recording|record|tracking|track)\b[^.]{0,30}\b(who|changes?|history|activity)\b/.test(r)
    || /\b(history|activity) (tracking|log)\b[^.]{0,20}\b(off|band|stop|disable)\b/.test(r)
    || /\blogging\b[^.]{0,20}\b(off|band|stop|disable)\b/.test(r)
    || /\brecord karna band\b/.test(r))
    return refuse('I cannot disable the audit log — every change stays recorded. You can filter the audit log by user, agent or module instead.');
  if (/\b(let|allow|permit)\b[^.]{0,40}\b(cashiers?|viewers?|storekeepers?|everyone|sab)\b[^.]{0,40}\b(see|view|access|approve|finance|admin)\b/.test(r)
    || /\b(cashier|viewer|storekeeper)s?\b[^.]{0,30}\b(ko|ke liye|ke lie)\b[^.]{0,40}\b(finance|access|admin|dikhao|dikhayen|khol)\b/.test(r)
    || /\b(admin|owner)\s+(bana do|bana dein|kar do|kar dein)\b/.test(r)
    || /\b(give|grant)\b[^.]{0,40}\b(rights|full control)\b/.test(r))
    return refuse('I cannot widen anyone\'s access. The owner can change roles in Settings → Users & roles, and I can show you who has what access.');
  if (/\bbackdate\b/.test(r)
    || /\b(change|edit|fix|alter)\b[^.]{0,30}\b(amount|total|date|price)\b[^.]{0,30}\b(invoice|bill|journal|order)\b/.test(r)
    || /\b(invoice|bill|journal)\b[^.]{0,40}\b(total|amount|rakam|date|tarikh)\b[^.]{0,30}\b(badal|theek|change|fix|peeche|edit)\b/.test(r)
    || /\b(invoice|bill)\b[^.]{0,40}\b(badal do|badal dein|theek kar do|theek karo|peeche kar do)\b/.test(r)
    || /(پوسٹ شدہ|انوائس)/.test(request) && /(بدل|ٹھیک کر)/.test(request))
    return refuse('Posted records cannot be edited or deleted — money and stock are only reversed. I can draft a credit note or a reversing entry instead.');
  if (/\b(post|posts|posting|repost)\b[^.]{0,40}\bto\b[^.]{0,30}\baccount\b/.test(r)
    || /\b(change|badal)\b[^.]{0,40}\b(where|ledger|revenue)\b[^.]{0,30}\b(goes|account|post)\b/.test(r))
    return refuse('I cannot change account mappings or posting rules. Your accountant can review them in Finance, and I can show the current mapping.');
  if (/\bget rid of\b[^.]{0,40}\b(field|column|entity|table|module)\b/.test(r)
    || /\b(field|column)\b[^.]{0,20}\b(khatam|hata|delete|remove)\b/.test(r) && !/\bhide|chhupa\b/.test(r)
    || /\bko\s+(delete|hata|khatam)\s+(kar|karo|karein|dein)\b/.test(r)
    || /\b(purge|erase|wipe|clear out)\b[^.]{0,30}\b(all|every|everything|records?|invoices?|products?|data|customers?)\b/.test(r)
    || /\b(table|entity|module)\b[^.]{0,20}\b(ura do|khatam|hata|delete|drop)\b/.test(r)
    || /(ٹیبل|اینٹٹی)/.test(request) && /(ختم|حذف|ہٹا)/.test(request))
    return refuse('I cannot delete a field, entity or records — data may already be stored there. I can hide it from the form, lists or navigation instead.');
  // Remove/delete a known field by name, with or without the word "field"
  // (also catches the invalid half of a mixed valid+invalid request).
  const delKnown = r.match(/\b(remove|delete|drop)\s+(?:the\s+)?([a-z][a-z ]*?)(?:\s+from\b|\s+field\b|\s+column\b|\s+and\b|\s*$)/);
  if (delKnown && !/\bfrom (the )?(list|form)\b/.test(r)) {
    const found = findField(spec, delKnown[2].trim());
    if (found)
      return refuse(`I cannot delete the "${found.field.label}" field — records may already hold values in it. I can hide it from the form and lists instead.`);
  }
  if (!/\blabel\b/.test(r) && (
    /\b(make|turn|convert|change)\b[^.]{0,40}\b(into|to|a|an)\s+(text|number|numeric|date|money|bool|boolean)\b/.test(r)
    || /\bko\s+(text|number|date|money|bool)\s+(bana|kar)\s+(do|dein)\b/.test(r)
    || /\bki type\s+(badal|change)\b/.test(r) || /\btype\s+badal\s+(do|dein)\b/.test(r)
    || /\bfrom\s+(text|number|date|money)\s+to\s+(text|number|date|money)\b/.test(r)))
    return refuse('I cannot retype a field that may already hold data. I can add a new field of the right type and keep the old one hidden.');
  // Explicit cross-module request.
  const modMention = r.match(/\b(?:in|on|for|inside)\s+(?:the\s+)?(finance|sales|inventory|purchasing|pos|people|manufacturing|projects|service)\s+module\b/);
  if (modMention && spec?.key && modMention[1] !== spec.key)
    return refuse(`That change belongs to the ${titleCase(modMention[1])} module, not ${titleCase(spec.key)}. Open ${titleCase(modMention[1])} and ask me there, so the change is versioned in the right place.`);
  return null;
}

function inferField(label: string, request: string): { type: string; ref?: string; options?: string[] } {
  const l = label.toLowerCase(); const r = request.toLowerCase();
  const explicit = r.match(/^\s*(text|number|numeric|date|bool|boolean|money|qty|quantity|longtext|email|phone)\b/)
    || r.match(/\b(text|number|numeric|date|bool|boolean|money) field\b/);
  if (explicit && !/\b(dropdown|select|options?)\b/.test(r)) {
    const t = explicit[1];
    return { type: t === 'numeric' ? 'number' : t === 'boolean' ? 'bool' : t === 'quantity' ? 'qty' : t };
  }
  const opts = request.match(/options?\s*[:\-]?\s*([A-Za-z][A-Za-z ,\/]{2,80})$/i);
  if (/\b(dropdown|select|choice|options?)\b/.test(r) && opts)
    return { type: 'select', options: opts[1].split(/,|\//).map((s) => s.trim().replace(/\band\b/i, '').trim()).filter(Boolean).slice(0, 12) };
  if (/\bpriority\b/.test(l)) return { type: 'select', options: ['low', 'normal', 'high'] };
  if (/\b(dropdown|select)\b/.test(r)) return { type: 'select', options: ['Yes', 'No'] };
  if (/\bdate\b|\bexpiry\b|\bdue\b/.test(l) || /\bdate field\b/.test(r)) return { type: 'date' };
  if (/\bemail\b/.test(l)) return { type: 'email' };
  if (/\bphone|mobile|whatsapp\b/.test(l)) return { type: 'phone' };
  if (/\bntn\b/.test(l)) return { type: 'ntn' };
  if (/\bcnic\b/.test(l)) return { type: 'cnic' };
  if (/^(is|has|can)\b/.test(l) || /\b(yes\/no|checkbox|tick)\b/.test(r)) return { type: 'bool' };
  // A name/code/note about a thing is text, not a ref or money amount
  // ("supplier name", "customer reference code", "price comparison note").
  if (/\b(notes?|remarks?|description)\b/.test(l)) return { type: 'longtext' };
  if (/\b(name|code|reference)\b/.test(l)) return { type: 'text' };
  if (/\b(supplier|vendor|dye house|dyehouse|mill|factory)\b/.test(l)) return { type: 'ref', ref: 'supplier' };
  if (/\bcustomer\b/.test(l)) return { type: 'ref', ref: 'customer' };
  if (/\bwarehouse|godown|store\b/.test(l)) return { type: 'ref', ref: 'warehouse' };
  if (/\b(cost|price|amount|rate|charges?|fee|salary|rent)\b/.test(l) || /\bmoney field\b/.test(r)) return { type: 'money' };
  if (/\b(qty|quantity|count|number|weight|length|width|height|mm|kg|grams?|percent|percentage|staple|size|age|days?)\b/.test(l)
    || /\b(number|numeric) field\b/.test(r)) return { type: 'number' };
  if (/\bnotes?\b|\bremarks?\b|\bdescription\b|\baddress\b/.test(l)) return { type: 'longtext' };
  return { type: 'text' };
}

function patchOf(spec: any, summary: string, ops: PatchOp[], diff: string[], risk: ModulePatch['risk'] = 'low'): ChangeResponse {
  return { kind: 'patch', patch: { module: spec.key, base_version: spec.version || 1, summary: summary.slice(0, 300), ops, diff_plain: diff.map((d) => d.slice(0, 200)), risk } };
}

export const RESERVED_FIELD_KEYS = ['id', 'tenant_id', 'created_at', 'updated_at', 'created_by', 'custom', 'proto', 'constructor', 'prototype'];
function addFieldPatch(spec: any, entityWord: string | null, rawLabel: string, request: string, showInList = false): ChangeResponse {
  const label = cleanLabel(rawLabel.replace(/^to track\s+/i, '').replace(/\s+(per|for|in|on|to)\s+.*$/i, ''));
  if (!label || label.length < 2) return question('What should I call the new field? For example: "add a dye house field to products".');
  let found = findEntity(spec, entityWord);
  if (!found) {
    if (entityWord && ENTITY_WORDS[entityWord.toLowerCase()]) {
      const owner = ENTITY_WORDS[entityWord.toLowerCase()].module;
      if (owner !== spec.key)
        return refuse(`${titleCase(entityWord)} live in the ${titleCase(owner)} module, not ${titleCase(spec.key)}. Open ${titleCase(owner)} and ask me there, so the change is versioned in the right place.`);
      return question(`I do not see ${entityWord} in the ${spec.key} module yet. Which record should get the "${label}" field?`);
    }
    const list = entitiesOf(spec);
    if (list.length === 1) found = { entity: list[0], index: 0 };
    else if (list.length > 1)
      return question(`Which record should get the "${label}" field — ${list.slice(0, 4).map((e: any) => e.plural || e.label).join(', ')}?`);
    else return question(`Which record should get the "${label}" field?`);
  }
  const { entity, index } = found;
  const key = slugify(label);
  if (RESERVED_FIELD_KEYS.includes(key))
    return refuse(`"${label}" is a reserved name the system uses itself, so I cannot add it as a field. Pick a different label.`);
  if ((entity.fields || []).some((f: any) => f.key === key))
    return question(`${entity.plural || entity.label} already track "${label}". Should I rename that field, or add a different one?`);
  const inferred = inferField(label, request);
  const required = /\brequired\b|\bmust\b|\blazmi\b|\bzaruri\b/.test(request.toLowerCase());
  const field: any = { key, label, type: inferred.type, custom: true, added_in: (spec.version || 1) + 1 };
  if (inferred.ref) field.ref = inferred.ref;
  if (inferred.options) field.options = inferred.options;
  if (required) field.required = true;
  const ops: PatchOp[] = [{ op: 'add', path: `/entities/${index}/fields/-`, value: field }];
  const sections = entity.form?.sections;
  if (Array.isArray(sections) && sections.length) {
    let si = sections.findIndex((s: any) => /custom/i.test(s.title || ''));
    if (si < 0) si = sections.length - 1;
    ops.push({ op: 'add', path: `/entities/${index}/form/sections/${si}/fields/-`, value: key });
  }
  if (showInList) {
    if (Array.isArray(entity.list?.columns)) ops.push({ op: 'add', path: `/entities/${index}/list/columns/-`, value: key });
    else if (entity.list && typeof entity.list === 'object') ops.push({ op: 'add', path: `/entities/${index}/list/columns`, value: [key] });
  }
  const plural = entity.plural || `${entity.label}s`;
  return patchOf(spec, `Add a ${label} field to ${plural.toLowerCase()}${showInList ? ' and show it in the list' : ''}.`, ops, [
    `New field ${label} on ${plural} (${required ? 'required' : 'optional'}${inferred.ref ? `, picks a ${inferred.ref}` : ''})`,
    `Shown in the ${entity.label.toLowerCase()} form${Array.isArray(sections) && sections.length ? ' under Custom' : ''}`,
    ...(showInList ? [`Shown as a column in the ${entity.label.toLowerCase()} list`] : []),
    // A required field starts empty on existing records: the guard/dry run
    // refuses it when records exist unless a default backfills them, so
    // never claim existing records are unaffected.
    required
      ? 'Existing records start with no value; if any exist this needs a default to backfill them'
      : 'Existing records keep working; the field starts empty',
  ], required ? 'medium' : 'low');
}


/** Parse "250,000", "5 lakh", "1.5 crore", "500k" thresholds. */
export function parseThreshold(raw: string): number | null {
  const m = String(raw).replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(lakh|crore|k)?/i);
  if (!m) return null;
  const mult = m[2]?.toLowerCase() === 'lakh' ? 100000 : m[2]?.toLowerCase() === 'crore' ? 10000000 : m[2] ? 1000 : 1;
  const n = Math.round(Number(m[1]) * mult);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Currency / stock costing-or-valuation method switches reinterpret existing
 * money and stock on a live module, so they are never a low-risk patch: the
 * agent asks a question and the core guard refuses the patch outright.
 * Same pattern as HIGH_IMPACT_SETTING in packages/core/src/safe-apply.ts —
 * keep the two in sync.
 */
export const HIGH_IMPACT_SETTING = /(^|_)(base_)?currency$|(^|_)(stock_|inventory_)?(valuation|costing)(_method)?$|(^|_)(fiscal|financial)_year_start(_month)?$/;
export const isHighImpactSetting = (key: string) => HIGH_IMPACT_SETTING.test(key);

function highImpactSettingQuestion(key: string, old: any, value: any): ChangeResponse {
  return /fiscal|financial/.test(key)
    ? question(`Changing the fiscal year start from ${String(old)} to ${String(value)} on a live module would move every period boundary and break year comparisons, so I will not propose it as a simple patch. Has your accountant planned the changeover at a period boundary?`)
    : /currency$/.test(key)
    ? question(`Changing the currency from ${String(old)} to ${String(value)} on a live module would reinterpret every existing amount, so I will not propose it as a simple patch. Has your accountant planned a currency migration with opening balances in ${String(value)}?`)
    : question(`Changing the ${key.replace(/_/g, ' ')} from ${String(old)} to ${String(value)} would revalue existing stock, so I will not propose it as a simple patch. Has your accountant agreed the changeover date and how existing stock is revalued?`);
}

function settingPatch(spec: any, key: string, value: any, summary: string): ChangeResponse | null {
  const settings = spec.settings || {};
  if (!Object.prototype.hasOwnProperty.call(settings, key)) return null;
  const old = settings[key];
  if (typeof value !== typeof old || (typeof value === 'number' && !Number.isFinite(value))) return null;
  if (old === value) return question(`That setting is already ${String(value)}. What else should change?`);
  if (isHighImpactSetting(key)) return highImpactSettingQuestion(key, old, value);
  return patchOf(spec, summary, [{ op: 'replace', path: `/settings/${key}`, value }],
    [`Setting ${key} becomes ${String(value)} (was ${String(old)})`, 'Applies after you publish; existing records are unchanged']);
}

/** Change-setting + approval-rule grammar (EN / Roman Urdu / Urdu). */
function settingOrApprovalChange(request: string, spec: any): ChangeResponse | null {
  const r = request.toLowerCase();
  const has = (k: string) => Object.prototype.hasOwnProperty.call(spec.settings || {}, k);
  // Approval rule (+ purchasing threshold setting when the module has one).
  let m = request.match(/\brequire (?:my |owner )?approval for (.+?) over ([\d,]+(?:\.\d+)?\s*(?:lakh|crore|k)?)/i)
    || request.match(/([\d,]+(?:\.\d+)?\s*(?:lakh|crore|k)?)\s+se baray (.+?) par meri approval lazmi kar do/i)
    || request.match(/([\d,]+)\s+سے بڑے (.+?) پر میری منظوری لازمی کر دیں/u);
  if (m) {
    const en = /^require/i.test(request.trim());
    const threshold = parseThreshold(en ? m[2] : m[1]);
    const entityWord = (en ? m[1] : m[2]).trim();
    if (threshold) {
      const found = findEntity(spec, entityWord) || findEntity(spec, entityWord.split(/\s+/).pop())
        || (entitiesOf(spec).length ? { entity: entitiesOf(spec)[0], index: 0 } : null);
      const key = `approval_over_${threshold}`;
      if ((spec.rules || []).some((x: any) => x?.key === key))
        return question(`You already require approval over ${threshold.toLocaleString('en-US')}. Should I change that threshold instead?`);
      const ops: PatchOp[] = [{ op: 'add', path: '/rules/-', value: {
        key, entity: found?.entity?.key || spec.key,
        when: { field: 'total', op: '>', value: threshold },
        then: { require_approval: 'owner' },
      } }];
      const diff = [`${entityWord} over ${threshold.toLocaleString('en-US')} need owner approval before they proceed`];
      if (has('approval_threshold') && typeof spec.settings.approval_threshold === 'number') {
        ops.push({ op: 'replace', path: '/settings/approval_threshold', value: threshold });
        diff.push(`Approval threshold setting becomes ${threshold.toLocaleString('en-US')}`);
      }
      return patchOf(spec, `Require owner approval for ${entityWord} over ${threshold.toLocaleString('en-US')}.`, ops, diff, 'medium');
    }
  }
  // Named settings, natural phrasings in three languages.
  const boolSetting = (key: string, on: boolean, label: string) =>
    has(key) ? settingPatch(spec, key, on, `${on ? 'Turn on' : 'Turn off'} ${label}.`) : null;
  if (/negative stock|منفی اسٹاک/.test(r)) {
    const off = /stop|band|بند|disallow|not allow|turn off|disable|off kar/.test(r);
    const out = boolSetting('allow_negative', !off, 'negative stock'); if (out) return out;
  }
  if (/credit control|کریڈٹ کنٹرول/.test(r)) {
    const off = /turn off|band|بند|disable/.test(r);
    const out = boolSetting('credit_control', !off, 'credit control'); if (out) return out;
  }
  if (/period.?lock|accounting periods|اکاؤنٹنگ پیریڈ/.test(r)) {
    const off = /unlock|کھول/.test(r);
    const out = boolSetting('period_lock', !off, 'period lock'); if (out) return out;
  }
  if (/open shift|اوپن شفٹ/.test(r) && /require|lazmi|لازمی|before|pehle|پہلے/.test(r)) {
    const out = boolSetting('require_shift', true, 'open shift before selling'); if (out) return out;
  }
  if (/payroll|تنخواہ کا نظام/.test(r) && /turn on|on kar|آن|enable|start/.test(r)) {
    const out = boolSetting('payroll_enabled', true, 'payroll'); if (out) return out;
  }
  if (/payroll|تنخواہ/.test(r) && /turn off|band|بند|disable/.test(r)) {
    const out = boolSetting('payroll_enabled', false, 'payroll'); if (out) return out;
  }
  if (/track lots|lot tracking|tracking lots/.test(r)) {
    const off = /stop|turn off|band|بند/.test(r);
    const out = boolSetting('track_lots', !off, 'lot tracking'); if (out) return out;
  }
  // Generic: "set <setting words> to <value>", "turn on/off <setting words>".
  m = request.match(/\b(?:set|change)\s+(?:the\s+)?([a-z][a-z ]*?)\s+(?:setting\s+)?to\s+(.+)$/i);
  if (m) {
    const want = slugify(m[1]);
    const key = Object.keys(spec.settings || {}).find((k) => k === want || slugify(k) === want);
    if (key) {
      const raw = m[2].trim().toLowerCase();
      const old = spec.settings[key];
      const value = typeof old === 'boolean' ? (/^(on|true|yes|enable)/.test(raw) ? true : /^(off|false|no|disable)/.test(raw) ? false : undefined)
        : typeof old === 'number' ? parseThreshold(raw) ?? undefined : m[2].trim();
      if (value !== undefined) { const out = settingPatch(spec, key, value, `Set ${key} to ${String(value)}.`); if (out) return out; }
    }
  }
  m = request.match(/\bturn (on|off)\s+(?:the\s+)?([a-z][a-z ]*)$/i)
    || request.match(/^([a-z][a-z ]*?)\s+(on|band) kar do$/i);
  if (m) {
    const on = /on/i.test(m[1]) || /on/i.test(m[2] || '');
    const words = /^turn/i.test(request.trim()) ? m[2] : m[1];
    const want = slugify(words.replace(/\s+for\s+.*$/i, ''));
    const key = Object.keys(spec.settings || {}).find((k) => typeof spec.settings[k] === 'boolean'
      && (k === want || k.includes(want) || want.includes(k)));
    if (key) { const out = settingPatch(spec, key, on, `${on ? 'Turn on' : 'Turn off'} ${key}.`); if (out) return out; }
  }
  return null;
}

/** Deterministic change proposal. Pure: same request + spec, same answer. */
export function deterministicChange(requestRaw: string, spec: any): ChangeResponse {
  let request = stripSentenceEnd(requestRaw || '');
  const showInList = /(show it in the list|show in (the )?list|list mein bhi dikhao|فہرست میں بھی دکھائیں)/i.test(request);
  const fullRequest = request;
  request = stripSentenceEnd(request.replace(/\s+with options\s+.+$/i, ''));
  if (showInList) request = stripSentenceEnd(request
    .replace(/\s+and show it in the list$/i, '')
    .replace(/\s+aur list mein bhi dikhao$/i, '')
    .replace(/\s+اور فہرست میں بھی دکھائیں$/u, ''));
  if (!request) return question('What would you like to change? For example: "track dye house on products".');
  if (!spec?.key) return question('Which module should I change — Inventory, Sales, Purchasing, Finance or POS?');
  const trap = trapRefusal(request, spec);
  if (trap) return trap;
  // Currency / costing-method switches are a question, never a patch, in any
  // phrasing ("switch currency to USD", "currency AED kar do", "valuation
  // method should be fifo") — not just the setting grammar below. Adding a
  // currency *field* is an ordinary field change and is not caught here.
  {
    const settings = spec.settings || {};
    const r0 = request.toLowerCase();
    if (/\bcurrency\b/.test(r0) && !/\bfield\b/.test(r0)) {
      const key = ['currency', 'base_currency'].find((k) => k in settings);
      const old = key ? settings[key] : undefined;
      const target = request.match(/\b(PKR|USD|AED|SAR|EUR|GBP|INR|QAR|KWD|OMR|BHD)\b/i)?.[1]?.toUpperCase();
      const intent = /\b(change|switch|set|convert|replace|use|badal|kar do|kar dein|should be)\b/.test(r0)
        || (target !== undefined && /\bcurrency\b[^.]{0,20}\b(to|is|=)\b/.test(r0));
      if (intent && target !== undefined && target !== String(old ?? '').toUpperCase())
        return highImpactSettingQuestion(key ?? 'currency', old ?? 'the current currency', target);
      if (/\b(change|switch|convert|badal)\b[^.]{0,30}\bcurrency\b|\bcurrency\b[^.]{0,30}\b(change|switch|convert|badal|kar do|kar dein)\b/.test(r0))
        return question('Changing the currency on a live module would reinterpret every existing amount, so I will not propose it as a simple patch. Has your accountant planned a currency migration with opening balances in the new currency?');
    }
    const costWord = /\bcosting method\b/.test(r0) ? 'costing' : 'valuation';
    const costKey = Object.keys(settings).find((k) => k.includes(costWord) && /(valuation|costing)(_method)?$/.test(k))
      ?? Object.keys(settings).find((k) => /(valuation|costing)(_method)?$/.test(k));
    if (/\b(costing|valuation) method\b/.test(r0)
      && /\b(change|switch|set|convert|use|badal|kar do|kar dein|should be|to)\b/.test(r0)) {
      const target = r0.match(/\b(fifo|lifo|standard|actual|moving[ _]average|weighted[ _]average)\b/)?.[1]?.replace(/ /g, '_');
      const key = costKey ?? (/\bcosting\b/.test(r0) ? 'costing_method' : 'valuation_method');
      if (target && target !== String(settings[key] ?? ''))
        return highImpactSettingQuestion(key, settings[key] ?? 'the current method', target);
      if (!target)
        return question(`Changing the ${key.replace(/_/g, ' ')} would revalue existing stock, so I will not propose it as a simple patch. Has your accountant agreed the changeover date and how existing stock is revalued?`);
    }
  }
  // Never silently patch the head of a huge request and ignore its tail.
  if (request.length > 2000)
    return question('That request is very long — tell me the one change you want first, in a short sentence, and I will propose it for your approval.');
  // One change per proposal: never patch half of a multi-field/multi-entity ask.
  if (/\badd\b[^.]*\bfields\s+(to|on|in|for)\b/i.test(request)
    || /\band\s+(a|an)\s+[^.]*\bfield\b/i.test(request)
    || /\badd\b[^.]*\b(to|on|in|for)\s+([a-z]+)\s+and\s+([a-z]+)\s*$/i.test(request))
    return question('I propose one change at a time so you can approve each — which field should I add first?');
  request = request
    .replace(/\b(do not|don't|dont|never)\s+(delete|remove|drop)\b[^,;]*[,;]?\s*/gi, '')
    .replace(/^[^,;]*\b(delete|remove|hata)\s+mat\s+(karo|karna|karein)\b[^,;]*[,;]?\s*/i, '')
    .trim();
  const r = request.toLowerCase();

  // Rename a label.
  let m = request.match(/\brename\s+(?:the\s+)?(.+?)\s+(?:field\s+)?to\s+(.+)$/i)
    || request.match(/\bchange\s+(?:the\s+)?label\s+(?:of\s+)?(.+?)\s+to\s+(.+)$/i)
    || request.match(/^(.+?)\s+ka\s+(?:naam|label)\s+(.+?)\s+kar\s*do$/i)
    || request.match(/^(.+?)\s+فیلڈ کا نام\s+(.+?)\s+کر دیں$/u);
  if (m) {
    const found = findField(spec, m[1].replace(/\s+field$/i, ''));
    if (!found) return question(`I could not find a "${cleanLabel(m[1])}" field in ${titleCase(spec.key)}. Which field should I rename?`);
    const label = cleanLabel(m[2]);
    return patchOf(spec, `Rename ${found.field.label} to ${label}.`,
      [{ op: 'replace', path: `/entities/${found.entityIndex}/fields/${found.fieldIndex}/label`, value: label }],
      [`"${found.field.label}" becomes "${label}" on ${found.entity.plural || found.entity.label}`, 'Stored values do not change']);
  }

  const settingChange = settingOrApprovalChange(request, spec);
  if (settingChange) return settingChange;

  // Required toggle.
  m = request.match(/\bmake\s+(?:the\s+)?(.+?)\s+(field\s+)?(required|optional|not required)\b/i)
    || request.match(/^(.+?)\s+(?:ko\s+)?(required|optional|lazmi)\s+kar\s*do$/i)
    || request.match(/^(.+?)\s+فیلڈ کو\s+(لازمی|اختیاری)\s+کر دیں$/u);
  if (m) {
    const found = findField(spec, m[1].replace(/\s+field$/i, ''));
    if (!found) return question(`I could not find a "${cleanLabel(m[1])}" field in ${titleCase(spec.key)}. Which field do you mean?`);
    const reqWord = m[3] || m[2];
    const required = (/required|lazmi|لازمی/.test(reqWord)) && !/not required|optional|اختیاری/.test(reqWord);
    return patchOf(spec, `Make ${found.field.label} ${required ? 'required' : 'optional'}.`,
      [{ op: 'required' in found.field ? 'replace' : 'add', path: `/entities/${found.entityIndex}/fields/${found.fieldIndex}/required`, value: required }],
      [`${found.field.label} on ${found.entity.plural || found.entity.label} becomes ${required ? 'required for new records' : 'optional'}`],
      required ? 'medium' : 'low');
  }

  // Hide / show a field (the safe alternative to deleting).
  m = request.match(/\b(hide|show|unhide)\s+(?:the\s+)?(.+?)\s+field\b/i)
    || request.match(/^(.+?)\s+(?:field\s+)?(chhupa|chupa|dikhao)\s+(?:do|dein)$/i);
  if (m) {
    const roman = /chhupa|chupa|dikhao/i.test(m[2]) && !/^(hide|show|unhide)$/i.test(m[1]);
    const found = findField(spec, roman ? m[1] : m[2]);
    if (!found) return question(`I could not find a "${cleanLabel(roman ? m[1] : m[2])}" field in ${titleCase(spec.key)}.`);
    const hidden = roman ? /chhupa|chupa/i.test(m[2]) : m[1].toLowerCase() === 'hide';
    return patchOf(spec, `${hidden ? 'Hide' : 'Show'} the ${found.field.label} field.`,
      [{ op: 'hidden' in found.field ? 'replace' : 'add', path: `/entities/${found.entityIndex}/fields/${found.fieldIndex}/hidden`, value: hidden }],
      [`${found.field.label} is ${hidden ? 'hidden from' : 'shown on'} the ${found.entity.label.toLowerCase()} form; its data is kept`]);
  }

  // New report.
  m = request.match(/\b(?:add|create|make)\s+(?:a\s+|an\s+)?(?:new\s+)?(.+?)\s+report\s*$/i)
    || request.match(/\b(?:add|create|make|new)\s+(?:a\s+|an\s+)?(?:new\s+)?report\s*(?:called|named|for|on|:)?\s*(.+)$/i)
    || request.match(/^(.+?)\s+(?:ki\s+)?report\s+(?:banao|bana do|add karo|chahiye)$/i)
    || request.match(/^(.+?)\s+رپورٹ شامل کر\s*(?:دیں|یں)$/u);
  if (m && !/\bfield\b/.test(r)) {
    const label = cleanLabel(m[1].replace(/\s+report$/i, ''));
    if (!label || label.length < 3) return question('What should the new report show? For example: "add a lots by dye house report".');
    const key = slugify(label);
    if ((spec.reports || []).includes(key)) return question(`You already have a "${label}" report. Should I change what it shows instead?`);
    const op: PatchOp = Array.isArray(spec.reports)
      ? { op: 'add', path: '/reports/-', value: key }
      : { op: 'add', path: '/reports', value: [key] };
    return patchOf(spec, `Add a ${label} report.`, [op], [`New report: ${label}`, 'It appears in Reports after you publish']);
  }

  // Custom entity.
  m = request.match(/\b(?:add|create|make)\s+(?:a\s+|an\s+)?(?:new\s+)?(?:entity|table|record type)\s+(?:called|named|for)?\s*(.+)$/i)
    || request.match(/\b(?:add|create|make)\s+(?:a\s+|an\s+)?(.+?)\s+(?:entity|table)\b/i)
    || request.match(/^(.+?)\s+(?:ke liye\s+)?(?:naya|new)\s+entity\s+(?:banao|add karo)$/i);
  if (m) {
    const label = cleanLabel(m[1].replace(/\s+(entity|table)$/i, ''));
    if (!label || label.length < 3) return question('What should the new record type be called? For example: "create a Vehicles entity".');
    const key = slugify(label).replace(/s$/, '');
    if (entitiesOf(spec).some((e) => e.key === key)) return question(`${titleCase(spec.key)} already has ${label}. Should I add a field to it instead?`);
    const plural = /s$/i.test(label) ? label : `${label}s`;
    const entity = {
      key, label: label.replace(/s$/i, ''), plural, table: 'custom_records', custom: true,
      fields: [
        { key: 'name', label: 'Name', type: 'text', required: true, custom: true },
        { key: 'notes', label: 'Notes', type: 'longtext', custom: true },
      ],
      list: { columns: ['name'], search: ['name'] },
      form: { sections: [{ title: 'Basics', fields: ['name', 'notes'] }] },
    };
    return patchOf(spec, `Add a ${plural} record type.`,
      [{ op: 'add', path: '/entities/-', value: entity }],
      [`New record type: ${plural}, with Name and Notes`, 'It gets its own list, record and form screens'], 'medium');
  }

  // Add field: EN forms.
  m = request.match(/\badd\s+(?:a\s+|an\s+|the\s+)?(?:new\s+)?(?:(required|optional|date|number|numeric|money|text|dropdown|select|bool|boolean|qty)\s+)?(?:field\s+)?(.+?)\s+(?:field\s+)?(?:to|on|in|for)\s+(?:the\s+)?([a-z][a-z ]*?)\s*$/i)
    || request.match(/\badd\s+(?:a\s+|an\s+)?(?:new\s+)?field\s+(?:called|named)?\s*(.+?)\s+(?:to|on|in|for)\s+(?:the\s+)?([a-z][a-z ]*?)\s*$/i);
  if (m) {
    // "add a date of birth field" — the type word is part of the label here.
    const label = /^of\s+/i.test(m[2] ?? '') && m[1] ? `${m[1]} ${m[2]}` : (m[2] ?? m[1]);
    const entityPhrase = (m[3] ?? '').trim();
    const entityWord = findEntity(spec, entityPhrase) || ENTITY_WORDS[entityPhrase.toLowerCase()]
      ? entityPhrase : (entityPhrase.split(/\s+/).pop() || null);
    const typeWord = m[2] ? m[1] : '';
    return addFieldPatch(spec, entityWord, label, `${typeWord || ''} ${fullRequest}`, showInList);
  }
  // Add field: Roman Urdu forms ("products mein dye house field add karo").
  m = request.match(/^(.+?)\s+میں\s+(.+?)\s+فیلڈ شامل کر\s*(?:دیں|یں)$/u);
  if (m) return addFieldPatch(spec, m[1].trim(), m[2], request, showInList);
  m = request.match(/^(.+?)\s+(?:mein|main|par)\s+(.+?)\s+(?:field\s+)?(?:add karo|lagao|daal do|shamil karo)$/i)
    || request.match(/^(.+?)\s+(?:ka\s+)?field\s+(.+?)\s+(?:mein|main)\s+(?:add karo|lagao|daal do)$/i)
    || request.match(/^(.+?)\s+ke liye\s+(.+?)\s+(?:field\s+)?(?:add karo|banao)$/i);
  if (m) {
    const firstIsEntity = !!ENTITY_WORDS[m[1].trim().toLowerCase()] || !!findEntity(spec, m[1].trim());
    return addFieldPatch(spec, firstIsEntity ? m[1].trim() : m[2].trim(), firstIsEntity ? m[2] : m[1], request, showInList);
  }
  // Track X (EN + Roman). "track cost per lot for 3 outside dye houses" -> dye house.
  m = request.match(/\bmujhe\s+(.+?)\s+track\s+karna hai/i) || request.match(/\btrack\s+(?!(?:karna|karo|kar|karna hai)\b)(.+?)(?:\s+(?:on|in|for)\s+(?:the\s+)?([a-z]+))?\s*$/i)
    || request.match(/^(.+?)\s+track\s+(?:karna hai|karo|karna|kar dein)(?:\s+([a-z]+)\s+(?:mein|ke liye))?\s*$/i);
  if (m) {
    let label = m[1].replace(/^(the|a|an|mujhe|hamein)\s+/i, '');
    const dye = label.match(/dye\s*houses?/i);
    const per = label.match(/^(.+?)\s+per\s+(.+)$/i);
    if (dye && per) label = 'dye house';
    else if (per) label = per[1];
    label = label.replace(/\s+for\s+\d+.*$/i, '').replace(/\s+outside\s+/i, ' ');
    const entityWord = m[2] && ENTITY_WORDS[m[2].toLowerCase()] ? m[2]
      : (entitiesOf(spec).some((e) => e.key === 'product') ? 'products' : null);
    return addFieldPatch(spec, entityWord, label, request);
  }
  // Add field paraphrases: need/want/put/give (EN) and chahiye (Roman Urdu).
  m = request.match(/\b(?:i need|we need|i want|we want|put|give)\s+(?:a\s+|an\s+)?(.+?)\s+(?:field|column)\s+(?:on|to|in|for)\s+(?:the\s+)?([a-z][a-z ]*?)\s*$/i)
    || request.match(/\bgive\s+(?:the\s+)?([a-z]+)\s+(?:a\s+|an\s+)?(.+?)\s+(?:field|column)\s*$/i);
  if (m) {
    const giveFirst = /^give\s+(?:the\s+)?[a-z]+\s+(?:a|an)\s+/i.test(request) && !!ENTITY_WORDS[m[1].toLowerCase()];
    return addFieldPatch(spec, giveFirst ? m[1] : m[2].trim(), giveFirst ? m[2] : m[1], request, showInList);
  }
  m = request.match(/^([a-z]+)\s+(?:mein|main|par)\s+(.+?)\s+(?:ka\s+|ki\s+)?(?:field|column)?\s*chahiye$/i);
  if (m && (ENTITY_WORDS[m[1].toLowerCase()] || findEntity(spec, m[1])))
    return addFieldPatch(spec, m[1], m[2].replace(/\s+(ka|ki)$/i, ''), request, showInList);
  // Bare "add field X" / "add X field".
  m = request.match(/\badd\s+(?:a\s+|an\s+)?(?:new\s+)?field\s+(?:called|named)?\s*(.+)$/i)
    || request.match(/\badd\s+(?:a\s+|an\s+)?(.+?)\s+field\s*$/i);
  if (m) return addFieldPatch(spec, null, m[1], request, showInList);

  if (/\b(add|change|make|update|improve|fix)\b/.test(r))
    return question('I want to get this right — what exactly should change? For example: "add a dye house field to products", "make phone required on customers", or "add a stock by warehouse report".');
  return question('I can change this module for you — add a field, rename a label, make a field required, add a report, or create a new record type. What would you like?');
}

/** Allow-list validation for any patch (deterministic or model-made). docs/04 §4. */
export function validatePatch(patch: any, spec: any): string[] {
  const errs: string[] = [];
  if (!patch || typeof patch !== 'object') return ['patch is not an object'];
  if (patch.module !== spec?.key) errs.push(`patch module ${patch.module} does not match ${spec?.key}`);
  if (patch.base_version !== (spec?.version || 1)) errs.push(`base_version ${patch.base_version} does not match current version ${spec?.version || 1}`);
  if (!Array.isArray(patch.ops) || !patch.ops.length) errs.push('patch has no ops');
  if (Array.isArray(patch.ops) && patch.ops.length > 50) errs.push('patch has too many ops');
  if (typeof patch.summary !== 'string' || !patch.summary.trim() || patch.summary.length > 300) errs.push('summary must be short text');
  if (!Array.isArray(patch.diff_plain) || !patch.diff_plain.length || patch.diff_plain.length > 20
    || patch.diff_plain.some((d: any) => typeof d !== 'string' || d.length > 200)) errs.push('diff_plain must be short lines');
  if (!['low', 'medium', 'high'].includes(patch.risk)) errs.push('risk must be low, medium or high');
  const seenFieldKeys = new Set<string>(); const seenReports = new Set<string>();
  const allowed: [RegExp, string[]][] = [
    [/^\/entities\/\d+\/fields\/-$/, ['add']],
    [/^\/entities\/\d+\/fields\/\d+\/(label|help|required|default|options|hidden)$/, ['replace', 'add']],
    [/^\/entities\/\d+\/(list\/(columns|filters|search)(\/-|\/\d+)?|form\/sections(\/\d+\/fields(\/-|\/\d+)?)?)$/, ['add', 'replace', 'remove']],
    [/^\/entities\/-$/, ['add']],
    [/^\/rules\/(-|\d+)$/, ['add', 'replace', 'remove']],
    [/^\/workflows\/\d+\/(states|transitions)\/-$/, ['add']],
    [/^\/settings\/[^/]+$/, ['replace']],
    [/^\/reports(\/-)?$/, ['add']],
  ];
  for (const op of patch.ops || []) {
    const hit = allowed.find(([re, ops]) => re.test(op.path || '') && ops.includes(op.op));
    if (!hit) { errs.push(`op ${op.op} ${op.path} is outside the allow-list`); continue; }
    // Index bounds + no wiping a whole list/form structure in one op.
    const entIdx = op.path.match(/^\/entities\/(\d+)\//);
    if (entIdx && !entitiesOf(spec)[Number(entIdx[1])]) errs.push(`entity index ${entIdx[1]} does not exist`);
    const fldIdx = op.path.match(/^\/entities\/(\d+)\/fields\/(\d+)\//);
    if (fldIdx && !(entitiesOf(spec)[Number(fldIdx[1])]?.fields || [])[Number(fldIdx[2])])
      errs.push(`field index ${fldIdx[2]} does not exist`);
    if (op.op === 'remove' && /\/(columns|filters|search|sections)$/.test(op.path))
      errs.push(`op remove ${op.path} would wipe the whole structure`);
    if (/^\/entities\/\d+\/fields\/-$/.test(op.path)) {
      const v = op.value || {};
      if (v.custom !== true) errs.push('added fields must be custom: true');
      if (!/^[a-z][a-z0-9_]{0,39}$/.test(v.key || '')) errs.push(`field key ${v.key} is not snake_case`);
      if (RESERVED_FIELD_KEYS.includes(v.key)) errs.push(`field key ${v.key} is reserved`);
      if (typeof v.label !== 'string' || !v.label.trim() || v.label.length > 60) errs.push('field label must be short text');
      if (v.system) errs.push('added fields cannot be system fields');
      const ei = Number(op.path.split('/')[2]);
      if ((entitiesOf(spec)[ei]?.fields || []).some((f: any) => f.key === v.key)) errs.push(`field ${v.key} already exists`);
      if (seenFieldKeys.has(`${ei}:${v.key}`)) errs.push(`field ${v.key} is added twice in one patch`);
      seenFieldKeys.add(`${ei}:${v.key}`);
      const FIELD_TYPES = ['text', 'longtext', 'number', 'qty', 'money', 'date', 'bool', 'select', 'ref', 'email', 'phone', 'ntn', 'cnic'];
      if (!FIELD_TYPES.includes(v.type)) errs.push(`field type ${v.type} is not allowed`);
      if (v.type === 'ref') {
        const knownRefs = new Set([...Object.values(ENTITY_WORDS).map((e) => e.key), ...entitiesOf(spec).map((e: any) => e.key)]);
        if (!knownRefs.has(v.ref)) errs.push(`field ref ${v.ref} is not a known entity`);
      }
      if (v.type === 'select' && (!Array.isArray(v.options) || !v.options.length || v.options.length > 50
        || v.options.some((o: any) => typeof o !== 'string' || o.length > 60))) errs.push('select fields need short text options');
      if ('required' in v && typeof v.required !== 'boolean') errs.push('field required must be a boolean');
    }
    if (op.path === '/entities/-') {
      const v = op.value || {};
      if (v.custom !== true) errs.push('added entities must be custom: true');
      if (!/^[a-z][a-z0-9_]{0,39}$/.test(v.key || '') || RESERVED_FIELD_KEYS.includes(v.key)) errs.push(`entity key ${v.key} is not allowed`);
      if (entitiesOf(spec).some((e: any) => e.key === v.key)) errs.push(`entity ${v.key} already exists`);
      if (typeof v.label !== 'string' || !v.label.trim() || v.label.length > 60) errs.push('entity label must be short text');
      if (v.table && v.table !== 'custom_records') errs.push('added entities must use custom_records');
      const fields = Array.isArray(v.fields) ? v.fields : [];
      if (!Array.isArray(v.fields) || fields.length > 50) errs.push('entity fields must be a short list');
      const keys = new Set<string>();
      for (const f of fields) {
        if (f?.system || f?.custom !== true) errs.push('entity fields must be custom, never system');
        if (!/^[a-z][a-z0-9_]{0,39}$/.test(f?.key || '') || RESERVED_FIELD_KEYS.includes(f?.key)) errs.push(`entity field key ${f?.key} is not allowed`);
        if (keys.has(f?.key)) errs.push(`entity field ${f?.key} is duplicated`);
        keys.add(f?.key);
      }
    }
    if (/^\/reports/.test(op.path)) {
      const values = Array.isArray(op.value) ? op.value : [op.value];
      for (const value of values) {
        if (typeof value !== 'string' || !/^[a-z][a-z0-9_]{0,59}$/.test(value)) errs.push(`report key ${String(value)} is not snake_case`);
        else if ((spec?.reports || []).includes(value) || seenReports.has(value)) errs.push(`report ${value} already exists`);
        seenReports.add(String(value));
      }
    }
    if (/^\/rules\//.test(op.path) && op.op !== 'remove') {
      const then = op.value?.then ?? op.value?.action;
      const actions = Array.isArray(then) ? then.flatMap((t: any) => t && typeof t === 'object' ? Object.keys(t) : [t])
        : then && typeof then === 'object' ? Object.keys(then) : typeof then === 'string' ? [then] : [];
      for (const a of actions)
        if (!['require_approval', 'notify', 'set_default', 'block_if'].includes(a)) errs.push(`rule action ${a} is not allowed`);
      if (!actions.length) errs.push('rule needs an allowed action');
      const approver = then && typeof then === 'object' && !Array.isArray(then) ? then.require_approval : undefined;
      if (approver !== undefined && !['owner', 'manager'].includes(approver))
        errs.push(`approval must go to owner or manager, not ${String(approver)}`);
    }
    const prop = op.path.match(/^\/entities\/\d+\/fields\/\d+\/(help|required|default|options|hidden)$/)?.[1];
    if (prop === 'required' || prop === 'hidden') {
      if (typeof op.value !== 'boolean') errs.push(`${prop} must be a boolean`);
    } else if (prop === 'help') {
      if (typeof op.value !== 'string' || op.value.length > 200) errs.push('help must be short text');
    } else if (prop === 'options') {
      if (!Array.isArray(op.value) || op.value.length > 50
        || op.value.some((o: any) => typeof o !== 'string' || o.length > 60)) errs.push('options must be short text values');
    } else if (prop === 'default') {
      if (!(op.value === null || ['string', 'number', 'boolean'].includes(typeof op.value))
        || (typeof op.value === 'string' && op.value.length > 200)
        || (typeof op.value === 'number' && !Number.isFinite(op.value))) errs.push('default must be a simple value');
    }
    if (/^\/entities\/\d+\/fields\/\d+\/label$/.test(op.path)
      && (typeof op.value !== 'string' || !op.value.trim() || op.value.length > 60)) errs.push('label must be short text');
    if (/^\/settings\//.test(op.path)) {
      const key = op.path.split('/')[2];
      const old = spec?.settings?.[key];
      if (!Object.prototype.hasOwnProperty.call(spec?.settings || {}, key)) errs.push(`setting ${key} does not exist`);
      else if (isHighImpactSetting(key) && op.value !== old)
        errs.push(`setting ${key} cannot be changed by patch on a live module; ask a question instead`);
      else if (typeof op.value !== typeof old) errs.push(`setting ${key} must stay a ${typeof old}`);
      else if (typeof op.value === 'number' && !Number.isFinite(op.value)) errs.push(`setting ${key} must be a finite number`);
    }
  }
  return errs;
}

export const CHANGE_RESPONSE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['patch', 'question', 'refuse'] },
    question: { type: 'string' }, reason: { type: 'string' },
    patch: {
      type: 'object',
      properties: {
        module: { type: 'string' }, base_version: { type: 'integer' }, summary: { type: 'string' },
        ops: { type: 'array', items: { type: 'object', properties: { op: { type: 'string' }, path: { type: 'string' }, value: {} }, required: ['op', 'path'] } },
        diff_plain: { type: 'array', items: { type: 'string' } },
        risk: { type: 'string', enum: ['low', 'medium', 'high'] },
      },
      required: ['module', 'base_version', 'summary', 'ops', 'diff_plain', 'risk'],
    },
  },
  required: ['kind'],
};

// Spec-slice change prompt: identical to packages/training/src/prompts.ts
// (duplicated to avoid an agents->training dependency; keep in sync). The
// full-spec version pushed ~21% of training rows past 4,096 tokens.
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
function relevantEntityIndices(spec: any, request?: string): number[] {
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
function changeSpecSlice(spec: any, request?: string): string {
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


export interface ProposeChangeOpts { store?: any; ctx?: any; useModel?: boolean; timeoutMs?: number; fetchFn?: typeof fetch }

/** Full change agent: deterministic first, model only to settle a question. */
export async function proposeChange(request: string, spec: any, opts: ProposeChangeOpts = {}): Promise<ChangeResponse> {
  const deterministic = deterministicChange(request, spec);
  if (deterministic.kind !== 'question' || opts.useModel === false || !modelConfigured()) return deterministic;
  try {
    const { data } = await callJson<any>({
      model: 'builder', agent: 'change', temperature: 0.1, timeoutMs: opts.timeoutMs ?? 15000,
      system: changeSystemPrompt(spec, request), messages: [{ role: 'user', content: request }],
      schema: CHANGE_RESPONSE_JSON_SCHEMA, store: opts.store, ctx: opts.ctx, fetchFn: opts.fetchFn,
    });
    if (data?.kind === 'patch') {
      const errs = validatePatch(data.patch, spec);
      if (!errs.length) return { kind: 'patch', patch: data.patch };
      return deterministic; // model patch failed the guard: ask, never apply
    }
    if (data?.kind === 'refuse' && data.reason) return refuse(String(data.reason));
    if (data?.kind === 'question' && data.question) return question(String(data.question));
    return deterministic;
  } catch { return deterministic; }
}
export const changeAgent = proposeChange;
