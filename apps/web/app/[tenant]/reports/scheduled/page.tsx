import { redirect } from 'next/navigation';
import { can } from '@tectonic/core';
import { listScheduled } from '@tectonic/core/services/reports.actions';
import { requireSession } from '../../../../lib/session';
import ScheduledClient from './ScheduledClient';
import { ReportsNav } from '../_shared';
import '../reports.css';

export const dynamic = 'force-dynamic';

export default async function ScheduledPage({ params, searchParams }: {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { tenant } = await params;
  const sp = await searchParams;
  const s = await requireSession(tenant);
  if (!s) redirect('/sign-in');
  let schedules: any[] = [];
  let denied = '';
  try { schedules = listScheduled(s.store, s.ctx); } catch (e: any) { denied = e?.message || 'No access'; }
  return (
    <main className="rpt">
      <h1>Scheduled reports</h1>
      <p className="sub">Reports for {s.tenant.name} on a daily, weekly or monthly rhythm</p>
      <ReportsNav tenant={tenant} current="scheduled" />
      {denied
        ? <div className="alert bad" role="alert">{denied}</div>
        : <ScheduledClient schedules={JSON.parse(JSON.stringify(schedules))} initialReportKey={sp.reportKey}
            canCreate={can(s.ctx, 'reports', 'create')} />}
    </main>
  );
}
