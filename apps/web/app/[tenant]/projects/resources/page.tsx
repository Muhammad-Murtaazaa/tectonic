import type {Metadata} from 'next';
import {LaterPreview} from '../_preview';

export const metadata: Metadata = {title: 'Resource planning (preview) · Projects · Tectonic'};

// Later module (PRD 5.2): renders the Projects_07_Resources design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function ProjectsResourcesPage({params}: {params: Promise<{tenant: string}>}) {
  const {tenant} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="Projects_07_Resources"
      active="resources"
    />
  );
}
