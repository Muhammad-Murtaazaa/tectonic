import type {Metadata} from 'next';
import {LaterPreview} from '../_preview';

export const metadata: Metadata = {title: 'Tickets (preview) · Service desk · Tectonic'};

// Later module (PRD 5.2): renders the Service_02_Tickets design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function ServiceTicketsPage({params}: {params: Promise<{tenant: string}>}) {
  const {tenant} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="Service_02_Tickets"
      active="tickets"
    />
  );
}
