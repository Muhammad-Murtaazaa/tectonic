'use client';
import { Component, useState, type ReactNode } from 'react';
import * as UI from '@tectonic/ui';
import DevChrome from '../DevChrome';

// The 44 documented design-system components plus AgentMark, the agent
// disc helper (design/system/components/index.d.ts declares 45 + compact).
// Namespace import + guards: the gallery lights up as packages/ui lands,
// and names anything not exported yet instead of crashing.
const NAMES = [
  'Icon', 'Button', 'IconButton', 'Chip', 'SearchField', 'Checkbox', 'QuantityStepper',
  'Avatar', 'AvatarStack', 'StatusPill', 'HeatMeter', 'Stat', 'DataTable', 'Totals',
  'LeadCard', 'TaskCard', 'ProductTile', 'CartLine', 'TopBar', 'SideRail', 'PageHeader',
  'SectionHeader', 'Panel', 'ActionBar', 'AgentComposer', 'AgentMessage', 'ModuleCard',
  'AgentMark', 'TextField', 'Select', 'Switch', 'Tabs', 'Alert', 'RecordHeader',
  'StageTracker', 'BoardColumn', 'WorkItemCard', 'ActivityFeed', 'ModuleGrid',
  'LineChart', 'BarChart', 'Sparkline', 'ProgressBar', 'BreakdownBar', 'KpiCard',
] as const;

export default function UiGallery() {
  const lib = UI as Record<string, any>;
  const present = NAMES.filter((n) => typeof lib[n] === 'function' || (lib[n] && typeof lib[n] === 'object'));
  return (
    <DevChrome title="UI gallery">
      <h1 className="title" style={{ marginTop: 0 }}>UI gallery</h1>
      <p style={{ color: 'var(--ink-muted)' }}>
        {present.length} of {NAMES.length} components exported from <span className="mono">@tectonic/ui</span>
        {' '}(44 documented components plus the AgentMark helper).
        Toggle theme and locale above; every component must hold up in both.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 24 }}>
        {NAMES.map((name) => (
          <section key={name} aria-label={name} style={{
            padding: 20, borderRadius: 16, border: '1px solid var(--line)', background: 'var(--surface)',
          }}>
            <h2 className="mono" style={{ margin: '0 0 16px', fontSize: 14 }}>{name}</h2>
            {present.includes(name)
              ? <ExampleBoundary name={name}><Example name={name} C={lib[name]} /></ExampleBoundary>
              : <p style={{ color: 'var(--ink-subtle)', margin: 0 }}>Not exported yet from packages/ui.</p>}
          </section>
        ))}
      </div>
    </DevChrome>
  );
}

class ExampleBoundary extends Component<
  { name: string; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) {
      return (
        <p style={{ color: 'var(--danger-text)', margin: 0 }}>
          The {this.props.name} example threw while rendering. Check its props
          in design/system/components.
        </p>
      );
    }
    return this.props.children;
  }
}

function Example({ name, C }: { name: string; C: any }) {
  const [qty, setQty] = useState(2);
  const [tab, setTab] = useState('overview');
  const [checked, setChecked] = useState(true);
  const [on, setOn] = useState(true);
  const [note, setNote] = useState('');
  const row = (kids: ReactNode) => (
    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>{kids}</div>
  );
  try {
    switch (name) {
      case 'Icon': return row(['spark', 'cart', 'box', 'truck', 'factory', 'users', 'chart', 'settings', 'bell', 'search']
        .map((n) => <span key={n} title={n}><C name={n} size={22} /></span>));
      case 'Button': return row(<>
        <C variant="primary">Draft PO</C><C variant="inverse">New invoice</C>
        <C variant="outline">Print receipt</C><C variant="ghost">Cancel</C><C variant="danger">Void invoice</C>
      </>);
      case 'IconButton': return row(<>
        <C icon="bell" label="Notifications" badge="3" /><C icon="spark" label="Ask the agent" variant="lime" />
        <C icon="search" label="Search" variant="ghost" /><C icon="plus" label="Add" variant="inverse" />
      </>);
      case 'Chip': return row(<><C selected>Due today</C><C>Hot clients</C><C count={12}>Overdue</C></>);
      case 'SearchField': return <div style={{ maxWidth: 420 }}><C placeholder="Search customers, invoices, SKUs…" label="Search" /></div>;
      case 'Checkbox': return <C label="Track lots for this product" checked={checked} onChange={(e: any) => setChecked(e.target.checked)} />;
      case 'QuantityStepper': return <C value={qty} onChange={setQty} label="Quantity" />;
      case 'Avatar': return row(<><C name="Ayesha Raza" /><C name="Bilal Ahmed" tone="paper" /><C name="Chen Wei" size={48} /></>);
      case 'AvatarStack': return <C people={['Ayesha Raza', 'Bilal Ahmed', 'Chen Wei', 'Dana Iqbal', 'Elias Ford']} />;
      case 'StatusPill': return row(['positive', 'caution', 'warning', 'danger', 'neutral', 'lime']
        .map((t) => <C key={t} tone={t}>{t}</C>));
      case 'HeatMeter': return row(<>{[0, 1, 2, 3, 4, 5].map((l) => <C key={l} level={l} label={`Heat ${l}`} />)}</>);
      case 'Stat': return row(<>
        <C value="PKR 4.2M" label="Receivables" delta="+6.0%" tone="positive" />
        <C value="17" label="Overdue invoices" delta="-2" tone="warning" />
      </>);
      case 'DataTable': return <C caption="Invoices" columns={[
        { key: 'number', header: 'Invoice' }, { key: 'customer', header: 'Customer' },
        { key: 'total', header: 'Total', align: 'right' },
      ]} rows={[
        { number: 'INV-2026-0001', customer: 'Multan Ginners', total: 'PKR 1,240,000' },
        { number: 'INV-2026-0002', customer: 'Indus Textiles', total: 'PKR 860,500' },
      ]} />;
      case 'Totals': return <div style={{ maxWidth: 360 }}><C rows={[
        { label: 'Subtotal', value: 'PKR 100,000' }, { label: 'Sales tax 18%', value: 'PKR 18,000' },
      ]} total="PKR 118,000" totalLabel="Total due" /></div>;
      case 'LeadCard': return <div style={{ maxWidth: 360 }}><C name="Fatima Noor" role="Procurement head, Indus Textiles" heat={4} sources={['Referral']} /></div>;
      case 'TaskCard': return <div style={{ maxWidth: 420 }}><C active title="Approve PO-2026-0042 for raw cotton" date="Today · 10:30" person={{ name: 'Ayesha Raza' }} /></div>;
      case 'ProductTile': return <div style={{ maxWidth: 220 }}><C name="Cotton yarn 20s" price="PKR 450" icon="box" /></div>;
      case 'CartLine': return <div style={{ maxWidth: 480 }}><C name="Cotton yarn 20s" price="PKR 450" qty={qty} onQty={setQty} total={`PKR ${450 * qty}`} /></div>;
      case 'TopBar': return <C title="Workspace" date="Friday 25 Dec" events={[{ people: [{ name: 'Ayesha Raza' }], label: 'Stock count', time: '10:30' }]} />;
      case 'SideRail': return <C items={[
        { icon: 'home', label: 'Home', active: true }, { icon: 'cart', label: 'POS' },
        { icon: 'box', label: 'Inventory' }, { icon: 'settings', label: 'Settings' },
      ]} />;
      case 'PageHeader': return <C title="Inventory" subtitle="4 locations · 1,186 active items"
        stats={[{ value: 'PKR 8.4M', label: 'Stock value' }, { value: '23', label: 'Low stock' }]} />;
      case 'SectionHeader': return <C title="Overdue invoices" count={17} filters={['All', 'Due today', 'Over 30 days']} active="All" onSearch={() => setNote('Search overdue invoices')} onFilterMenu={() => setNote('Filter options')} />;
      case 'Panel': return <C title="Cash position" icon="wallet"><p style={{ margin: 0, color: 'var(--ink-muted)' }}>Panel body. Flat, layered by tone.</p></C>;
      case 'ActionBar': return <C lead="3 selected" actions={[
        { label: 'Print labels', icon: 'printer' }, { label: 'Draft PO', icon: 'plus', variant: 'primary' },
      ]} />;
      case 'AgentComposer': return <C placeholder="Ask in English, Urdu or Roman Urdu…"
        suggestions={['Which invoices are overdue?', 'What stock is running low?']} />;
      case 'AgentMessage': return <C from="agent" name="Tectonic Agent" time="06:00"
        steps={[{ label: 'Checked 1,186 products', status: 'done' }, { label: 'Drafted PO-2026-0042', status: 'done' }]}>
        Raw cotton covers 9 days at this week&apos;s spinning rate. I drafted a PO for 1,200 bales; approve it and I will send it.
      </C>;
      case 'ModuleCard': return <div style={{ maxWidth: 360 }}><C name="Inventory" icon="box" status="ready" description="Products, stock and reorder." /></div>;
      case 'AgentMark': return row(<><C size={28} /><C size={44} /></>);
      case 'TextField': return <div style={{ maxWidth: 360 }}><C label="Unit price" defaultValue="450" hint="Per kg, before tax." /></div>;
      case 'Select': return <div style={{ maxWidth: 360 }}><C label="Warehouse" options={['Main store', 'Faisalabad', 'Karachi']} /></div>;
      case 'Switch': return <C label="Allow negative stock" checked={on} onChange={setOn} />;
      case 'Tabs': return <C items={['Overview', 'Lines', 'Payments', 'Activity'].map((label) => ({ id: label.toLowerCase(), label }))} value={tab} onChange={setTab} label="Record views" />;
      case 'Alert': return <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <C tone="agent" title="I drafted a purchase order">1,200 bales from Multan Ginners. Approve and I will send it.</C>
        <C tone="warning" title="Period closes Friday">3 journals are still in draft.</C>
      </div>;
      case 'RecordHeader': return <C icon="receipt" id="INV-2026-0001" title="Multan Ginners" status="Overdue" statusTone="danger" meta={[{ label: 'Due', value: '12 Dec 2026' }, { label: 'Total', value: 'PKR 1,240,000' }]} />;
      case 'StageTracker': return <C steps={[{ label: 'Quotation', status: 'done' }, { label: 'Sales order', status: 'done' }, { label: 'Delivery', status: 'current' }, { label: 'Invoice', status: 'todo' }, { label: 'Paid', status: 'todo' }]} />;
      case 'BoardColumn': return <div style={{ maxWidth: 320 }}><C title="Qualified" count={2}>
        <p style={{ color: 'var(--ink-muted)', margin: 0 }}>Cards land here.</p></C></div>;
      case 'WorkItemCard': return <div style={{ maxWidth: 360 }}><C id="WO-2026-0147" title="Spin 1.8 t of 30s combed" subtitle="Ravi Denim Exports" priority="high" progress={46} progressLabel="Woven" progressValue="11,040 m" due="14 Nov" people={[{ name: 'Rashid Ali' }]} /></div>;
      case 'ActivityFeed': return <C items={[
        { who: 'Ayesha Raza', action: 'approved', target: 'PO-2026-0042', time: '10:30', icon: 'check' },
        { who: 'Tectonic Agent', action: 'drafted a reorder for', target: 'raw cotton', time: '06:00', agent: true },
      ]} />;
      case 'ModuleGrid': return (<div>
        <C suites={[{ name: 'Core', modules: [
          { name: 'Sales & CRM', icon: 'trend-up', installed: true, caption: 'Pipeline, quotes, invoices' },
          { name: 'Inventory', icon: 'box', installed: true, caption: 'Products and stock' },
          { name: 'Finance', icon: 'calculator', caption: 'Add module' },
          { name: 'People', icon: 'users', caption: 'Add module' },
        ] }]}
          onOpen={(m: any) => setNote(`Opened ${m.name}`)}
          onBuild={() => setNote('Describe a new module to the agent')} />
        {note ? <p style={{ color: 'var(--ink-muted)' }} aria-live="polite">{note}</p> : null}
      </div>);
      case 'LineChart': return <C labels={['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']}
        series={[{ name: 'Revenue', values: [3.1, 3.8, 3.4, 4.2, 4.0, 4.6] }]} />;
      case 'BarChart': return <C labels={['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']}
        series={[{ name: 'Orders', values: [42, 55, 48, 63, 58, 71] }]} />;
      case 'Sparkline': return <C values={[3, 5, 4, 6, 5, 8, 7]} />;
      case 'ProgressBar': return <div style={{ maxWidth: 420 }}><C value={72} label="Stock count progress" /></div>;
      case 'BreakdownBar': return <C items={[
        { label: 'Raw material', value: 52 }, { label: 'Work in progress', value: 28 }, { label: 'Finished goods', value: 20 },
      ]} />;
      case 'KpiCard': return <div style={{ maxWidth: 320 }}><C label="Revenue this month" value="PKR 4.6M" delta="+6.0%" trend={[3, 5, 4, 6, 5, 8]} deltaTone="positive" direction="up" /></div>;
      default: return <C />;
    }
  } catch (e: any) {
    return <p style={{ color: 'var(--danger-text)', margin: 0 }}>
      Example props did not render ({e?.message ?? 'error'}). Check this component&apos;s props in design/system/components.
    </p>;
  }
}
