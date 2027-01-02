import { trialBalance } from '@tectonic/core/posting';

/**
 * Everything the Home dashboard widgets can show, computed on the server from
 * the member's own records. Only modules the member may view are filled in;
 * the rest stay null and their widgets are not offered.
 */
export interface DashboardData {
  sales: null | {
    weeklyInvoiced: number[]; weeklyCollected: number[];
    daily: { date: string; sales: number; collected: number }[];
    monthly: { date: string; invoiced: number; collected: number }[];
    receivable: number; overdue: number; overdueCount: number;
    pipeline: { name: string; value: number; count: number }[];
    topCustomers: { name: string; value: number }[];
    collectionRate: number;
  };
  finance: null | { cash: number; weeklyNet: number[]; pnl: { name: string; revenue: number; expense: number }[] };
  inventory: null | { stockValue: number; lowCount: number; byCategory: { label: string; value: number }[]; flow: { name: string; received: number; issued: number }[]; weeklyMoves: number[] };
  purchasing: null | { weeklyPo: number[]; openPo: number; openPoValue: number };
}

const DAY = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const STAGE_LABEL: Record<string, string> = { qualified: 'Qualified', proposal: 'Proposal', negotiation: 'Negotiation', verbal_yes: 'Verbal yes' };

function weekly(rows: any[], dateKey: string, value: (r: any) => number, weeks = 12): number[] {
  const out = Array(weeks).fill(0) as number[];
  const now = Date.now();
  for (const r of rows) {
    const t = new Date(String(r[dateKey] ?? r.createdAt)).getTime();
    const w = Math.floor((now - t) / (7 * DAY));
    if (w >= 0 && w < weeks) out[weeks - 1 - w] += value(r);
  }
  return out;
}

export function buildDashboardData(store: any, tid: string, canSee: (m: string) => boolean): DashboardData {
  const all = (c: string) => store.all(c, tid) as any[];
  const now = Date.now();
  const today = iso(now);
  const data: DashboardData = { sales: null, finance: null, inventory: null, purchasing: null };

  if (canSee('sales')) {
    const invoices = all('invoices');
    const issued = invoices.filter((i) => !['draft', 'void', 'cancelled'].includes(String(i.status)));
    const payments = all('paymentsIn');
    const balance = (i: any) => Math.max(0, (i.totalMinor || 0) - (i.paidMinor || 0) - (i.creditedMinor || 0));
    const overdueList = issued.filter((i) => balance(i) > 0 && i.dueDate && String(i.dueDate).slice(0, 10) < today);
    const daily = Array.from({ length: 90 }, (_, k) => {
      const day = iso(now - (89 - k) * DAY);
      return {
        date: `${day}T12:00:00Z`,
        sales: issued.filter((i) => String(i.issueDate).slice(0, 10) === day).reduce((a, i) => a + (i.subtotalMinor ?? i.totalMinor ?? 0), 0),
        collected: payments.filter((p) => String(p.date).slice(0, 10) === day).reduce((a, p) => a + (p.amountMinor || 0), 0),
      };
    });
    const monthly = Array.from({ length: 6 }, (_, k) => {
      const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - (5 - k));
      const key = d.toISOString().slice(0, 7);
      return {
        date: `${key}-01T12:00:00Z`,
        invoiced: issued.filter((i) => String(i.issueDate).slice(0, 7) === key).reduce((a, i) => a + (i.subtotalMinor ?? 0), 0),
        collected: payments.filter((p) => String(p.date).slice(0, 7) === key).reduce((a, p) => a + (p.amountMinor || 0), 0),
      };
    });
    const open = all('deals').filter((x) => !['won', 'lost'].includes(x.stage || 'qualified'));
    const byCustomer = new Map<string, number>();
    for (const i of issued) byCustomer.set(i.customerId, (byCustomer.get(i.customerId) ?? 0) + balance(i));
    const custName = new Map(all('customers').map((c) => [c.id, c.name]));
    const last90 = daily.reduce((a, d) => ({ s: a.s + d.sales, c: a.c + d.collected }), { s: 0, c: 0 });
    data.sales = {
      weeklyInvoiced: weekly(issued, 'issueDate', (i) => i.subtotalMinor ?? i.totalMinor ?? 0),
      weeklyCollected: weekly(payments, 'date', (p) => p.amountMinor || 0),
      daily, monthly,
      receivable: issued.reduce((a, i) => a + balance(i), 0),
      overdue: overdueList.reduce((a, i) => a + balance(i), 0), overdueCount: overdueList.length,
      pipeline: Object.keys(STAGE_LABEL).map((k) => {
        const deals = open.filter((x) => (x.stage || 'qualified') === k);
        return { name: STAGE_LABEL[k]!, value: deals.reduce((a, x) => a + (x.valueMinor || 0), 0), count: deals.length };
      }),
      topCustomers: [...byCustomer.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 6)
        .map(([id, v]) => ({ name: String(custName.get(id) ?? 'Customer'), value: v })),
      collectionRate: last90.s ? Math.min(100, (last90.c / last90.s) * 100) : 0,
    };
  }

  if (canSee('finance')) {
    const tb = trialBalance(store, tid);
    const cash = tb.rows.filter((r: any) => ['cash', 'bank'].includes(r.subtype ?? '')).reduce((a: number, r: any) => a + r.balanceMinor, 0);
    const accounts = new Map(all('accounts').map((a) => [a.id, a]));
    const entries = new Map(all('journalEntries').map((e) => [e.id, e]));
    const pnl = Array.from({ length: 6 }, (_, k) => {
      const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - (5 - k));
      return { key: d.toISOString().slice(0, 7), name: d.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }), revenue: 0, expense: 0 };
    });
    const cashLines: any[] = [];
    for (const l of all('journalLines')) {
      const e = entries.get(l.entryId);
      if (!e || !['posted', 'reversed'].includes(e.status)) continue;
      const a: any = accounts.get(l.accountId);
      const m = pnl.find((x) => x.key === String(e.date).slice(0, 7));
      if (m && a?.type === 'income') m.revenue += (l.creditMinor || 0) - (l.debitMinor || 0);
      if (m && a?.type === 'expense') m.expense += (l.debitMinor || 0) - (l.creditMinor || 0);
      if (['cash', 'bank'].includes(a?.subtype)) cashLines.push({ date: e.date, v: (l.debitMinor || 0) - (l.creditMinor || 0) });
    }
    data.finance = {
      cash, weeklyNet: weekly(cashLines, 'date', (r) => r.v),
      pnl: pnl.map(({ name, revenue, expense }) => ({ name, revenue: Math.max(0, revenue), expense: Math.max(0, expense) })),
    };
  }

  if (canSee('inventory')) {
    const products = new Map(all('products').map((p) => [p.id, p]));
    const onHand = new Map<string, number>();
    const byCat = new Map<string, number>();
    let stockValue = 0;
    for (const l of all('stockLevels')) {
      const p: any = products.get(l.productId);
      const qty = l.qty ?? 0;
      onHand.set(l.productId, (onHand.get(l.productId) ?? 0) + qty);
      const v = Math.round(l.valueMinor ?? qty * (l.avgCostMinor ?? l.costMinor ?? p?.costMinor ?? 0));
      stockValue += v;
      const cat = p?.category || 'Uncategorised';
      byCat.set(cat, (byCat.get(cat) ?? 0) + v);
    }
    const low = [...products.values()].filter((p: any) => (p.status ?? 'active') === 'active' && (p.reorderPoint ?? 0) > 0 && (onHand.get(p.id) ?? 0) <= p.reorderPoint);
    const moves = all('stockMoves');
    const flow = Array.from({ length: 8 }, (_, i) => {
      const end = now - (7 - i) * 7 * DAY, start = end - 7 * DAY;
      const inWeek = moves.filter((m) => { const t = new Date(m.date ?? m.createdAt).getTime(); return t >= start && t < end; });
      return {
        name: new Date(start).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
        received: inWeek.filter((m) => (m.qty ?? 0) > 0 && m.type !== 'transfer').reduce((a, m) => a + m.qty, 0),
        issued: inWeek.filter((m) => (m.qty ?? 0) < 0).reduce((a, m) => a - m.qty, 0),
      };
    });
    data.inventory = {
      stockValue, lowCount: low.length, flow, weeklyMoves: weekly(moves, 'date', () => 1),
      byCategory: [...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value })),
    };
  }

  if (canSee('purchasing')) {
    const pos = all('purchaseOrders');
    const open = pos.filter((p) => ['approved', 'part_received', 'pending_approval'].includes(p.status));
    data.purchasing = {
      weeklyPo: weekly(pos, 'orderDate', (p) => p.totalMinor || 0),
      openPo: open.length, openPoValue: open.reduce((a, p) => a + (p.totalMinor || 0), 0),
    };
  }
  return data;
}
