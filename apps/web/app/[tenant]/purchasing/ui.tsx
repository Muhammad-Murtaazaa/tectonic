// Presentational helpers for Purchasing pages (server-safe, token vars only).
import type { CSSProperties, ReactNode } from 'react';
import { Blobby } from '@tectonic/ui';

export const fmtDate = (iso?: string | null) => {
  if (!iso) return '—';
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
};
export const fmtQty = (n?: number | null) => (n == null ? '—' : Number(n).toLocaleString('en-PK', { maximumFractionDigits: 4 }));

const LABELS: Record<string, string> = {
  draft: 'Draft', pending_approval: 'To approve', approved: 'Approved', rejected: 'Rejected',
  ordered: 'Ordered', part_received: 'Part received', received: 'Received', billed: 'Billed',
  part_paid: 'Part paid', paid: 'Paid', matched: 'Matched', variance: 'Variance', open: 'Open',
  awarded: 'Awarded', active: 'Active', blocked: 'Blocked', preferred: 'Preferred', watch: 'Watch',
  cancelled: 'Cancelled',
};
export const statusLabel = (s?: string) => LABELS[s ?? ''] ?? (s ? s.replace(/_/g, ' ') : '—');

const TONES: Record<string, [string, string]> = {
  approved: ['var(--positive-fill)', 'var(--positive-text)'], received: ['var(--positive-fill)', 'var(--positive-text)'],
  paid: ['var(--positive-fill)', 'var(--positive-text)'], matched: ['var(--positive-fill)', 'var(--positive-text)'],
  active: ['var(--positive-fill)', 'var(--positive-text)'], awarded: ['var(--lime-tint)', 'var(--lime-text)'],
  preferred: ['var(--lime-tint)', 'var(--lime-text)'],
  pending_approval: ['var(--caution-fill)', 'var(--caution-text)'], part_received: ['var(--caution-fill)', 'var(--caution-text)'],
  part_paid: ['var(--caution-fill)', 'var(--caution-text)'], watch: ['var(--caution-fill)', 'var(--caution-text)'],
  variance: ['var(--danger-fill)', 'var(--danger-text)'], rejected: ['var(--danger-fill)', 'var(--danger-text)'],
  blocked: ['var(--danger-fill)', 'var(--danger-text)'], cancelled: ['var(--danger-fill)', 'var(--danger-text)'],
};

export function Pill({ status }: { status?: string }) {
  const [bg, fg] = TONES[status ?? ''] ?? ['var(--surface-muted)', 'var(--ink-muted)'];
  return (
    <span style={{ background: bg, color: fg, borderRadius: 'var(--radius-full)', padding: '2px 10px', fontSize: 12, lineHeight: '16px', fontWeight: 600, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center' }}>
      {statusLabel(status)}
    </span>
  );
}

export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap', marginBottom: 24 }}>
      <div style={{ minWidth: 0 }}>
        <h1 style={{ margin: 0, fontSize: 28, lineHeight: '34px', fontWeight: 500, letterSpacing: '-0.015em', overflowWrap: 'anywhere' }}>{title}</h1>
        {sub ? <p style={{ margin: '4px 0 0', color: 'var(--ink-muted)', maxWidth: 760, overflowWrap: 'anywhere' }}>{sub}</p> : null}
      </div>
      {children ? <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>{children}</div> : null}
    </div>
  );
}

export const card: CSSProperties = {
  background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius-lg)', padding: 20, minWidth: 0,
};
// Section heading above a table/card (panel-heading scale, one weight everywhere).
export const sectionTitle: CSSProperties = { fontSize: 17, lineHeight: '24px', fontWeight: 600, margin: '0 0 10px' };
// Table header matches the design-system DataTable: surface-strong band, ink label.
export const th: CSSProperties = {
  textAlign: 'left', fontSize: 13, lineHeight: '16px', fontWeight: 500, color: 'var(--ink)',
  background: 'var(--surface-strong)', padding: '14px 20px', borderBottom: '1px solid var(--line)', whiteSpace: 'nowrap',
};
export const td: CSSProperties = {
  padding: '12px 20px', borderBottom: '1px solid var(--line)', verticalAlign: 'middle',
  fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere',
};
export const tdR: CSSProperties = { ...td, textAlign: 'right', whiteSpace: 'nowrap' };
export const thR: CSSProperties = { ...th, textAlign: 'right' };
export const muted: CSSProperties = { color: 'var(--ink-muted)', fontSize: 13 };

export const srOnly: CSSProperties = {
  position: 'absolute', width: 1, height: 1, padding: 0, margin: -1,
  overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0,
};

// Scrollable region is keyboard-focusable and named so wide tables can be
// scrolled without a pointer and identified by assistive tech.
export function TableWrap({ children, label, minWidth = 640 }: { children: ReactNode; label: string; minWidth?: number }) {
  return (
    <div role="region" aria-label={label} tabIndex={0}
      style={{ ...card, padding: 0, overflowX: 'auto', borderRadius: 'var(--radius-xl)', maxWidth: '100%' }}>
      <table className="pur-table" style={{ width: '100%', borderCollapse: 'collapse', minWidth }}>{children}</table>
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <div style={{ ...card, color: 'var(--ink-muted)', textAlign: 'center', padding: 32, display: 'grid', justifyItems: 'center', gap: 12 }}>
      <Blobby size={56} mood="idle" decorative />
      {text}
    </div>
  );
}

export function Kpi({ label, value, caption }: { label: string; value: string; caption?: string }) {
  return (
    <div style={{ ...card, padding: 16, containerType: 'inline-size' }}>
      <div style={{ fontSize: 12, lineHeight: '16px', fontWeight: 600, color: 'var(--ink-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</div>
      {/* money shrinks to fit the card instead of breaking mid-number */}
      <div style={{ fontSize: 'clamp(18px, 11cqi, 32px)', lineHeight: '36px', fontWeight: 500, letterSpacing: '-0.03em', marginTop: 6, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{value}</div>
      {caption ? <div style={{ ...muted, marginTop: 2 }}>{caption}</div> : null}
    </div>
  );
}

export function Stages({ steps }: { steps: { label: string; state: 'done' | 'current' | 'todo'; caption?: string }[] }) {
  return (
    <ol style={{ display: 'flex', gap: '12px 0', listStyle: 'none', margin: 0, padding: 0, flexWrap: 'wrap' }} aria-label="Progress">
      {steps.map((s, i) => (
        <li key={s.label} aria-current={s.state === 'current' ? 'step' : undefined}
          style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span aria-hidden style={{
            width: 26, height: 26, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 12, fontWeight: 700,
            background: s.state === 'done' ? 'var(--lime)' : s.state === 'current' ? 'var(--lime-tint)' : 'var(--surface-muted)',
            color: s.state === 'done' ? 'var(--on-lime)' : s.state === 'current' ? 'var(--lime-text)' : 'var(--ink-subtle)',
            border: s.state === 'current' ? '2px solid var(--lime)' : '1px solid var(--line)',
          }}>{s.state === 'done' ? '✓' : i + 1}</span>
          <span>
            <span style={{ fontWeight: s.state === 'todo' ? 400 : 600, color: s.state === 'todo' ? 'var(--ink-subtle)' : 'var(--ink)' }}>
              {s.label}
              <span style={srOnly}> ({s.state === 'done' ? 'completed' : s.state === 'current' ? 'current step' : 'not started'})</span>
            </span>
            {s.caption ? <span style={{ display: 'block', fontSize: 12, color: 'var(--ink-muted)' }}>{s.caption}</span> : null}
          </span>
          {i < steps.length - 1 ? <span aria-hidden style={{ width: 'clamp(12px, 3vw, 32px)', height: 1, background: 'var(--line-strong)', margin: '0 10px', flexShrink: 1 }} /> : null}
        </li>
      ))}
    </ol>
  );
}

export function Progress({ pct, label }: { pct: number; label: string }) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <span style={{ display: 'inline-block', minWidth: 120 }}>
      <span role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={Math.round(clamped)} aria-valuetext={label}
        style={{ display: 'block', height: 6, borderRadius: 'var(--radius-full)', background: 'var(--surface-strong)', overflow: 'hidden' }}>
        {/* Neutral fill: a lime bar on every row would spend the lime budget many times over. */}
        <span aria-hidden style={{ display: 'block', height: '100%', width: `${clamped}%`, background: 'var(--ink-muted)', borderRadius: 'var(--radius-full)' }} />
      </span>
      <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{label}</span>
    </span>
  );
}
