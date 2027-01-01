import type {Metadata} from 'next';
import {LaterPreview} from '../_preview';

export const metadata: Metadata = {title: 'Directory (preview) · People · Tectonic'};

// Later module (PRD 5.2): renders the People_02_Directory design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function PeopleDirectoryPage({params}: {params: Promise<{tenant: string}>}) {
  const {tenant} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="People_02_Directory"
      active="directory"
    />
  );
}
