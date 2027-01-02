'use client';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

/** KPI value selectors across modules; each holds one formatted number. */
const KPI_SELECTOR = ['.sx-kpi .v', '.inv-kpi .v', 'p.fin-kpi', '.rpt-kpi .value', '[data-countup]'].join(',');
const NUM = /-?\d[\d,]*(?:\.\d+)?/;

/** Split "PKR 1,234.5K" into prefix, number, suffix and decimals; null if no number. */
export function parseFigure(text: string): { pre: string; n: number; post: string; dp: number; commas: boolean } | null {
  const m = NUM.exec(text);
  if (!m) return null;
  const raw = m[0];
  const n = Number(raw.replace(/,/g, ''));
  if (!Number.isFinite(n)) return null;
  return { pre: text.slice(0, m.index), n, post: text.slice(m.index + raw.length), dp: (raw.split('.')[1] || '').length, commas: raw.includes(',') };
}
export function formatFigure(f: NonNullable<ReturnType<typeof parseFigure>>, v: number): string {
  const s = f.commas
    ? v.toLocaleString('en-US', { minimumFractionDigits: f.dp, maximumFractionDigits: f.dp })
    : v.toFixed(f.dp);
  return `${f.pre}${s}${f.post}`;
}

/**
 * Motion layer: after each navigation, KPI figures count up from zero once.
 * Runs on text already rendered, ends on the exact server string, and does
 * nothing for people who ask for reduced motion.
 */
/** The first render is a hard load that React is still hydrating; only count up after client navigations. */
let hardLoad = true;

export default function Motion() {
  const path = usePathname();
  useEffect(() => {
    if (hardLoad) { hardLoad = false; return; }
    if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    let running: { el: HTMLElement; final: string }[] = [];
    let start = performance.now();
    let tries = 0;
    // Only touch nodes React has already hydrated: a page's Suspense boundary
    // (loading.tsx) can hydrate after Shell, and changing its text first
    // would be a hydration mismatch.
    const hydrated = (el: HTMLElement) => Object.keys(el).some((k) => k.startsWith('__reactFiber'));
    let t: ReturnType<typeof setTimeout>;
    const run = () => {
      const found = [...document.querySelectorAll<HTMLElement>(KPI_SELECTOR)]
        .filter((el) => !el.dataset.counted && el.childNodes.length === 1 && el.firstChild?.nodeType === Node.TEXT_NODE);
      if (found.some((el) => !hydrated(el)) && tries++ < 20) { t = setTimeout(run, 60); return; }
      start = performance.now();
      const els = found.filter(hydrated);
      const jobs = els.map((el) => {
        const final = el.textContent || '';
        const f = parseFigure(final);
        el.dataset.counted = '1';
        return f && Math.abs(f.n) > 0 ? { el, f, final } : null;
      }).filter(Boolean) as { el: HTMLElement; f: NonNullable<ReturnType<typeof parseFigure>>; final: string }[];
      if (!jobs.length) return;
      running = jobs;
      const D = 700;
      const tick = (now: number) => {
        const p = Math.min(1, (now - start) / D);
        const e = p <= 0 ? 0 : 1 - Math.pow(1 - p, 3);
        // Write into React's own text node so later React updates still land.
        for (const j of jobs) j.el.firstChild!.nodeValue = p >= 1 ? j.final : formatFigure(j.f, j.f.n * e);
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };
    t = setTimeout(run, 30);
    return () => {
      clearTimeout(t); cancelAnimationFrame(raf);
      // Never leave a half-counted figure behind.
      for (const j of running) if (j.el.firstChild) j.el.firstChild.nodeValue = j.final;
      document.querySelectorAll<HTMLElement>('[data-counted]').forEach((el) => { delete el.dataset.counted; });
    };
  }, [path]);
  return null;
}
