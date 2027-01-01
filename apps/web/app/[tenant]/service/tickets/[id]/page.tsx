import type {Metadata} from 'next';
import {LaterPreview} from '../../_preview';

export const metadata: Metadata = {title: 'Ticket (preview) · Service desk · Tectonic'};

// Later module (PRD 5.2): renders the Service_03_Ticket design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function ServiceTicketPage({params}: {params: Promise<{tenant: string; id: string}>}) {
  const {tenant, id} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="Service_03_Ticket"
      active="tickets/TK-8841"
      recordLabel={`ticket ${id}`}
      isSampleRecord={id === 'TK-8841'}
    />
  );
}
