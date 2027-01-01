import { redirect } from 'next/navigation';
import { requireSession } from '../../../lib/session';

/** Server-side inventory reads. Pages render real store data, tenant-scoped. */

export const fmtQty = (n: number) =>
  Number(n ?? 0).toLocaleString('en-PK', { maximumFractionDigits: 4 });
export const fmtMoney = (minor: number) =>
  `PKR ${Math.round((minor ?? 0) / 100).toLocaleString('en-PK')}`;
export const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

const SYSTEM_KEYS = new Set(['sku', 'name', 'category', 'base_uom', 'baseUom', 'barcode', 'sale_price', 'salePrice', 'cost', 'reorder_point', 'reorderPoint', 'reorder_qty', 'reorderQty', 'track_lots', 'trackLots', 'tax_rate', 'taxRate', 'status', 'kind']);

export interface CustomField { key: string; label: string; type: string; unit?: string; required?: boolean; options?: string[] }

export async function inv(tenantSlug: string) {
  const session = await requireSession(tenantSlug);
  if (!session) redirect('/sign-in');
  const { store, tenant, ctx, user } = session as any;
  const tid = tenant.id;
  // Direct URLs respect module install + inventory view permission, not
  // just the nav. Owner/system always pass.
  const installed: string[] = tenant.installedModules ?? [];
  if (installed.length && !installed.includes('inventory')) redirect(`/${tenantSlug}`);
  const perms = ctx.permissions ?? {};
  const canView = ctx.roleKey === 'owner' || ctx.actorType === 'system'
    || ['inventory', 'inventory.stock', 'inventory.product', '*'].some((k) => {
      const a = perms[k]; return !!a && (a.includes('*') || a.includes('view'));
    });
  if (!canView) redirect(`/${tenantSlug}`);
  const products:any[] = store.all('products', tid).slice().sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)));
  const warehouses:any[] = store.all('warehouses', tid).slice().sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)));
  const levels:any[] = store.all('stockLevels', tid);
  const rawMoves:any[] = store.all('stockMoves', tid).slice().sort((a: any, b: any) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const counts:any[] = store.all('stockCounts', tid).slice().sort((a: any, b: any) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const rawTransfers:any[] = store.all('transfers', tid).slice().sort((a: any, b: any) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const suppliers:any[] = store.all('suppliers', tid);
  const userName = (id?: string) => store.data.users.find((u: any) => u.id === id)?.name ?? '—';
  const whName = (id?: string | null) => (id ? warehouses.find((w: any) => w.id === id)?.name ?? 'Warehouse' : 'No warehouse');
  const prodById = new Map(products.map((p: any) => [p.id, p]));
  // Normalise legacy/seed move shapes (direction instead of type,
  // totalCostMinor instead of signed valueMinor).
  const moves:any[] = rawMoves.map((m: any) => {
    const type = m.type ?? (m.direction === 'in' ? 'receive' : m.direction === 'out' ? 'issue'
      : m.direction === 'adjustment' ? 'adjust' : m.direction ?? 'move');
    const valueMinor = m.valueMinor ?? (m.totalCostMinor !== undefined
      ? ((m.qty ?? 0) < 0 ? -Math.abs(m.totalCostMinor) : Math.abs(m.totalCostMinor))
      : m.costMinor ?? 0);
    return { ...m, type, valueMinor };
  });
  const transfers:any[] = rawTransfers.map((t: any) => ({
    ...t,
    date: t.date ?? t.transferDate ?? null,
    lines: (t.lines ?? []).map((l: any) => {
      const p = prodById.get(l.productId);
      return { ...l, name: l.name ?? p?.name, sku: l.sku ?? p?.sku };
    }),
  }));
  const countLines = (countId: string) => store.all('countLines', tid)
    .filter((l: any) => (l.countId ?? l.stockCountId) === countId)
    .map((l: any) => {
      const p = prodById.get(l.productId);
      return {
        ...l,
        sku: l.sku ?? p?.sku ?? '', name: l.name ?? p?.name ?? 'Unknown product',
        baseUom: l.baseUom ?? p?.baseUom ?? '',
        expectedQty: l.expectedQty ?? l.expected ?? l.systemQty ?? 0,
        countedQty: l.countedQty ?? l.counted ?? null,
        unitCostMinor: l.unitCostMinor ?? p?.costMinor ?? 0,
      };
    })
    .sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)));

  const onHand = (productId: string, warehouseId?: string) =>
    Math.round(levels.filter((l: any) => l.productId === productId && (!warehouseId || l.warehouseId === warehouseId))
      .reduce((a: number, l: any) => a + (l.qty || 0), 0) * 10000) / 10000;
  const reserved = (productId: string) =>
    Math.round(levels.filter((l: any) => l.productId === productId).reduce((a: number, l: any) => a + (l.reservedQty || 0), 0) * 10000) / 10000;
  const valueOf = (productId: string) =>
    levels.filter((l: any) => l.productId === productId)
      .reduce((a: number, l: any) => a + Math.round(l.valueMinor ?? (l.qty || 0) * (l.avgCostMinor ?? prodById.get(productId)?.costMinor ?? 0)), 0);
  const levelRows = levels.map((l: any) => {
    const p = prodById.get(l.productId);
    const avg = l.avgCostMinor ?? l.costMinor ?? p?.costMinor ?? 0;
    return {
      id: l.id, productId: l.productId, sku: p?.sku ?? '', name: p?.name ?? 'Unknown product',
      category: p?.category ?? '', baseUom: p?.baseUom ?? '', custom: p?.custom ?? {},
      warehouseId: l.warehouseId ?? null, warehouseName: whName(l.warehouseId), lotCode: l.lotCode ?? null,
      qty: l.qty || 0, reservedQty: l.reservedQty || 0, availableQty: Math.round(((l.qty || 0) - (l.reservedQty || 0)) * 10000) / 10000,
      avgCostMinor: avg, valueMinor: Math.round(l.valueMinor ?? (l.qty || 0) * avg),
      reorderPoint: p?.reorderPoint ?? 0,
    };
  }).sort((a: any, b: any) => a.name.localeCompare(b.name) || a.warehouseName.localeCompare(b.warehouseName));

  // Custom fields from the latest inventory module spec; fall back to keys in use.
  const specs = store.all('moduleSpecs', tid)
    .filter((s: any) => (s.module ?? s.moduleKey ?? s.key ?? s.spec?.key) === 'inventory')
    .sort((a: any, b: any) => Number(b.version ?? b.spec?.version ?? 0) - Number(a.version ?? a.spec?.version ?? 0));
  const spec = specs[0]?.spec ?? specs[0];
  const entity = spec?.entities?.find((e: any) => e.key === 'product' || e.table === 'products');
  let customFields: CustomField[] = (Array.isArray(entity?.fields) ? entity.fields : [])
    .filter((f: any) => f && (f.custom === true || (f.system !== true && !SYSTEM_KEYS.has(f.key))))
    .map((f: any) => ({ key: f.key, label: f.label ?? f.key, type: f.type ?? 'text', unit: f.unit, required: !!f.required, options: Array.isArray(f.options) ? f.options.map((o: any) => String(o?.value ?? o)) : undefined }));
  if (!customFields.length) {
    const keys = new Set<string>();
    for (const p of products) for (const k of Object.keys(p.custom ?? {})) keys.add(k);
    customFields = [...keys].map((k) => {
      const sample = products.map((p: any) => p.custom?.[k]).find((v: any) => v !== undefined && v !== null);
      const type = typeof sample === 'boolean' ? 'bool' : typeof sample === 'number' ? 'number' : 'text';
      return { key: k, label: k.replace(/_/g, ' '), type };
    });
  }

  const productRows = products.map((p: any) => {
    const have = onHand(p.id); const res = reserved(p.id);
    return {
      id: p.id, sku: p.sku ?? '', name: p.name ?? '', category: p.category ?? 'Uncategorised',
      baseUom: p.baseUom ?? 'pcs', barcode: p.barcode ?? '', status: p.status ?? 'active',
      kind: p.kind ?? 'stock', createdAt: p.createdAt ?? null,
      salePriceMinor: p.salePriceMinor ?? 0, costMinor: p.costMinor ?? 0, taxRate: p.taxRate ?? 0,
      reorderPoint: p.reorderPoint ?? 0, reorderQty: p.reorderQty ?? 0, trackLots: !!p.trackLots,
      uomConversions: p.uomConversions ?? [], custom: p.custom ?? {},
      onHand: have, reservedQty: res, availableQty: Math.round((have - res) * 10000) / 10000, valueMinor: valueOf(p.id),
      low: (p.status ?? 'active') === 'active' && p.kind !== 'service' && (p.reorderPoint ?? 0) > 0 && have <= p.reorderPoint,
    };
  });

  return {
    session, store, tenant, ctx, user, tenantSlug, products, warehouses, levels, moves, counts,
    transfers, suppliers, userName, whName, prodById, onHand, reserved, valueOf, countLines,
    levelRows, productRows, customFields,
    categories: [...new Set(products.map((p: any) => p.category ?? 'Uncategorised'))].sort() as string[],
  };
}
export type Inv = Awaited<ReturnType<typeof inv>>;
