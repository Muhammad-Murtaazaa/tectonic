import type {Metadata} from 'next';
import {LaterPreview} from '../_preview';

export const metadata: Metadata = {title: 'Assets (preview) · Service desk · Tectonic'};

// Later module (PRD 5.2): renders the Service_05_Assets design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function ServiceAssetsPage({params}: {params: Promise<{tenant: string}>}) {
  const {tenant} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="Service_05_Assets"
      active="assets"
    />
  );
}
