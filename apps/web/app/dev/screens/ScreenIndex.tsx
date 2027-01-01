'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';

export interface ScreenEntry { name: string; title: string; hasCfg: boolean }

export default function ScreenIndex({ entries }: { entries: ScreenEntry[] }) {
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const query = q.trim().toLowerCase();
    const filtered = entries.filter((e) => !query || `${e.name} ${e.title}`.toLowerCase().includes(query));
    const by = new Map<string, ScreenEntry[]>();
    for (const e of filtered) {
      const g = e.name.split('_')[0] ?? 'Other';
      by.set(g, [...(by.get(g) ?? []), e]);
    }
    return [...by.entries()];
  }, [entries, q]);

  return (
    <>
      <input value={q} onChange={(e) => setQ(e.target.value)} type="search"
        placeholder="Filter screens…" aria-label="Filter screens"
        style={{
          width: 'min(420px,100%)', height: 44, padding: '0 16px', borderRadius: 9999,
          border: '1px solid var(--line-strong)', background: 'var(--surface-raised)',
          color: 'var(--ink)', fontSize: 14, fontFamily: 'inherit', marginBottom: 24,
        }} />
      <p aria-live="polite" style={{ color: 'var(--ink-muted)', margin: '0 0 16px', fontSize: 13 }}>
        {groups.reduce((n, [, list]) => n + list.length, 0)} of {entries.length} entries
        {q ? ` match “${q}”` : ''}
      </p>
      {groups.length === 0 && <p style={{ color: 'var(--ink-muted)' }}>No screen matches “{q}”.</p>}
      {groups.map(([group, list]) => (
        <section key={group} aria-label={group} style={{ marginBottom: 32 }}>
          <h2 className="heading" style={{ margin: '0 0 12px' }}>{group} <span style={{ color: 'var(--ink-subtle)', fontSize: 14 }}>· {list.length}</span></h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))', gap: 10 }}>
            {list.map((e) => (
              <Link key={e.name} href={`/dev/screens/${e.name}`} style={{
                padding: '14px 16px', borderRadius: 14, border: '1px solid var(--line)',
                background: 'var(--surface)', color: 'var(--ink)',
              }}>
                <span style={{ fontWeight: 600 }}>{e.title}</span>
                <span className="mono" style={{ display: 'block', color: 'var(--ink-muted)', marginTop: 4, fontSize: 12 }}>
                  {e.name}{e.hasCfg ? '' : ' · no cfg (shell/reference)'}
                </span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
