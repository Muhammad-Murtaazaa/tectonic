// PURE requirements documents -> change-request PHRASING rows.
//
// Assumed source shape: one row per requirement sentence
//   { requirement|text|sentence, doc_id?/project?, id? }
// or one row per document { doc_id?, requirements: [string|{text}] },
// which is flattened. PURE sentences are formal spec language, not owner
// change requests and NOT gold ModulePatches: every example is tagged
// meta.phrasing_only=true and must never be treated as a patch target.
//
// Output (task change, auxiliary): assistant JSON is either
//   {kind:'question', question}     — sentence is interrogative or vague
//                                     (should/may/maybe, no concrete actor
//                                     or object): ask what exactly changes.
//   {kind:'patch-intent', intent, requirement}
//                                   — concrete requirement restated as an
//                                     intent. Deliberately NOT kind:'patch'
//                                     and raw.expect is left unset, so the
//                                     SafeApply guard never sees it as gold.
import {
  Collector, assertLicence, isMain, isObj, json, pickStr, smokeMain,
  type ConverterOpts, type ConverterResult,
} from './index';

const SYSTEM = `You are Tectonic's change assistant. The owner states a requirement. If it is unclear what
exactly should change, reply with only JSON {"kind":"question","question":"…"} asking one short
clarifying question. If it is concrete, reply with only JSON {"kind":"patch-intent","intent":"…"}
restating the change they want. Never invent a patch.`;

const VAGUE = /\b(should|may|might|maybe|possibly|appropriate|adequate|user-friendly|etc\.?|and so on)\b/i;

function sentences(row: any): { text: string; docId?: string }[] {
  const docId = pickStr(row, ['doc_id', 'document_id', 'project', 'source_doc']);
  const list = row.requirements ?? row.sentences;
  if (Array.isArray(list)) {
    return list
      .map((r: any) => (typeof r === 'string' ? r : pickStr(r ?? {}, ['requirement', 'text', 'sentence'])))
      .filter((t: any): t is string => !!t)
      .map((text: string) => ({ text: text.trim(), docId }));
  }
  const single = pickStr(row, ['requirement', 'text', 'sentence']);
  return single ? [{ text: single, docId }] : [];
}

export function convertPure(rows: any[], opts: ConverterOpts): ConverterResult {
  const gate = assertLicence(opts);
  const out = new Collector(gate, opts.limit);
  for (const [i, row] of (rows ?? []).entries()) {
    if (out.full) break;
    if (!isObj(row)) { out.drop('row_not_an_object'); continue; }
    const found = sentences(row);
    if (!found.length) { out.drop('missing_requirement'); continue; }
    for (const { text, docId } of found) {
      if (out.full) { out.drop('limit_reached'); break; }
      if (text.length < 12) { out.drop('requirement_too_short'); continue; }
      const interrogative = text.endsWith('?');
      const vague = VAGUE.test(text);
      let output: Record<string, any>;
      let expect: string | undefined;
      if (interrogative || vague) {
        const question = interrogative
          ? 'Which screen or record should this apply to, and what should happen there?'
          : `To make this change safely: ${text.replace(/\.$/, '')} — which field or screen should it apply to?`;
        if (question.length > 300) { out.drop('question_too_long'); continue; }
        output = { kind: 'question', question };
        expect = 'question';
      } else {
        output = { kind: 'patch-intent', intent: text, requirement: text };
      }
      out.add({
        converter: 'pure', task: 'change', language: 'en',
        category: 'external:pure-phrasing', auxiliary: true,
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: text },
          { role: 'assistant', content: json(output) },
        ],
        raw: {
          input: { request: text },
          output,
          ...(expect ? { expect } : {}),
        },
        meta: {
          source_row: i + 1, phrasing_only: true, gold_patch: false,
          ...(docId ? { doc_id: docId } : {}),
        },
      });
    }
  }
  return out.result();
}

export const PURE_SMOKE_FIXTURES: any[] = [
  { doc_id: 'pure-smoke-1', requirement: 'The system shall allow the storekeeper to record goods received against a purchase order.' },
  { doc_id: 'pure-smoke-1', requirement: 'The system should provide appropriate reports for management.' },
  { doc_id: 'pure-smoke-2', requirements: ['The cashier must not be able to edit a posted invoice.', 'Short.'] },
];

if (isMain(import.meta.url)) smokeMain('pure', convertPure, PURE_SMOKE_FIXTURES);
