import ApprovalsInbox from './_client';

export const dynamic = 'force-dynamic';

export default async function ApprovalsPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  return <ApprovalsInbox slug={tenant} />;
}
