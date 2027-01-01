// Roman Urdu datasets, two streams in one file:
//  1. Roman-Urdu-Parl pairs -> script-conversion examples, BOTH directions
//     (Urdu script -> Roman Urdu and Roman Urdu -> Urdu script), one
//     example per direction. Assumed shape { urdu, roman } (aliases:
//     urdu_text/roman_text, ur/roman_urdu). The Urdu side must contain
//     Urdu script and the Roman side must not, else the pair is dropped.
//  2. RomanUrdu Sentiment -> style-reference rows: text -> {sentiment}
//     JSON, meta.label='style-reference'. These teach Roman Urdu register
//     only — they are NOT ERP task data and must stay a small style slice.
//     Assumed shape { text, sentiment|label } with labels
//     positive|negative|neutral (aliases pos/neg/neu, 1/0/-1 mapped).
// convertRomanUrdu dispatches per row by shape; the two named converters
// are exported for callers that already separated the sources.
import {
  Collector, assertLicence, hasUrduScript, isMain, isObj, json, pickStr, smokeMain,
  type ConverterOpts, type ConverterResult,
} from './index';

const CONVERT_SYSTEM = (from: string, to: string) =>
  `Convert the owner's message from ${from} to ${to}, keeping the meaning and tone. ` +
  `Reply with only JSON {"reply":"<converted text>","language":"${to === 'Roman Urdu' ? 'ur-Latn' : 'ur'}",` +
  `"profile_update":{},"missing_slots":[],"done":true}.`;

function parlPair(row: any): { urdu: string; roman: string } | undefined {
  const urdu = pickStr(row, ['urdu', 'urdu_text', 'ur', 'urdu_script']);
  const roman = pickStr(row, ['roman', 'roman_text', 'roman_urdu', 'ur_latn']);
  return urdu && roman ? { urdu, roman } : undefined;
}

function addParl(out: Collector, row: any, i: number): void {
  const pair = parlPair(row);
  if (!pair) { out.drop('missing_urdu_or_roman'); return; }
  if (!hasUrduScript(pair.urdu)) { out.drop('urdu_side_no_urdu_script'); return; }
  if (hasUrduScript(pair.roman)) { out.drop('roman_side_has_urdu_script'); return; }
  const directions = [
    { from: 'Urdu script', to: 'Roman Urdu', input: pair.urdu, reply: pair.roman, language: 'ur-Latn' as const },
    { from: 'Roman Urdu', to: 'Urdu script', input: pair.roman, reply: pair.urdu, language: 'ur' as const },
  ];
  for (const d of directions) {
    if (out.full) { out.drop('limit_reached'); return; }
    const output = {
      reply: d.reply, language: d.language, profile_update: {}, missing_slots: [], done: true,
      conversion: { from: d.from, to: d.to },
    };
    out.add({
      converter: 'roman-urdu', task: 'onboarding', language: d.language,
      category: 'external:roman-urdu-script-conversion', auxiliary: true,
      messages: [
        { role: 'system', content: CONVERT_SYSTEM(d.from, d.to) },
        { role: 'user', content: d.input },
        { role: 'assistant', content: json(output) },
      ],
      raw: { input: d.input, output, final_profile: {} },
      meta: { source_row: i + 1, direction: `${d.from}->${d.to}` },
    });
  }
}

const SENTIMENTS: Record<string, string> = {
  positive: 'positive', pos: 'positive', '1': 'positive',
  negative: 'negative', neg: 'negative', '-1': 'negative',
  neutral: 'neutral', neu: 'neutral', '0': 'neutral',
};

function addSentiment(out: Collector, row: any, i: number): void {
  const text = pickStr(row, ['text', 'sentence', 'review', 'comment']);
  const labelRaw = row.sentiment ?? row.label;
  if (!text) { out.drop('missing_text'); return; }
  if (hasUrduScript(text)) { out.drop('text_not_roman_urdu'); return; }
  const sentiment = SENTIMENTS[String(labelRaw ?? '').trim().toLowerCase()];
  if (!sentiment) { out.drop('unknown_sentiment_label'); return; }
  const output = { sentiment, language: 'ur-Latn' as const };
  out.add({
    converter: 'roman-urdu', task: 'onboarding', language: 'ur-Latn',
    category: 'external:roman-urdu-sentiment-style', auxiliary: true,
    messages: [
      { role: 'system', content: 'Read the Roman Urdu message and reply with only JSON {"sentiment":"positive|negative|neutral","language":"ur-Latn"}.' },
      { role: 'user', content: text },
      { role: 'assistant', content: json(output) },
    ],
    raw: { input: text, output },
    meta: { source_row: i + 1, label: 'style-reference', style_reference: true },
  });
}

function run(rows: any[], opts: ConverterOpts, mode: 'parl' | 'sentiment' | 'auto'): ConverterResult {
  const gate = assertLicence(opts);
  const out = new Collector(gate, opts.limit);
  for (const [i, row] of (rows ?? []).entries()) {
    if (out.full) break;
    if (!isObj(row)) { out.drop('row_not_an_object'); continue; }
    const isParl = mode === 'parl' || (mode === 'auto' && parlPair(row) !== undefined);
    if (isParl) addParl(out, row, i); else addSentiment(out, row, i);
  }
  return out.result();
}

export function convertRomanUrduParl(rows: any[], opts: ConverterOpts): ConverterResult {
  return run(rows, opts, 'parl');
}
export function convertRomanUrduSentiment(rows: any[], opts: ConverterOpts): ConverterResult {
  return run(rows, opts, 'sentiment');
}
export function convertRomanUrdu(rows: any[], opts: ConverterOpts): ConverterResult {
  return run(rows, opts, 'auto');
}

export const ROMAN_URDU_SMOKE_FIXTURES: any[] = [
  { urdu: 'مجھے دکان کے لیے اسٹاک چاہیے', roman: 'Mujhe dukaan ke liye stock chahiye' },
  { text: 'yeh service bohat achi hai, shukriya', sentiment: 'positive' },
  { text: 'bill ghalat bana hai, theek karen', label: 'negative' },
  { urdu: 'no script here', roman: 'no script here' },
];

if (isMain(import.meta.url)) smokeMain('roman-urdu', convertRomanUrdu, ROMAN_URDU_SMOKE_FIXTURES);
