import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireSession } from '../../../../lib/session';
import { fmt } from '../_format';

export const dynamic = 'force-dynamic';

export default async function PosShiftsPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const s = await requireSession(tenant);
  if (!s) redirect('/sign-in');
  const { store, ctx } = s;
  const currency = s.tenant.currency || 'PKR';
  const registerNameOf = new Map(store.all('registers', ctx.tenantId).map((r: any) => [r.id, r.name]));
  const userNameOf = new Map(store.all('users').map((u: any) => [u.id, u.name]));
  const shifts = store.all('shifts', ctx.tenantId)
    .sort((a: any, b: any) => String(b.openedAt).localeCompare(String(a.openedAt)))
    .slice(0, 100)
    .map((sh: any) => ({
      ...sh,
      registerName: sh.registerName ?? registerNameOf.get(sh.registerId) ?? 'Register',
      openedByName: sh.openedByName ?? userNameOf.get(sh.openedBy) ?? '—',
      salesMinor: store.all('posOrders', ctx.tenantId)
        .filter((o: any) => o.shiftId === sh.id && o.status === 'paid')
        .reduce((a: number, o: any) => a + (o.totalMinor || 0), 0),
    }));
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 28, lineHeight: '34px', fontWeight: 500, letterSpacing: '-.015em' }}>Shifts</h2>
          <p className="pos-sub">Open and close registers, count cash.</p>
        </div>
        <Link className="pos-btn primary" href={`/${tenant}/pos/register`}>Open register</Link>
      </div>
      <section className="pos-card pos-scroll" style={{ padding: 0, overflowX: 'auto' }} tabIndex={0} role="region" aria-label="Shifts table, scrollable">
        {shifts.length === 0 ? <p className="pos-empty">No shifts yet. Open one from the register with an opening float.</p> : (
          <table className="pos-table" aria-label="Register shifts">
            <thead><tr><th scope="col">Register</th><th scope="col">Cashier</th><th scope="col">Opened</th><th scope="col" className="num">Sales</th><th scope="col" className="num">Variance</th><th scope="col">Status</th><th scope="col"><span className="pos-sr-only">Actions</span></th></tr></thead>
            <tbody>
              {shifts.map((sh: any) => (
                <tr key={sh.id}>
                  <td>{sh.registerName || 'Register'}</td>
                  <td>{sh.openedByName || '—'}</td>
                  <td>{sh.openedAt ? new Date(sh.openedAt).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                  <td className="num">{fmt(sh.salesMinor, currency)}</td>
                  <td className="num">{sh.varianceMinor == null ? '—' : fmt(sh.varianceMinor, currency)}</td>
                  <td><span className={`pos-chip ${sh.status === 'open' ? 'positive' : ''}`}>{sh.status === 'open' ? 'Open' : 'Closed'}</span></td>
                  <td className="num">{sh.status === 'open' && <Link className="pos-btn" aria-label={`Close shift on ${sh.registerName || 'Register'}${sh.openedByName ? `, opened by ${sh.openedByName}` : ''}`} href={`/${tenant}/pos/shifts/${sh.id}/close`}>Close shift</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
