import Link from 'next/link';
import DashboardWall from '../../components/dashboard/DashboardWall';
import SetupGuide, { type SetupStep } from '../../components/SetupGuide';
import SinceLastVisit from '../../components/SinceLastVisit';
import { buildDashboardData } from '../../lib/dashboard-data';
import { WIDGETS, sanitizeLayout } from '../../lib/dashboard-layout';
import { redirect } from 'next/navigation';
import {
  ArrowUpRight, BarChart3, Calculator, CheckCircle2, Factory, Headset, KanbanSquare,
  Package, Settings, ShoppingCart, TrendingUp, Truck, Users,
} from 'lucide-react';
import { canViewModule, resolveInstalled, visibleGroups } from '../../components/nav';
import { requireSession } from '../../lib/session';
import { Blobby } from '@tectonic/ui';

const ICONS: Record<string, any> = {
  'trend-up': TrendingUp, cart: ShoppingCart, box: Package, truck: Truck, factory: Factory,
  calculator: Calculator, users: Users, kanban: KanbanSquare, headset: Headset,
  chart: BarChart3, settings: Settings,
};
const OPEN = (st: unknown) => !['paid', 'void', 'cancelled', 'canceled', 'draft', 'closed', 'complete', 'completed']
  .includes(String(st ?? '').toLowerCase());
const pktToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
const pkr = (minor: number) => `PKR ${Math.round(minor / 100).toLocaleString('en-PK')}`;

export default async function WorkspaceHome({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: slug } = await params;
  const session = await requireSession(slug);
  if (!session) redirect('/sign-in');
  const { store, tenant, user, ctx } = session;
  const tid = tenant.id;
  const all = (c: any) => store.all(c, tid);
  const today = pktToday();

  // Real counts for the briefing — never invented numbers.
  const invoices = all('invoices');
  const overdue = invoices.filter((i: any) =>
    OPEN(i.status) && (i.paidMinor ?? 0) < (i.totalMinor ?? 0) &&
    String(i.dueDate ?? '').slice(0, 10) && String(i.dueDate).slice(0, 10) < today);
  const overdueMinor = overdue.reduce((a: number, i: any) => a + Math.max(0, (i.totalMinor ?? 0) - (i.paidMinor ?? 0)), 0);

  const onHand = new Map<string, number>();
  for (const l of all('stockLevels')) onHand.set(l.productId, (onHand.get(l.productId) ?? 0) + (l.qty ?? l.onHand ?? l.quantity ?? 0));
  const products = all('products').filter((p: any) => String(p.status ?? 'active').toLowerCase() !== 'archived');
  const lowStock = products.filter((p: any) =>
    (p.reorderPoint ?? 0) > 0 && (onHand.get(p.id) ?? p.stockQty ?? p.onHand ?? 0) <= p.reorderPoint);

  const pendingCards = all('actionCards').filter((c: any) => String(c.status ?? 'pending').toLowerCase() === 'pending');
  const pendingChanges = all('changeRequests').filter((c: any) =>
    ['pending', 'awaiting_approval', 'proposed'].includes(String(c.status ?? '').toLowerCase()));

  const counts: Record<string, string> = {
    sales: `${all('customers').length} customers · ${invoices.length} invoices`,
    pos: `${all('posOrders').length} orders · ${all('registers').length} registers`,
    inventory: `${products.length} products · ${all('warehouses').length} warehouses`,
    purchasing: `${all('suppliers').length} suppliers · ${all('purchaseOrders').length} purchase orders`,
    manufacturing: `${all('customRecords').filter((r: any) => /work.?order/i.test(String(r.moduleKey ?? r.entity ?? ''))).length} work orders`,
    finance: `${all('accounts').length} accounts · ${all('journalEntries').length} journal entries`,
    people: `${all('memberships').length} people with access`,
    projects: `${all('customRecords').filter((r: any) => /project/i.test(String(r.moduleKey ?? r.entity ?? ''))).length} projects`,
    service: `${all('customRecords').filter((r: any) => /ticket/i.test(String(r.moduleKey ?? r.entity ?? ''))).length} tickets`,
    reports: `${all('scheduledReports').length} scheduled reports`,
    settings: `${all('memberships').length} users · ${resolveInstalled(tenant, all('moduleInstalls')).filter((k) => k !== 'settings').length} modules installed`,
  };

  const groups = visibleGroups(resolveInstalled(tenant, all('moduleInstalls')), ctx.permissions, ctx.roleKey);
  const firstName = String(user.name ?? '').split(/\s+/)[0];

  // Briefing counts respect the same installed+permitted filtering as the
  // sidebar: a role that cannot view Sales never sees overdue amounts here.
  const installed = resolveInstalled(tenant, all('moduleInstalls'));
  const canSee = (m: string) => installed.includes(m) && canViewModule(ctx.permissions, ctx.roleKey, m);
  const canApprove = ctx.roleKey === 'owner' || Object.values(ctx.permissions ?? {})
    .some((a: any) => a?.some((x: string) => ['*', 'create', 'edit', 'approve'].includes(x)));
  const showOverdue = canSee('sales') ? overdue : [];
  const showLow = canSee('inventory') ? lowStock : [];
  const showCards = canApprove ? pendingCards.length : 0;
  const showChanges = canApprove ? pendingChanges.length : 0;

  const briefing: { text: string; href?: string; cta?: string }[] = [];
  if (showCards) briefing.push({
    text: `I have ${showCards} action${showCards === 1 ? '' : 's'} waiting for your approval. Nothing moves until you say so — open me with Ctrl/⌘J to review ${showCards === 1 ? 'it' : 'them'}.`,
  });
  if (showChanges) briefing.push({
    text: `${showChanges} module change${showChanges === 1 ? ' is' : 's are'} drafted and waiting to be published from the module builder.`,
    href: `/${slug}/settings/modules`, cta: 'Open modules',
  });
  if (showOverdue.length) briefing.push({
    text: `${showOverdue.length} invoice${showOverdue.length === 1 ? ' is' : 's are'} overdue, ${pkr(overdueMinor)} still to collect.`,
    href: `/${slug}/sales/invoices`, cta: 'Open invoices',
  });
  if (showLow.length) briefing.push({
    text: `${showLow.length} product${showLow.length === 1 ? ' is' : 's are'} at or below reorder point${showLow[0]?.name ? `, starting with ${showLow[0].name}` : ''}.`,
    href: `/${slug}/inventory/reorder`, cta: 'See reorder list',
  });
  if (!briefing.length) briefing.push({
    text: 'Nothing in your modules needs you right now. Ask me anything with Ctrl/\u2318J.',
  });

  const visibleKeys = new Set(groups.map((g) => g.key));
  const tasks: { label: string; href: string; done: boolean }[] = [
    { label: 'Add your first customer', href: `/${slug}/sales/customers`, done: all('customers').length > 0, mod: 'sales' },
    { label: 'Add products and opening stock', href: `/${slug}/inventory/products`, done: products.length > 0, mod: 'inventory' },
    { label: 'Invite your team and set roles', href: `/${slug}/settings/users`, done: all('memberships').length > 1, mod: 'settings' },
    { label: 'Check the chart of accounts', href: `/${slug}/finance/accounts`, done: all('accounts').length > 0, mod: 'finance' },
    { label: 'Review installed modules', href: `/${slug}/settings/modules`, done: installed.some((k) => k !== 'settings' && k !== 'reports'), mod: 'settings' },
  ].filter((t) => visibleKeys.has(t.mod));

  const openTasks = tasks.filter((t) => !t.done);

  // Customizable dashboard: data for every widget this member may see, and their saved layout.
  const dashData = buildDashboardData(store, tid, canSee);
  const available = WIDGETS.filter((w) => w.module === 'any' || canSee(w.module)).map((w) => w.id);
  const savedLayout = store.all('savedViews', tid)
    .find((v: any) => v.userId === user.id && v.list === 'dashboard.home' && v.name === 'Layout')?.state?.layout;
  const layout = sanitizeLayout(savedLayout ?? null, available);

  // Setup guide: every step is checked against real data.
  const prefs: any = store.all('userPrefs', tid).find((p: any) => p.userId === user.id) ?? {};
  const onboarding = prefs.onboarding ?? {};
  const issuedInvoice = invoices.some((i: any) => !['draft', 'void'].includes(String(i.status)));
  const usedAgent = all('actionCards').length > 0 || all('auditLog').some((a: any) => a.actorId === user.id && /^agent\./.test(String(a.action)));
  const isOwnerish = ['owner', 'manager'].includes(String(ctx.roleKey));
  const setupSteps = ([
    isOwnerish && canSee('settings') && { key: 'team', title: 'Invite your team', body: 'Give each person a role so they only see what they need.', done: all('memberships').length > 1, href: `/${slug}/settings/users`, cta: 'Invite' },
    canSee('sales') && { key: 'customers', title: 'Add your customers', body: 'Type them in or import a spreadsheet.', done: all('customers').length > 0, href: `/${slug}/sales/customers`, cta: 'Add customers' },
    canSee('inventory') && { key: 'products', title: 'Add products and opening stock', body: 'Prices, units and reorder points.', done: products.length > 0, href: `/${slug}/inventory/products`, cta: 'Add products' },
    canSee('sales') && { key: 'invoice', title: 'Send your first invoice', body: 'Issuing posts to the ledger for you.', done: issuedInvoice, href: `/${slug}/sales/invoices/new`, cta: 'New invoice' },
    { key: 'tour', title: 'Take the 1-minute tour', body: 'Blobby shows you where everything lives.', done: !!onboarding.tourDoneAt, action: 'tour', cta: 'Start tour' },
    { key: 'agent', title: 'Give Blobby a task', body: 'Try "draft a PO for low stock" and approve the result.', done: usedAgent, action: 'agent', cta: 'Try it' },
    { key: 'dashboard', title: 'Make the dashboard yours', body: 'Drag, resize and add the numbers you check daily.', done: !!savedLayout, action: 'customize', cta: 'Customize' },
    { key: 'pin', title: 'Pin a page you use every day', body: 'Tap the star next to any page title.', done: all('pins').some((p: any) => p.userId === user.id), href: `/${slug}/sales/invoices`, cta: 'Show me' },
  ].filter(Boolean)) as SetupStep[];
  const showSetup = !onboarding.setupDismissedAt;
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: tenant.timezone || 'Asia/Karachi' }).format(new Date()));
  const greeting = hour < 5 ? 'Working late' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div style={{ padding: '32px 24px 56px', maxWidth: 1240, margin: '0 auto', boxSizing: 'border-box' }}>
      <p style={{ color: 'var(--ink-muted)', margin: '0 0 4px', fontSize: 13 }}>{tenant.name} · Workspace</p>
      <h1 className="title" style={{ margin: '0 0 20px' }}>{greeting}{firstName ? `, ${firstName}` : ''}</h1>
      <SinceLastVisit slug={slug} />
      {showSetup && <SetupGuide steps={setupSteps} collapsed={!!onboarding.setupCollapsed} />}

      <section aria-label="Agent briefing" style={{
        display: 'flex', gap: 16, padding: 20, borderRadius: 24, marginBottom: 32,
        background: 'var(--surface)', border: '1px solid var(--line)', flexWrap: 'wrap',
      }}>
        {/* Blobby reads the room: thinking when something needs attention, happy when all is clear */}
        <Blobby size={56} mood={showOverdue.length || showLow.length || showCards + showChanges ? 'thinking' : 'happy'}
          label="Tectonic Agent" style={{ flex: '0 0 auto' }} />
        <div style={{ flex: 1, minWidth: 'min(260px, 100%)' }}>
          <h2 style={{ fontWeight: 600, fontSize: 14, margin: '0 0 6px' }}>Tectonic Agent · briefing</h2>
          {briefing.map((b, i) => (
            <p key={i} style={{ margin: '0 0 8px', color: 'var(--ink-muted)', lineHeight: '22px' }}>
              {b.text}{' '}
              {b.href && <Link href={b.href} style={{ color: 'var(--lime-text)', fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: 3 }}>{b.cta}</Link>}
            </p>
          ))}
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginTop: 12 }}>
            {[
              [showOverdue.length, 'Overdue invoices'], [showLow.length, 'Low-stock products'],
              [showCards + showChanges, 'Pending approvals'],
            ].map(([n, label]) => (
              <span key={label as string}>
                <span className="tt-num" data-countup style={{ fontSize: 28, fontWeight: 500, letterSpacing: '-0.02em' }}>{n}</span>{' '}
                <span style={{ color: 'var(--ink-muted)', fontSize: 13 }}>{label}</span>
              </span>
            ))}
          </div>
        </div>
      </section>

      <DashboardWall slug={slug} data={dashData} available={available} initialLayout={layout} />

      <h2 className="heading" style={{ margin: '0 0 16px' }}>Your modules</h2>
      {groups.length === 0 ? (
        <p style={{ color: 'var(--ink-muted)' }}>
          No modules are visible for your role yet. Ask the owner to grant access in Settings, under Users &amp; roles.
        </p>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(min(260px,100%),1fr))', gap: 12, marginBottom: 40 }}>
          {groups.map((g) => {
            const Icon = ICONS[g.icon] ?? Package;
            return (
              <Link key={g.key} href={`/${slug}/${g.items[0]?.path ?? g.key}`} style={{
                display: 'block', padding: 20, borderRadius: 16, background: 'var(--surface)',
                border: '1px solid var(--line)', color: 'var(--ink)',
              }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    width: 40, height: 40, borderRadius: 12, background: 'var(--surface-strong)', flex: '0 0 auto',
                  }}><Icon size={20} strokeWidth={1.5} aria-hidden /></span>
                  <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere', fontWeight: 600, fontSize: 16 }}>{g.label}</span>
                  <ArrowUpRight size={18} strokeWidth={1.5} style={{ flex: '0 0 auto' }} aria-hidden />
                </span>
                <span style={{ display: 'block', color: 'var(--ink-muted)', marginTop: 12, lineHeight: '20px' }}>{g.blurb}</span>
                {g.preview && (
                  <span style={{
                    display: 'inline-block', marginTop: 12, padding: '1px 7px', borderRadius: 9999,
                    background: 'var(--surface-strong)', color: 'var(--ink-muted)',
                    fontSize: 11, lineHeight: '16px', fontWeight: 600,
                  }}>Preview</span>
                )}
                <span className="tt-num" style={{ display: 'block', marginTop: 12, fontSize: 13, color: 'var(--ink-subtle)', overflowWrap: 'anywhere' }}>
                  {counts[g.key]}
                </span>
              </Link>
            );
          })}
        </div>
      )}

    </div>
  );
}
