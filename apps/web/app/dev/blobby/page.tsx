'use client';
import { useRef, useState, type CSSProperties } from 'react';
import {
  BLOBBY_MOOD_NAMES, BLOBBY_MOODS, BLOBBY_TRICKS, Blobby, BlobbyIcon,
  type BlobbyHandle, type BlobbyMood, type BlobbyTrick,
} from '@tectonic/ui';
import DevChrome from '../DevChrome';

const chip = (on: boolean): CSSProperties => ({
  height: 32, padding: '0 12px', borderRadius: 9999, fontSize: 13, fontWeight: 600,
  border: `1px solid ${on ? 'var(--lime)' : 'var(--line)'}`,
  background: on ? 'var(--lime-tint)' : 'var(--surface-raised)', color: 'var(--ink)',
});
const panel: CSSProperties = { padding: 20, borderRadius: 16, border: '1px solid var(--line)', background: 'var(--surface)' };

/** Blobby playground: every mood and trick, at any size, in both themes. */
export default function BlobbyPlayground() {
  const ref = useRef<BlobbyHandle>(null);
  const [mood, setMood] = useState<BlobbyMood>('idle');
  const [size, setSize] = useState(200);
  const [say, setSay] = useState('');
  const [auto, setAuto] = useState(false);
  return (
    <DevChrome title="Blobby">
      <h1 className="title" style={{ marginTop: 0 }}>Blobby</h1>
      <p style={{ color: 'var(--ink-muted)', maxWidth: 680, lineHeight: '22px' }}>
        The agent mascot from <span className="mono">@tectonic/ui</span>. Tap him, drag him to spin him in 3D,
        or tap five times fast. Colours are the <span className="mono">--blobby-*</span> tokens; with reduced
        motion on, tricks and body motion stop and faces still change.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(300px,1fr) minmax(280px,420px)', gap: 16, marginTop: 24 }}>
        <div style={{ ...panel, display: 'grid', placeItems: 'center', minHeight: 420 }}>
          <Blobby ref={ref} mood={mood} size={size} say={say || null} autoTricks={auto} />
        </div>
        <div style={{ ...panel, display: 'grid', gap: 16, alignContent: 'start' }}>
          <div>
            <h2 className="label" style={{ margin: '0 0 8px' }}>Mood</h2>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {BLOBBY_MOOD_NAMES.map((m) => (
                <button key={m} type="button" style={chip(m === mood)} aria-pressed={m === mood} onClick={() => setMood(m)}>
                  {BLOBBY_MOODS[m].label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <h2 className="label" style={{ margin: '0 0 8px' }}>Tricks</h2>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {(Object.keys(BLOBBY_TRICKS) as BlobbyTrick[]).map((t) => (
                <button key={t} type="button" style={chip(false)} onClick={() => ref.current?.trick(t)}>{BLOBBY_TRICKS[t].label}</button>
              ))}
              <button type="button" style={chip(auto)} aria-pressed={auto} onClick={() => setAuto((a) => !a)}>Auto tricks</button>
            </div>
          </div>
          <label className="label" style={{ display: 'grid', gap: 6 }}>
            Size · {size} px
            <input type="range" min={24} max={320} value={size} onChange={(e) => setSize(Number(e.target.value))} />
          </label>
          <label className="label" style={{ display: 'grid', gap: 6 }}>
            Speech bubble
            <input value={say} onChange={(e) => setSay(e.target.value)} placeholder="Drafting INV-0142 for Ali Traders…"
              style={{ height: 36, padding: '0 12px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--surface-raised)', color: 'var(--ink)' }} />
          </label>
        </div>
      </div>
      <section aria-label="BlobbyIcon" style={{ ...panel, marginTop: 16 }}>
        <h2 className="label" style={{ margin: '0 0 12px' }}>BlobbyIcon (still, for avatars and lists)</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          {BLOBBY_MOOD_NAMES.map((m) => (
            <figure key={m} style={{ margin: 0, textAlign: 'center', fontSize: 12, color: 'var(--ink-muted)' }}>
              <BlobbyIcon mood={m} size={40} /><figcaption>{m}</figcaption>
            </figure>
          ))}
        </div>
      </section>
    </DevChrome>
  );
}
