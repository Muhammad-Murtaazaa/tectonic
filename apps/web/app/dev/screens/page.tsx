import DevChrome from '../DevChrome';
import ScreenIndex from './ScreenIndex';
// apps/web/app/dev/screens -> repo root is five levels up.
import screens from '../../../../../design/screens.json';

type Screens = Record<string, { title?: string; cfg?: unknown }>;

export default function ScreensIndex() {
  const data = screens as Screens;
  const entries = Object.entries(data).map(([name, v]) => ({
    name, title: v?.title ?? name, hasCfg: !!v?.cfg,
  }));
  return (
    <DevChrome title="Screens">
      <h1 className="title" style={{ marginTop: 0 }}>Screens</h1>
      <p style={{ color: 'var(--ink-muted)' }}>
        {entries.length} entries from <span className="mono">design/screens.json</span>, rendered with sample data
        through the block renderer. This is the visual test harness: compare each against the canvas in both themes.
      </p>
      <div style={{ marginTop: 24 }}>
        <ScreenIndex entries={entries} />
      </div>
    </DevChrome>
  );
}
