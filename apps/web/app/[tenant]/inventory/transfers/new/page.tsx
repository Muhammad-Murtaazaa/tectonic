import Link from 'next/link';
import { inv } from '../../_data';
import { TransferForm } from '../../_client';

export default async function NewTransferPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const d = await inv(tenant);
  return (<>
    <div className="inv-head"><div>
      <div className="inv-small"><Link href={`/${tenant}/inventory/transfers`}>← Transfers</Link></div>
      <h1>New transfer</h1><div className="inv-sub">Between {d.warehouses.length} warehouses</div></div></div>
    {d.warehouses.length < 2
      ? <div className="inv-panel"><div className="inv-empty">You need at least two warehouses to transfer stock. Add warehouses in Settings, then come back.</div></div>
      : <TransferForm tenant={tenant} products={d.productRows} warehouses={d.warehouses} />}
  </>);
}
