import type {Metadata} from 'next';
import {LaterPreview} from '../../_preview';

export const metadata: Metadata = {title: 'Inspection (preview) · Manufacturing · Tectonic'};

// Later module (PRD 5.2): renders the Manufacturing_07_Inspection design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function ManufacturingInspectionPage({params}: {params: Promise<{tenant: string; id: string}>}) {
  const {tenant, id} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="Manufacturing_07_Inspection"
      active="quality/sample-inspection"
      recordLabel={`inspection ${id}`}
      isSampleRecord={id === 'sample-inspection'}
    />
  );
}
