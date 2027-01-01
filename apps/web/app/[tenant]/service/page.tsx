import type {Metadata} from 'next';
import {LaterPreview} from './_preview';

export const metadata: Metadata = {title: 'Service desk dashboard (preview) · Tectonic'};

// Later module (PRD 5.2): renders the Service_01_Dashboard design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function ServiceDashboardPage({params}: {params: Promise<{tenant: string}>}) {
  const {tenant} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="Service_01_Dashboard"
      active=""
    />
  );
}
