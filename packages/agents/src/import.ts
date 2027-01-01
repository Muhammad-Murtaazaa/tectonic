/**
 * Import agent (docs/06 §6, FR7): CSV parse -> header mapping (EN/Urdu/Roman
 * synonyms) -> transforms -> per-row validation -> rows created through the
 * product insert, errors reported per row (500 rows, 3 bad -> 497 created).
 */
import { can } from '../../core/src/permissions';
import { audit } from '../../core/src/audit';
import { err } from '../../core/src/errors';
import { toMinor, qty as roundQty } from '../../core/src/money';
import type { Ctx } from '../../core/src/types';

export interface MappingEntry { source: string; field: string; transform?: string }
export interface ImportMapping {
  entity: string; mapping: MappingEntry[]; unmapped: string[];
  new_fields_suggested: { key: string; label: string; type: string }[];
}
export interface RowError { row: number; index: number; reason: string; message: string; fields?: Record<string, string> }
export interface ImportResult {
  importId?: string; entity: string; total: number; created: number; failed: number;
  errors: RowError[]; createdIds: string[]; mapping: ImportMapping;
}

/* ---------------- CSV ---------------- */

export function parseCsv(text: string): { headers: string[]; rows: Record<string, string>[]; rawRows: string[][] } {
  const src = String(text || '').replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] || '';
  const delimiter = ['\t', ';', ','].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  const table: string[][] = [];
  let row: string[] = []; let cell = ''; let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) table.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) table.push(row);
  if (!table.length) return { headers: [], rows: [], rawRows: [] };
  const headers = table[0].map((h) => h.trim());
  const rawRows = table.slice(1);
  const rows = rawRows.map((cells) => Object.fromEntries(headers.map((h, i) => [h, (cells[i] ?? '').trim()])));
  return { headers, rows, rawRows };
}

/* ---------------- header mapping ---------------- */

const norm = (s: string) => s.toLowerCase().trim().replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ');

/** field -> synonyms (EN, Roman Urdu, Urdu script). Order matters: specific first. */
const SYNONYMS: Record<string, { field: string; transform?: string; words: string[] }[]> = {
  product: [
    { field: 'sku', words: ['sku', 'item code', 'product code', 'code', 'کوڈ', 'آئٹم کوڈ'] },
    { field: 'barcode', words: ['barcode', 'bar code', 'بار کوڈ'] },
    { field: 'name', words: ['item name', 'product name', 'name', 'item', 'product', 'naam', 'نام', 'چیز', 'آئٹم کا نام'] },
    { field: 'category', words: ['category', 'type', 'group', 'qisam', 'قسم', 'کیٹیگری'] },
    { field: 'baseUom', words: ['base uom', 'uom', 'unit', 'units', 'ikai', 'اکائی', 'یونٹ'] },
    { field: 'salePriceMinor', transform: 'parse_money', words: ['sale price', 'selling price', 'price', 'rate', 'qeemat', 'قیمت', 'فروخت قیمت', 'farokht qeemat'] },
    { field: 'costMinor', transform: 'parse_money', words: ['cost price', 'purchase price', 'cost', 'khareed qeemat', 'خرید قیمت', 'لاگت'] },
    { field: 'openingQty', transform: 'parse_qty', words: ['opening stock', 'opening qty', 'stock qty', 'stock', 'quantity', 'qty', 'miqdar', 'مقدار', 'اسٹاک'] },
    { field: 'reorderPoint', transform: 'parse_qty', words: ['reorder point', 'reorder at', 'reorder', 'min stock', 'kam se kam stock', 'کم از کم اسٹاک'] },
    { field: 'reorderQty', transform: 'parse_qty', words: ['reorder qty', 'reorder quantity'] },
    { field: 'taxRate', transform: 'parse_qty', words: ['tax rate', 'tax %', 'gst', 'sales tax', 'ٹیکس'] },
    { field: 'supplier', words: ['supplier', 'vendor', 'سپلائر'] },
  ],
  customer: [
    { field: 'code', words: ['code', 'customer code', 'کوڈ'] },
    { field: 'name', words: ['customer name', 'name', 'naam', 'نام', 'گاہک'] },
    { field: 'phone', words: ['phone', 'mobile', 'whatsapp', 'فون', 'موبائل'] },
    { field: 'email', words: ['email', 'ای میل'] },
    { field: 'ntn', words: ['ntn', 'cnic', 'این ٹی این'] },
    { field: 'address', words: ['address', 'pata', 'پتہ'] },
    { field: 'creditLimitMinor', transform: 'parse_money', words: ['credit limit', 'udhaar limit', 'ادھار'] },
    { field: 'paymentTermsDays', transform: 'parse_qty', words: ['payment terms', 'terms days', 'credit days'] },
  ],
  supplier: [
    { field: 'code', words: ['code', 'supplier code', 'کوڈ'] },
    { field: 'name', words: ['supplier name', 'name', 'naam', 'نام'] },
    { field: 'phone', words: ['phone', 'mobile', 'فون'] },
    { field: 'email', words: ['email'] },
    { field: 'ntn', words: ['ntn'] },
    { field: 'address', words: ['address', 'pata', 'پتہ'] },
  ],
};

export function mapHeaders(headers: string[], entity = 'product'): ImportMapping {
  const table = SYNONYMS[entity] || SYNONYMS.product;
  const mapping: MappingEntry[] = []; const unmapped: string[] = []; const used = new Set<string>();
  for (const header of headers) {
    const h = norm(header);
    // Exact field-name match first (already-mapped rows), then synonyms.
    let hit = table.find((t) => !used.has(t.field) && (norm(t.field) === h || h === t.field.toLowerCase()));
    if (!hit) hit = table.find((t) => !used.has(t.field) && t.words.some((w) => norm(w) === h));
    if (!hit) hit = table.find((t) => !used.has(t.field) && t.words.some((w) => h.includes(norm(w)) && norm(w).length > 2));
    if (hit) { used.add(hit.field); mapping.push({ source: header, field: hit.field, ...(hit.transform ? { transform: hit.transform } : {}) }); }
    else unmapped.push(header);
  }
  return { entity, mapping, unmapped, new_fields_suggested: [] };
}
export const suggestMapping = mapHeaders;
export const mapImportHeaders = mapHeaders;

/* ---------------- transforms ---------------- */

export function parseMoney(value: any): number {
  if (typeof value === 'number') return toMinor(value);
  const cleaned = String(value ?? '').replace(/pkr|rs\.?|روپے/gi, '').replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) throw new Error(`"${value}" is not a valid amount`);
  return toMinor(n);
}
export function parseQty(value: any): number {
  if (typeof value === 'number') return roundQty(value);
  // Accept "170 kg", "18%" style cells: strip a trailing unit/percent.
  const cleaned = String(value ?? '').replace(/,/g, '').trim().replace(/%$/, '').replace(/\s*[A-Za-z]+$/, '').trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) throw new Error(`"${value}" is not a valid quantity`);
  return roundQty(n);
}
export function parseDate(value: any, order: 'dmy' | 'mdy' = 'dmy'): string {
  const s = String(value ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  if (!m) throw new Error(`"${value}" is not a valid date`);
  const [a, b] = [Number(m[1]), Number(m[2])];
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const [day, month] = order === 'dmy' ? [a, b] : [b, a];
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day)
    throw new Error(`"${value}" is not a real calendar date`);
  return d.toISOString().slice(0, 10);
}
export function splitUom(value: any): { qty: number; uom: string } {
  const m = String(value ?? '').trim().match(/^([\d.,]+)\s*([A-Za-z]+)?$/);
  if (!m) throw new Error(`"${value}" is not a quantity with a unit`);
  return { qty: parseQty(m[1]), uom: (m[2] || 'pcs').toLowerCase() };
}

export function applyTransform(value: any, transform?: string): any {
  if (value === undefined || value === null || value === '') return value;
  switch (transform) {
    case 'trim': return String(value).trim();
    case 'upper': return String(value).trim().toUpperCase();
    case 'lower': return String(value).trim().toLowerCase();
    case 'parse_money': return parseMoney(value);
    case 'parse_qty': return parseQty(value);
    case 'parse_date_dmy': return parseDate(value, 'dmy');
    case 'parse_date_mdy': return parseDate(value, 'mdy');
    case 'split_uom': return splitUom(value);
    default: return typeof value === 'string' ? value.trim() : value;
  }
}

/** Apply a mapping to one source row -> target-field object (throws on bad values). */
export function transformRow(row: Record<string, any>, mapping: ImportMapping): Record<string, any> {
  const out: Record<string, any> = {};
  for (const entry of mapping.mapping) {
    const raw = row[entry.source];
    if (raw === undefined || raw === null || raw === '') continue;
    out[entry.field] = entry.transform === 'parse_money' && typeof raw === 'number' && /Minor$/.test(entry.field)
      ? Math.round(raw) : applyTransform(raw, entry.transform);
  }
  // Carry unmapped columns into custom so nothing is silently lost.
  const custom: Record<string, any> = {};
  for (const source of mapping.unmapped) if (row[source] !== undefined && row[source] !== '') custom[source] = row[source];
  if (Object.keys(custom).length) out.custom = custom;
  return out;
}

/* ---------------- product import ---------------- */

function validateProduct(data: Record<string, any>, seenSkus: Set<string>): Record<string, string> {
  const fields: Record<string, string> = {};
  if (!data.name || !String(data.name).trim()) fields.name = 'Name is required';
  if (data.name && String(data.name).length > 200) fields.name = 'Name is too long';
  if (!data.sku || !String(data.sku).trim()) fields.sku = 'SKU is required';
  else if (String(data.sku).trim().length > 64) fields.sku = 'SKU is too long';
  else if (seenSkus.has(String(data.sku).trim().toLowerCase())) fields.sku = `SKU ${data.sku} already exists`;
  for (const f of ['salePriceMinor', 'costMinor'] as const)
    if (data[f] !== undefined && (!Number.isFinite(data[f]) || data[f] < 0)) fields[f] = 'Price cannot be negative';
  for (const f of ['openingQty', 'reorderPoint', 'reorderQty'] as const)
    if (data[f] !== undefined && (!Number.isFinite(data[f]) || data[f] < 0)) fields[f] = 'Quantity cannot be negative';
  if (data.taxRate !== undefined && (data.taxRate < 0 || data.taxRate > 100)) fields.taxRate = 'Tax rate must be between 0 and 100';
  return fields;
}

export interface ImportOpts { mapping?: ImportMapping | Record<string, string>; headers?: string[]; entity?: string; fileId?: string; source?: string }

/** Accept either an ImportMapping or a plain header->field record (import UI). */
export function normalizeMapping(mapping: any, headers: string[] = []): ImportMapping {
  if (mapping && Array.isArray(mapping.mapping)) {
    const ALLOWED = new Set(['sku', 'barcode', 'name', 'category', 'baseUom', 'salePriceMinor',
      'costMinor', 'openingQty', 'reorderPoint', 'reorderQty', 'taxRate', 'supplier']);
    const usedFields = new Set<string>(); const clean: MappingEntry[] = [];
    for (const e of mapping.mapping) {
      if (!e || !ALLOWED.has(e.field) || usedFields.has(e.field)) continue;
      usedFields.add(e.field); clean.push(e);
    }
    const mapped = new Set(clean.map((e) => e.source));
    return { ...mapping, mapping: clean,
      unmapped: [...new Set([...(mapping.unmapped || []), ...headers.filter((h) => !mapped.has(h))])] };
  }
  if (mapping && typeof mapping === 'object') {
    const alias: Record<string, { field: string; transform?: string }> = {
      salePrice: { field: 'salePriceMinor', transform: 'parse_money' },
      cost: { field: 'costMinor', transform: 'parse_money' },
      price: { field: 'salePriceMinor', transform: 'parse_money' },
      qty: { field: 'openingQty', transform: 'parse_qty' },
      stock: { field: 'openingQty', transform: 'parse_qty' },
    };
    const ALLOWED = new Set(['sku', 'barcode', 'name', 'category', 'baseUom', 'salePriceMinor',
      'costMinor', 'openingQty', 'reorderPoint', 'reorderQty', 'taxRate', 'supplier']);
    const entries: MappingEntry[] = []; const usedFields = new Set<string>();
    for (const [source, field] of Object.entries(mapping).filter(([, v]) => v) as any[]) {
      const a = alias[field];
      const target = a?.field || field;
      // Dangerous/unknown targets (tenantId, id, __proto__, ...) and duplicate
      // targets fall back to unmapped -> custom, never silently overwrite.
      if (!ALLOWED.has(target) || usedFields.has(target)) continue;
      usedFields.add(target);
      // Rows already converted to minor units must not be re-multiplied.
      entries.push({ source, field: target, ...(a?.transform && !/Minor$/.test(source) ? { transform: a.transform } : {}) });
    }
    const mapped = new Set(entries.map((e) => e.source));
    return { entity: 'product', mapping: entries, unmapped: headers.filter((h) => !mapped.has(h)), new_fields_suggested: [] };
  }
  return mapHeaders(headers, 'product');
}

/**
 * Create products row by row. Bad rows are reported, never abort the batch:
 * 500 rows with 3 bad ones creates 497 and reports the 3 (FR7 acceptance).
 */
export function importProducts(store: any, ctx: Ctx, rowsIn: Record<string, any>[], opts: ImportOpts = {}): ImportResult {
  if (!can(ctx, 'inventory', 'create') && !can(ctx, 'inventory.product', 'create'))
    throw err('FORBIDDEN', "You don't have access to Inventory. Ask the owner for access.");
  const rows = Array.isArray(rowsIn) ? rowsIn : [];
  const headers = opts.headers || (rows.length ? Object.keys(rows[0]) : []);
  const mapping = normalizeMapping(opts.mapping, headers);
  const existing = (store.data.products || []).filter((p: any) => p.tenantId === ctx.tenantId);
  const seenSkus = new Set<string>(existing.map((p: any) => String(p.sku || '').toLowerCase()).filter(Boolean));
  const tenantWarehouses = (store.data.warehouses || []).filter((w: any) => w.tenantId === ctx.tenantId && w.status !== 'archived');
  let warehouse = tenantWarehouses.find((w: any) => w.isDefault) || tenantWarehouses[0] || null;
  // Opening stock must land in an explicit warehouse, never the no-warehouse
  // pool (stock issue/adjust without a warehouse only drains that pool).
  const ensureWarehouse = () => warehouse ??= store.insert('warehouses', {
    tenantId: ctx.tenantId, name: 'Main warehouse', code: 'WH-MAIN',
    locationId: null, isDefault: true, status: 'active', createdBy: ctx.userId,
  });
  const errors: RowError[] = []; const createdIds: string[] = [];

  rows.forEach((row, index) => {
    try {
      const data = transformRow(row, mapping);
      const fields = validateProduct(data, seenSkus);
      if (Object.keys(fields).length) {
        const reason = Object.values(fields).join('; ');
        errors.push({ row: index + 1, index, reason, message: reason, fields });
        return;
      }
      const sku = String(data.sku).trim();
      const product = store.insert('products', {
        tenantId: ctx.tenantId, sku, name: String(data.name).trim(),
        category: data.category || 'General', baseUom: data.baseUom || 'pcs',
        barcode: data.barcode || null,
        salePriceMinor: data.salePriceMinor ?? 0, costMinor: data.costMinor ?? 0,
        reorderPoint: data.reorderPoint ?? 0, reorderQty: data.reorderQty ?? 0,
        trackLots: false, taxRate: data.taxRate ?? 0, status: 'active',
        custom: data.custom || {}, createdBy: ctx.userId,
      });
      seenSkus.add(sku.toLowerCase());
      createdIds.push(product.id);
      if (data.openingQty > 0) {
        const wh = ensureWarehouse();
        store.insert('stockLevels', {
          tenantId: ctx.tenantId, productId: product.id, warehouseId: wh.id,
          qty: data.openingQty, qtyOnHand: data.openingQty, onHand: data.openingQty,
          avgCostMinor: product.costMinor,
        });
        store.insert('stockMoves', {
          tenantId: ctx.tenantId, productId: product.id, warehouseId: wh.id,
          kind: 'opening', qty: data.openingQty, unitCostMinor: product.costMinor,
          sourceType: 'import', sourceId: product.id,
        });
      }
    } catch (e: any) {
      errors.push({ row: index + 1, index, reason: e?.message || 'Row could not be imported', message: e?.message || 'Row could not be imported' });
    }
  });

  const record = store.insert('imports', {
    tenantId: ctx.tenantId, entity: 'product', fileId: opts.fileId || null, source: opts.source || 'csv',
    total: rows.length, created: createdIds.length, failed: errors.length,
    errors, mapping, status: errors.length ? 'completed_with_errors' : 'completed', createdBy: ctx.userId,
  });
  audit(store, ctx, 'import.products', 'import', record.id, null,
    { total: rows.length, created: createdIds.length, failed: errors.length });
  return { importId: record.id, entity: 'product', total: rows.length, created: createdIds.length, failed: errors.length, errors, createdIds, mapping };
}

/** Preview only: mapping + transformed rows + per-row problems, nothing created. */
export function previewImport(csvText: string, entity = 'product') {
  const { headers, rows } = parseCsv(csvText);
  const mapping = mapHeaders(headers, entity);
  const seenSkus = new Set<string>();
  const preview = rows.slice(0, 20).map((row, index) => {
    try {
      const data = transformRow(row, mapping);
      const fields = entity === 'product' ? validateProduct(data, seenSkus) : {};
      if (data.sku) seenSkus.add(String(data.sku).trim().toLowerCase());
      return { row: index + 1, data, errors: Object.values(fields) };
    } catch (e: any) { return { row: index + 1, data: {}, errors: [e?.message || 'Bad row'] }; }
  });
  return { entity, headers, mapping, totalRows: rows.length, preview, rows };
}

export function importCsv(store: any, ctx: Ctx, csvText: string, entity = 'product', opts: ImportOpts = {}): ImportResult {
  if (entity !== 'product') throw err('VALIDATION', `Importing ${entity} is not ready yet. Products import is available now.`);
  const { headers, rows } = parseCsv(csvText);
  if (!headers.length) throw err('VALIDATION', 'That file looks empty. Upload a CSV with a header row.');
  return importProducts(store, ctx, rows, { ...opts, headers, mapping: opts.mapping ? normalizeMapping(opts.mapping, headers) : mapHeaders(headers, entity) });
}
