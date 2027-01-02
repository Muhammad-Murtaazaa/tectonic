/**
 * Pure helpers behind DataGrid: filtering, sorting, formatting and CSV.
 * Columns are plain data so server components can describe a grid and hand
 * it serializable rows.
 */
export type CellType = 'text' | 'money' | 'date' | 'status' | 'number';
export interface GridColumn {
  key: string;
  label: string;
  type?: CellType;
  /** Link template, e.g. "/rehman/sales/customers/{id}"; {field} is filled from the row. */
  href?: string;
  /** Field shown small and muted under the value. */
  sub?: string;
  align?: 'right';
  /** Hidden until turned on from the Columns menu. */
  hidden?: boolean;
  sortable?: boolean;
  /** Text to show when the value is empty. Default "—". */
  empty?: string;
  /** Inline edit: calls `action` with {id, [field]: value, ...input}. */
  edit?: { action: string; field: string; kind?: 'text' | 'number' | 'money'; idField?: string; input?: Record<string, unknown>; label?: string };
}
export interface GridFilter { key: string; label: string; options?: { value: string; label: string }[] }
export interface GridBulk {
  action: string; label: string;
  /** Input key for the ids; with `each`, the key for one id per call. */
  idsKey: string;
  /** Call the action once per row instead of once with all ids. */
  each?: boolean;
  /** Only rows whose `key` is in `values` are sent. */
  only?: { key: string; values: string[] };
  confirm?: string;
}
export type Row = Record<string, any> & { id: string };
export type RowActionIcon = 'open' | 'edit' | 'print' | 'pdf' | 'copy' | 'mail' | 'phone' | 'bell' | 'check' | 'x' | 'external';
/** One entry in a row's ⋯ menu. Links and action inputs are templates filled from the row ({id}, {email} …). */
export interface RowAction {
  label: string; icon?: RowActionIcon; href?: string; newTab?: boolean;
  action?: { name: string; input: unknown }; confirm?: string; danger?: boolean;
  /** Show only when row[key] is one of values. */
  only?: { key: string; values: string[] };
}
/** Fill {field} placeholders in every string of a template value. */
export function fillTemplate(v: unknown, row: Row): unknown {
  if (typeof v === 'string') {
    const whole = /^\{(\w+)\}$/.exec(v);
    if (whole) return row[whole[1]!];
    return v.replace(/\{(\w+)\}/g, (_, k) => String(row[k] ?? ''));
  }
  if (Array.isArray(v)) return v.map((x) => fillTemplate(x, row));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fillTemplate(x, row)]));
  return v;
}
export interface GridState {
  q: string;
  filters: Record<string, string[]>;
  sort: { key: string; dir: 'asc' | 'desc' } | null;
  hidden: string[];
  density: 'comfortable' | 'compact';
}

export const STATUS_LABEL: Record<string, string> = {
  partially_paid: 'Partly paid', partially_delivered: 'Partly delivered', partially_received: 'Partly received',
  pending_approval: 'Waiting approval', low: 'Low stock', out: 'Out of stock', ok: 'In stock',
};
export const statusLabel = (v: unknown) => {
  const s = String(v ?? '');
  return STATUS_LABEL[s] ?? (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : '—');
};
export function statusTone(v: unknown): 'positive' | 'danger' | 'caution' | 'muted' | 'info' {
  const s = String(v ?? '');
  if (['paid', 'active', 'approved', 'posted', 'received', 'delivered', 'won', 'ok', 'closed', 'completed', 'billed', 'accepted', 'converted', 'invoiced'].includes(s)) return 'positive';
  if (['overdue', 'void', 'cancelled', 'rejected', 'lost', 'out', 'inactive', 'reversed'].includes(s)) return 'danger';
  if (['partially_paid', 'partially_received', 'partially_delivered', 'pending_approval', 'low', 'submitted'].includes(s)) return 'caution';
  if (['issued', 'sent', 'confirmed', 'open', 'ordered'].includes(s)) return 'info';
  return 'muted';
}

export function fmtMoney(minor: unknown): string {
  const n = Number(minor);
  if (!Number.isFinite(n)) return '—';
  const digits = Math.abs(n) % 100 ? 2 : 0;
  return `PKR ${(n / 100).toLocaleString('en-PK', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}
export function fmtDate(v: unknown): string {
  if (!v) return '—';
  const iso = String(v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : String(v);
}
export function display(col: GridColumn, row: Row): string {
  const v = row[col.key];
  if (v === null || v === undefined || v === '') return col.empty ?? '—';
  switch (col.type) {
    case 'money': return fmtMoney(v);
    case 'date': return fmtDate(v);
    case 'status': return statusLabel(v);
    case 'number': return Number(v).toLocaleString('en-PK');
    default: return String(v);
  }
}
export function fillHref(tpl: string | undefined, row: Row): string | undefined {
  if (!tpl) return undefined;
  let ok = true;
  const out = tpl.replace(/\{(\w+)\}/g, (_, k) => {
    const v = row[k];
    if (v === null || v === undefined || v === '') ok = false;
    return encodeURIComponent(String(v ?? ''));
  });
  return ok ? out : undefined;
}

export function applyGrid(rows: Row[], cols: GridColumn[], st: GridState, searchKeys?: string[]): Row[] {
  const q = st.q.trim().toLowerCase();
  const words = q ? q.split(/\s+/) : [];
  const keys = searchKeys?.length ? searchKeys : cols.map((c) => c.key).concat(cols.map((c) => c.sub).filter(Boolean) as string[]);
  let out = rows.filter((r) => {
    for (const [k, vals] of Object.entries(st.filters)) if (vals.length && !vals.includes(String(r[k] ?? ''))) return false;
    if (!words.length) return true;
    const hay = keys.map((k) => {
      const c = cols.find((x) => x.key === k);
      return c ? `${r[k] ?? ''} ${display(c, r)}` : String(r[k] ?? '');
    }).join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  if (st.sort) {
    const { key, dir } = st.sort;
    const col = cols.find((c) => c.key === key);
    const numeric = col?.type === 'money' || col?.type === 'number';
    const sign = dir === 'asc' ? 1 : -1;
    out = [...out].sort((a, b) => {
      const x = a[key], y = b[key];
      const xe = x === null || x === undefined || x === '', ye = y === null || y === undefined || y === '';
      if (xe !== ye) return xe ? 1 : -1; // blanks last either way
      if (numeric) return (Number(x) - Number(y)) * sign;
      return String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' }) * sign;
    });
  }
  return out;
}

export function filterOptions(rows: Row[], f: GridFilter, col?: GridColumn): { value: string; label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of rows) { const v = String(r[f.key] ?? ''); counts.set(v, (counts.get(v) || 0) + 1); }
  const opts = f.options ?? [...counts.keys()].filter(Boolean).sort().map((v) => ({ value: v, label: col?.type === 'status' ? statusLabel(v) : v }));
  return opts.map((o) => ({ ...o, count: counts.get(o.value) || 0 }));
}

const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
/** CSV of the visible columns; money as plain rupees so spreadsheets can sum it. */
export function toCsv(rows: Row[], cols: GridColumn[]): string {
  const head = cols.map((c) => csvCell(c.label)).join(',');
  const body = rows.map((r) => cols.map((c) => {
    const v = r[c.key];
    if (c.type === 'money') return v === null || v === undefined || v === '' ? '' : String(Number(v) / 100);
    return csvCell(v === null || v === undefined ? '' : c.type === 'status' ? statusLabel(v) : String(v));
  }).join(','));
  return [head, ...body].join('\n');
}
export const toTsv = (rows: Row[], cols: GridColumn[]) =>
  [cols.map((c) => c.label).join('\t'), ...rows.map((r) => cols.map((c) => display(c, r)).join('\t'))].join('\n');

/** Value typed into an inline editor, converted to what the action expects. */
export function parseEdit(kind: 'text' | 'number' | 'money' | undefined, raw: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const t = raw.trim();
  if (kind === 'money' || kind === 'number') {
    if (t === '') return { ok: true, value: kind === 'money' ? 0 : null };
    const n = Number(t.replace(/,/g, '').replace(/^PKR\s*/i, ''));
    if (!Number.isFinite(n) || n < 0) return { ok: false, error: 'Enter a number, 0 or more' };
    return { ok: true, value: kind === 'money' ? Math.round(n * 100) : n };
  }
  return { ok: true, value: t };
}
export const editText = (kind: 'text' | 'number' | 'money' | undefined, v: unknown) =>
  v === null || v === undefined ? '' : kind === 'money' ? String(Number(v) / 100) : String(v);
