import { redirect } from 'next/navigation';
import { can } from '@tectonic/core';
import { requireSession } from '../../../../lib/session';
import BuilderClient from './BuilderClient';
import { ReportsNav } from '../_shared';
import '../reports.css';

export const dynamic = 'force-dynamic';

export default async function BuilderPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const s = await requireSession(tenant);
  if (!s) redirect('/sign-in');
  if (!can(s.ctx, 'reports', 'view')) return <main className="rpt"><h1>Reports</h1><p className="sub">You don't have access to reports. Ask the owner for access.</p></main>;
  return (
    <main className="rpt">
      <h1>Report builder</h1>
      <p className="sub">Choose data, fields and a grouping for {s.tenant.name} · preview is live, then save it on a schedule</p>
      <ReportsNav tenant={tenant} current="builder" />
      <BuilderClient canCreate={can(s.ctx, 'reports', 'create')} />
    </main>
  );
}
