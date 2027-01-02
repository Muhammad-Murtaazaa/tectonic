'use client';
import { Blobby } from '@tectonic/ui';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { act } from '../lib/api';
import { TOUR_EVENT } from '../lib/engage';
import { toast } from '../lib/toast';

interface Step { target?: string; title: string; body: string; mood: 'happy' | 'thinking' | 'love' | 'working' | 'surprised' | 'laugh' }

/** Steps point at live UI; a step whose element isn't on screen is skipped. */
const STEPS: Step[] = [
  { title: 'Welcome to Tectonic', body: "I'm Blobby. This takes about a minute: I'll show you where everything lives, then you're on your own (I'm always one click away).", mood: 'happy' },
  { target: '#shell-nav', title: 'Your modules', body: 'Everything your business runs on sits here: sales, stock, purchasing, finance. Only the modules your role can open appear.', mood: 'thinking' },
  { target: 'header [aria-keyshortcuts="Meta+K Control+K"]', title: 'Search and do anything', body: 'Press Ctrl+K (⌘K on a Mac) to find any customer, invoice or product, or to run an action like "New invoice" without clicking through menus.', mood: 'working' },
  { target: 'nav [aria-label="Pin this page"], nav [aria-label="Unpin this page"]', title: 'Pin what you use', body: 'Star any page or record and it stays in your sidebar and at the top of search.', mood: 'love' },
  { target: '#shell-nav a[href$="/approvals"]', title: 'Approvals inbox', body: "Drafts from me and from your team wait here. Nothing is saved or paid until a person approves it. Press A to approve, R to reject.", mood: 'thinking' },
  { target: 'header [aria-keyshortcuts="Meta+Period Control+Period"]', title: 'Give me a task', body: 'Agent mode: tell me "draft a PO for low stock" or "remind City Fabrics" and watch me do it with my own cursor. You approve the result.', mood: 'working' },
  { target: '#dash-title', title: 'Make the dashboard yours', body: 'Press Customize to drag, resize and add widgets. Click any number to open the list behind it.', mood: 'surprised' },
  { title: "You're all set", body: 'Press ? any time for keyboard shortcuts. You can replay this tour from your account menu. Go build something great.', mood: 'laugh' },
];

const PAD = 8;
type Rect = { x: number; y: number; w: number; h: number };

function visibleRect(sel?: string): Rect | null {
  if (!sel) return null;
  const el = [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.offsetParent !== null || e.getClientRects().length);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return null;
  return { x: r.left - PAD, y: r.top - PAD, w: r.width + PAD * 2, h: r.height + PAD * 2 };
}

export default function ProductTour({ slug }: { slug: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [card, setCard] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const cardRef = useRef<HTMLDivElement>(null);
  const steps = useRef<Step[]>(STEPS);

  const start = useCallback(() => {
    // The tour reads best from Home, where every step exists.
    if (window.location.pathname !== `/${slug}`) router.push(`/${slug}`);
    setTimeout(() => {
      steps.current = STEPS.filter((s) => !s.target || visibleRect(s.target));
      setI(0); setOpen(true);
    }, window.location.pathname !== `/${slug}` ? 900 : 0);
  }, [router, slug]);

  useEffect(() => {
    window.addEventListener(TOUR_EVENT, start);
    return () => window.removeEventListener(TOUR_EVENT, start);
  }, [start]);

  const step = steps.current[i];
  // Follow the target while it moves (scroll, resize, layout animations).
  useLayoutEffect(() => {
    if (!open || !step) return;
    const el = step.target ? document.querySelector<HTMLElement>(step.target) : null;
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    let raf = 0;
    const tick = () => {
      const r = visibleRect(step.target);
      setRect((prev) => (prev && r && Math.abs(prev.x - r.x) < 0.5 && Math.abs(prev.y - r.y) < 0.5 && prev.w === r.w && prev.h === r.h ? prev : r));
      const cw = cardRef.current?.offsetWidth ?? 360, ch = cardRef.current?.offsetHeight ?? 200;
      const vw = window.innerWidth, vh = window.innerHeight;
      let x = vw / 2 - cw / 2, y = vh / 2 - ch / 2;
      if (r) {
        if (r.x + r.w + 16 + cw < vw) { x = r.x + r.w + 16; y = r.y; }
        else if (r.y + r.h + 16 + ch < vh) { x = r.x; y = r.y + r.h + 16; }
        else if (r.y - 16 - ch > 0) { x = r.x; y = r.y - 16 - ch; }
        else { x = r.x - 16 - cw; y = r.y; }
        x = Math.max(12, Math.min(vw - cw - 12, x)); y = Math.max(12, Math.min(vh - ch - 12, y));
      }
      setCard((c) => (Math.abs(c.x - x) < 0.5 && Math.abs(c.y - y) < 0.5 ? c : { x, y }));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open, step]);

  const finish = useCallback((completed: boolean) => {
    setOpen(false);
    act('onboarding.set', { key: 'tourDoneAt' }).catch(() => {});
    if (completed) toast.success('Tour complete', { body: 'Replay it any time from your account menu.' });
  }, []);
  const next = useCallback(() => { if (i >= steps.current.length - 1) finish(true); else setI(i + 1); }, [i, finish]);
  const back = useCallback(() => setI((v) => Math.max(0, v - 1)), []);

  useEffect(() => {
    if (!open) return;
    cardRef.current?.querySelector<HTMLButtonElement>('[data-primary]')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); back(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, i, next, back, finish]);

  if (!open || !step) return null;
  const total = steps.current.length;
  return (
    <div className="tx-tour" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body">
      <svg className="tx-tour-mask" width="100%" height="100%" aria-hidden onClick={() => finish(false)}>
        <defs>
          <mask id="tx-tour-hole">
            <rect width="100%" height="100%" fill="white" />
            {rect && <rect className="tx-tour-cut" x={rect.x} y={rect.y} width={rect.w} height={rect.h} rx={14} fill="black" />}
          </mask>
        </defs>
        <rect width="100%" height="100%" mask="url(#tx-tour-hole)" className="tx-tour-dim" />
      </svg>
      {rect && <div className="tx-tour-ring" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }} aria-hidden />}
      <div ref={cardRef} className={`tx-tour-card ${rect ? '' : 'is-center'}`} style={{ left: card.x, top: card.y }} key={i}>
        <div className="tx-tour-head">
          <Blobby size={rect ? 44 : 72} mood={step.mood} decorative />
          <button type="button" className="tx-tour-x" aria-label="Skip the tour" onClick={() => finish(false)}><X size={15} /></button>
        </div>
        <h2 id="tour-title">{step.title}</h2>
        <p id="tour-body">{step.body}</p>
        <div className="tx-tour-foot">
          <span className="tx-tour-dots" aria-label={`Step ${i + 1} of ${total}`}>
            {steps.current.map((_, k) => <i key={k} data-on={k === i || undefined} data-done={k < i || undefined} />)}
          </span>
          <span className="tx-tour-btns">
            {i > 0 && <button type="button" className="tx-btn ghost" onClick={back}><ArrowLeft size={14} /> Back</button>}
            <button type="button" className="tx-btn primary" data-primary onClick={next}>
              {i === 0 ? "Let's go" : i === total - 1 ? 'Finish' : 'Next'} {i < total - 1 && <ArrowRight size={14} />}
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}
