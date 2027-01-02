/**
 * Home dashboard layout: which widgets, in what order, at what width.
 * Pure data so the server can clean a saved layout before rendering and the
 * client can edit it. Saved per member through views.save (list "dashboard.home").
 */
export type Size = 's' | 'm' | 'l';
export interface Tile { id: string; size: Size }
export type Module = 'sales' | 'finance' | 'inventory' | 'purchasing' | 'any';

export interface WidgetMeta {
  id: string; title: string; description: string; module: Module; kind: 'kpi' | 'chart' | 'list';
  sizes: Size[]; defaultSize: Size;
}

export const WIDGETS: WidgetMeta[] = [
  { id: 'kpi.invoiced', title: 'Invoiced', description: 'Sales invoiced over 12 weeks, with the weekly trend.', module: 'sales', kind: 'kpi', sizes: ['s', 'm'], defaultSize: 's' },
  { id: 'kpi.collected', title: 'Collected', description: 'Customer payments received over 12 weeks.', module: 'sales', kind: 'kpi', sizes: ['s', 'm'], defaultSize: 's' },
  { id: 'kpi.receivable', title: 'Receivable', description: 'What customers owe you, and how much is overdue.', module: 'sales', kind: 'kpi', sizes: ['s', 'm'], defaultSize: 's' },
  { id: 'kpi.cash', title: 'Cash & bank', description: 'Cash in hand plus bank balances, with weekly net flow.', module: 'finance', kind: 'kpi', sizes: ['s', 'm'], defaultSize: 's' },
  { id: 'kpi.stock', title: 'Stock value', description: 'Stock on hand at average cost, and items running low.', module: 'inventory', kind: 'kpi', sizes: ['s', 'm'], defaultSize: 's' },
  { id: 'kpi.purchases', title: 'Purchase orders', description: 'Purchase orders raised over 12 weeks, and what is still open.', module: 'purchasing', kind: 'kpi', sizes: ['s', 'm'], defaultSize: 's' },
  { id: 'chart.sales', title: 'Sales trend', description: 'Daily sales and collections for 7, 30 or 90 days.', module: 'sales', kind: 'chart', sizes: ['m', 'l'], defaultSize: 'm' },
  { id: 'chart.monthly', title: 'Invoiced vs collected', description: 'Six months of invoicing against cash collected.', module: 'sales', kind: 'chart', sizes: ['m', 'l'], defaultSize: 'm' },
  { id: 'chart.pipeline', title: 'Pipeline by stage', description: 'Open deal value at each stage.', module: 'sales', kind: 'chart', sizes: ['m', 'l'], defaultSize: 'm' },
  { id: 'chart.customers', title: 'Top customers owing', description: 'The six customers with the largest open balance.', module: 'sales', kind: 'chart', sizes: ['m', 'l'], defaultSize: 'm' },
  { id: 'chart.collection', title: 'Collection rate', description: 'Cash collected as a share of sales, last 90 days.', module: 'sales', kind: 'chart', sizes: ['s', 'm'], defaultSize: 's' },
  { id: 'chart.pnl', title: 'Revenue vs expenses', description: 'Six months of posted revenue and expenses.', module: 'finance', kind: 'chart', sizes: ['m', 'l'], defaultSize: 'm' },
  { id: 'chart.category', title: 'Stock by category', description: 'Where your stock value sits.', module: 'inventory', kind: 'chart', sizes: ['m', 'l'], defaultSize: 'm' },
  { id: 'chart.flow', title: 'Stock in and out', description: 'Units received and issued per week.', module: 'inventory', kind: 'chart', sizes: ['m', 'l'], defaultSize: 'm' },
  { id: 'list.approvals', title: 'Waiting on you', description: 'Agent drafts and documents that need your approval.', module: 'any', kind: 'list', sizes: ['s', 'm'], defaultSize: 's' },
];
export const WIDGET_BY_ID = new Map(WIDGETS.map((w) => [w.id, w]));

export const DEFAULT_LAYOUT: Tile[] = [
  { id: 'kpi.invoiced', size: 's' }, { id: 'kpi.collected', size: 's' }, { id: 'kpi.receivable', size: 's' }, { id: 'kpi.stock', size: 's' },
  { id: 'chart.sales', size: 'm' }, { id: 'chart.category', size: 'm' },
  { id: 'chart.pnl', size: 'm' }, { id: 'chart.pipeline', size: 'm' },
  { id: 'chart.collection', size: 's' }, { id: 'list.approvals', size: 's' }, { id: 'chart.customers', size: 'm' },
];

/** Keep only known, available widgets, once each, at a size they allow. Null or junk gives the default. */
export function sanitizeLayout(saved: unknown, available: string[]): Tile[] {
  const ok = new Set(available);
  const src = Array.isArray(saved) ? saved : DEFAULT_LAYOUT;
  const seen = new Set<string>();
  const out: Tile[] = [];
  for (const t of src as any[]) {
    const meta = WIDGET_BY_ID.get(String(t?.id));
    if (!meta || !ok.has(meta.id) || seen.has(meta.id)) continue;
    seen.add(meta.id);
    out.push({ id: meta.id, size: meta.sizes.includes(t?.size) ? t.size : meta.defaultSize });
  }
  return out;
}

export function moveTile(layout: Tile[], from: number, to: number): Tile[] {
  if (from === to || from < 0 || to < 0 || from >= layout.length || to >= layout.length) return layout;
  const next = [...layout];
  const [t] = next.splice(from, 1);
  next.splice(to, 0, t!);
  return next;
}
export const resizeTile = (layout: Tile[], id: string, size: Size): Tile[] =>
  layout.map((t) => (t.id === id && WIDGET_BY_ID.get(id)?.sizes.includes(size) ? { ...t, size } : t));
export const addTile = (layout: Tile[], id: string): Tile[] => {
  const meta = WIDGET_BY_ID.get(id);
  return !meta || layout.some((t) => t.id === id) ? layout : [...layout, { id, size: meta.defaultSize }];
};
export const removeTile = (layout: Tile[], id: string): Tile[] => layout.filter((t) => t.id !== id);
