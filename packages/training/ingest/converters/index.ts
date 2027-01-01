// Public-dataset converters for Tectonic training ingestion.
//
// One converter per external dataset family. Every converter has the shape
//   (rows, opts: { licence, source, limit? }) => { examples, dropped }
// and THROWS before reading any row when the licence is missing / empty /
// "unknown" (same gate as ../convert.ts assertSpec; licence VERDICTS — does
// a named licence actually permit training use? — live in docs/datasets.md,
// never asserted here). Examples are tagged
// meta { source_dataset: opts.source, licence, external: true, converter }.
//
// TrainExample.task is a closed union (builder | change | onboarding), so
// auxiliary datasets (intent/slots, OCR, QA, style…) are mapped onto the
// nearest task with category "external:<kind>" and meta.auxiliary=true.
// Those rows will NOT pass src/validate.ts validateExample / ../convert.ts
// filterExamples until the validator learns the auxiliary shapes — they are
// staged, labelled data, not silently trainable. See README.md.
import { pathToFileURL } from 'node:url';
import type { Language, Task, TrainExample } from '../../src/types';

export type { Language, Task, TrainExample };

export interface ConverterOpts {
  /** REQUIRED, must permit training use. Missing/empty/unknown throws. */
  licence: string;
  /** Dataset identifier recorded as meta.source_dataset, e.g. "AmazonScience/massive". */
  source: string;
  /** Cap on examples EMITTED (scanning stops once reached). Retail: caps seed lists. */
  limit?: number;
}

export interface ConverterResult {
  examples: TrainExample[];
  /** Rows/examples dropped, by stable reason. */
  dropped: Record<string, number>;
}

const UNKNOWN_LICENCES = new Set([
  '', 'unknown', 'n/a', 'na', 'none', 'tbd', 'todo', '?', '-', 'unspecified',
  'not specified', 'no licence', 'no license', 'proprietary',
]);

/** Hard licence gate, checked before any row is read. Mirrors ../convert.ts. */
export function assertLicence(opts: ConverterOpts): { licence: string; source: string } {
  const licence = typeof opts?.licence === 'string' ? opts.licence.trim() : '';
  if (UNKNOWN_LICENCES.has(licence.toLowerCase())) {
    throw new Error(
      `licence: required and must permit training use; got ${JSON.stringify(opts?.licence ?? null)}. ` +
      'Unknown licence = not merged. Record the verdict in docs/datasets.md, then name it here.',
    );
  }
  const source = typeof opts?.source === 'string' ? opts.source.trim() : '';
  if (!source) throw new Error('source: required (dataset id recorded as meta.source_dataset)');
  if (opts.limit !== undefined && (!Number.isInteger(opts.limit) || opts.limit < 1)) {
    throw new Error(`limit: must be a positive integer, got ${JSON.stringify(opts.limit)}`);
  }
  return { licence, source };
}

export function slugify(name: string): string {
  return String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'dataset';
}

export const isObj = (x: any): x is Record<string, any> =>
  !!x && typeof x === 'object' && !Array.isArray(x);

export const json = (x: any): string => JSON.stringify(x);

/** Parse a value that may be structured already or a JSON string. */
export function parseMaybeJson(value: any): any {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (!text.startsWith('{') && !text.startsWith('[')) return value;
  try { return JSON.parse(text); } catch { return undefined; }
}

export const ARABIC_SCRIPT = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
export const hasUrduScript = (s: unknown): boolean =>
  typeof s === 'string' && ARABIC_SCRIPT.test(s);

/** First non-empty string among alias keys. */
export function pickStr(row: Record<string, any>, keys: string[]): string | undefined {
  for (const k of keys) {
    const v = row?.[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return undefined;
}

export interface ExampleSpec {
  converter: string;
  task: Task;
  language: Language;
  category: string;
  messages: TrainExample['messages'];
  raw: TrainExample['raw'];
  /** Extra meta; values must stay string|number|boolean (TrainExample.meta). */
  meta?: Record<string, string | number | boolean>;
  auxiliary?: boolean;
}

/** Build one tagged TrainExample. `seq` is the 1-based emitted-example count. */
export function makeExample(
  opts: { licence: string; source: string }, seq: number, spec: ExampleSpec,
): TrainExample {
  return {
    id: `ext-${slugify(opts.source)}-${spec.converter}-${String(seq).padStart(6, '0')}`,
    task: spec.task,
    language: spec.language,
    category: spec.category,
    messages: spec.messages,
    raw: spec.raw,
    meta: {
      source_dataset: opts.source,
      licence: opts.licence,
      external: true,
      converter: spec.converter,
      ...(spec.auxiliary ? { auxiliary: true } : {}),
      ...(spec.meta ?? {}),
    },
  };
}

/** Mutable accumulator shared by converters: limit, drops, id sequence. */
export class Collector {
  examples: TrainExample[] = [];
  dropped: Record<string, number> = {};
  constructor(public gate: { licence: string; source: string }, public limit?: number) {}
  get full(): boolean { return this.limit !== undefined && this.examples.length >= this.limit; }
  drop(reason: string): void { this.dropped[reason] = (this.dropped[reason] ?? 0) + 1; }
  /** Returns false when the limit is already reached (caller should stop). */
  add(spec: ExampleSpec): boolean {
    if (this.full) { this.drop('limit_reached'); return false; }
    this.examples.push(makeExample(this.gate, this.examples.length + 1, spec));
    return !this.full;
  }
  result(): ConverterResult { return { examples: this.examples, dropped: this.dropped }; }
}

/**
 * Mix cap for function-calling data: it must stay 5–10% of the planned mix
 * (it teaches tool-call shape, not ERP judgement; more than that drowns the
 * builder/change signal). Returns at most floor(totalPlanned * maxFraction)
 * examples, order preserved (caller shuffles/samples upstream if wanted).
 * maxFraction above 0.10 throws rather than silently over-capping the mix.
 */
export function capMix(
  examples: TrainExample[], totalPlanned: number, maxFraction = 0.10,
): TrainExample[] {
  if (!Number.isInteger(totalPlanned) || totalPlanned < 0) {
    throw new Error(`capMix: totalPlanned must be a non-negative integer, got ${totalPlanned}`);
  }
  if (!(maxFraction > 0) || maxFraction > 0.10) {
    throw new Error(
      `capMix: maxFraction must be in (0, 0.10] — function-calling mix is capped at 5-10%, got ${maxFraction}`,
    );
  }
  return examples.slice(0, Math.floor(totalPlanned * maxFraction));
}

/** True when this module file is the tsx entry point (per-file smoke runs). */
export function isMain(moduleUrl: string): boolean {
  return !!process.argv[1] && moduleUrl === pathToFileURL(process.argv[1]).href;
}

/** Shared smoke runner: convert inline fixtures, print counts + first example. */
export function smokeMain(
  name: string,
  convert: (rows: any[], opts: ConverterOpts) => ConverterResult,
  fixtures: any[],
  opts: ConverterOpts = { licence: 'SMOKE-TEST-ONLY (not a licence verdict)', source: `smoke/${name}` },
): void {
  const { examples, dropped } = convert(fixtures, opts);
  console.log(`${name}: fixtures=${fixtures.length} examples=${examples.length} dropped=${JSON.stringify(dropped)}`);
  if (examples[0]) {
    console.log(`  first: id=${examples[0].id} task=${examples[0].task} lang=${examples[0].language} category=${examples[0].category}`);
    console.log(`  assistant: ${examples[0].messages[examples[0].messages.length - 1].content.slice(0, 240)}`);
  }
  try {
    convert(fixtures, { licence: 'unknown', source: opts.source });
    console.log(`  LICENCE GATE FAILED: unknown licence did not throw`);
    process.exitCode = 1;
  } catch {
    console.log(`  licence gate: unknown licence throws OK`);
  }
}

export { convertSgd } from './sgd';
export { convertMassive } from './massive';
export { convertFunctionCalling } from './function-calling';
export { convertUrduSft } from './urdu-sft';
export { convertRomanUrdu, convertRomanUrduParl, convertRomanUrduSentiment } from './roman-urdu';
export { convertCord, receiptTextFromGroundTruth, CORD_SYSTEM } from './cord';
export { convertBitext } from './bitext';
export { convertPure } from './pure';
export { convertOnlineRetail } from './online-retail';
export { convertTaskmaster } from './taskmaster';
export type { DemoBusinessSeed, OnlineRetailResult } from './online-retail';
export {
  convertExtraIntent, convertExtraTranslation, convertExtraInvoice,
  convertExtraWhenNotToCall, convertExtraRecord, EXTRA_AUX_V3,
} from './extra-auxiliary';
