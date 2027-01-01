import type {Metadata} from 'next';
import {LaterPreview} from '../_preview';

export const metadata: Metadata = {title: 'Employee profile (preview) · People · Tectonic'};

// Later module (PRD 5.2): renders the People_03_Employee design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function PeopleEmployeePage({params}: {params: Promise<{tenant: string; id: string}>}) {
  const {tenant, id} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="People_03_Employee"
      active="rashid-ali"
      recordLabel={`employee ${id}`}
      isSampleRecord={id === 'rashid-ali'}
    />
  );
}
