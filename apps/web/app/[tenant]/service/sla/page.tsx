import type {Metadata} from 'next';
import {LaterPreview} from '../_preview';

export const metadata: Metadata = {title: 'SLA policies (preview) · Service desk · Tectonic'};

// Later module (PRD 5.2): renders the Service_06_SLA design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function ServiceSlaPage({params}: {params: Promise<{tenant: string}>}) {
  const {tenant} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="Service_06_SLA"
      active="sla"
    />
  );
}
