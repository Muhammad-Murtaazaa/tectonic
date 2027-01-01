import Link from 'next/link';
import { Blobby } from '@tectonic/ui';
import { humanise } from './nav';

/** Shown when a route's module is not installed or not permitted for the role.
 *  Server-safe; pages render this instead of leaking record data. */
export default function NoPermission({ module, tenant, reason, notInstalled, canManage }: {
  /** module key or label, e.g. "finance" */
  module?: string;
  /** tenant slug for the way back */
  tenant?: string;
  reason?: string;
  /** the module is not turned on for this company (vs. the role lacking access) */
  notInstalled?: boolean;
  /** the viewer can turn modules on (owner/admin): offer the way there instead of "ask the owner" */
  canManage?: boolean;
}) {
  const label = module ? humanise(module) : 'This area';
  const title = notInstalled ? `${label} is not turned on yet` : `You do not have access to ${label}`;
  const body = reason ?? (notInstalled
    ? canManage
      ? `Turn on ${label} in Settings, under Modules. Your data stays as it is, and you can turn it off again later.`
      : `${label} is not turned on for this company yet. Ask the owner to add it in Settings, under Modules.`
    : 'Your role cannot view this module. Ask the owner to grant access in Settings, under Users & roles.');
  const manageHref = tenant && notInstalled && canManage ? `/${tenant}/settings/modules` : null;
  return (
    <div style={{ padding: '48px 24px', display: 'flex', justifyContent: 'center' }}>
      <section aria-label="No access" style={{
        maxWidth: 480, width: '100%', textAlign: 'center', padding: '40px 32px',
        border: '1px solid var(--line)', borderRadius: 24, background: 'var(--surface)',
      }}>
        <Blobby size={72} mood={notInstalled ? 'thinking' : 'shy'} decorative style={{ margin: '0 auto' }} />
        <h1 className="heading" style={{ margin: '20px 0 8px' }}>{title}</h1>
        <p style={{ color: 'var(--ink-muted)', margin: '0 0 24px', lineHeight: '22px' }}>{body}</p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
          {manageHref && (
            <Link href={manageHref} style={{
              display: 'inline-flex', alignItems: 'center', height: 40, padding: '0 20px',
              borderRadius: 9999, background: 'var(--lime)', color: 'var(--on-lime)', fontWeight: 600, fontSize: 14,
            }}>
              Open Modules
            </Link>
          )}
          {tenant && (
            <Link href={`/${tenant}`} style={{
              display: 'inline-flex', alignItems: 'center', height: 40, padding: '0 20px', borderRadius: 9999, fontWeight: 600, fontSize: 14,
              ...(manageHref
                ? { border: '1px solid var(--line-strong)', color: 'var(--ink)' }
                : { background: 'var(--lime)', color: 'var(--on-lime)' }),
            }}>
              Back to workspace
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}
