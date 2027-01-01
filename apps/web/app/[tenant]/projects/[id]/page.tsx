import type {Metadata} from 'next';
import {LaterPreview} from '../_preview';

export const metadata: Metadata = {title: 'Project overview (preview) · Projects · Tectonic'};

// Later module (PRD 5.2): renders the Projects_02_Overview design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function ProjectsOverviewPage({params}: {params: Promise<{tenant: string; id: string}>}) {
  const {tenant, id} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="Projects_02_Overview"
      active="solar-plant"
      recordLabel={`project ${id}`}
      isSampleRecord={id === 'solar-plant'}
    />
  );
}
