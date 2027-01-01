// Taskmaster-2 (Google, CC BY 4.0) -> onboarding dialogue auxiliary rows.
//
// Assumed source schema (TM-2-2020/data/<domain>.json, canonical GitHub):
//   { conversation_id, instruction_id,
//     utterances: [{ speaker: 'USER'|'ASSISTANT', text, segments? }],
//     scenario?: {...} }
// The fetch script stamps row.domain. Output: task onboarding, category
// external:taskmaster-dialogue, meta.dialogue=true; messages are the real
// dialogue verbatim (natural, disfluent phrasing is the point — it teaches
// dialogue mechanics, not business facts), consecutive same-speaker turns
// merged, system prompt prepended. Auxiliary: assistant turns are natural
// text, not OnboardTurn JSON, so these validate via src/aux-validate.ts
// (onboarding-aux), never via the core onboarding validator.
//
// v3 EXCLUDED from training (2026-12-25): the system prompt frames
// food-ordering/music dialogues as Tectonic onboarding with a business
// owner — a false claim the content does not support. Rows are routed to
// data/auxiliary-excluded/ by aux-fetch.ts; do not merge into SFT.
import {
  Collector, assertLicence, isMain, isObj, pickStr, smokeMain,
  type ConverterOpts, type ConverterResult, type TrainExample,
} from './index';

const SYSTEM = `You are Tectonic's onboarding assistant. Talk with the owner naturally:
ask one short question at a time, clarify anything ambiguous, and confirm
details before moving on. Reply in the owner's language.`;

export function convertTaskmaster(rows: any[], opts: ConverterOpts): ConverterResult {
  const gate = assertLicence(opts);
  const out = new Collector(gate, opts.limit);
  for (const [i, row] of (rows ?? []).entries()) {
    if (out.full) break;
    if (!isObj(row)) { out.drop('row_not_an_object'); continue; }
    const utterances = Array.isArray(row.utterances) ? row.utterances : undefined;
    if (!utterances?.length) { out.drop('missing_utterances'); continue; }

    const body: TrainExample['messages'] = [];
    let bad = false;
    for (const u of utterances) {
      const speaker = String(u?.speaker ?? u?.role ?? '').toLowerCase();
      const role = speaker === 'user' || speaker === 'human' ? 'user'
        : speaker === 'assistant' || speaker === 'agent' ? 'assistant' : undefined;
      const text = typeof u?.text === 'string' ? u.text.trim()
        : typeof u?.value === 'string' ? u.value.trim() : '';
      if (!role || !text) { bad = true; break; }
      const last = body[body.length - 1];
      if (last?.role === role) last.content = `${last.content} ${text}`;
      else body.push({ role, content: text });
    }
    if (bad) { out.drop('bad_utterance'); continue; }
    // Taskmaster dialogues often open with an assistant greeting and/or end
    // on a user turn. Trim to the first user turn .. last assistant turn so
    // the SFT shape is user-first/assistant-last; interior turns verbatim.
    while (body.length && body[0].role !== 'user') body.shift();
    while (body.length && body[body.length - 1].role !== 'assistant') body.pop();
    if (body.length < 2) { out.drop('dialogue_too_short_after_trim'); continue; }

    const domain = pickStr(row, ['domain']) ?? 'unknown';
    out.add({
      converter: 'taskmaster', task: 'onboarding', language: 'en',
      category: 'external:taskmaster-dialogue', auxiliary: true,
      messages: [{ role: 'system', content: SYSTEM }, ...body],
      raw: {
        input: { conversation_id: row.conversation_id ?? null, domain },
        output: body[body.length - 1].content,
      },
      meta: { source_row: i + 1, dialogue: true, domain, turns: body.length, v3_status: 'excluded', exclusion_reason: 'false-claim: system prompt frames food-ordering/music dialogues as Tectonic onboarding with a business owner; content does not match the claim' },
    });
  }
  return out.result();
}

export const TASKMASTER_SMOKE_FIXTURES: any[] = [
  {
    conversation_id: 'tm-smoke-1', domain: 'food-ordering',
    utterances: [
      { speaker: 'USER', text: 'hi, I want to order some food' },
      { speaker: 'ASSISTANT', text: 'Sure, what would you like?' },
      { speaker: 'USER', text: 'a large pizza, uh, veggie' },
      { speaker: 'ASSISTANT', text: 'One large veggie pizza. Anything else?' },
    ],
  },
  { conversation_id: 'tm-smoke-2', utterances: [{ speaker: 'USER', text: 'hello?' }] },
];

if (isMain(import.meta.url)) smokeMain('taskmaster', convertTaskmaster, TASKMASTER_SMOKE_FIXTURES);
