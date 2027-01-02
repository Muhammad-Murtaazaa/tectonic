'use client';
import { Check, Monitor, Moon, Palette, RotateCcw, Sun, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { act } from '../lib/api';
import { ACCENT_SWATCH, DEFAULT_APPEARANCE, applyAppearance, readCachedAppearance, type Appearance } from '../lib/appearance';
import { toast } from '../lib/toast';

export const APPEARANCE_OPEN_EVENT = 'tectonic:appearance-open';

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string; icon?: React.ReactNode }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="ap-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}>{o.icon}{o.label}</button>
      ))}
    </div>
  );
}

/** Personal look and feel: every change previews instantly and saves to your account. */
export default function AppearancePanel() {
  const [open, setOpen] = useState(false);
  const [a, setA] = useState<Appearance>(DEFAULT_APPEARANCE);
  const saveT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const on = () => { setA(readCachedAppearance()); setOpen(true); };
    window.addEventListener(APPEARANCE_OPEN_EVENT, on);
    return () => window.removeEventListener(APPEARANCE_OPEN_EVENT, on);
  }, []);
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [open]);

  const set = (patch: Partial<Appearance>) => {
    const next = { ...a, ...patch };
    setA(next); applyAppearance(next);
    clearTimeout(saveT.current);
    saveT.current = setTimeout(() => { act('appearance.set', next).catch((e) => toast.error('Could not save your appearance', { body: e.message })); }, 400);
  };
  const reset = () => { set(DEFAULT_APPEARANCE); toast({ title: 'Appearance reset', body: 'Back to Tectonic defaults.' }); };

  if (!open) return null;
  return (
    <div className="ap-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
      <aside className="ap-panel" role="dialog" aria-modal="true" aria-labelledby="ap-title">
        <header>
          <div><h2 id="ap-title"><Palette size={17} /> Appearance</h2><p>Only you see these. They follow you to any device.</p></div>
          <button ref={closeRef} type="button" className="tx-icon-btn" aria-label="Close" onClick={() => setOpen(false)}><X size={16} /></button>
        </header>

        <section>
          <h3>Theme</h3>
          <Seg label="Theme" value={a.theme} onChange={(theme) => set({ theme })} options={[
            { value: 'dark', label: 'Dark', icon: <Moon size={14} /> }, { value: 'light', label: 'Light', icon: <Sun size={14} /> }, { value: 'system', label: 'System', icon: <Monitor size={14} /> }]} />
        </section>

        <section>
          <h3>Accent colour</h3>
          <div className="ap-swatches" role="radiogroup" aria-label="Accent colour">
            {(Object.keys(ACCENT_SWATCH) as (keyof typeof ACCENT_SWATCH)[]).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={a.accent === k} aria-label={k} title={k}
                style={{ background: ACCENT_SWATCH[k] }} onClick={() => set({ accent: k })}>{a.accent === k && <Check size={14} />}</button>
            ))}
            <label className={`ap-custom ${a.accent === 'custom' ? 'is-on' : ''}`} title="Your own colour">
              <input type="color" value={a.customAccent} aria-label="Custom accent colour"
                onChange={(e) => set({ accent: 'custom', customAccent: e.target.value.toUpperCase() })} />
              <span style={{ background: a.customAccent }}>{a.accent === 'custom' && <Check size={14} />}</span>
            </label>
          </div>
        </section>

        <section>
          <h3>Sidebar</h3>
          <div className="ap-cards" role="radiogroup" aria-label="Sidebar">
            {([['expanded', 'Expanded', 'Labels always visible'], ['rail', 'Icons only', 'More room for work'], ['autohide', 'Auto-hide', 'Slides out on hover']] as const).map(([v, t, d]) => (
              <button key={v} type="button" role="radio" aria-checked={a.sidebar === v} className={`ap-card side-${v}`} onClick={() => set({ sidebar: v })}>
                <span className="ap-mini" aria-hidden><i /><b /></span>
                <strong>{t}</strong><span>{d}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="ap-two">
          <div>
            <h3>Density</h3>
            <Seg label="Density" value={a.density} onChange={(density) => set({ density })} options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]} />
          </div>
          <div>
            <h3>Corners</h3>
            <Seg label="Corners" value={a.radius} onChange={(radius) => set({ radius })} options={[{ value: 'sharp', label: 'Sharp' }, { value: 'soft', label: 'Soft' }, { value: 'rounded', label: 'Round' }]} />
          </div>
        </section>

        <section>
          <h3>Text size <em>{a.fontScale}%</em></h3>
          <input className="ap-range" type="range" min={85} max={125} step={5} value={a.fontScale} aria-label="Text size"
            onChange={(e) => set({ fontScale: Number(e.target.value) })} />
          <div className="ap-range-labels" aria-hidden><span>Smaller</span><span>Default</span><span>Larger</span></div>
        </section>

        <section>
          <h3>Motion</h3>
          <Seg label="Motion" value={a.motion} onChange={(motion) => set({ motion })} options={[{ value: 'full', label: 'Full' }, { value: 'reduced', label: 'Reduced' }]} />
        </section>

        <footer>
          <button type="button" className="tx-btn ghost" onClick={reset}><RotateCcw size={14} /> Reset to defaults</button>
          <button type="button" className="tx-btn primary" onClick={() => setOpen(false)}><Check size={14} /> Done</button>
        </footer>
      </aside>
    </div>
  );
}
