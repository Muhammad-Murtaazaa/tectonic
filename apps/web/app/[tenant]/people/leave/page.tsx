import type {Metadata} from 'next';
import {LaterPreview} from '../_preview';

export const metadata: Metadata = {title: 'Leave (preview) · People · Tectonic'};

// Later module (PRD 5.2): renders the People_05_Leave design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function PeopleLeavePage({params}: {params: Promise<{tenant: string}>}) {
  const {tenant} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="People_05_Leave"
      active="leave"
    />
  );
}
