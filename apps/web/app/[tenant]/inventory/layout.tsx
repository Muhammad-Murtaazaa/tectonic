import type { ReactNode } from 'react';
import './inventory.css';
import { InventoryNav } from './_nav';

export default async function InventoryLayout({ children, params }: { children: ReactNode; params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  return (
    <div className="inv">
      <InventoryNav tenant={tenant} />
      {children}
    </div>
  );
}
