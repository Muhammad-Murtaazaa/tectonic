import Link from 'next/link';
import DevChrome from './DevChrome';

export default function DevIndex() {
  const cards = [
    { href: '/dev/ui', title: 'UI gallery', text: 'Every design-system component from packages/ui, in both themes and both directions.' },
    { href: '/dev/screens', title: 'Screens', text: 'Every entry in design/screens.json rendered through the block renderer — the visual test harness.' },
    { href: '/dev/blobby', title: 'Blobby', text: 'The agent mascot: every mood and trick, any size, with the speech bubble.' },
  ];
  return (
    <DevChrome title="Visual test harness">
      <h1 className="title" style={{ marginTop: 0 }}>Dev harness</h1>
      <p style={{ color: 'var(--ink-muted)', maxWidth: 640, lineHeight: '22px' }}>
        Compare each screen against the design canvas in dark and light, English and Urdu.
        These routes need no sign-in and show sample data only.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))', gap: 12, marginTop: 24 }}>
        {cards.map((c) => (
          <Link key={c.href} href={c.href} style={{
            padding: 20, borderRadius: 16, border: '1px solid var(--line)',
            background: 'var(--surface)', color: 'var(--ink)',
          }}>
            <span style={{ fontWeight: 600, fontSize: 16 }}>{c.title}</span>
            <span style={{ display: 'block', color: 'var(--ink-muted)', marginTop: 8, lineHeight: '20px' }}>{c.text}</span>
            <span className="mono" style={{ display: 'block', marginTop: 12, color: 'var(--lime-text)' }}>{c.href}</span>
          </Link>
        ))}
      </div>
    </DevChrome>
  );
}
