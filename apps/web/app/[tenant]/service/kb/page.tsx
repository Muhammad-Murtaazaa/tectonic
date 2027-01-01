import type {Metadata} from 'next';
import {LaterPreview} from '../_preview';

export const metadata: Metadata = {title: 'Knowledge base (preview) · Service desk · Tectonic'};

// Later module (PRD 5.2): renders the Service_07_Knowledge design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function ServiceKnowledgePage({params}: {params: Promise<{tenant: string}>}) {
  const {tenant} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="Service_07_Knowledge"
      active="kb"
    />
  );
}
