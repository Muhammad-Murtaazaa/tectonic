import type {Metadata} from 'next';
import {LaterPreview} from '../../_preview';

export const metadata: Metadata = {title: 'Bill of materials (preview) · Manufacturing · Tectonic'};

// Later module (PRD 5.2): renders the Manufacturing_04_BOM design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function ManufacturingBomPage({params}: {params: Promise<{tenant: string; id: string}>}) {
  const {tenant, id} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="Manufacturing_04_BOM"
      active="boms/denim-10oz-indigo"
      recordLabel={`bill of materials ${id}`}
      isSampleRecord={id === 'denim-10oz-indigo'}
    />
  );
}
