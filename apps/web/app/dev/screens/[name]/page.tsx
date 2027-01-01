import Link from 'next/link';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import * as Renderer from '@tectonic/renderer';
import DevChrome from '../../DevChrome';
// apps/web/app/dev/screens/[name] -> repo root is six levels up.
import screens from '../../../../../../design/screens.json';

type Screens = Record<string, { title?: string; cfg?: any }>;

export default async function ScreenPage({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const data = screens as Screens;
  const entry = data[name];
  if (!entry) notFound();
  const names = Object.keys(data);
  const i = names.indexOf(name);
  const prev = names[i - 1];
  const next = names[i + 1];
  // Namespace import: renders as soon as packages/renderer exports Page.
  const Page = (Renderer as Record<string, any>).Page as
    | ((props: { cfg: any }) => ReactNode)
    | undefined;

  return (
    <DevChrome title={name}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', marginBottom: 20 }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h1 className="heading" style={{ margin: 0 }}>{entry.title ?? name}</h1>
          <span className="mono" style={{ color: 'var(--ink-muted)', fontSize: 12 }}>{name}</span>
        </div>
        <nav aria-label="Screens" style={{ display: 'flex', gap: 16, fontSize: 14 }}>
          {prev && <Link href={`/dev/screens/${prev}`}>← {prev}</Link>}
          <Link href="/dev/screens">All screens</Link>
          {next && <Link href={`/dev/screens/${next}`}>{next} →</Link>}
        </nav>
      </div>
      {!entry.cfg ? (
        <section style={{ padding: 24, borderRadius: 16, border: '1px solid var(--line)', background: 'var(--surface)' }}>
          <p style={{ margin: 0, color: 'var(--ink-muted)', lineHeight: '22px' }}>
            This entry has no screen cfg — it is a shell, index or reference
            canvas (see <span className="mono">design/screens/{name}.dc.html</span>),
            so there is no block layout for the renderer to draw. The sidebar
            and topbar live in <span className="mono">apps/web/components/Shell.tsx</span>.
          </p>
        </section>
      ) : Page ? (
        <Page cfg={entry.cfg} />
      ) : (
        <section style={{ padding: 24, borderRadius: 16, border: '1px solid var(--line)', background: 'var(--surface)' }}>
          <p style={{ color: 'var(--ink-muted)', lineHeight: '22px' }}>
            The renderer (<span className="mono">@tectonic/renderer</span> Page) is not exported yet,
            so here is the raw cfg this screen will render from:
          </p>
          <pre className="mono" style={{ overflowX: 'auto', fontSize: 12, lineHeight: '18px' }}>
            {JSON.stringify(entry.cfg, null, 2)}
          </pre>
        </section>
      )}
    </DevChrome>
  );
}
