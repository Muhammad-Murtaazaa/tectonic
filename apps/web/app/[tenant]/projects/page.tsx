import type {Metadata} from 'next';
import {LaterPreview} from './_preview';

export const metadata: Metadata = {title: 'Project portfolio (preview) · Projects · Tectonic'};

// Later module (PRD 5.2): renders the Projects_01_Portfolio design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function ProjectsPortfolioPage({params}: {params: Promise<{tenant: string}>}) {
  const {tenant} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="Projects_01_Portfolio"
      active=""
    />
  );
}
