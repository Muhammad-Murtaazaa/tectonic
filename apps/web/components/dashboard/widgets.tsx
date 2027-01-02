'use client';
import { BlobbyIcon } from '@tectonic/ui';
import { ArrowUpRight, Banknote, Boxes, CircleDollarSign, HandCoins, Inbox, ShoppingCart } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { act } from '../../lib/api';
import type { DashboardData } from '../../lib/dashboard-data';
import type { Size } from '../../lib/dashboard-layout';
import { BarsChart, ChartCard, RangeTabs, ScoreGauge, ShareDonut, Spark, TrendChart, fmtValue } from '../charts';

export interface WidgetCtx { data: DashboardData; slug: string; size: Size }

const sum = (xs: number[]) => xs.reduce((a, v) => a + v, 0);
const wow = (xs: number[]) => {
  const last = xs[xs.length - 1] ?? 0, prev = xs[xs.length - 2] ?? 0;
  return prev ? Math.round(((last - prev) / Math.abs(prev)) * 100) : null;
};
const pct = (a: number, b: number) => (b ? Math.round(((a - b) / Math.abs(b)) * 100) : null);

function Kpi({ icon, label, value, delta, sub, spark, progress, color = 'var(--chart-1)', href, size }: {
  icon: ReactNode; label: string; value: string; delta?: number | null; sub?: string; spark?: number[];
  progress?: { value: number; label: string }; color?: string; href: string; size: Size;
}) {
  return (
    <Link href={href} className="tx-kpi" style={{ ['--kpi-accent' as string]: color }}>
      <span className="tx-kpi-top">
        <span className="tx-kpi-icon" aria-hidden>{icon}</span>
        <span className="tx-kpi-label">{label}</span>
        <ArrowUpRight size={14} className="tx-kpi-go" aria-hidden />
      </span>
      <span className="tx-kpi-value tt-num">{value}</span>
      <span className="tx-kpi-foot">
        {delta != null && <span className={`tx-chip ${delta >= 0 ? 'up' : 'down'}`}>{delta >= 0 ? '↑' : '↓'} {Math.abs(delta)}%</span>}
        {sub && <span className="tx-kpi-sub">{sub}</span>}
      </span>
      {progress && (
        <span className="tx-kpi-progress" aria-label={progress.label}>
          <span className="tx-kpi-bar"><i style={{ width: `${Math.max(2, Math.min(100, progress.value))}%` }} /></span>
          <span className="tx-kpi-sub">{progress.label}</span>
        </span>
      )}
      {spark && <span className="tx-kpi-spark"><Spark values={spark} color={color} label={`${label} trend`} width={size === 's' ? 240 : 520} height={48} area /></span>}
    </Link>
  );
}

function SalesTrend({ data, size }: { data: NonNullable<DashboardData['sales']>; size: Size }) {
  const [range, setRange] = useState<'7' | '30' | '90'>('30');
  const n = Number(range);
  const slice = data.daily.slice(-n);
  // Running totals read far better than sparse daily spikes: the gap between
  // the two lines is what is still to collect this period.
  let inv = 0, col = 0;
  const rows = slice.map((r) => ({ date: r.date, sales: (inv += r.sales), collected: (col += r.collected) }));
  const prevRows = data.daily.slice(-n * 2, -n);
  const prev = sum(prevRows.map((r) => r.sales));
  return (
    <ChartCard title="Sales this period" sub="Running total of invoiced and collected" value={fmtValue(inv, 'money')}
      delta={prevRows.length === slice.length ? pct(inv, prev) : null} deltaLabel={`vs previous ${range} days`}
      controls={<RangeTabs label="Range" value={range} onChange={setRange} options={[{ value: '7', label: '7D' }, { value: '30', label: '30D' }, { value: '90', label: '90D' }]} />}>
      <TrendChart label={`Running total of sales, last ${range} days`} data={rows} aspect={size === 'l' ? '4 / 1' : '16 / 7'}
        series={[{ key: 'sales', label: 'Invoiced' }, { key: 'collected', label: 'Collected', color: 'var(--chart-2)' }]} />
    </ChartCard>
  );
}

function Approvals({ slug }: { slug: string }) {
  const [items, setItems] = useState<any[] | null>(null);
  useEffect(() => { act<{ items: any[] }>('approvals.inbox', { slug }).then((d) => setItems(d.items)).catch(() => setItems([])); }, [slug]);
  return (
    <ChartCard title="Waiting on you" sub="Approve or reject in the inbox" glow={false}
      controls={<Link className="tx-card-link" href={`/${slug}/approvals`}>Open <ArrowUpRight size={13} /></Link>}>
      {!items ? <div className="tx-chart-skel" style={{ aspectRatio: '2 / 1' }} />
        : items.length === 0 ? (
          <div className="tx-allclear"><BlobbyIcon mood="happy" size={34} /><span>All clear. Nothing needs you.</span></div>
        ) : (
          <ul className="tx-mini-list">
            <li className="tx-mini-big"><strong className="tt-num">{items.length}</strong><span>waiting</span></li>
            {items.slice(0, 3).map((i) => (
              <li key={`${i.kind}-${i.id}`}><Link href={`/${slug}/approvals`}><span>{i.title}</span>{i.amountMinor ? <em>{fmtValue(i.amountMinor, 'money')}</em> : null}</Link></li>
            ))}
          </ul>
        )}
    </ChartCard>
  );
}

/** Render one widget by id. Returns null when its module's data is not available to this member. */
export function renderWidget(id: string, { data, slug, size }: WidgetCtx): ReactNode {
  const s = data.sales, f = data.finance, inv = data.inventory, p = data.purchasing;
  const wide = size === 'l';
  switch (id) {
    case 'kpi.invoiced': return s && <Kpi size={size} icon={<CircleDollarSign size={16} />} label="Invoiced · 12 weeks" value={fmtValue(sum(s.weeklyInvoiced), 'money')}
      delta={wow(s.weeklyInvoiced)} sub="vs last week" spark={s.weeklyInvoiced} href={`/${slug}/sales/invoices`} />;
    case 'kpi.collected': return s && <Kpi size={size} icon={<HandCoins size={16} />} label="Collected · 12 weeks" value={fmtValue(sum(s.weeklyCollected), 'money')}
      delta={wow(s.weeklyCollected)} sub="vs last week" spark={s.weeklyCollected} color="var(--chart-2)" href={`/${slug}/sales/invoices`} />;
    case 'kpi.receivable': return s && <Kpi size={size} icon={<Banknote size={16} />} label="Receivable" value={fmtValue(s.receivable, 'money')}
      sub={s.overdueCount ? `${s.overdueCount} invoices overdue` : 'Nothing overdue'} color="var(--chart-4)" href={`/${slug}/sales/invoices?f.status=overdue&sort=balanceMinor:desc`}
      progress={{ value: s.receivable ? (s.overdue / s.receivable) * 100 : 0, label: `${fmtValue(s.overdue, 'money')} overdue · ${s.receivable ? Math.round((s.overdue / s.receivable) * 100) : 0}% of receivable` }} />;
    case 'kpi.cash': return f && <Kpi size={size} icon={<Banknote size={16} />} label="Cash & bank" value={fmtValue(f.cash, 'money')}
      sub="net flow per week" spark={f.weeklyNet} color="var(--chart-2)" href={`/${slug}/finance`} />;
    case 'kpi.stock': return inv && <Kpi size={size} icon={<Boxes size={16} />} label="Stock value" value={fmtValue(inv.stockValue, 'money')}
      sub={inv.lowCount ? `${inv.lowCount} items running low` : 'Nothing below reorder point'} spark={inv.weeklyMoves} color="var(--chart-5)" href={`/${slug}/inventory/products?f.stock=low`} />;
    case 'kpi.purchases': return p && <Kpi size={size} icon={<ShoppingCart size={16} />} label="Purchase orders · 12 weeks" value={fmtValue(sum(p.weeklyPo), 'money')}
      sub={`${p.openPo} open · ${fmtValue(p.openPoValue, 'money')}`} spark={p.weeklyPo} color="var(--chart-3)" href={`/${slug}/purchasing/orders?f.status=pending_approval,approved,part_received`} />;
    case 'chart.sales': return s && <SalesTrend data={s} size={size} />;
    case 'chart.monthly': return s && (
      <ChartCard href={`/${slug}/sales/invoices`} title="Invoiced vs collected" sub="Last six months" value={fmtValue(sum(s.monthly.map((m) => m.invoiced)), 'money')}>
        <TrendChart label="Invoiced and collected by month" data={s.monthly} aspect={wide ? '4 / 1' : '16 / 7'}
          series={[{ key: 'invoiced', label: 'Invoiced' }, { key: 'collected', label: 'Collected', color: 'var(--chart-2)' }]} />
      </ChartCard>);
    case 'chart.pipeline': return s && (
      <ChartCard href={`/${slug}/sales/pipeline`} title="Pipeline by stage" sub={`${s.pipeline.reduce((a, x) => a + x.count, 0)} open deals`} value={fmtValue(sum(s.pipeline.map((x) => x.value)), 'money')}>
        <BarsChart label="Open pipeline by stage" horizontal aspect={wide ? '4 / 1' : '16 / 8'} data={s.pipeline.map((x) => ({ name: x.name, value: x.value }))}
          series={[{ key: 'value', label: 'Open value' }]} />
      </ChartCard>);
    case 'chart.customers': return s && (
      <ChartCard href={`/${slug}/sales/customers?sort=outstandingMinor:desc`} title="Top customers owing" sub="Largest open balances" value={fmtValue(sum(s.topCustomers.map((x) => x.value)), 'money')}>
        {s.topCustomers.length ? <BarsChart label="Top customers by balance" horizontal aspect={wide ? '4 / 1' : '16 / 8'}
          data={s.topCustomers.map((x) => ({ name: x.name.length > 18 ? `${x.name.slice(0, 17)}…` : x.name, value: x.value }))}
          series={[{ key: 'value', label: 'Balance', color: 'var(--chart-4)' }]} /> : <p className="tx-chart-empty">Nobody owes you anything.</p>}
      </ChartCard>);
    case 'chart.collection': return s && (
      <ChartCard href={`/${slug}/sales/invoices?f.status=overdue`} title="Collection rate" sub="Cash in as a share of sales, 90 days" glow={false}>
        <ScoreGauge value={s.collectionRate} label="Collection rate" caption="collected" />
      </ChartCard>);
    case 'chart.pnl': return f && (
      <ChartCard href={`/${slug}/finance`} title="Revenue vs expenses" sub="Posted entries, last six months · net result" value={fmtValue(sum(f.pnl.map((m) => m.revenue - m.expense)), 'money')}>
        <BarsChart label="Revenue and expenses by month" aspect={wide ? '4 / 1' : '16 / 8'} data={f.pnl}
          series={[{ key: 'revenue', label: 'Revenue' }, { key: 'expense', label: 'Expenses', color: 'var(--chart-2)' }]} />
      </ChartCard>);
    case 'chart.category': return inv && (
      <ChartCard href={`/${slug}/inventory/products`} title="Stock by category" sub="Value at average cost">
        <ShareDonut label="Stock value by category" total="Stock value" data={inv.byCategory} size={190} />
      </ChartCard>);
    case 'chart.flow': return inv && (
      <ChartCard href={`/${slug}/inventory/movements`} title="Stock in and out" sub="Units per week, last 8 weeks" value={`${fmtValue(sum(inv.flow.map((w) => w.received)), 'qty')} in`}>
        <BarsChart label="Units received and issued per week" format="qty" aspect={wide ? '4 / 1' : '16 / 8'} data={inv.flow}
          series={[{ key: 'received', label: 'Received' }, { key: 'issued', label: 'Issued', color: 'var(--chart-2)' }]} />
      </ChartCard>);
    case 'list.approvals': return <Approvals slug={slug} />;
    default: return null;
  }
}

export const WIDGET_ICON: Record<string, ReactNode> = {
  kpi: <CircleDollarSign size={16} />, chart: <ArrowUpRight size={16} />, list: <Inbox size={16} />,
};
