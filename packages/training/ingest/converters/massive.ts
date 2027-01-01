// MASSIVE (ur-PK split) -> Urdu intent/slot examples.
//
// Assumed source schema (AmazonScience/massive, config ur-PK):
//   { id, locale: 'ur-PK', partition, scenario, intent, utt, annot_utt }
// annot_utt carries inline slot annotations, e.g.
//   "کل [time : سات بجے] الارم لگاؤ"  -> slots { time: 'سات بجے' }
// intent/scenario may arrive as ClassLabel integers via some HF routes;
// integers are kept as strings and flagged meta.intent_is_index=true —
// resolve them against the dataset features before training, do not guess.
// Rows whose locale is present and not ur/ur-PK are dropped: this converter
// is the Urdu slice only. Output is auxiliary (task onboarding, category
// external:massive-intent); assistant JSON is {intent, slots, language}.
import {
  Collector, assertLicence, hasUrduScript, isMain, isObj, json, pickStr, smokeMain,
  type ConverterOpts, type ConverterResult,
} from './index';

// v3 corrected prompt: MASSIVE utterances are general assistant requests
// (alarms, weather, lights, calendar), NOT small-business-owner speech —
// the v2 prompt claimed otherwise (false claim, fixed 2026-12-25).
const SYSTEM = `You are Tectonic's Urdu utterance slot extractor. Given one Urdu utterance,
extract its intent and slots and reply with only JSON:
{"intent": "<intent>", "slots": {"<slot>": "<value>"}, "language": "ur"}.
Copy slot values exactly as written in the utterance. Never invent a slot that was not said.
These are general assistant utterances (alarms, weather, lights, calendar), not business-owner requests.`;

/** "[slot_name : value]" annotations -> {slots, clean utterance}. */
export function parseAnnotUtt(annot: string): { slots: Record<string, string>; clean: string } {
  const slots: Record<string, string> = {};
  const clean = annot.replace(/\[\s*([A-Za-z0-9_]+)\s*:\s*([^\]]+?)\s*\]/g, (_m, slot, value) => {
    slots[slot] = String(value).trim();
    return String(value).trim();
  }).replace(/\s+/g, ' ').trim();
  return { slots, clean };
}

export function convertMassive(rows: any[], opts: ConverterOpts): ConverterResult {
  const gate = assertLicence(opts);
  const out = new Collector(gate, opts.limit);
  for (const [i, row] of (rows ?? []).entries()) {
    if (out.full) break;
    if (!isObj(row)) { out.drop('row_not_an_object'); continue; }
    const locale = pickStr(row, ['locale', 'language', 'lang']);
    if (locale && !/^ur(-pk)?$/i.test(locale)) { out.drop('non_urdu_locale'); continue; }
    const utt = pickStr(row, ['utt', 'utterance', 'text']);
    if (!utt) { out.drop('missing_utt'); continue; }
    if (!hasUrduScript(utt)) { out.drop('no_urdu_script'); continue; }
    const intentRaw = row.intent ?? row.intent_str;
    if (intentRaw === undefined || intentRaw === null || String(intentRaw).trim() === '') {
      out.drop('missing_intent'); continue;
    }
    const annot = pickStr(row, ['annot_utt', 'annotated_utt']);
    const slots = annot ? parseAnnotUtt(annot).slots : {};
    const output = { intent: String(intentRaw), slots, language: 'ur' as const };
    out.add({
      converter: 'massive', task: 'onboarding', language: 'ur',
      category: 'external:massive-intent', auxiliary: true,
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: utt },
        { role: 'assistant', content: json(output) },
      ],
      raw: { input: { utt, ...(annot ? { annot_utt: annot } : {}) }, output },
      meta: {
        source_row: i + 1,
        ...(typeof intentRaw === 'number' ? { intent_is_index: true } : {}),
        ...(pickStr(row, ['scenario']) ? { scenario: pickStr(row, ['scenario'])! } : {}),
      },
    });
  }
  return out.result();
}

export const MASSIVE_SMOKE_FIXTURES: any[] = [
  { id: 1, locale: 'ur-PK', scenario: 'alarm', intent: 'alarm_set', utt: 'کل سات بجے الارم لگاؤ', annot_utt: 'کل [time : سات بجے] الارم لگاؤ' },
  { id: 2, locale: 'ur-PK', scenario: 'weather', intent: 'weather_query', utt: 'آج موسم کیسا ہے؟', annot_utt: 'آج موسم کیسا ہے؟' },
  { id: 3, locale: 'en-US', intent: 'alarm_set', utt: 'set an alarm', annot_utt: 'set an alarm' },
];

if (isMain(import.meta.url)) smokeMain('massive', convertMassive, MASSIVE_SMOKE_FIXTURES);
