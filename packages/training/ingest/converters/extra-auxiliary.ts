// Extra auxiliary converters (v2 stream H): Banking77 / CLINC-OOS intent,
// Tatoeba en-ur translation, synthetic invoice extraction, When2Call
// when-not-to-call, and generic tabular record -> JSON label (UCI Wholesale /
// AI4I, World Bank WDI fact QA is templated at fetch time).
//
// v3 classification (2026-12-25, fixed decisions — see docs/datasets.md
// "v3 auxiliary classification" and EXTRA_AUX_V3 below): TRAIN-READY =
// Tatoeba en-ur 150 + Donut invoices 150 (data/auxiliary/). EXCLUDED =
// Banking77 199, CLINC 200, AI4I 200, UCI Wholesale 200, When2Call 100
// (mislabelled; dropped, and it does NOT count toward function-calling
// rows — that count is 400 total, Hermes/Glaive/ToolACE only) in
// data/auxiliary-excluded/. World Bank WDI 147 is reference lookup only
// (data/reference/), never SFT. Excluded converters stamp
// meta.v3_status="excluded" + meta.exclusion_reason on every row.
//
// Same contract as the other converters: (rows, opts) => { examples, dropped },
// licence gate throws before any row is read, every example is tagged
// meta { source_dataset, licence, external: true, converter, auxiliary: true }.
// Licence VERDICTS live in docs/datasets.md ("Additional candidates (v2
// research)"); this file asserts no licence.
//
// Assumed source schemas:
//   intent:      { text, label|intent }  (label already resolved to a name)
//   translation: { en, ur }
//   invoice:     { ground_truth: JSON string { gt_parse: { header, items, summary } } }
//                header seller/client/tax ids/iban are dropped structurally.
//   when2call:   { messages: [{role, content}], tools: [JSON string|object] }
//                only plain-reply (no tool call) rows are kept.
//   record:      { record: object, output: object, category?: string }
import {
  Collector, assertLicence, hasUrduScript, isMain, isObj, json, pickStr, smokeMain,
  type ConverterOpts, type ConverterResult,
} from './index';

/** v3 train/excluded/reference classification for the extra slices. */
export const EXTRA_AUX_V3 = {
  tatoeba: { status: 'train-ready', cap: 150, file: 'auxiliary/extra-tatoeba-en-ur.jsonl' },
  donutInvoices: { status: 'train-ready', cap: 150, file: 'auxiliary/extra-invoices-donut.jsonl' },
  banking77: { status: 'excluded', rows: 199, file: 'auxiliary-excluded/extra-banking77.jsonl', reason: 'generic consumer-banking intent classification, not SME/ERP language; excluded from v3 training' },
  clinc: { status: 'excluded', rows: 200, file: 'auxiliary-excluded/extra-clinc-oos.jsonl', reason: 'generic assistant intent/out-of-scope classification, not SME/ERP language; excluded from v3 training' },
  ai4i: { status: 'excluded', rows: 200, file: 'auxiliary-excluded/extra-uci-ai4i-maintenance.jsonl', reason: 'synthetic predictive-maintenance failure labels, off-task for ERP builder/onboarding; excluded from v3 training' },
  wholesale: { status: 'excluded', rows: 200, file: 'auxiliary-excluded/extra-uci-wholesale.jsonl', reason: 'channel/region label prediction from spend profile, off-task and label-leakage-prone; excluded from v3 training' },
  when2call: { status: 'excluded', rows: 100, file: 'auxiliary-excluded/extra-when2call-nocall.jsonl', reason: 'mislabelled: plain replies labelled when-not-to-call/function-mix; dropped from training and does not count toward function-calling rows' },
  worldBankWdi: { status: 'reference', rows: 147, file: 'reference/worldbank-wdi-pakistan.jsonl', reason: 'lookup reference for the assistant tool, never SFT' },
} as const;

const SCRUB: [RegExp, string][] = [
  [/[\w.+-]+@[\w-]+\.[\w.]+/, 'scrub_email'],
  [/https?:\/\/|www\./, 'scrub_url'],
  [/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/, 'scrub_iban_like'],
  [/\b(?:\+?\d[\s-]?){10,}\d\b/, 'scrub_phone_like'],
  [/\b\d{3}-\d{2}-\d{4}\b/, 'scrub_tax_id_like'],
];

/** Credential/PII scrub: returns the drop reason, or undefined when clean. */
export function scrubHit(text: string): string | undefined {
  for (const [rx, why] of SCRUB) if (rx.test(text)) return why;
  return undefined;
}

export function convertExtraIntent(rows: any[], opts: ConverterOpts): ConverterResult {
  const gate = assertLicence(opts);
  const out = new Collector(gate, opts.limit);
  for (const [i, row] of (rows ?? []).entries()) {
    if (out.full) break;
    if (!isObj(row)) { out.drop('row_not_an_object'); continue; }
    const text = pickStr(row, ['text', 'utterance']);
    const intent = pickStr(row, ['intent', 'label_name', 'label']);
    if (!text) { out.drop('missing_text'); continue; }
    if (!intent || /^\d+$/.test(intent)) { out.drop('label_not_resolved_to_name'); continue; }
    const hit = scrubHit(text);
    if (hit) { out.drop(hit); continue; }
    const output = { intent, language: 'en' as const };
    out.add({
      converter: 'extra-intent', task: 'onboarding', language: 'en',
      category: 'external:intent', auxiliary: true,
      messages: [
        { role: 'system', content: 'You are Tectonic\'s assistant. Classify the user\'s request intent. Reply with only JSON {"intent":"…","language":"en"}.' },
        { role: 'user', content: text },
        { role: 'assistant', content: json(output) },
      ],
      raw: { input: text, output },
      meta: { source_row: i + 1, intent, v3_status: 'excluded', exclusion_reason: 'generic intent classification (Banking77/CLINC), not SME/ERP language; excluded from v3 training' },
    });
  }
  return out.result();
}

export function convertExtraTranslation(rows: any[], opts: ConverterOpts): ConverterResult {
  const gate = assertLicence(opts);
  const out = new Collector(gate, opts.limit);
  let seq = 0;
  for (const [i, row] of (rows ?? []).entries()) {
    if (out.full) break;
    if (!isObj(row)) { out.drop('row_not_an_object'); continue; }
    const en = pickStr(row, ['en', 'english']);
    const ur = pickStr(row, ['ur', 'urdu']);
    if (!en || !ur) { out.drop('missing_pair'); continue; }
    if (!hasUrduScript(ur)) { out.drop('no_urdu_script'); continue; }
    const hit = scrubHit(`${en} ${ur}`);
    if (hit) { out.drop(hit); continue; }
    const toUrdu = seq++ % 2 === 0; // alternate direction deterministically
    const output = toUrdu ? { reply: ur, language: 'ur' as const } : { reply: en, language: 'en' as const };
    out.add({
      converter: 'extra-translation', task: 'onboarding', language: output.language,
      category: toUrdu ? 'external:translation-en-ur' : 'external:translation-ur-en', auxiliary: true,
      messages: [
        { role: 'system', content: toUrdu
          ? 'Translate the owner\'s sentence into Urdu (اردو script). Reply with only JSON {"reply":"…","language":"ur"}.'
          : 'Translate the owner\'s sentence into English. Reply with only JSON {"reply":"…","language":"en"}.' },
        { role: 'user', content: toUrdu ? en : ur },
        { role: 'assistant', content: json(output) },
      ],
      raw: { input: { en, ur }, output },
      meta: { source_row: i + 1, direction: toUrdu ? 'en-to-ur' : 'ur-to-en', aux_task: 'translation', v3_status: 'train-ready' },
    });
  }
  return out.result();
}

const ITEM_KEYS = ['item_desc', 'item_qty', 'item_net_price', 'item_net_worth', 'item_vat', 'item_gross_worth'];
const SUMMARY_KEYS = ['total_net_worth', 'total_vat', 'total_gross_worth'];

export function convertExtraInvoice(rows: any[], opts: ConverterOpts): ConverterResult {
  const gate = assertLicence(opts);
  const out = new Collector(gate, opts.limit);
  for (const [i, row] of (rows ?? []).entries()) {
    if (out.full) break;
    if (!isObj(row)) { out.drop('row_not_an_object'); continue; }
    let gt: any;
    try {
      const parsed = typeof row.ground_truth === 'string' ? JSON.parse(row.ground_truth) : row.ground_truth;
      gt = parsed?.gt_parse;
    } catch { gt = undefined; }
    if (!isObj(gt)) { out.drop('unparseable_ground_truth'); continue; }
    // Structural scrub: seller/client names+addresses, tax ids and IBAN in
    // header are never copied out; only invoice_no/date survive.
    const header = isObj(gt.header) ? gt.header : {};
    const items = (Array.isArray(gt.items) ? gt.items : [])
      .filter((it: any) => isObj(it) && typeof it.item_desc === 'string')
      .map((it: any) => Object.fromEntries(ITEM_KEYS.filter((k) => k in it).map((k) => [k, it[k]])));
    if (!items.length) { out.drop('no_items'); continue; }
    const summarySrc = isObj(gt.summary) ? gt.summary : {};
    const output = {
      invoice_no: header.invoice_no ?? null,
      invoice_date: header.invoice_date ?? null,
      items,
      summary: Object.fromEntries(SUMMARY_KEYS.filter((k) => k in summarySrc).map((k) => [k, summarySrc[k]])),
    };
    const lines = [`Invoice no: ${output.invoice_no}`, `Date: ${output.invoice_date}`];
    for (const it of items) {
      lines.push(['item_desc', 'item_qty', 'item_net_price', 'item_vat', 'item_gross_worth']
        .map((k) => String((it as any)[k] ?? '')).join(' | '));
    }
    for (const [k, v] of Object.entries(output.summary)) lines.push(`${k}: ${v}`);
    const user = `Extract the invoice fields from this bill text:\n${lines.join('\n')}`;
    const hit = scrubHit(user);
    if (hit) { out.drop(hit); continue; }
    out.add({
      converter: 'extra-invoice', task: 'builder', language: 'en',
      category: 'external:invoice-extraction', auxiliary: true,
      messages: [
        { role: 'system', content: 'You are Tectonic\'s bill reader. Extract invoice fields from the bill text. Reply with only JSON {"invoice_no":"…","invoice_date":"…","items":[…],"summary":{…}}. Never invent seller or client details.' },
        { role: 'user', content: user },
        { role: 'assistant', content: json(output) },
      ],
      raw: { input: user, output },
      meta: { source_row: i + 1, synthetic: true, scrubbed: 'seller/client/tax_id/iban removed', aux_task: 'invoice-extraction', v3_status: 'train-ready' },
    });
  }
  return out.result();
}

export function convertExtraWhenNotToCall(rows: any[], opts: ConverterOpts): ConverterResult {
  const gate = assertLicence(opts);
  const out = new Collector(gate, opts.limit);
  for (const [i, row] of (rows ?? []).entries()) {
    if (out.full) break;
    if (!isObj(row) || !Array.isArray(row.messages)) { out.drop('missing_turns'); continue; }
    const user = row.messages.find((m: any) => m?.role === 'user')?.content;
    const replies = row.messages.filter((m: any) => m?.role === 'assistant').map((m: any) => m.content);
    const reply = typeof replies[replies.length - 1] === 'string' ? replies[replies.length - 1].trim() : '';
    if (typeof user !== 'string' || !user || !reply) { out.drop('missing_turns'); continue; }
    if (reply.includes('<tool') || reply.startsWith('{') || reply.includes('function_call')) {
      out.drop('is_tool_call_not_no_call'); continue;
    }
    if (reply.length > 600) { out.drop('reply_too_long'); continue; }
    const tools: { name: unknown; description: unknown }[] = [];
    for (const t of Array.isArray(row.tools) ? row.tools : []) {
      try {
        const tj = typeof t === 'string' ? JSON.parse(t) : t;
        if (isObj(tj)) tools.push({ name: tj.name, description: tj.description });
      } catch { /* unparseable tool spec: skip that tool, keep the row */ }
    }
    const prompt = `${user}\n\nAvailable tools: ${json(tools)}`;
    if (prompt.length > 3000) { out.drop('prompt_too_long'); continue; }
    const hit = scrubHit(`${prompt} ${reply}`);
    if (hit) { out.drop(hit); continue; }
    const output = { kind: 'question', question: reply };
    out.add({
      converter: 'extra-when-not-to-call', task: 'change', language: 'en',
      category: 'external:when-not-to-call', auxiliary: true,
      messages: [
        { role: 'system', content: 'You are Tectonic\'s assistant. If no available tool fits the request, do not invent a tool call; reply with only JSON {"kind":"question","question":"…"} asking or explaining briefly.' },
        { role: 'user', content: prompt },
        { role: 'assistant', content: json(output) },
      ],
      raw: { input: { query: prompt, tools: tools.map((t) => t.name) }, output, expect: 'question' },
      meta: { source_row: i + 1, v3_status: 'excluded', exclusion_reason: EXTRA_AUX_V3.when2call.reason },
    });
  }
  return out.result();
}

/** Tabular record -> JSON label (UCI Wholesale/AI4I shape; labels computed by caller). */
export function convertExtraRecord(rows: any[], opts: ConverterOpts): ConverterResult {
  const gate = assertLicence(opts);
  const out = new Collector(gate, opts.limit);
  for (const [i, row] of (rows ?? []).entries()) {
    if (out.full) break;
    if (!isObj(row) || !isObj(row.record) || !isObj(row.output)) { out.drop('missing_record_or_output'); continue; }
    const label = pickStr(row, ['record_label']) ?? 'Record';
    const user = `${label}: ${json(row.record)}`;
    const hit = scrubHit(user);
    if (hit) { out.drop(hit); continue; }
    out.add({
      converter: 'extra-record', task: 'builder', language: 'en',
      category: pickStr(row, ['category']) ?? 'external:record', auxiliary: true,
      messages: [
        { role: 'system', content: 'You are Tectonic\'s assistant. Read the record and reply with only the JSON label object for it.' },
        { role: 'user', content: user },
        { role: 'assistant', content: json(row.output) },
      ],
      raw: { input: row.record, output: row.output },
      meta: { source_row: i + 1, v3_status: 'excluded', exclusion_reason: 'tabular label prediction (UCI Wholesale/AI4I), off-task for ERP builder/onboarding; excluded from v3 training' },
    });
  }
  return out.result();
}

export const EXTRA_SMOKE_FIXTURES: any[] = [
  { text: 'my card has not arrived yet', intent: 'card_arrival' },
  { text: 'reach me at a@b.com about my card', intent: 'card_arrival' },
];

if (isMain(import.meta.url)) smokeMain('extra-intent', convertExtraIntent, EXTRA_SMOKE_FIXTURES);
