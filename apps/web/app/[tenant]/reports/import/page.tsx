import { redirect } from 'next/navigation';
import { can } from '@tectonic/core';
import { requireSession } from '../../../../lib/session';
import ImportClient from './ImportClient';
import { ReportsNav } from '../_shared';
import '../reports.css';

export const dynamic = 'force-dynamic';

export default async function ImportPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const s = await requireSession(tenant);
  if (!s) redirect('/sign-in');
  if (!can(s.ctx, 'reports', 'view')) return <main className="rpt"><h1>Reports</h1><p className="sub">You don't have access to reports. Ask the owner for access.</p></main>;
  // Importing creates products, so it needs inventory create, not just
  // reports view — say so up front instead of failing at Confirm.
  if (!can(s.ctx, 'inventory', 'create') && !can(s.ctx, 'inventory.product', 'create'))
    return (
      <main className="rpt">
        <h1>Import products</h1>
        <ReportsNav tenant={tenant} current="import" />
        <p className="sub">You can view reports, but importing products needs inventory access. Ask the owner for access.</p>
      </main>
    );
  return (
    <main className="rpt">
      <h1>Import products</h1>
      <p className="sub">Bring a spreadsheet into {s.tenant.name}: upload or paste CSV, check the mapping, fix row errors, then confirm</p>
      <ReportsNav tenant={tenant} current="import" />
      <ImportClient />
    </main>
  );
}
