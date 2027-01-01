import type {Metadata} from 'next';
import {LaterPreview} from '../_preview';

export const metadata: Metadata = {title: 'Recruiting (preview) · People · Tectonic'};

// Later module (PRD 5.2): renders the People_08_Recruiting design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function PeopleRecruitingPage({params}: {params: Promise<{tenant: string}>}) {
  const {tenant} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="People_08_Recruiting"
      active="recruiting"
    />
  );
}
