// Urdu instruction SFT: Aya (Urdu subset) + Urdu-Instruct -> SFT rows.
//
// Assumed source shapes (any of, auto-detected per row):
//   Aya          { inputs, targets, language_code?/language?, task_type? }
//   Urdu-Instruct{ instruction, input?, output }  (input appended to instruction)
//   either       { messages: [{role|from, content|value}] }
// Messages are passed through VERBATIM (assistant text is natural Urdu, not
// JSON — wrapping it would destroy the SFT signal), with a system prompt
// prepended only when the row has none. Auxiliary rows: task onboarding,
// category external:urdu-sft; validateExample expects assistant JSON, so
// these stage until the validator learns an SFT shape.
//
// Non-Urdu-script rows are filtered: at least one user turn AND the final
// assistant turn must contain Arabic/Urdu script. Language tags, when
// present and clearly not Urdu, also drop the row.
import {
  Collector, assertLicence, hasUrduScript, isMain, isObj, parseMaybeJson, pickStr, smokeMain,
  type ConverterOpts, type ConverterResult, type TrainExample,
} from './index';

const SYSTEM = 'آپ Tectonic کے معاون ہیں۔ صارف کے سوال کا جواب سادہ اردو میں دیں۔';
const ROLE_ALIASES: Record<string, 'system' | 'user' | 'assistant'> = {
  system: 'system', user: 'user', human: 'user',
  assistant: 'assistant', gpt: 'assistant', model: 'assistant',
};

function messagesFromRow(row: any): TrainExample['messages'] | undefined {
  const raw = parseMaybeJson(row.messages ?? row.conversations);
  if (Array.isArray(raw) && raw.length) {
    const msgs: TrainExample['messages'] = [];
    for (const m of raw) {
      const role = ROLE_ALIASES[String(m?.role ?? m?.from ?? '').toLowerCase()];
      const content = typeof (m?.content ?? m?.value) === 'string' ? (m.content ?? m.value).trim() : '';
      if (!role || !content) return undefined;
      msgs.push({ role, content });
    }
    return msgs;
  }
  const instruction = pickStr(row, ['inputs', 'instruction', 'prompt', 'question']);
  const target = pickStr(row, ['targets', 'output', 'response', 'answer']);
  if (!instruction || !target) return undefined;
  const extra = pickStr(row, ['input', 'context']);
  return [
    { role: 'user', content: extra ? `${instruction}\n\n${extra}` : instruction },
    { role: 'assistant', content: target },
  ];
}

export function convertUrduSft(rows: any[], opts: ConverterOpts): ConverterResult {
  const gate = assertLicence(opts);
  const out = new Collector(gate, opts.limit);
  for (const [i, row] of (rows ?? []).entries()) {
    if (out.full) break;
    if (!isObj(row)) { out.drop('row_not_an_object'); continue; }
    const langTag = pickStr(row, ['language_code', 'language', 'lang']);
    if (langTag && !/^(ur|urd|urdu)/i.test(langTag)) { out.drop('non_urdu_language_tag'); continue; }
    let messages = messagesFromRow(row);
    if (!messages) { out.drop('missing_instruction_or_output'); continue; }
    if (messages[0].role !== 'system') messages = [{ role: 'system', content: SYSTEM }, ...messages];
    const body = messages.slice(1);
    const alternating = body.length >= 2 && body.every((m, t) => m.role === (t % 2 === 0 ? 'user' : 'assistant'));
    if (!alternating) { out.drop('non_alternating_messages'); continue; }
    const userText = body.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
    const finalAssistant = body[body.length - 1].content;
    if (!hasUrduScript(userText) || !hasUrduScript(finalAssistant)) {
      out.drop('non_urdu_script'); continue;
    }
    out.add({
      converter: 'urdu-sft', task: 'onboarding', language: 'ur',
      category: 'external:urdu-sft', auxiliary: true,
      messages,
      raw: { input: userText, output: finalAssistant },
      meta: {
        source_row: i + 1,
        ...(pickStr(row, ['task_type']) ? { task_type: pickStr(row, ['task_type'])! } : {}),
      },
    });
  }
  return out.result();
}

export const URDU_SFT_SMOKE_FIXTURES: any[] = [
  { inputs: 'رسید کیسے بنائیں؟', targets: 'پہلے گاہک منتخب کریں، پھر اشیا شامل کر کے رسید محفوظ کریں۔', language_code: 'urd' },
  { instruction: 'اسٹاک کی رپورٹ سمجھائیں', output: 'اسٹاک رپورٹ میں ہر شے کی موجودہ مقدار اور قیمت دکھائی دیتی ہے۔' },
  { inputs: 'How do I make an invoice?', targets: 'Pick a customer first.', language_code: 'eng' },
  { messages: [{ role: 'user', content: 'ادھار کیسے درج کروں؟' }, { role: 'assistant', content: 'گاہک کے کھاتے میں ادھار کی رقم درج کریں۔' }] },
];

if (isMain(import.meta.url)) smokeMain('urdu-sft', convertUrduSft, URDU_SFT_SMOKE_FIXTURES);
