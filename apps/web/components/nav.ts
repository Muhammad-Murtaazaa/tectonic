// Module catalogue for the app shell (docs/05 §5, design/screens/App_Sidebar).
// Pure data + helpers: safe to import from server and client components.
export interface NavItem { label: string; path: string }
export interface ModuleGroup {
  key: string; label: string; icon: string; blurb: string; items: NavItem[];
  /** Later module: screens are a preview, so nav/home/palette must say so
   *  before the user lands there (C4 QA addendum). */
  preview?: boolean;
}
/** Label with the preview suffix, for aria-labels, titles and palette rows
 *  where a visual pill cannot carry the meaning on its own. */
export const groupLabel = (g: ModuleGroup): string =>
  g.preview ? `${g.label} (preview)` : g.label;
const it = (label: string, path: string): NavItem => ({ label, path });

export const MODULE_GROUPS: ModuleGroup[] = [
  { key: 'sales', label: 'Sales & CRM', icon: 'trend-up', blurb: 'Pipeline, customers, quotes, orders and invoices.',
    items: [it('Dashboard', 'sales'), it('Pipeline', 'sales/pipeline'), it('Customers', 'sales/customers'), it('Quotes & orders', 'sales/orders'), it('Invoices', 'sales/invoices')] },
  { key: 'pos', label: 'Point of sale', icon: 'cart', blurb: 'Register, orders, shifts and day-end.',
    items: [it('Register', 'pos/register'), it('Orders', 'pos/orders'), it('Shifts', 'pos/shifts'), it('Day-end', 'pos/day-end')] },
  { key: 'inventory', label: 'Inventory', icon: 'box', blurb: 'Products, stock levels, movements, counts and reorder.',
    items: [it('Dashboard', 'inventory'), it('Products', 'inventory/products'), it('Stock levels', 'inventory/stock'), it('Movements', 'inventory/movements'), it('Counts', 'inventory/counts'), it('Reorder', 'inventory/reorder')] },
  { key: 'purchasing', label: 'Purchasing', icon: 'truck', blurb: 'Requisitions, RFQs, purchase orders, receipts and bills.',
    items: [it('Dashboard', 'purchasing'), it('Requisitions', 'purchasing/requisitions'), it('RFQs', 'purchasing/rfqs'), it('Purchase orders', 'purchasing/orders'), it('Receipts', 'purchasing/receipts'), it('Bills', 'purchasing/bills'), it('Suppliers', 'purchasing/suppliers')] },
  { key: 'manufacturing', preview: true, label: 'Manufacturing', icon: 'factory', blurb: 'Work orders, bills of materials, planning and quality.',
    items: [it('Dashboard', 'manufacturing'), it('Work orders', 'manufacturing/work-orders'), it('Bill of materials', 'manufacturing/boms/denim-10oz-indigo'), it('Planning', 'manufacturing/planning'), it('Quality', 'manufacturing/quality'), it('Maintenance', 'manufacturing/maintenance')] },
  { key: 'finance', label: 'Finance', icon: 'calculator', blurb: 'Chart of accounts, journals, trial balance and period close.',
    items: [it('Dashboard', 'finance'), it('Chart of accounts', 'finance/accounts'), it('Journal entries', 'finance/journals'), it('Trial balance', 'finance/trial-balance'), it('Period close', 'finance/close')] },
  { key: 'people', preview: true, label: 'People', icon: 'users', blurb: 'Directory, attendance, leave, payroll and recruiting.',
    items: [it('Dashboard', 'people'), it('Directory', 'people/directory'), it('Attendance', 'people/attendance'), it('Leave', 'people/leave'), it('Payroll', 'people/payroll'), it('Recruiting', 'people/recruiting')] },
  { key: 'projects', preview: true, label: 'Projects', icon: 'kanban', blurb: 'Portfolio, tasks, timeline, timesheets and billing.',
    items: [it('Portfolio', 'projects'), it('Tasks', 'projects/tasks'), it('Timeline', 'projects/timeline'), it('Timesheets', 'projects/timesheets'), it('Billing', 'projects/billing'), it('Resources', 'projects/resources')] },
  { key: 'service', preview: true, label: 'Service desk', icon: 'headset', blurb: 'Tickets, field visits, assets, SLA and knowledge base.',
    items: [it('Dashboard', 'service'), it('Tickets', 'service/tickets'), it('Field visits', 'service/visits'), it('Assets', 'service/assets'), it('SLA policies', 'service/sla'), it('Knowledge base', 'service/kb')] },
  { key: 'reports', label: 'Reports', icon: 'chart', blurb: 'Catalogue, ask a question, builder and scheduled reports.',
    items: [it('Catalogue', 'reports'), it('Ask a question', 'reports/ask'), it('Builder', 'reports/builder'), it('Scheduled', 'reports/scheduled')] },
  { key: 'settings', label: 'Settings', icon: 'settings', blurb: 'Company, users and roles, branding, modules and billing.',
    items: [it('Company', 'settings/company'), it('Users & roles', 'settings/users'), it('Branding', 'settings/branding'), it('Documents', 'settings/documents'), it('Form fields', 'settings/forms'), it('Modules', 'settings/modules'), it('Integrations', 'settings/integrations'), it('Audit log', 'settings/audit'), it('Billing', 'settings/billing')] },
];

// Keys other streams may use for the same module.
const ALIASES: Record<string, string> = {
  crm: 'sales', sales_crm: 'sales', 'sales-crm': 'sales', point_of_sale: 'pos', 'point-of-sale': 'pos',
  stock: 'inventory', procurement: 'purchasing', production: 'manufacturing', accounting: 'finance',
  gl: 'finance', hr: 'people', employees: 'people', helpdesk: 'service', 'service-desk': 'service',
  servicedesk: 'service', admin: 'settings',
};
export const normalizeModuleKey = (k: unknown): string => {
  const s = String(k ?? '').trim().toLowerCase();
  return ALIASES[s] ?? s;
};

/** Installed keys from tenant.installedModules and/or moduleInstalls rows.
 *  A non-empty installedModules is authoritative (a stale "active" install row
 *  must not resurrect a module the owner turned off); an empty/absent list
 *  falls back to install rows. Nothing installed anywhere means only the
 *  always-on areas show -- never the full catalogue. */
export function resolveInstalled(tenant: any, installs: any[] = []): string[] {
  const fromTenant = new Set<string>();
  for (const m of tenant?.installedModules ?? []) fromTenant.add(normalizeModuleKey(typeof m === 'string' ? m : m?.key ?? m?.moduleKey));
  fromTenant.delete('');
  const keys = fromTenant.size ? fromTenant : new Set<string>();
  if (!fromTenant.size) {
    for (const r of installs ?? []) {
      if (r && !['removed', 'uninstalled', 'disabled', 'inactive'].includes(String(r.status ?? 'active').toLowerCase()))
        keys.add(normalizeModuleKey(r.moduleKey ?? r.key ?? r.module));
    }
    keys.delete('');
  }
  // Reports is always on (settings catalogue) and Settings is how modules get
  // installed; never trap the owner out of either. Permission filtering in
  // visibleGroups still hides them from roles that may not view them.
  keys.add('reports');
  keys.add('settings');
  return [...keys];
}

/** Client-side mirror of core can(ctx, module, 'view'). */
export function canViewModule(
  permissions: Record<string, string[]> | undefined | null,
  roleKey: string | undefined | null,
  moduleKey: string,
): boolean {
  if (!permissions && !roleKey) return true;
  if (roleKey === 'owner') return true;
  const p = permissions ?? {};
  const grants = (a: string[] | undefined) => !!a && (a.includes('*') || a.includes('view'));
  if (grants(p['*']) || grants(p[moduleKey])) return true;
  // Entity-level grants (e.g. sales.invoice: [view]) and the coarse
  // <module>.view key both mean the module itself is viewable.
  return Object.entries(p).some(([k, a]) => k.startsWith(`${moduleKey}.`) && grants(a));
}

export function visibleGroups(
  installed: string[] | undefined | null,
  permissions: Record<string, string[]> | undefined | null,
  roleKey?: string | null,
): ModuleGroup[] {
  const set = installed == null ? null : new Set(installed.map(normalizeModuleKey));
  return MODULE_GROUPS.filter(
    (g) => (!set || set.has(g.key)) && canViewModule(permissions, roleKey, g.key),
  );
}

export const groupForPath = (rest: string): ModuleGroup | undefined =>
  MODULE_GROUPS.find((g) => rest === g.key || rest.startsWith(`${g.key}/`)) ??
  MODULE_GROUPS.find((g) => g.items.some((i) => rest === i.path || rest.startsWith(`${i.path}/`)));

export const humanise = (s: string) =>
  s.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
