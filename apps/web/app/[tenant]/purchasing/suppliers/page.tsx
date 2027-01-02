import DataGrid from '../../../../components/DataGrid';
import { SupplierForm } from '../client';
import { loadPurchasing } from '../data';
import { Empty, PageHead } from '../ui';

export default async function SuppliersPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: slug } = await params;
  const d = await loadPurchasing(slug);
  const year = new Date().getUTCFullYear();

  return (
    <>
      <PageHead title="Suppliers" sub={`${d.suppliers.length} suppliers · spend and payable from your own records`}>
        {d.perms.supplier ? <SupplierForm /> : null}
      </PageHead>
      {d.suppliers.length === 0 ? (
        <Empty text="No suppliers yet. Add the first one and purchase orders can start flowing." />
      ) : (
        <DataGrid list="purchasing.suppliers" caption="Suppliers" exportName="suppliers"
          columns={[
            { key: 'name', label: 'Supplier', sub: 'meta', edit: d.perms.supplier ? { action: 'purchasing.upsertSupplier', field: 'name', kind: 'text', label: 'Name' } : undefined },
            { key: 'phone', label: 'Phone', hidden: true, edit: d.perms.supplier ? { action: 'purchasing.upsertSupplier', field: 'phone', kind: 'text' } : undefined },
            { key: 'category', label: 'Category', edit: d.perms.supplier ? { action: 'purchasing.upsertSupplier', field: 'category', kind: 'text' } : undefined },
            { key: 'city', label: 'City', hidden: true },
            { key: 'paymentTermsDays', label: 'Terms (days)', type: 'number', align: 'right', edit: d.perms.supplier ? { action: 'purchasing.upsertSupplier', field: 'paymentTermsDays', kind: 'number', label: 'Payment terms' } : undefined },
            { key: 'orders', label: 'POs', type: 'number', align: 'right' },
            { key: 'billedMinor', label: `Billed ${year}`, type: 'money', align: 'right' },
            { key: 'payableMinor', label: 'Payable', type: 'money', align: 'right' },
            { key: 'status', label: 'Status', type: 'status' },
          ]}
          filters={[{ key: 'status', label: 'Status' }, { key: 'category', label: 'Category' }, { key: 'city', label: 'City' }]}
          defaultSort={{ key: 'payableMinor', dir: 'desc' }}
          rowActions={[
            { label: 'Purchase orders', icon: 'open', href: `/${slug}/purchasing/orders?f.supplier={name}` },
            { label: 'Email', icon: 'mail', href: 'mailto:{email}' },
            { label: 'Call', icon: 'phone', href: 'tel:{phone}' },
          ]}
          rows={d.suppliers.map((s: any) => {
            const bills = d.supplierBills.filter((b: any) => b.supplierId === s.id);
            return {
              id: s.id, name: s.name, meta: [s.code, s.city, s.ntn ? `NTN ${s.ntn}` : null, s.phone].filter(Boolean).join(' · '),
              phone: s.phone ?? null, email: s.email ?? null, category: s.category ?? null, city: s.city ?? null, paymentTermsDays: s.paymentTermsDays ?? 30,
              orders: d.purchaseOrders.filter((p: any) => p.supplierId === s.id).length,
              billedMinor: bills.filter((b: any) => String(b.billDate).startsWith(String(year))).reduce((a: number, b: any) => a + b.totalMinor, 0),
              payableMinor: bills.reduce((a: number, b: any) => a + Math.max(0, b.totalMinor - (b.paidMinor ?? 0)), 0),
              status: s.status ?? 'active',
            };
          })} />
      )}
    </>
  );
}
