import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowLeft, ShoppingCart } from 'lucide-react';

/** Full-screen register shell: no sidebar (docs/05 §5). Server-safe. */
export default function PosShell({ children, tenant, tenantName, register, shift }: {
  children: ReactNode;
  /** tenant slug, for the exit link */
  tenant?: string;
  tenantName?: string;
  register?: string;
  shift?: string;
}) {
  return (
    <div style={{ minHeight: '100dvh', background: 'var(--canvas)', color: 'var(--ink)', display: 'flex', flexDirection: 'column' }}>
      <header style={{
        display: 'flex', alignItems: 'center', gap: 12, minHeight: 56, padding: '8px 16px',
        borderBottom: '1px solid var(--line)', background: 'var(--surface)', flexWrap: 'wrap',
      }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/app-icon.svg" alt="" width={28} height={28} style={{ borderRadius: 7, display: 'block' }} />
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
          <ShoppingCart size={18} strokeWidth={1.5} /> Point of sale
        </span>
        <span style={{ color: 'var(--ink-muted)', fontSize: 13 }}>
          {[tenantName, register, shift].filter(Boolean).join(' · ')}
        </span>
        {tenant && (
          <Link href={`/${tenant}/pos/orders`} style={{
            marginInlineStart: 'auto', display: 'inline-flex', alignItems: 'center', gap: 8,
            height: 36, padding: '0 14px', borderRadius: 9999, border: '1px solid var(--line-strong)',
            fontSize: 13, fontWeight: 600,
          }}>
            <ArrowLeft size={16} strokeWidth={1.5} /> Leave register
          </Link>
        )}
      </header>
      <main style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>{children}</main>
    </div>
  );
}
