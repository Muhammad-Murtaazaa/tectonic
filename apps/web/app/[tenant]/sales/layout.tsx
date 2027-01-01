import { SalesNav } from './_client';
import type { ReactNode } from 'react';
import './sales.css';

export default async function SalesLayout({ children, params }: {
  children: ReactNode; params: Promise<{ tenant: string }>;
}) {
  const { tenant } = await params;
  const base = `/${tenant}/sales`;
  const links: [string, string][] = [
    ['Dashboard', base], ['Pipeline', `${base}/pipeline`], ['Customers', `${base}/customers`],
    ['Quotes & orders', `${base}/orders`], ['Invoices', `${base}/invoices`],
  ];
  return (
    <>
      <SalesNav links={links} />
      {children}
    </>
  );
}
