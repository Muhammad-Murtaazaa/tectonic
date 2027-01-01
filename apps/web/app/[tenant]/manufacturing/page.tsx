import type {Metadata} from 'next';
import {LaterPreview} from './_preview';

export const metadata: Metadata = {title: 'Production dashboard (preview) · Manufacturing · Tectonic'};

// Later module (PRD 5.2): renders the Manufacturing_01_Dashboard design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function ManufacturingDashboardPage({params}: {params: Promise<{tenant: string}>}) {
  const {tenant} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="Manufacturing_01_Dashboard"
      active=""
    />
  );
}
