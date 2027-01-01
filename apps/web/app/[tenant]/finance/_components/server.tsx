import Link from 'next/link';
import type { ReactNode } from 'react';
import { AlertTriangle, BookOpen, Inbox, Lock, SearchX } from 'lucide-react';
import { can } from '@tectonic/core';
import { requireSession } from '../../../../lib/session';
import { STATUS_LABELS } from './format';

export type FinSession = NonNullable<Awaited<ReturnType<typeof requireSession>>>;

export async function financeSession(tenant: string): Promise<FinSession | null> {
  return requireSession(tenant);
}

export function canViewFinance(s: FinSession): boolean {
  return can(s.ctx, 'finance', 'view');
}

const NAV: [string, string][] = [
  ['', 'Overview'],
  ['/accounts', 'Chart of accounts'],
  ['/journals', 'Journal entries'],
  ['/trial-balance', 'Trial balance'],
  ['/close', 'Period close'],
];

export function FinanceNav({ tenant, active }: { tenant: string; active: string }) {
  return (
    <nav className="fin-nav" aria-label="Finance">
      {NAV.map(([suffix, label]) => (
        <Link key={label} href={`/${tenant}/finance${suffix}`} aria-current={active === suffix ? 'page' : undefined} className={active === suffix ? 'fin-on' : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function FinanceHead({
  tenant, active, eyebrow, title, sub, children, hideNav,
}: {
  tenant: string; active: string; eyebrow: string; title: string; sub?: string; children?: ReactNode; hideNav?: boolean;
}) {
  return (
    <>
      <div className="fin-head">
        <div>
          <p className="fin-eyebrow">{eyebrow}</p>
          <h1 className="fin-title">{title}</h1>
          {sub ? <p className="fin-sub">{sub}</p> : null}
        </div>
        {children ? <div className="fin-actions">{children}</div> : null}
      </div>
      {hideNav ? null : <FinanceNav tenant={tenant} active={active} />}
    </>
  );
}

export function Chip({ status }: { status: string }) {
  return <span className={`fin-chip fin-chip-${status}`}>{STATUS_LABELS[status] ?? status}</span>;
}

/** Sign-in / no-permission gate. Cashier (no finance permission) lands here. */
export function FinanceGate({ tenant, session }: { tenant: string; session: FinSession | null }) {
  if (!session) {
    return (
      <main className="fin-page">
        <div className="fin-state">
          <span className="fin-ic"><Lock size={24} strokeWidth={1.5} aria-hidden /></span>
          <h1>Sign in to open Finance</h1>
          <p>Your session has ended, or this business is not on your account. Sign in and I will bring you back to the ledger.</p>
          <Link className="fin-btn fin-btn-primary" href="/sign-in">Sign in</Link>
        </div>
      </main>
    );
  }
  return (
    <main className="fin-page">
      <FinanceHead tenant={tenant} active="" eyebrow="Finance" title="Finance" hideNav />
      <div className="fin-state" role="alert">
        <span className="fin-ic"><Lock size={24} strokeWidth={1.5} aria-hidden /></span>
        <h2>You don&apos;t have access to Finance</h2>
        <p>
          Your role ({session.ctx.roleKey}) can&apos;t view the general ledger for {session.tenant.name}.
          Ask the owner to grant Finance access if you need the chart of accounts, journals or trial balance.
        </p>
        <Link className="fin-btn" href={`/${tenant}`}>Back to home</Link>
      </div>
    </main>
  );
}

/** ?state=empty|loading|error demo states (design states), plus real empties. */
export function StatePanel({ state, emptyTitle, emptyBody, retryHref, actions }: {
  state: 'empty' | 'loading' | 'error';
  emptyTitle: string;
  emptyBody: string;
  retryHref: string;
  /** Real next steps for the empty state, so it is never a dead end. */
  actions?: { href: string; label: string; primary?: boolean }[];
}) {
  if (state === 'loading') {
    return (
      <div className="fin-card" role="status" aria-busy="true" aria-label="Loading your ledger">
        <p className="fin-hint" style={{ marginBottom: 14 }}>Loading your ledger…</p>
        <div style={{ display: 'grid', gap: 10 }} aria-hidden>
          {[92, 78, 86, 64, 80].map((w, i) => (
            <div key={i} className="fin-skel" style={{ width: `${w}%` }} />
          ))}
        </div>
      </div>
    );
  }
  if (state === 'error') {
    return (
      <div className="fin-state" role="alert">
        <span className="fin-ic"><AlertTriangle size={24} strokeWidth={1.5} aria-hidden /></span>
        <h2>The accounts service returned an error</h2>
        <p>Nothing was changed. Try again, or come back in a minute — posting from other modules still works.</p>
        <Link className="fin-btn fin-btn-primary" href={retryHref}>Retry</Link>
      </div>
    );
  }
  return (
    <div className="fin-state">
      <span className="fin-ic"><Inbox size={24} strokeWidth={1.5} aria-hidden /></span>
      <h2>{emptyTitle}</h2>
      <p>{emptyBody}</p>
      {actions?.length ? (
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
          {actions.map((a) => (
            <Link key={a.href + a.label} className={`fin-btn${a.primary ? ' fin-btn-primary' : ''}`} href={a.href}>{a.label}</Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function NoMatch({ query, clearHref }: { query: string; clearHref: string }) {
  return (
    <div className="fin-state">
      <span className="fin-ic"><SearchX size={24} strokeWidth={1.5} aria-hidden /></span>
      <h2>No matches for “{query}”</h2>
      <p>Clear the search to see everything again.</p>
      <Link className="fin-btn" href={clearHref}>Clear search</Link>
    </div>
  );
}

export { BookOpen };
