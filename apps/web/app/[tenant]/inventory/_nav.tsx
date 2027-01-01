'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS: Array<[string, string]> = [
  ['', 'Dashboard'], ['/products', 'Products'], ['/stock', 'Stock levels'],
  ['/movements', 'Movements'], ['/transfers', 'Transfers'], ['/counts', 'Stock counts'], ['/reorder', 'Reorder'],
];

export function InventoryNav({ tenant }: { tenant: string }) {
  const pathname = usePathname() ?? '';
  const base = `/${tenant}/inventory`;
  // Longest matching tab wins so /transfers/new highlights Transfers and
  // /products/<id> highlights Products; the dashboard matches exactly only.
  const active = TABS.map(([href]) => href)
    .filter((href) => (href === '' ? pathname === base : pathname === `${base}${href}` || pathname.startsWith(`${base}${href}/`)))
    .sort((a, b) => b.length - a.length)[0];
  return (
    <nav className="inv-tabs" aria-label="Inventory">
      {TABS.map(([href, label]) => (
        <Link key={label} href={`${base}${href}`} aria-current={href === active ? 'page' : undefined}>{label}</Link>
      ))}
    </nav>
  );
}
