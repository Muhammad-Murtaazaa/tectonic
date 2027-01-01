import type {Metadata} from 'next';
import {LaterPreview} from '../../_preview';

export const metadata: Metadata = {title: 'Work order (preview) · Manufacturing · Tectonic'};

// Later module (PRD 5.2): renders the Manufacturing_03_WorkOrder design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function ManufacturingWorkOrderPage({params}: {params: Promise<{tenant: string; id: string}>}) {
  const {tenant, id} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="Manufacturing_03_WorkOrder"
      active="work-orders/WO-2026-1186"
      recordLabel={`work order ${id}`}
      isSampleRecord={id === 'WO-2026-1186'}
    />
  );
}
