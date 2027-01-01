import Link from 'next/link';
import { Lock } from 'lucide-react';
import { humanise } from './nav';

/** Shown when a route's module is not installed or not permitted for the role.
 *  Server-safe; pages render this instead of leaking record data. */
export default function NoPermission({ module, tenant, reason }: {
  /** module key or label, e.g. "finance" */
  module?: string;
  /** tenant slug for the way back */
  tenant?: string;
  reason?: string;
}) {
  const label = module ? humanise(module) : 'This area';
  return (
    <div style={{ padding: '48px 24px', display: 'flex', justifyContent: 'center' }}>
      <section aria-label="No access" style={{
        maxWidth: 480, width: '100%', textAlign: 'center', padding: '40px 32px',
        border: '1px solid var(--line)', borderRadius: 24, background: 'var(--surface)',
      }}>
        <span style={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          width: 56, height: 56, borderRadius: 9999, background: 'var(--surface-strong)', color: 'var(--ink-muted)',
        }}>
          <Lock size={24} strokeWidth={1.5} />
        </span>
        <h1 className="heading" style={{ margin: '16px 0 8px' }}>You do not have access to {label}</h1>
        <p style={{ color: 'var(--ink-muted)', margin: '0 0 24px', lineHeight: '22px' }}>
          {reason ?? 'Your role cannot view this module, or it is not installed for this company yet. Ask the owner to grant access in Settings, under Users & roles.'}
        </p>
        {tenant && (
          <Link href={`/${tenant}`} style={{
            display: 'inline-flex', alignItems: 'center', height: 40, padding: '0 20px',
            borderRadius: 9999, background: 'var(--lime)', color: 'var(--on-lime)', fontWeight: 600, fontSize: 14,
          }}>
            Back to workspace
          </Link>
        )}
      </section>
    </div>
  );
}
