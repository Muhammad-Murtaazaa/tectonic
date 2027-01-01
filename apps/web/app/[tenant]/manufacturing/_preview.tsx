import Link from 'next/link';
import {Page, type ScreenCfg} from '@tectonic/renderer';
import NoPermission from '../../../components/NoPermission';
import {canViewModule, resolveInstalled} from '../../../components/nav';
import {requireSession} from '../../../lib/session';
// Depth check: apps/web/app/[tenant]/manufacturing/_preview.tsx -> repo root is 5 levels up.
import screensJson from '../../../../../design/screens.json';

type ScreenEntry = {title: string; cfg: ScreenCfg | null};

const screens = screensJson as unknown as Record<string, ScreenEntry>;

// Every Manufacturing screen from docs/05 section 4. Record screens link to the
// sample record named in the design so the preview is fully click-through.
const NAV: ReadonlyArray<readonly [string, string]> = [
  ['Dashboard', ''],
  ['Work orders', 'work-orders'],
  ['Work order (sample)', 'work-orders/WO-2026-1186'],
  ['Bill of materials (sample)', 'boms/denim-10oz-indigo'],
  ['Planning', 'planning'],
  ['Quality', 'quality'],
  ['Inspection (sample)', 'quality/sample-inspection'],
  ['Maintenance', 'maintenance'],
];

export async function LaterPreview({
  tenant,
  screenKey,
  active,
  recordLabel,
  isSampleRecord = true,
}: {
  tenant: string;
  screenKey: string;
  /** NAV suffix for the current screen, so the chip row can mark it. */
  active: string;
  /** Set on dynamic record routes, e.g. "work order WO-2026-1186". */
  recordLabel?: string;
  /** False when a dynamic route opened a non-sample id: the sample chip
   *  stays highlighted as the screen being shown, but must not claim
   *  aria-current="page" for a URL the user is not on. */
  isSampleRecord?: boolean;
}) {
  // Same installed+permitted filtering as the sidebar: a preview must not
  // bypass it just because its data is sample data.
  const session = await requireSession(tenant);
  if (!session) return <NoPermission module="Manufacturing" tenant={tenant} reason="Sign in to view this module." />;
  const installed = resolveInstalled(session.tenant, session.store.all('moduleInstalls', session.tenant.id));
  if (!installed.includes('manufacturing') || !canViewModule(session.ctx.permissions, session.ctx.roleKey, 'manufacturing'))
    return <NoPermission module="Manufacturing" tenant={tenant} />;
  const entry = screens[screenKey];
  const base = `/${encodeURIComponent(tenant)}/manufacturing`;
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-4)',
        width: '100%',
        maxWidth: 1440,
        margin: '0 auto',
        padding: 'var(--space-4)',
      }}
    >
      <section
        aria-label="Later module preview notice"
        style={{
          display: 'flex',
          gap: 'var(--space-3)',
          alignItems: 'flex-start',
          background: 'var(--lime-tint)',
          border: '1px solid var(--line)',
          borderInlineStart: '4px solid var(--lime)',
          borderRadius: 'var(--radius-md)',
          padding: 'var(--space-3) var(--space-4)',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- static brand asset */}
        <img
          src="/brand/mascot.png"
          alt=""
          width={40}
          height={40}
          style={{borderRadius: 'var(--radius-sm)', flexShrink: 0}}
        />
        <div style={{minWidth: 0}}>
          <p
            style={{
              margin: 0,
              fontSize: 12,
              fontWeight: 600,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: 'var(--lime-text)',
            }}
          >
            Later module — preview from design, not yet functional
          </p>
          <p style={{margin: 'var(--space-1) 0 0', color: 'var(--ink)', overflowWrap: 'anywhere'}}>
            I rendered this Manufacturing screen from the design so you can see where the module is
            headed. The numbers below are sample data from the design, not your records, and
            nothing here saves yet. Controls on this screen are preview-only too.
            {recordLabel
              ? ` You opened ${recordLabel}; I am showing the design's sample record for it.`
              : ''}
          </p>
        </div>
      </section>
      <nav
        aria-label="Manufacturing preview screens"
        style={{display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)'}}
      >
        {NAV.map(([label, suffix]) => {
          const isActive = suffix === active;
          return (
            <Link
              key={suffix || 'index'}
              href={suffix ? `${base}/${suffix}` : base}
              aria-current={isActive && isSampleRecord ? 'page' : undefined}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                minHeight: 36,
                padding: 'var(--space-2) var(--space-3)',
                borderRadius: 'var(--radius-full)',
                border: `1px solid ${isActive ? 'var(--lime)' : 'var(--line)'}`,
                background: isActive ? 'var(--lime)' : 'var(--surface)',
                color: isActive ? 'var(--on-lime)' : 'var(--ink-muted)',
                fontSize: 13,
                fontWeight: isActive ? 600 : 400,
              }}
            >
              {label}
            </Link>
          );
        })}
      </nav>
      {entry?.cfg ? (
        <div
          role="group"
          aria-label="Sample Manufacturing screen preview. Controls do not save."
          style={{minWidth: 0, width: '100%'}}
        >
          <Page cfg={entry.cfg} preview />
        </div>
      ) : (
        <section
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius-md)',
            padding: 'var(--space-4)',
            color: 'var(--ink-muted)',
          }}
        >
          <h1 style={{margin: '0 0 var(--space-2)', fontSize: 20, color: 'var(--ink)'}}>
            Preview unavailable
          </h1>
          <p style={{margin: 0}}>
            I could not find this screen in the design file, so there is nothing to preview
            here yet.
          </p>
        </section>
      )}
    </div>
  );
}
