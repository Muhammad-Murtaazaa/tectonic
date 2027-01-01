import { InvoicesView } from '../_invoices';
import { salesCtx } from '../_server';
import { SignInNotice } from '../_ui';

export const dynamic = 'force-dynamic';

export default async function InvoicesPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const d = await salesCtx(tenant);
  if (!d) return <SignInNotice />;
  return <InvoicesView d={d} />;
}
