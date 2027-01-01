import type {Metadata} from 'next';
import {LaterPreview} from '../_preview';

export const metadata: Metadata = {title: 'Work orders (preview) · Manufacturing · Tectonic'};

// Later module (PRD 5.2): renders the Manufacturing_02_WorkOrders design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function ManufacturingWorkOrdersPage({params}: {params: Promise<{tenant: string}>}) {
  const {tenant} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="Manufacturing_02_WorkOrders"
      active="work-orders"
    />
  );
}
