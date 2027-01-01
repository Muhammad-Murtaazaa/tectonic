import type {Metadata} from 'next';
import {LaterPreview} from '../_preview';

export const metadata: Metadata = {title: 'Project billing (preview) · Projects · Tectonic'};

// Later module (PRD 5.2): renders the Projects_06_Billing design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function ProjectsBillingPage({params}: {params: Promise<{tenant: string}>}) {
  const {tenant} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="Projects_06_Billing"
      active="billing"
    />
  );
}
