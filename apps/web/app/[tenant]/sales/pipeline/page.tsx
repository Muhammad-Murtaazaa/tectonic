import { DealDrawer, PipelineBoard } from '../_client';
import { customerOptions, salesCtx } from '../_server';
import { fmtShort } from '../_shared';
import { Head, SignInNotice } from '../_ui';

export const dynamic = 'force-dynamic';

export default async function PipelinePage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const d = await salesCtx(tenant);
  if (!d) return <SignInNotice />;
  const open = d.deals.filter((x) => !['won', 'lost'].includes(x.stage || 'qualified'));
  const total = open.reduce((a, x) => a + (x.valueMinor || 0), 0);
  const weighted = open.reduce((a, x) => a + Math.round((x.valueMinor || 0) * (x.probability ?? 0) / 100), 0);
  const deals = d.deals.map((x) => ({
    id: x.id, title: x.title, stage: x.stage || 'qualified', valueMinor: x.valueMinor || 0,
    probability: x.probability ?? 0, ownerName: x.ownerName || '',
    expectedCloseDate: x.expectedCloseDate ? String(x.expectedCloseDate).slice(0, 10) : '',
    customerName: x.customerName || d.customerById.get(x.customerId)?.name || '',
  })).sort((a, b) => b.valueMinor - a.valueMinor);
  return (
    <main className="sx">
      <Head title="Pipeline"
        sub={`${open.length} open deals · ${fmtShort(total)} · weighted at ${fmtShort(weighted)}`}>
        <DealDrawer customers={customerOptions(d)} />
      </Head>
      <div className="sx-muted sx-small">Drag a deal to another stage, or use its move buttons.</div>
      <PipelineBoard slug={d.slug} deals={deals} />
    </main>
  );
}
