import type { ActionCfg } from './types';

/** Defensive accessors: cfg comes from JSON, so nothing is trusted. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const arr = (x: unknown): any[] => (Array.isArray(x) ? x : []);
export const str = (x: unknown, fallback = ''): string =>
  x == null ? fallback : String(x);
export const num = (x: unknown, fallback = 0): number => {
  const n = typeof x === 'number' ? x : Number(x);
  return Number.isFinite(n) ? n : fallback;
};

/** Icon names from design/system/components/index.d.ts (IconName). */
const ICONS = new Set([
  'arrow-up-right', 'arrow-left', 'chevron-left', 'chevron-right',
  'chevron-down', 'plus', 'minus', 'x', 'check', 'search', 'sliders',
  'calendar', 'bell', 'mail', 'phone', 'file', 'home', 'chat', 'folder',
  'grid', 'cart', 'box', 'users', 'user', 'chart', 'settings', 'scan',
  'more', 'printer', 'trash', 'download', 'edit', 'video', 'send',
  'paperclip', 'mic', 'layers', 'workflow', 'card', 'spark', 'loader',
  'alert', 'info', 'check-circle', 'clock', 'trend-up', 'trend-down',
  'factory', 'truck', 'receipt', 'briefcase', 'wrench', 'clipboard-check',
  'tag', 'bag', 'building', 'headset', 'wallet', 'kanban', 'calculator',
  'globe',
]);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function icon(name: unknown, fallback?: string): any {
  const n = str(name);
  if (ICONS.has(n)) return n;
  return fallback && ICONS.has(fallback) ? fallback : undefined;
}

/** Tone → [fill, text] token vars (P_Block TONE map; tokens only, no hex). */
export const TONE: Record<string, [string, string]> = {
  positive: ['var(--positive-fill)', 'var(--positive-text)'],
  caution: ['var(--caution-fill)', 'var(--caution-text)'],
  warning: ['var(--warning-fill)', 'var(--warning-text)'],
  danger: ['var(--danger-fill)', 'var(--danger-text)'],
  lime: ['var(--lime)', 'var(--on-lime)'],
  tint: ['var(--lime-tint)', 'var(--lime-text)'],
  neutral: ['var(--surface-strong)', 'var(--ink-muted)'],
  none: ['transparent', 'var(--ink-subtle)'],
  inverse: ['var(--inverse)', 'var(--on-inverse)'],
  agent: ['var(--lime-tint)', 'var(--lime-text)'],
  info: ['var(--surface-strong)', 'var(--ink-muted)'],
};
export const tonePair = (tone: unknown): [string, string] =>
  TONE[str(tone)] ?? TONE.neutral;

/** StatusPill / RecordHeader tone union: positive|caution|warning|danger|neutral|lime. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function pillTone(tone: unknown): any {
  const t = str(tone, 'neutral');
  if (['positive', 'caution', 'warning', 'danger', 'neutral', 'lime'].includes(t)) return t;
  if (t === 'tint' || t === 'agent') return 'lime';
  return 'neutral';
}

/** ProgressBar tone union: lime|warning|danger|neutral. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function progressTone(tone: unknown): any {
  const t = str(tone, 'lime');
  if (['lime', 'warning', 'danger', 'neutral'].includes(t)) return t;
  if (t === 'caution') return 'warning';
  if (t === 'positive' || t === 'tint' || t === 'agent') return 'lime';
  return 'neutral';
}

/** Alert tone union: info|positive|warning|danger|agent. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function alertTone(tone: unknown): any {
  const t = str(tone, 'info');
  if (['info', 'positive', 'warning', 'danger', 'agent'].includes(t)) return t;
  if (t === 'caution') return 'warning';
  if (t === 'lime' || t === 'tint') return 'agent';
  return 'info';
}

/** KpiCard deltaTone union (neutral has no delta colour → omit). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function deltaTone(tone: unknown): any {
  const t = str(tone);
  return ['positive', 'warning', 'caution', 'danger', 'lime'].includes(t) ? t : undefined;
}

/** Parenthesised values are negative → danger text (docs/05 §3). */
export const NEG_RE = /^\(.*\d.*\)$/;
export const valueColor = (s: string): string =>
  NEG_RE.test(s.trim()) ? 'var(--danger-text)' : 'var(--ink)';

/** Chart format from cfg `{ pre, suf }`. */
export function chartFmt(fmt: unknown): (v: number) => string {
  const f = (fmt && typeof fmt === 'object' ? fmt : {}) as { pre?: string; suf?: string };
  return (v: number) =>
    `${f.pre ?? ''}${(Math.round(v * 100) / 100).toLocaleString('en-US')}${f.suf ?? ''}`;
}

export interface BtnProps {
  label: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  variant: any; icon: any; iconEnd: any;
  size: 'sm' | 'md' | 'lg'; block: boolean; title?: string;
}

/** Normalise the compact action shape; `iconEnd: true` moves `i` to the end. */
export function btn(a: ActionCfg | null | undefined, size?: 'sm' | 'md' | 'lg'): BtnProps {
  const o = a ?? {};
  const label = str(o.label ?? o.l, 'Action');
  const variant = str(o.variant ?? o.v, o.primary ? 'primary' : 'outline');
  const name = o.icon ?? o.i;
  const endFirst = o.iconEnd === true;
  return {
    label,
    variant: ['primary', 'inverse', 'outline', 'ghost', 'danger'].includes(variant)
      ? variant : 'outline',
    icon: endFirst ? undefined : icon(name),
    iconEnd: endFirst ? icon(name) : icon(typeof o.iconEnd === 'string' ? o.iconEnd : undefined),
    size: size ?? o.size ?? 'md',
    block: !!o.block,
    title: o.title ?? (o.key ? `${label}  ${o.key}` : undefined),
  };
}

/** Parse a formatted money string ("PKR 4,800", "(PKR 886)") to a number. */
export function parseMoney(s: unknown): number | null {
  const text = str(s).trim();
  const neg = NEG_RE.test(text);
  const digits = text.replace(/[^0-9.]/g, '');
  if (!digits) return null;
  const n = Number(digits);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

export const fmtPKR = (n: number): string => {
  // Round the magnitude: Math.round(-885.5) is -885, but a 5% discount on
  // PKR 17,710 is PKR 886 in the designs.
  const rounded = Math.round(Math.abs(n)).toLocaleString('en-US');
  return n < 0 ? `(PKR ${rounded})` : `PKR ${rounded}`;
};
