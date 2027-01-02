import { audit } from '../audit';
import { err } from '../errors';
import { can, requireCan } from '../permissions';
import type { Store } from '../store';
import type { Ctx } from '../types';
import { member } from './workspace.actions';

/**
 * Customization: document templates (letterheads), form field rules and
 * per-member appearance. Reading is open to members (anyone who can print an
 * invoice needs its template); changing tenant-wide settings needs settings.edit.
 */

const tenantOf = (store: Store, ctx: Ctx): any => {
  const t = store.all('tenants').find((x: any) => x.id === ctx.tenantId);
  if (!t) throw err('NOT_FOUND', 'Workspace not found');
  return t;
};
const HEX = /^#[0-9a-fA-F]{6}$/;
const str = (v: unknown, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);

/* ---------------- document templates ---------------- */

export const DOC_TYPES = ['invoice', 'quote', 'purchaseOrder'] as const;
export const DOC_LAYOUTS = ['classic', 'modern', 'bold', 'minimal'] as const;
export const DOC_FONTS = ['Inter', 'Instrument Sans', 'Georgia', 'IBM Plex Mono', 'Noto Nastaliq Urdu'] as const;
export const HEADER_FIELDS = ['address', 'phone', 'email', 'website', 'ntn', 'strn'] as const;
export const LINE_COLUMNS = ['sku', 'qty', 'rate', 'discount', 'tax', 'amount'] as const;

export const DEFAULT_DOCUMENTS = {
  layout: 'modern' as (typeof DOC_LAYOUTS)[number],
  accent: '#5FC21F',
  font: 'Inter' as (typeof DOC_FONTS)[number],
  paper: 'A4' as 'A4' | 'Letter' | 'A5',
  margins: 'normal' as 'narrow' | 'normal' | 'wide',
  logoPosition: 'left' as 'left' | 'center' | 'right',
  showLogo: true,
  headerFields: ['address', 'phone', 'email', 'ntn'] as string[],
  columns: ['qty', 'rate', 'tax', 'amount'] as string[],
  titles: { invoice: 'Tax invoice', quote: 'Quotation', purchaseOrder: 'Purchase order' } as Record<string, string>,
  footer: 'Thank you for your business.',
  terms: 'Payment due within the agreed terms. Please quote the invoice number with your payment.',
  bank: '',
  showSignature: true,
  signatureLabel: 'Authorised signatory',
  watermark: true,
  showBalance: true,
};
export type DocumentSettings = typeof DEFAULT_DOCUMENTS;

export function readDocuments(t: any): DocumentSettings {
  const saved = t.settings?.documents || {};
  const b = t.settings?.branding || {};
  return { ...DEFAULT_DOCUMENTS, ...(b.logoUrl ? {} : {}), ...saved, titles: { ...DEFAULT_DOCUMENTS.titles, ...(saved.titles || {}) } };
}
function documentsGet(store: Store, ctx: Ctx) {
  member(ctx);
  const t = tenantOf(store, ctx);
  const b = t.settings?.branding || {};
  return {
    canEdit: can(ctx, 'settings', 'edit'),
    documents: readDocuments(t),
    company: { name: b.displayName || t.name, logoUrl: b.logoUrl || '', ...(t.settings?.company || {}) },
  };
}
function documentsUpdate(store: Store, ctx: Ctx, input: any = {}) {
  requireCan(ctx, 'settings', 'edit');
  const t = tenantOf(store, ctx);
  const cur = readDocuments(t);
  if (input.accent !== undefined && !HEX.test(String(input.accent))) throw err('VALIDATION', 'Accent must be a colour like #5FC21F', { accent: 'Use #RRGGBB' });
  const next: DocumentSettings = {
    layout: oneOf(input.layout, DOC_LAYOUTS, cur.layout),
    accent: input.accent !== undefined ? String(input.accent).toUpperCase() : cur.accent,
    font: oneOf(input.font, DOC_FONTS, cur.font),
    paper: oneOf(input.paper, ['A4', 'Letter', 'A5'] as const, cur.paper),
    margins: oneOf(input.margins, ['narrow', 'normal', 'wide'] as const, cur.margins),
    logoPosition: oneOf(input.logoPosition, ['left', 'center', 'right'] as const, cur.logoPosition),
    showLogo: bool(input.showLogo, cur.showLogo),
    headerFields: Array.isArray(input.headerFields) ? input.headerFields.filter((f: string) => (HEADER_FIELDS as readonly string[]).includes(f)) : cur.headerFields,
    columns: Array.isArray(input.columns) ? input.columns.filter((f: string) => (LINE_COLUMNS as readonly string[]).includes(f)) : cur.columns,
    titles: { ...cur.titles, ...Object.fromEntries(DOC_TYPES.map((d) => [d, str(input.titles?.[d], 40) || cur.titles[d]!])) },
    footer: str(input.footer, 300) ?? cur.footer,
    terms: str(input.terms, 1200) ?? cur.terms,
    bank: str(input.bank, 400) ?? cur.bank,
    showSignature: bool(input.showSignature, cur.showSignature),
    signatureLabel: str(input.signatureLabel, 60) ?? cur.signatureLabel,
    watermark: bool(input.watermark, cur.watermark),
    showBalance: bool(input.showBalance, cur.showBalance),
  };
  if (!next.columns.includes('amount')) next.columns.push('amount');
  const before = t.settings?.documents || null;
  t.settings = { ...(t.settings || {}), documents: next };
  t.updatedAt = new Date().toISOString();
  audit(store, ctx, 'settings.updateDocuments', 'tenant', t.id, before, next);
  return documentsGet(store, ctx);
}

/* ---------------- form field rules ---------------- */

export const FORM_FIELDS: Record<string, { key: string; label: string; locked?: boolean }[]> = {
  customer: [
    { key: 'name', label: 'Customer name', locked: true }, { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' },
    { key: 'ntn', label: 'NTN' }, { key: 'city', label: 'City' }, { key: 'address', label: 'Address' },
    { key: 'creditLimitMinor', label: 'Credit limit' }, { key: 'paymentTermsDays', label: 'Payment terms' }, { key: 'status', label: 'Status' },
  ],
  product: [
    { key: 'name', label: 'Name', locked: true }, { key: 'sku', label: 'SKU', locked: true }, { key: 'barcode', label: 'Barcode' },
    { key: 'category', label: 'Category' }, { key: 'kind', label: 'Kind' }, { key: 'baseUom', label: 'Unit' },
    { key: 'salePrice', label: 'Sale price' }, { key: 'cost', label: 'Cost' }, { key: 'taxRate', label: 'Tax rate' },
    { key: 'reorderPoint', label: 'Reorder point' }, { key: 'status', label: 'Status' },
  ],
};
export interface FieldRule { hidden?: boolean; required?: boolean; label?: string }
export function readForms(t: any): Record<string, Record<string, FieldRule>> {
  return t.settings?.forms || {};
}
function formsGet(store: Store, ctx: Ctx) {
  member(ctx);
  return { canEdit: can(ctx, 'settings', 'edit'), fields: FORM_FIELDS, rules: readForms(tenantOf(store, ctx)) };
}
function formsUpdate(store: Store, ctx: Ctx, input: any = {}) {
  requireCan(ctx, 'settings', 'edit');
  const form = String(input.form || '');
  const fields = FORM_FIELDS[form];
  if (!fields) throw err('VALIDATION', 'Unknown form', { form: 'Unknown form' });
  const rules: Record<string, FieldRule> = {};
  for (const f of fields) {
    const r = input.rules?.[f.key] || {};
    const rule: FieldRule = {};
    if (!f.locked && r.hidden === true) rule.hidden = true;
    if (r.required === true && !rule.hidden) rule.required = true;
    const label = str(r.label, 40);
    if (label && label !== f.label) rule.label = label;
    if (Object.keys(rule).length) rules[f.key] = rule;
  }
  const t = tenantOf(store, ctx);
  const before = readForms(t)[form] || null;
  t.settings = { ...(t.settings || {}), forms: { ...readForms(t), [form]: rules } };
  audit(store, ctx, 'settings.updateForms', 'tenant', t.id, before, rules);
  return formsGet(store, ctx);
}
/** Throws when a field the workspace made required is empty. Used by the services that save those forms. */
export function enforceRequired(store: Store, ctx: Ctx, form: string, values: Record<string, unknown>) {
  const rules = readForms(tenantOf(store, ctx))[form] || {};
  const fields: Record<string, string> = {};
  for (const [k, r] of Object.entries(rules)) {
    if (!r.required || r.hidden) continue;
    const v = values[k];
    if (v === undefined || v === null || String(v).trim() === '') fields[k] = `${r.label || FORM_FIELDS[form]?.find((f) => f.key === k)?.label || k} is required`;
  }
  if (Object.keys(fields).length) throw err('VALIDATION', Object.values(fields)[0]!, fields);
}

/* ---------------- appearance (per member) ---------------- */

export const ACCENTS = ['lime', 'blue', 'violet', 'orange', 'rose', 'teal', 'custom'] as const;
export const DEFAULT_APPEARANCE = {
  theme: 'dark' as 'dark' | 'light' | 'system', accent: 'lime' as (typeof ACCENTS)[number], customAccent: '#9DF747',
  density: 'comfortable' as 'comfortable' | 'compact', fontScale: 100, radius: 'rounded' as 'sharp' | 'soft' | 'rounded',
  sidebar: 'expanded' as 'expanded' | 'rail' | 'autohide', motion: 'full' as 'full' | 'reduced',
};
export type Appearance = typeof DEFAULT_APPEARANCE;
function prefsRow(store: Store, ctx: Ctx): any {
  return store.all('userPrefs', ctx.tenantId).find((p: any) => p.userId === ctx.userId)
    || store.insert('userPrefs', { tenantId: ctx.tenantId, userId: ctx.userId, recents: [], onboarding: {} });
}
function appearanceGet(store: Store, ctx: Ctx): Appearance {
  member(ctx);
  return { ...DEFAULT_APPEARANCE, ...(prefsRow(store, ctx).appearance || {}) };
}
function appearanceSet(store: Store, ctx: Ctx, input: any = {}) {
  member(ctx);
  const cur = appearanceGet(store, ctx);
  if (input.customAccent !== undefined && !HEX.test(String(input.customAccent))) throw err('VALIDATION', 'Pick a colour like #9DF747', { customAccent: 'Use #RRGGBB' });
  const next: Appearance = {
    theme: oneOf(input.theme, ['dark', 'light', 'system'] as const, cur.theme),
    accent: oneOf(input.accent, ACCENTS, cur.accent),
    customAccent: input.customAccent !== undefined ? String(input.customAccent).toUpperCase() : cur.customAccent,
    density: oneOf(input.density, ['comfortable', 'compact'] as const, cur.density),
    fontScale: input.fontScale !== undefined ? Math.max(85, Math.min(125, Math.round(Number(input.fontScale) || 100))) : cur.fontScale,
    radius: oneOf(input.radius, ['sharp', 'soft', 'rounded'] as const, cur.radius),
    sidebar: oneOf(input.sidebar, ['expanded', 'rail', 'autohide'] as const, cur.sidebar),
    motion: oneOf(input.motion, ['full', 'reduced'] as const, cur.motion),
  };
  const p = prefsRow(store, ctx);
  store.update('userPrefs', p.id, ctx.tenantId, { appearance: next });
  return next;
}

export const actions: Record<string, (store: any, ctx: Ctx, input: any) => any> = {
  'documents.get': documentsGet,
  'documents.update': documentsUpdate,
  'forms.get': formsGet,
  'forms.update': formsUpdate,
  'appearance.get': appearanceGet,
  'appearance.set': appearanceSet,
};
