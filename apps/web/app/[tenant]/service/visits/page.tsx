import type {Metadata} from 'next';
import {LaterPreview} from '../_preview';

export const metadata: Metadata = {title: 'Field visits (preview) · Service desk · Tectonic'};

// Later module (PRD 5.2): renders the Service_04_FieldVisits design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function ServiceVisitsPage({params}: {params: Promise<{tenant: string}>}) {
  const {tenant} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="Service_04_FieldVisits"
      active="visits"
    />
  );
}
