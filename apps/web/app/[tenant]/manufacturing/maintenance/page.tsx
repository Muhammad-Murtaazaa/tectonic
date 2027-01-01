import type {Metadata} from 'next';
import {LaterPreview} from '../_preview';

export const metadata: Metadata = {title: 'Maintenance (preview) · Manufacturing · Tectonic'};

// Later module (PRD 5.2): renders the Manufacturing_08_Maintenance design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function ManufacturingMaintenancePage({params}: {params: Promise<{tenant: string}>}) {
  const {tenant} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="Manufacturing_08_Maintenance"
      active="maintenance"
    />
  );
}
