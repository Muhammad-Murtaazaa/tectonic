/**
 * Per-member look and feel. Applied to <html> as data attributes and CSS
 * variables; cached in localStorage so the next load paints correctly before
 * React starts (see the inline script in app/layout.tsx), and saved to the
 * server through appearance.set so it follows the member to other devices.
 */
export interface Appearance {
  theme: 'dark' | 'light' | 'system';
  accent: 'lime' | 'blue' | 'violet' | 'orange' | 'rose' | 'teal' | 'custom';
  customAccent: string;
  density: 'comfortable' | 'compact';
  fontScale: number;
  radius: 'sharp' | 'soft' | 'rounded';
  sidebar: 'expanded' | 'rail' | 'autohide';
  motion: 'full' | 'reduced';
}
export const DEFAULT_APPEARANCE: Appearance = {
  theme: 'dark', accent: 'lime', customAccent: '#9DF747', density: 'comfortable', fontScale: 100, radius: 'rounded', sidebar: 'expanded', motion: 'full',
};
export const APPEARANCE_EVENT = 'tectonic:appearance';
export const APPEARANCE_KEY = 'tectonic-appearance';

/** Accent swatches shown in the picker (the CSS holds each palette). */
export const ACCENT_SWATCH: Record<Exclude<Appearance['accent'], 'custom'>, string> = {
  lime: '#9DF747', blue: '#4F8CFF', violet: '#9B7BFF', orange: '#FF8A3D', rose: '#FF5C8A', teal: '#2DD4BF',
};

/** Black or white text, whichever reads better on this colour. */
export function readableOn(hex: string): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const L = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  return L > 0.35 ? '#0B0B0B' : '#FFFFFF';
}

export function readCachedAppearance(): Appearance {
  try { return { ...DEFAULT_APPEARANCE, ...JSON.parse(localStorage.getItem(APPEARANCE_KEY) || '{}') }; } catch { return DEFAULT_APPEARANCE; }
}

export function applyAppearance(a: Appearance) {
  const el = document.documentElement;
  const theme = a.theme === 'system' ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : a.theme;
  el.dataset.theme = theme;
  el.dataset.accent = a.accent;
  el.dataset.density = a.density;
  el.dataset.radius = a.radius;
  el.dataset.motion = a.motion;
  el.style.setProperty('--ui-zoom', String(a.fontScale / 100));
  if (a.accent === 'custom') {
    el.style.setProperty('--accent-custom', a.customAccent);
    el.style.setProperty('--on-accent-custom', readableOn(a.customAccent));
  } else { el.style.removeProperty('--accent-custom'); el.style.removeProperty('--on-accent-custom'); }
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(a));
    localStorage.setItem('tectonic-theme', theme);
  } catch { /* private mode */ }
  window.dispatchEvent(new CustomEvent<Appearance>(APPEARANCE_EVENT, { detail: a }));
}

/** Inline, pre-hydration version of applyAppearance for app/layout.tsx. */
export const APPEARANCE_BOOT = `try{var a=JSON.parse(localStorage.getItem('${APPEARANCE_KEY}')||'null');if(a){var e=document.documentElement;var t=a.theme==='system'?(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'):a.theme;if(t)e.dataset.theme=t;e.dataset.accent=a.accent||'lime';e.dataset.density=a.density||'comfortable';e.dataset.radius=a.radius||'rounded';e.dataset.motion=a.motion||'full';e.style.setProperty('--ui-zoom',String((a.fontScale||100)/100));if(a.accent==='custom'&&a.customAccent){e.style.setProperty('--accent-custom',a.customAccent)}}}catch(x){}`;
