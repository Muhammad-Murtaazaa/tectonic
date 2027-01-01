'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export default function PosNav({ base }: { base: string }) {
  const pathname = usePathname() ?? '';
  const items = [
    { href: `${base}/register`, label: 'Register', active: pathname === base || pathname.startsWith(`${base}/register`) },
    { href: `${base}/orders`, label: 'Orders', active: pathname.startsWith(`${base}/orders`) },
    { href: `${base}/shifts`, label: 'Shifts', active: pathname.startsWith(`${base}/shifts`) },
    { href: `${base}/day-end`, label: 'Day end', active: pathname.startsWith(`${base}/day-end`) },
  ];
  return (
    <nav className="pos-nav" aria-label="Point of sale">
      {items.map((i) => (
        <Link key={i.href} href={i.href} aria-current={i.active ? 'page' : undefined}>{i.label}</Link>
      ))}
    </nav>
  );
}
