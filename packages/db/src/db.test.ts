import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_TABLES, PLATFORM_TABLES, TENANT_TABLES, enableTenantRls } from './schema';
import { createMemoryStore } from '../../core/src/store';
import { seedAll, seedIfEmpty } from '../../core/src/seed';
import { ROLE_PERMISSIONS } from '../../core/src/permissions';

const migrationsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../migrations');
const initSql = fs.readFileSync(path.join(migrationsDir, '0001_init.sql'), 'utf8');
const rlsSql = fs.readFileSync(path.join(migrationsDir, '0002_rls.sql'), 'utf8');

/** Parse `create table name ( ... );` blocks -> { name, hasTenantId }. */
function parseTables(sql: string) {
  const tables: { name: string; hasTenantId: boolean; body: string }[] = [];
  const re = /create table (\w+) \(([\s\S]*?)\n\);/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sql))) {
    tables.push({ name: m[1], body: m[2], hasTenantId: /^\s*tenant_id uuid not null/m.test(m[2]) });
  }
  return tables;
}

describe('migrations: schema + RLS coverage (docs/03 section 8)', () => {
  const tables = parseTables(initSql);
  const tenantTables = tables.filter((t) => t.hasTenantId).map((t) => t.name);

  it('creates every table from docs/03 with tenant_id on business tables', () => {
    expect(tables.length).toBeGreaterThanOrEqual(95);
    for (const name of [
      'tenants', 'users', 'memberships', 'roles', 'locations', 'module_installs',
      'module_specs', 'change_requests', 'conversations', 'messages', 'ai_calls',
      'audit_log', 'doc_sequences', 'accounts', 'fiscal_periods', 'journal_entries',
      'journal_lines', 'customers', 'deals', 'quotes', 'sales_orders', 'invoices',
      'payments_in', 'credit_notes', 'products', 'uoms', 'uom_conversions',
      'warehouses', 'bins', 'lots', 'stock_moves', 'stock_levels', 'stock_counts',
      'transfers', 'suppliers', 'requisitions', 'rfqs', 'purchase_orders',
      'goods_receipts', 'supplier_bills', 'payments_out', 'registers', 'shifts',
      'pos_orders', 'pos_order_lines', 'pos_payments', 'day_end_postings',
      'employees', 'boms', 'work_orders', 'projects', 'tickets',
    ]) {
      expect(tables.map((t) => t.name), name).toContain(name);
    }
    expect(tenantTables.length).toBeGreaterThanOrEqual(90);
    for (const t of tables.filter((x) => x.hasTenantId)) {
      expect(t.body, t.name).toContain('tenant_id uuid not null references tenants(id)');
      expect(t.body, t.name).toContain('created_at timestamptz');
      expect(t.body, t.name).toContain('custom jsonb');
    }
  });

  it('money is numeric(18,2), quantities numeric(18,4), rates numeric(9,6)', () => {
    expect(initSql).toContain('debit numeric(18,2)');
    expect(initSql).toContain('qty_base numeric(18,4)');
    expect(initSql).toContain('fx_rate numeric(9,6)');
    expect(initSql).toContain('check ((debit = 0) <> (credit = 0))');
    expect(initSql).not.toMatch(/\b(float|double precision|real)\b/);
  });

  it('has triggers for balance, posted immutability, open period, append-only audit', () => {
    for (const needle of [
      'assert_journal_balanced', 'deferrable initially deferred',
      'guard_posted_journal_entry', 'guard_posted_journal_line',
      'guard_journal_period_open', 'guard_done_stock_move',
      'guard_audit_append_only', 'guard_stock_level_nonnegative',
    ]) {
      expect(initSql, needle).toContain(needle);
    }
  });

  it('every CREATE TABLE with tenant_id has enable+force RLS and a tenant_isolation policy', () => {
    for (const name of tenantTables) {
      expect(rlsSql, `${name} enable`).toContain(`alter table ${name} enable row level security;`);
      expect(rlsSql, `${name} force`).toContain(`alter table ${name} force row level security;`);
      expect(rlsSql, `${name} policy`).toContain(`create policy tenant_isolation on ${name}`);
    }
    const policyCount = (rlsSql.match(/create policy tenant_isolation on/g) ?? []).length;
    expect(policyCount).toBe(tenantTables.length);
    // Platform tables carry no tenant_id and no policy.
    for (const name of ['tenants', 'users', 'plan_limits']) {
      expect(tenantTables).not.toContain(name);
      expect(rlsSql).not.toContain(`create policy tenant_isolation on ${name}`);
    }
  });

  it('composite tenant FKs stop cross-tenant references RLS cannot see', () => {
    // Every reference to a tenant-scoped table is (tenant_id, col) ->
    // (tenant_id, id); 113 declared FKs + 8 reference columns that had none.
    expect((initSql.match(/add constraint \w+_tenant_fk foreign key \(tenant_id,/g) ?? []).length).toBe(121);
    expect((initSql.match(/_tenant_id_id_uidx on \w+ \(tenant_id, id\);/g) ?? []).length).toBe(tenantTables.length);
    for (const needle of [
      'guard_membership_tenant_refs', 'guard_fiscal_period_overlap',
      'stock_levels_identity_uidx', 'journal_lines_entry_line_uidx',
      'customers_tenant_code_uidx', 'stock_moves_tenant_number_uidx',
    ]) {
      expect(initSql, needle).toContain(needle);
    }
    // Posted-line guard must check the old entry too (move-out bypass).
    const guard = initSql.slice(initSql.indexOf('guard_posted_journal_line'));
    expect(guard.slice(0, 900)).toContain('old.entry_id');
    expect(guard.slice(0, 900)).toContain('new.entry_id');
  });

  it('schema.ts mirrors the migrations exactly', () => {
    expect(ALL_TABLES.map((t) => t.name).sort()).toEqual(tables.map((t) => t.name).sort());
    expect([...TENANT_TABLES].sort()).toEqual([...tenantTables].sort());
    expect(PLATFORM_TABLES).toContain('tenants');
    for (const t of ALL_TABLES.filter((x) => x.tenantScoped)) {
      expect(t.columns.some((c) => c.name === 'tenant_id'), t.name).toBe(true);
      expect(enableTenantRls(t.name)).toHaveLength(3);
    }
    expect(() => enableTenantRls('tenants')).toThrow();
  });
});

describe('seed: Rehman Textile Mills + Al-Noor Pharmacy', () => {
  const store = createMemoryStore();
  const summary = seedIfEmpty(store);
  const d: any = store.data;
  const rehman = d.tenants.find((t: any) => t.slug === 'rehman');
  const alnoor = d.tenants.find((t: any) => t.slug === 'alnoor');
  const of = (coll: string, tenantId: string) => d[coll].filter((x: any) => x.tenantId === tenantId);

  it('seeds both tenants once; seedIfEmpty is idempotent, force reseeds', () => {
    expect(summary.seeded).toBe(true);
    expect(summary.tenants).toEqual(['rehman', 'alnoor']);
    expect(seedIfEmpty(store).seeded).toBe(false);
    expect(d.tenants).toHaveLength(2);
    const again = createMemoryStore();
    seedAll(again, { force: true });
    expect(JSON.stringify(again.data)).toBe(JSON.stringify(store.data)); // deterministic
    expect(seedAll(store, { force: true }).seeded).toBe(true);
    expect(d.tenants).toHaveLength(2);
  });

  it('Rehman: owner, six role users, roles with ROLE_PERMISSIONS', () => {
    expect(rehman.name).toBe('Rehman Textile Mills');
    expect(rehman.currency).toBe('PKR');
    expect(rehman.fiscalYearStartMonth).toBe(7);
    const emails = of('users', rehman.id).map((u: any) => u.email).sort();
    expect(emails).toEqual([
      'accountant@rehman.example', 'cashier@rehman.example', 'manager@rehman.example',
      'owner@rehman.example', 'storekeeper@rehman.example', 'viewer@rehman.example',
    ]);
    const owner = d.users.find((u: any) => u.email === 'owner@rehman.example');
    expect(owner.name).toBe('Ayesha Raza');
    for (const u of d.users) {
      expect(u.passwordHash).toMatch(/^[0-9a-f]{64}$/); // sha256 hex, never plaintext
    }
    const roles = of('roles', rehman.id);
    expect(roles.map((r: any) => r.key).sort()).toEqual(Object.keys(ROLE_PERMISSIONS).sort());
    for (const r of roles) expect(r.permissions).toEqual(ROLE_PERMISSIONS[r.key]);
    expect(of('memberships', rehman.id)).toHaveLength(6);
  });

  it('Rehman: locations, warehouses+bins, chart, periods, modules', () => {
    expect(of('locations', rehman.id).map((l: any) => l.name).sort())
      .toEqual(['Mill - Faisalabad', 'Shop - Lahore']);
    expect(of('warehouses', rehman.id).length).toBeGreaterThanOrEqual(2);
    expect(of('bins', rehman.id).length).toBeGreaterThanOrEqual(8);
    const accounts = of('accounts', rehman.id);
    expect(accounts.length).toBeGreaterThanOrEqual(58);
    expect(accounts.length).toBeLessThanOrEqual(66);
    for (const code of ['1110', '1120', '1130', '1140', '1150', '2110', '2120', '2130',
      '3110', '4110', '5110', '5120', '6110', '6120', '6130', '6140', '6150']) {
      expect(accounts.some((a: any) => a.code === code), code).toBe(true);
    }
    const periods = of('fiscalPeriods', rehman.id);
    expect(periods.some((p: any) => p.status === 'locked' && p.endsOn < '2026-07-01')).toBe(true);
    const current = periods.find((p: any) => '2026-12-15' >= p.startsOn && '2026-12-15' <= p.endsOn);
    expect(current.status).toBe('open');
    expect(current.fiscalYear).toBe('2026-27');
    expect(periods.filter((p: any) => p.fiscalYear === '2026-27')).toHaveLength(12);
    expect(periods.filter((p: any) => p.fiscalYear === '2025-26')).toHaveLength(12);
    for (const key of ['finance', 'sales', 'inventory', 'purchasing', 'pos']) {
      expect(of('moduleInstalls', rehman.id).some((m: any) => m.moduleKey === key && m.status === 'active'), key).toBe(true);
      const spec = of('moduleSpecs', rehman.id).find((m: any) => m.moduleKey === key);
      expect(spec.version, key).toBe(1);
      expect(spec.spec.key, key).toBe(key);
      expect(Array.isArray(spec.spec.entities), key).toBe(true);
    }
    expect(of('registers', rehman.id).length).toBeGreaterThanOrEqual(1);
    expect(of('docSequences', rehman.id).length).toBeGreaterThanOrEqual(10);
  });

  it('Rehman: 40 products with bale=170kg, 25 customers, 12 suppliers', () => {
    const products = of('products', rehman.id);
    expect(products).toHaveLength(40);
    const cotton = products.filter((p: any) => p.category === 'Raw cotton');
    expect(cotton.length).toBeGreaterThanOrEqual(4);
    for (const p of cotton) {
      expect(p.uomConversions).toContainEqual({ uom: 'bale', factor: 170 });
    }
    for (const name of ['Yarn 20s carded', 'Yarn 30s combed', 'Yarn 40s combed']) {
      expect(products.some((p: any) => p.name === name), name).toBe(true);
    }
    expect(products.some((p: any) => p.category === 'Greige fabric')).toBe(true);
    expect(products.some((p: any) => p.category === 'Dyed fabric')).toBe(true);
    expect(products.some((p: any) => p.category === 'Chemicals')).toBe(true);
    expect(of('customers', rehman.id)).toHaveLength(25);
    expect(of('suppliers', rehman.id)).toHaveLength(12);
  });

  it('six months of transactions; trial balance debits = credits', () => {
    for (const month of ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']) {
      expect(of('invoices', rehman.id).some((i: any) => i.issueDate.startsWith(month)), month).toBe(true);
      expect(of('posOrders', rehman.id).some((i: any) => i.date.startsWith(month)), month).toBe(true);
      expect(of('purchaseOrders', rehman.id).some((i: any) => i.orderDate.startsWith(month)), month).toBe(true);
    }
    expect(of('invoices', rehman.id).length).toBeGreaterThanOrEqual(72);
    expect(of('paymentsIn', rehman.id).length).toBeGreaterThanOrEqual(40);
    expect(of('goodsReceipts', rehman.id).length).toBeGreaterThanOrEqual(30);
    expect(of('supplierBills', rehman.id).length).toBeGreaterThanOrEqual(30);
    expect(of('posOrders', rehman.id).length).toBeGreaterThanOrEqual(150);
    expect(of('stockMoves', rehman.id).length).toBeGreaterThanOrEqual(300);
    for (const tenant of [rehman, alnoor]) {
      const lines = of('journalLines', tenant.id);
      const debit = lines.reduce((s: number, l: any) => s + l.debitMinor, 0);
      const credit = lines.reduce((s: number, l: any) => s + l.creditMinor, 0);
      expect(debit, tenant.slug).toBeGreaterThan(0);
      expect(debit, tenant.slug).toBe(credit);
      // Every posted entry balances on its own.
      for (const entry of of('journalEntries', tenant.id)) {
        const own = lines.filter((l: any) => l.entryId === entry.id);
        expect(own.reduce((s: number, l: any) => s + l.debitMinor, 0), entry.number)
          .toBe(own.reduce((s: number, l: any) => s + l.creditMinor, 0));
        expect(entry.status).toBe('posted');
      }
    }
    expect(of('stockLevels', rehman.id).every((l: any) => l.qty >= 0)).toBe(true);
  });

  it('tenant isolation: every business record carries its tenantId', () => {
    const tenantIds = new Set([rehman.id, alnoor.id]);
    for (const [coll, rows] of Object.entries(d) as [string, any[]][]) {
      if (coll === 'planLimits') continue; // platform-global
      for (const row of rows) {
        expect(tenantIds.has(row.tenantId), `${coll} ${row.id}`).toBe(true);
      }
    }
    // No cross-tenant references between the two demo tenants.
    const rehmanProductIds = new Set(of('products', rehman.id).map((p: any) => p.id));
    for (const line of of('posOrderLines', alnoor.id)) {
      expect(rehmanProductIds.has(line.productId)).toBe(false);
    }
    expect(alnoor.name).toBe('Al-Noor Pharmacy');
    expect(of('products', alnoor.id).length).toBeGreaterThanOrEqual(10);
    expect(of('accounts', alnoor.id).length).toBeGreaterThanOrEqual(15);
    expect(d.users.some((u: any) => u.email === 'owner@alnoor.example' && u.tenantId === alnoor.id)).toBe(true);
    expect(of('posOrders', alnoor.id).length).toBeGreaterThanOrEqual(50);
  });

  it('demo logins: memberships match roles/locations, plans cover modules', () => {
    for (const tenant of [rehman, alnoor]) {
      const roleById = new Map<any, any>(of('roles', tenant.id).map((r: any) => [r.id, r]));
      const locationIds = new Set(of('locations', tenant.id).map((l: any) => l.id));
      for (const m of of('memberships', tenant.id)) {
        expect(m.status).toBe('active');
        expect(roleById.get(m.roleId)?.key, m.roleKey).toBe(m.roleKey);
        for (const loc of m.locationIds) expect(locationIds.has(loc)).toBe(true);
        expect(d.users.some((u: any) => u.id === m.userId && u.tenantId === tenant.id)).toBe(true);
      }
      const plan = d.planLimits.find((x: any) => x.plan === tenant.plan);
      expect(tenant.installedModules.length).toBeLessThanOrEqual(plan.maxModules);
      expect(of('memberships', tenant.id).length).toBeLessThanOrEqual(plan.maxUsers);
      expect(of('fiscalPeriods', tenant.id)).toHaveLength(24); // fixed FYs, no wall clock
    }
    expect(of('users', alnoor.id).map((u: any) => u.email).sort()).toEqual([
      'cashier@alnoor.example', 'manager@alnoor.example', 'owner@alnoor.example',
    ]);
  });

  it('seed money/stock integrity: PO tax by line, CN credited, GL = stock value', () => {
    for (const po of of('purchaseOrders', rehman.id)) {
      const lines = of('poLines', rehman.id).filter((l: any) => l.purchaseOrderId === po.id);
      expect(po.taxMinor, po.number)
        .toBe(lines.reduce((sum: number, l: any) => sum + Math.round(l.lineTotalMinor * l.taxRate), 0));
      for (const l of lines) {
        const product = of('products', rehman.id).find((x: any) => x.id === l.productId);
        expect(l.uom, po.number).toBe(product.baseUom); // qty is in base uom (kg, not bales)
        expect(l.qtyBase).toBe(l.qty);
      }
    }
    for (const cn of of('creditNotes', rehman.id)) {
      const inv = of('invoices', rehman.id).find((i: any) => i.id === cn.invoiceId);
      expect(inv.creditedMinor).toBeGreaterThanOrEqual(cn.totalMinor);
      expect(cn.journalEntryId).toBeTruthy();
    }
    for (const dn of of('deliveries', rehman.id).filter((x: any) => x.status === 'delivered')) {
      expect(of('stockMoves', rehman.id).some((m: any) => m.sourceId === dn.id), dn.number).toBe(true);
    }
    for (const tenant of [rehman, alnoor]) {
      const lines = of('journalLines', tenant.id);
      const balance = (code: string) => lines.filter((l: any) => l.accountCode === code)
        .reduce((sum: number, l: any) => sum + l.debitMinor - l.creditMinor, 0);
      expect(balance('1110'), `${tenant.slug} cash`).toBeGreaterThanOrEqual(0);
      expect(balance('1120'), `${tenant.slug} bank`).toBeGreaterThanOrEqual(0);
      const stockValue = of('stockLevels', tenant.id)
        .reduce((sum: number, l: any) => sum + l.valueMinor, 0);
      // Average-cost rounding only; a transfer/delivery cost leak is far larger.
      expect(Math.abs(balance('1140') - stockValue), `${tenant.slug} inventory`)
        .toBeLessThan(1000000);
      for (const l of lines) expect(l.debitMinor === 0).not.toBe(l.creditMinor === 0);
    }
  });

  it('document numbers unique per tenant; sequences ahead of issued numbers', () => {
    for (const [coll, rows] of Object.entries(d) as [string, any[]][]) {
      const seen = new Set<string>();
      for (const row of rows) {
        if (!row.number) continue;
        const key = `${row.tenantId}|${row.number}`;
        expect(seen.has(key), `${coll} ${row.number}`).toBe(false);
        seen.add(key);
      }
    }
    const seqKeys = new Set<string>();
    for (const seq of d.docSequences) {
      const key = `${seq.tenantId}|${seq.prefix}|${seq.year}`;
      expect(seqKeys.has(key), key).toBe(false);
      seqKeys.add(key);
      expect(seq.next).toBeGreaterThan(1);
    }
  });
});
