import './pos.css';
import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { requireSession } from '../../../lib/session';
import PosNav from './PosNav';

export const dynamic = 'force-dynamic';

export default async function PosLayout({ children, params }: { children: ReactNode; params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const s = await requireSession(tenant);
  if (!s) redirect('/sign-in');
  const base = `/${tenant}/pos`;
  return (
    <div className="pos-wrap">
      <header className="pos-top no-print">
        <div>
          <h1>Point of sale</h1>
          <div className="pos-sub">{s.tenant.name} · {s.user.name}</div>
        </div>
        <PosNav base={base} />
      </header>
      {children}
    </div>
  );
}
