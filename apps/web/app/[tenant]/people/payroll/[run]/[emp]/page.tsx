import type {Metadata} from 'next';
import {LaterPreview} from '../../../_preview';

export const metadata: Metadata = {title: 'Payslip (preview) · People · Tectonic'};

// Later module (PRD 5.2): renders the People_07_Payslip design screen with its sample
// data via @tectonic/renderer. Not wired to tenant records yet.
export default async function PeoplePayslipPage({params}: {params: Promise<{tenant: string; run: string; emp: string}>}) {
  const {tenant, run, emp} = await params;
  return (
    <LaterPreview
      tenant={tenant}
      screenKey="People_07_Payslip"
      active="payroll/2026-11/rashid-ali"
      recordLabel={`payroll run ${run} · employee ${emp}`}
      isSampleRecord={run === '2026-11' && emp === 'rashid-ali'}
    />
  );
}
