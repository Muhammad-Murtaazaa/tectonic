// Bitext customer-support -> assistant QA rows.
//
// Assumed source schema (bitext/Bitext-customer-support-llm-chatbot-training-dataset):
//   { instruction, response, category, intent, flags? }
// Output: task onboarding (nearest conversational task), category
// external:bitext-<intent|category>, auxiliary. Assistant content is
// OnboardTurn-style JSON {reply, language, profile_update, missing_slots,
// done} with reply = the support response, so the row teaches "answer the
// customer's question plainly, in JSON" without pretending a profile was
// collected. Replies over the OnboardTurn 1000-char cap are dropped, not
// truncated. Source category/intent are kept in meta for mix control.
import {
  Collector, assertLicence, isMain, isObj, json, pickStr, slugify, smokeMain,
  type ConverterOpts, type ConverterResult,
} from './index';

const SYSTEM = `You are Tectonic's support assistant for a small-business ERP. Answer the customer's
question plainly in one short reply. Reply with only JSON
{"reply":"…","language":"en","profile_update":{},"missing_slots":[],"done":true}.`;

export function convertBitext(rows: any[], opts: ConverterOpts): ConverterResult {
  const gate = assertLicence(opts);
  const out = new Collector(gate, opts.limit);
  for (const [i, row] of (rows ?? []).entries()) {
    if (out.full) break;
    if (!isObj(row)) { out.drop('row_not_an_object'); continue; }
    const instruction = pickStr(row, ['instruction', 'question', 'query']);
    const response = pickStr(row, ['response', 'answer', 'output']);
    if (!instruction) { out.drop('missing_instruction'); continue; }
    if (!response) { out.drop('missing_response'); continue; }
    if (response.length > 1000) { out.drop('response_too_long'); continue; }
    const intent = pickStr(row, ['intent']);
    const category = pickStr(row, ['category']);
    const output = {
      reply: response, language: 'en' as const, profile_update: {}, missing_slots: [], done: true,
    };
    out.add({
      converter: 'bitext', task: 'onboarding', language: 'en',
      category: `external:bitext-${slugify(intent ?? category ?? 'qa')}`, auxiliary: true,
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: instruction },
        { role: 'assistant', content: json(output) },
      ],
      raw: { input: instruction, output, final_profile: {} },
      meta: {
        source_row: i + 1,
        ...(category ? { source_category: category } : {}),
        ...(intent ? { source_intent: intent } : {}),
      },
    });
  }
  return out.result();
}

export const BITEXT_SMOKE_FIXTURES: any[] = [
  { instruction: 'How do I reset my password?', response: 'Open Settings, choose Security, then Reset password and follow the email link.', category: 'ACCOUNT', intent: 'reset_password' },
  { instruction: 'Where is my invoice?', response: 'Invoices live under Sales, then Invoices; the newest is first.', category: 'ORDER', intent: 'track_order' },
  { instruction: 'No answer row', response: '', category: 'X', intent: 'y' },
];

if (isMain(import.meta.url)) smokeMain('bitext', convertBitext, BITEXT_SMOKE_FIXTURES);
