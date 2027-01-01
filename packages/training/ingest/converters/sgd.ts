// Schema-Guided Dialogue (SGD) -> onboarding-style turns.
//
// Assumed source schema (dstc8-schema-guided-dialogue / HF mirrors):
//   { dialogue_id, services: string[],
//     turns: [{ speaker: 'USER'|'SYSTEM', utterance: string,
//               frames: [{ service, actions?: [{act, slot, values}],
//                          state?: { active_intent, slot_values: {slot: [v..]},
//                                    requested_slots: string[] } }] }],
//     schema?/service_schema?: [{ service_name,
//               slots: [{name, description, is_categorical, possible_values}],
//               intents: [{name, required_slots, optional_slots}] }] }
// The schema file is separate in the original release; embed it per-row
// (schema/service_schema) or omit it — slots are mapped generically either
// way, schema slot descriptions are kept in raw.input when present.
//
// Output: ONE onboarding example per dialogue. Each SYSTEM turn becomes an
// OnboardTurn-style JSON assistant message {reply, language, profile_update,
// missing_slots, done, slots, service}: reply = system utterance, slots =
// flattened frame state.slot_values (first value each), profile_update only
// carries slot names that genuinely match a BusinessProfile key. Extra
// keys (slots/service) make these auxiliary rows — OnboardTurnSchema is
// .strict(), so validateExample drops them until a profile mapping exists.
import { onboardingSystemPrompt } from '../../src/prompts';
import {
  Collector, assertLicence, isMain, isObj, json, smokeMain,
  type ConverterOpts, type ConverterResult,
} from './index';

/** SGD slot names that honestly map onto BusinessProfile keys (string-typed). */
const PROFILE_SLOT_MAP: Record<string, string> = {
  city: 'city', location: 'city', business_type: 'business_type',
  industry: 'industry', currency: 'currency',
};

function frameSlots(turn: any): { slots: Record<string, any>; service?: string; requested: string[] } {
  const slots: Record<string, any> = {};
  const requested: string[] = [];
  let service: string | undefined;
  for (const frame of Array.isArray(turn?.frames) ? turn.frames : []) {
    if (!isObj(frame)) continue;
    service = service ?? (typeof frame.service === 'string' ? frame.service : undefined);
    const values = frame.state?.slot_values;
    if (isObj(values)) {
      for (const [slot, vals] of Object.entries(values)) {
        slots[slot] = Array.isArray(vals) ? vals[0] : vals;
      }
    }
    for (const r of frame.state?.requested_slots ?? []) {
      if (typeof r === 'string') requested.push(r);
    }
  }
  return { slots, service, requested };
}

export function convertSgd(rows: any[], opts: ConverterOpts): ConverterResult {
  const gate = assertLicence(opts);
  const out = new Collector(gate, opts.limit);
  for (const [i, row] of (rows ?? []).entries()) {
    if (out.full) break;
    if (!isObj(row) || !Array.isArray(row.turns) || !row.turns.length) {
      out.drop('missing_turns'); continue;
    }
    const turns = row.turns;
    if (String(turns[0]?.speaker ?? '').toUpperCase() !== 'USER') {
      out.drop('starts_with_system'); continue;
    }
    const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
      { role: 'system', content: onboardingSystemPrompt({}, []) },
    ];
    const profile: Record<string, any> = {};
    let bad: string | undefined;
    let lastSlots: Record<string, any> = {};
    turns.forEach((turn: any, t: number) => {
      if (bad) return;
      const speaker = String(turn?.speaker ?? '').toUpperCase();
      const utterance = typeof turn?.utterance === 'string' ? turn.utterance.trim() : '';
      if (!utterance) { bad = 'empty_utterance'; return; }
      const expected = t % 2 === 0 ? 'USER' : 'SYSTEM';
      if (speaker !== expected) { bad = 'non_alternating_turns'; return; }
      if (speaker === 'USER') {
        messages.push({ role: 'user', content: utterance });
        return;
      }
      const { slots, service, requested } = frameSlots(turn);
      lastSlots = slots;
      const profileUpdate: Record<string, any> = {};
      for (const [slot, value] of Object.entries(slots)) {
        const key = PROFILE_SLOT_MAP[slot.toLowerCase()];
        if (key && typeof value === 'string' && value.trim()) {
          profileUpdate[key] = value;
          profile[key] = value;
        }
      }
      messages.push({
        role: 'assistant',
        content: json({
          reply: utterance.slice(0, 1000),
          language: 'en',
          profile_update: profileUpdate,
          missing_slots: [],
          done: t === turns.length - 1,
          slots,
          ...(service ? { service } : {}),
          ...(requested.length ? { requested_slots: requested } : {}),
        }),
      });
    });
    if (bad) { out.drop(bad); continue; }
    if (messages[messages.length - 1].role !== 'assistant') {
      out.drop('ends_with_user'); continue;
    }
    const schema = row.schema ?? row.service_schema;
    out.add({
      converter: 'sgd', task: 'onboarding', language: 'en',
      category: 'external:sgd-dialogue', auxiliary: true,
      messages,
      raw: {
        input: {
          dialogue_id: row.dialogue_id ?? null,
          services: Array.isArray(row.services) ? row.services : [],
          ...(schema !== undefined ? { schema } : {}),
        },
        output: { slots: lastSlots },
        final_profile: profile,
      },
      meta: { source_row: i + 1, turns: turns.length },
    });
  }
  return out.result();
}

export const SGD_SMOKE_FIXTURES: any[] = [
  {
    dialogue_id: 'smoke-1', services: ['Restaurants_1'],
    schema: [{ service_name: 'Restaurants_1', slots: [{ name: 'city', description: 'City to search in' }] }],
    turns: [
      { speaker: 'USER', utterance: 'Find me a restaurant in Lahore.', frames: [] },
      { speaker: 'SYSTEM', utterance: 'What cuisine would you like?', frames: [{ service: 'Restaurants_1', state: { active_intent: 'FindRestaurants', slot_values: { city: ['Lahore'] }, requested_slots: ['cuisine'] } }] },
      { speaker: 'USER', utterance: 'Desi food, please.', frames: [] },
      { speaker: 'SYSTEM', utterance: 'Here are three desi places in Lahore.', frames: [{ service: 'Restaurants_1', state: { slot_values: { city: ['Lahore'], cuisine: ['desi'] }, requested_slots: [] } }] },
    ],
  },
  { dialogue_id: 'smoke-2', services: [], turns: [{ speaker: 'SYSTEM', utterance: 'Hello?', frames: [] }] },
  { dialogue_id: 'smoke-3', turns: 'not-an-array' },
];

if (isMain(import.meta.url)) smokeMain('sgd', convertSgd, SGD_SMOKE_FIXTURES);
