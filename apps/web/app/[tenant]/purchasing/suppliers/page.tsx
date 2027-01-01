import { fmtPKR } from '@tectonic/core';
import { SupplierForm } from '../client';
import { loadPurchasing } from '../data';
import { Empty, PageHead, Pill, TableWrap, muted, td, tdR, th, thR } from '../ui';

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
        <TableWrap label="Suppliers" minWidth={820}>
          <thead>
            <tr>
              <th scope="col" style={th}>Supplier</th><th scope="col" style={th}>Category</th><th scope="col" style={th}>Terms</th>
              <th scope="col" style={thR}>Billed {year}</th><th scope="col" style={thR}>Payable</th><th scope="col" style={th}>Status</th><th scope="col" style={th}>Action</th>
            </tr>
          </thead>
          <tbody>
            {d.suppliers.map((s: any) => {
              const bills = d.supplierBills.filter((b: any) => b.supplierId === s.id);
              const billedYtd = bills
                .filter((b: any) => String(b.billDate).startsWith(String(year)))
                .reduce((a: number, b: any) => a + b.totalMinor, 0);
              const payable = bills.reduce((a: number, b: any) => a + Math.max(0, b.totalMinor - (b.paidMinor ?? 0)), 0);
              const orders = d.purchaseOrders.filter((p: any) => p.supplierId === s.id).length;
              return (
                <tr key={s.id}>
                  <td style={td}>
                    <strong>{s.name}</strong>
                    <div style={muted}>
                      {[s.code, s.city, s.ntn ? `NTN ${s.ntn}` : null, s.phone].filter(Boolean).join(' · ')}
                      {orders ? ` · ${orders} POs` : ''}
                    </div>
                  </td>
                  <td style={td}>{s.category ?? '—'}</td>
                  <td style={td}>{s.paymentTermsDays ?? 30} days</td>
                  <td style={tdR}>{fmtPKR(billedYtd)}</td>
                  <td style={tdR}>{fmtPKR(payable)}</td>
                  <td style={td}><Pill status={s.status ?? 'active'} /></td>
                  <td style={td}>
                    {d.perms.supplier ? <SupplierForm supplier={{
                      id: s.id, name: s.name, phone: s.phone ?? undefined, email: s.email ?? undefined,
                      ntn: s.ntn ?? undefined, city: s.city ?? undefined, category: s.category ?? undefined,
                      paymentTermsDays: s.paymentTermsDays, status: s.status,
                    }} /> : <span style={muted}>—</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      )}
    </>
  );
}
