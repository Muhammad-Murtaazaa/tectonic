import type { ReactNode } from 'react';

/** Onboarding/auth shell: centred column, optional step + progress (docs/05 §5).
 *  Server-safe (no hooks) so onboarding server pages can wrap directly. */
export default function BareShell({ children, step, pct, title }: {
  children: ReactNode;
  /** e.g. "Step 3 of 8" or a step label */
  step?: string;
  /** 0–100 */
  pct?: number;
  title?: string;
}) {
  const clamped = pct === undefined ? undefined : Math.max(0, Math.min(100, pct));
  return (
    <div style={{ minHeight: '100vh', background: 'var(--canvas)', color: 'var(--ink)', display: 'flex', flexDirection: 'column' }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 24px' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/app-icon.png" alt="" width={32} height={32} style={{ borderRadius: 8, display: 'block' }} />
        <span style={{ fontSize: 16, fontWeight: 600, letterSpacing: '-0.01em' }}>Tectonic</span>
        {step && <span style={{ marginInlineStart: 'auto', color: 'var(--ink-muted)', fontSize: 13 }}>{step}</span>}
      </header>
      {clamped !== undefined && (
        <div role="progressbar" aria-valuenow={Math.round(clamped)} aria-valuemin={0} aria-valuemax={100}
          aria-label={step ?? 'Progress'}
          style={{ height: 4, background: 'var(--surface-strong)', margin: '0 24px', borderRadius: 9999, overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${clamped}%`, background: 'var(--lime)', borderRadius: 9999, transition: 'width .3s ease' }} />
        </div>
      )}
      <main style={{ flex: 1, width: '100%', maxWidth: 720, margin: '0 auto', padding: '40px 24px 64px', boxSizing: 'border-box' }}>
        {title && <h1 className="title" style={{ margin: '0 0 24px' }}>{title}</h1>}
        {children}
      </main>
    </div>
  );
}
