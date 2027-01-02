'use client';
import { Blobby } from '@tectonic/ui';
import { BookOpen, ChevronRight, Compass, Keyboard, Search, Sparkles, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { startTour } from '../lib/engage';
import { HELP, helpFor, type HelpTopic } from '../lib/help';
import { SHORTCUTS_EVENT } from './Shortcuts';

export const HELP_EVENT = 'tectonic:help';

/** Help for the page you are on, a search across every guide, and a way to ask Blobby. */
export default function HelpPanel({ slug, onAsk }: { slug: string; onAsk: (q: string) => void }) {
  const pathname = usePathname();
  const rest = pathname.startsWith(`/${slug}`) ? pathname.slice(slug.length + 1).replace(/^\//, '') : '';
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [topic, setTopic] = useState<HelpTopic | null>(null);
  const [openQ, setOpenQ] = useState<number>(0);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const on = () => { setOpen((o) => !o); setTopic(null); setQ(''); setOpenQ(0); };
    const key = (e: KeyboardEvent) => { if (e.key === 'F1') { e.preventDefault(); on(); } };
    window.addEventListener(HELP_EVENT, on); window.addEventListener('keydown', key);
    return () => { window.removeEventListener(HELP_EVENT, on); window.removeEventListener('keydown', key); };
  }, []);
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [open]);

  const current = topic || helpFor(rest);
  const results = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return HELP.filter((h) => {
      const hay = `${h.title} ${h.summary} ${h.howto.map((x) => `${x.q} ${x.steps.join(' ')}`).join(' ')}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    }).slice(0, 8);
  }, [q]);

  if (!open) return null;
  return (
    <aside className="hp-panel" role="dialog" aria-modal="false" aria-labelledby="hp-title">
      <header className="hp-head">
        <Blobby size={40} mood="happy" decorative />
        <div className="hp-titles"><h2 id="hp-title">Help</h2><p>{topic ? 'Guide' : 'For this page'}</p></div>
        <button ref={closeRef} type="button" className="tx-icon-btn" aria-label="Close help" onClick={() => setOpen(false)}><X size={16} /></button>
      </header>
      <label className="hp-search">
        <Search size={15} aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search help, e.g. “reminder” or “PDF”" aria-label="Search help" />
      </label>
      {q.trim() ? (
        <div className="hp-results">
          {results.length === 0 ? <p className="hp-muted">No guide matches. Ask Blobby instead.</p> : results.map((h) => (
            <button key={h.path} type="button" className="hp-result" onClick={() => { setTopic(h); setQ(''); setOpenQ(0); }}>
              <BookOpen size={15} /><span><strong>{h.title}</strong><em>{h.summary}</em></span><ChevronRight size={14} />
            </button>
          ))}
        </div>
      ) : (
        <div className="hp-body">
          <h3>{current.title}</h3>
          <p className="hp-summary">{current.summary}</p>
          <div className="hp-howtos">
            {current.howto.map((h, i) => (
              <details key={h.q} open={openQ === i} onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) setOpenQ(i); }}>
                <summary>{h.q}</summary>
                <ol>{h.steps.map((s) => <li key={s}>{s}</li>)}</ol>
              </details>
            ))}
          </div>
          {current.tips && (
            <div className="hp-tips">{current.tips.map((t) => <p key={t}>💡 {t}</p>)}</div>
          )}
          {current.related && (
            <div className="hp-related">
              {current.related.map((r) => <Link key={r.path} href={`/${slug}/${r.path}`} onClick={() => setOpen(false)}>{r.label} <ChevronRight size={13} /></Link>)}
            </div>
          )}
          {topic && <button type="button" className="tx-btn ghost" onClick={() => setTopic(null)}>Back to this page</button>}
        </div>
      )}
      <footer className="hp-foot">
        <button type="button" className="tx-btn primary" onClick={() => { setOpen(false); onAsk(`How do I use the ${current.title} page?`); }}><Sparkles size={14} /> Ask Blobby</button>
        <button type="button" className="tx-btn ghost" onClick={() => { setOpen(false); startTour(); }}><Compass size={14} /> Tour</button>
        <button type="button" className="tx-btn ghost" onClick={() => { setOpen(false); window.dispatchEvent(new Event(SHORTCUTS_EVENT)); }}><Keyboard size={14} /> Keys</button>
      </footer>
    </aside>
  );
}
