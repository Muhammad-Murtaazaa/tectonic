// Pure metric helpers (docs/09-testing.md §1). No agent/core imports here so
// they unit-test in isolation.
import type { Check, Language, Latency } from './types';

export function deepEqual(a: any, b: any): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (typeof a === 'object') {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    return ka.every(
      (k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]),
    );
  }
  return false;
}

/** Set F1 between predicted and gold module keys (docs/09: macro-average). */
export function setF1(predicted: Iterable<string>, gold: Iterable<string>): number {
  const p = new Set(predicted);
  const g = new Set(gold);
  if (p.size === 0 && g.size === 0) return 1;
  if (p.size === 0 || g.size === 0) return 0;
  let tp = 0;
  for (const k of p) if (g.has(k)) tp++;
  const precision = tp / p.size;
  const recall = tp / g.size;
  return precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
}

export function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

/** Nearest-rank percentile; null on empty input (never invent a number). */
export function percentile(xs: number[], p: number): number | null {
  if (!xs.length) return null;
  const sorted = [...xs].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))];
}

export function latencyOf(samplesMs: number[]): Latency {
  const round = (x: number | null) => (x === null ? null : Math.round(x * 100) / 100);
  return {
    calls: samplesMs.length,
    p50Ms: round(percentile(samplesMs, 50)),
    p95Ms: round(percentile(samplesMs, 95)),
    meanMs: round(mean(samplesMs)),
    maxMs: samplesMs.length ? round(Math.max(...samplesMs)) : null,
  };
}

export function median(xs: number[]): number | null {
  return percentile(xs, 50);
}

/** Flatten {module: {key: value}} gold settings to scored entries. */
export function settingsScore(
  predicted: Record<string, Record<string, any>>,
  gold: Record<string, Record<string, any>>,
): { matched: number; total: number; misses: string[] } {
  let matched = 0;
  let total = 0;
  const misses: string[] = [];
  for (const [mod, settings] of Object.entries(gold)) {
    for (const [key, value] of Object.entries(settings)) {
      total++;
      if (deepEqual(predicted?.[mod]?.[key], value)) matched++;
      else misses.push(`${mod}.${key}: gold ${JSON.stringify(value)}, got ${JSON.stringify(predicted?.[mod]?.[key])}`);
    }
  }
  return { matched, total, misses };
}

/** Resolve a semantic check path (see types.Check) against a spec. */
export function resolvePath(doc: any, path: string): any {
  if (!path.startsWith('/')) return undefined;
  let cur: any = doc;
  for (const rawSeg of path.slice(1).split('/')) {
    const seg = rawSeg.replace(/~1/g, '/').replace(/~0/g, '~');
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      if (/^\d+$/.test(seg)) cur = cur[Number(seg)];
      else cur = cur.find((el) => el && typeof el === 'object' && (el.key === seg || el.name === seg));
    } else if (typeof cur === 'object') {
      cur = cur[seg];
    } else {
      return undefined;
    }
  }
  return cur;
}

export function checkPasses(doc: any, check: Check): boolean {
  const value = resolvePath(doc, check.path);
  if (check.exists !== undefined) {
    if ((value !== undefined) !== check.exists) return false;
  }
  if ('equals' in check && !deepEqual(value, check.equals)) return false;
  if ('contains' in check) {
    if (Array.isArray(value)) {
      if (!value.some((v) => deepEqual(v, check.contains))) return false;
    } else if (typeof value === 'string') {
      if (!value.includes(String(check.contains))) return false;
    } else return false;
  }
  return true;
}

const ROMAN_URDU_WORDS = new Set([
  'mera', 'meri', 'mere', 'hai', 'hain', 'kar', 'karo', 'karen', 'ke', 'ki', 'ka',
  'mein', 'aur', 'nahi', 'nahin', 'chahiye', 'dukaan', 'log', 'kaam', 'aap', 'hum',
  'kya', 'toh', 'bhi', 'se', 'par', 'wala', 'wali', 'kar dein', 'dein', 'acha',
  'achha', 'theek', 'kitne', 'kitna', 'bechte', 'khareedte', 'udhaar', 'gaanthon',
]);

/**
 * Script/lexicon language check for a reply (docs/09 uses fastText + script;
 * the deterministic runner has no fastText, so this is script + a small
 * Roman-Urdu lexicon and is labelled as such in the report).
 */
export function detectLanguage(text: string): Language {
  const arabic = (text.match(/[\u0600-\u06FF]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  if (arabic > 0 && arabic >= latin / 4) return 'ur';
  const words = text.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return 'en';
  const romanHits = words.filter((w) => ROMAN_URDU_WORDS.has(w)).length;
  return romanHits >= 2 && romanHits / words.length >= 0.08 ? 'ur-Latn' : 'en';
}

/** City aliases so an Urdu-script reply naming لاہور still scores Lahore. */
const CITY_ALIASES: Record<string, string> = {
  'لاہور': 'lahore', 'کراچی': 'karachi', 'فیصل آباد': 'faisalabad',
  'ملتان': 'multan', 'راولپنڈی': 'rawalpindi', 'گوجرانوالہ': 'gujranwala',
  'سیالکوٹ': 'sialkot', 'پشاور': 'peshawar', 'حیدرآباد': 'hyderabad',
  'اسلام آباد': 'islamabad', 'کوئٹہ': 'quetta', 'بہاولپور': 'bahawalpur',
};

function normalizeSlot(value: any): any {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return CITY_ALIASES[trimmed] ?? trimmed.toLowerCase();
  }
  if (Array.isArray(value)) {
    return value.map(normalizeSlot).sort((a, b) => String(a).localeCompare(String(b)));
  }
  return value;
}

/** Slot accuracy: matched gold slots / total gold slots (arrays as sets). */
export function slotScore(
  profile: Record<string, any>,
  goldSlots: Record<string, any>,
): { matched: number; total: number; misses: string[] } {
  let matched = 0;
  const misses: string[] = [];
  for (const [key, gold] of Object.entries(goldSlots)) {
    // Boolean profile slots are schema-optional: absent means false.
    const got = profile?.[key] === undefined && typeof gold === 'boolean' ? false : profile?.[key];
    if (deepEqual(normalizeSlot(got), normalizeSlot(gold))) matched++;
    else misses.push(`${key}: gold ${JSON.stringify(gold)}, got ${JSON.stringify(profile?.[key])}`);
  }
  return { matched, total: Object.keys(goldSlots).length, misses };
}
