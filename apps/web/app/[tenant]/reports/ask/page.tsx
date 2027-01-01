import { redirect } from 'next/navigation';
import { can } from '@tectonic/core';
import { requireSession } from '../../../../lib/session';
import AskClient from './AskClient';
import { ReportsNav } from '../_shared';
import '../reports.css';

export const dynamic = 'force-dynamic';

export default async function AskPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const s = await requireSession(tenant);
  if (!s) redirect('/sign-in');
  if (!can(s.ctx, 'reports', 'view')) return <main className="rpt"><h1>Reports</h1><p className="sub">You don't have access to reports. Ask the owner for access.</p></main>;
  return (
    <main className="rpt">
      <h1>Ask a question</h1>
      <p className="sub">Plain-language questions about {s.tenant.name} · answers show where each number comes from</p>
      <ReportsNav tenant={tenant} current="ask" />
      <AskClient />
    </main>
  );
}
