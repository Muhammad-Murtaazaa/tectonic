// Function-calling datasets -> builder-style tool-call JSON examples.
// MIX CAP: this stream must stay 5-10% of the planned mix — run the result
// through capMix() in ./index before merging. It teaches call shape only.
//
// Assumed source shapes (auto-detected per row, or force opts.sourceKind):
//   xLAM    { query, tools: JSON-string|array, answers: JSON-string|array
//             of {name, arguments} }              (Salesforce/xlam-…)
//   Hermes  { system?, conversations: [{from:'human'|'gpt', value}] }
//             tools inside system <tools>…</tools>; assistant value carries
//             <tool_call>{"name":…,"arguments":{…}}</tool_call> blocks.
//             JSON-mode configs (json_mode_singleturn/agentic) instead carry
//             a <schema> in the system turn and a plain JSON object reply:
//             emitted verbatim as category external:json-mode,
//             meta.json_mode=true (schema-faithful JSON, not a tool call).
//   Glaive  { system (embeds the function list), chat: "USER: …\nASSISTANT:
//             <functioncall> {…} <|endoftext|>\nFUNCTION RESPONSE: …" }
//             When-not-to-call rows have a plain-text ASSISTANT reply and no
//             <functioncall> -> emitted as change-task question responses
//             {kind:'question', question} (raw.expect='question').
//   ToolACE { system, conversations: [{from:'user'|'assistant', value}] }
//             assistant value is "[ApiName(arg=value, …)]" (python-ish) or
//             a JSON list of {name, arguments}; unparseable argument lists
//             are kept verbatim as arguments:{_raw:"…"} + meta flag.
//
// Tool-call rows: task builder, category external:function-calling,
// assistant JSON {tool_calls:[{name, arguments}]}. Auxiliary: this is not a
// ModulePlan, so validateExample drops them until the builder validator
// learns the shape. Tools are carried in raw.input and the system prompt.
import {
  Collector, assertLicence, isMain, isObj, json, parseMaybeJson, pickStr, smokeMain,
  type ConverterOpts, type ConverterResult,
} from './index';

export type FunctionCallingKind = 'xlam' | 'hermes' | 'glaive' | 'toolace' | 'auto';
export interface FunctionCallingOpts extends ConverterOpts { sourceKind?: FunctionCallingKind }

interface ToolCall { name: string; arguments: any }
interface Parsed { query: string; tools: any; calls: ToolCall[]; plainReply?: string; unparsedArgs?: boolean; jsonMode?: any; system?: string }

function normalizeCalls(value: any): ToolCall[] | undefined {
  let parsed = parseMaybeJson(value);
  if (parsed === undefined && typeof value === 'string') {
    // Glaive v2 wraps arguments in single quotes: {"name":…,"arguments":'{…}'}
    // which is not valid JSON. Unwrap the single-quoted object and retry.
    const repaired = value.replace(/'\s*(\{[\s\S]*\})\s*'/, '$1');
    if (repaired !== value) parsed = parseMaybeJson(repaired);
  }
  const list = Array.isArray(parsed) ? parsed : isObj(parsed) ? [parsed] : undefined;
  if (!list?.length) return undefined;
  const calls: ToolCall[] = [];
  for (const c of list) {
    if (!isObj(c) || typeof c.name !== 'string' || !c.name.trim()) return undefined;
    calls.push({ name: c.name.trim(), arguments: parseMaybeJson(c.arguments ?? c.parameters ?? {}) ?? {} });
  }
  return calls;
}

function parseXlam(row: any): Parsed | undefined {
  const query = pickStr(row, ['query', 'instruction', 'question']);
  if (!query) return undefined;
  const calls = normalizeCalls(row.answers ?? row.answer ?? row.tool_calls);
  return calls ? { query, tools: parseMaybeJson(row.tools) ?? row.tools, calls } : undefined;
}

function conversationTurns(row: any): { user?: string; assistant?: string } {
  const conv = parseMaybeJson(row.conversations ?? row.messages);
  if (!Array.isArray(conv)) return {};
  let user: string | undefined; let assistant: string | undefined;
  for (const m of conv) {
    const from = String(m?.from ?? m?.role ?? '').toLowerCase();
    const value = typeof (m?.value ?? m?.content) === 'string' ? (m.value ?? m.content) : undefined;
    if (!value) continue;
    if (['human', 'user'].includes(from) && user === undefined) user = value;
    if (['gpt', 'assistant', 'model'].includes(from) && assistant === undefined && user !== undefined) {
      assistant = value;
    }
  }
  return { user, assistant };
}

function parseHermes(row: any): Parsed | undefined {
  const { user, assistant } = conversationTurns(row);
  if (!user || !assistant) return undefined;
  // JSON-mode: system turn (in conversations or row.system) carries <schema>,
  // assistant reply is a plain JSON object adhering to it.
  const conv = parseMaybeJson(row.conversations ?? row.messages);
  const sysTurn = Array.isArray(conv)
    ? conv.find((m: any) => String(m?.from ?? m?.role ?? '').toLowerCase() === 'system')
    : undefined;
  const system = (typeof sysTurn?.value === 'string' ? sysTurn.value : undefined)
    ?? (typeof row.system === 'string' ? row.system : undefined);
  if (system?.includes('<schema>') && !assistant.includes('<tool_call>')) {
    const parsed = parseMaybeJson(assistant.trim());
    if (!isObj(parsed)) return undefined;
    return { query: user, tools: undefined, calls: [], jsonMode: parsed, system };
  }
  const blocks = [...assistant.matchAll(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g)].map((m) => m[1]);
  if (!blocks.length) return undefined;
  const calls: ToolCall[] = [];
  for (const b of blocks) {
    const parsed = normalizeCalls(b);
    if (!parsed) return undefined;
    calls.push(...parsed);
  }
  const toolsMatch = typeof row.system === 'string'
    ? row.system.match(/<tools>\s*([\s\S]*?)\s*<\/tools>/) : null;
  return { query: user, tools: toolsMatch ? parseMaybeJson(toolsMatch[1]) ?? toolsMatch[1] : undefined, calls };
}

function parseGlaive(row: any): Parsed | undefined {
  const chat = pickStr(row, ['chat', 'conversation']);
  if (!chat) return undefined;
  const user = chat.match(/USER:\s*([\s\S]*?)(?=\nASSISTANT:|$)/)?.[1]?.trim();
  const assistant = chat.match(/ASSISTANT:\s*([\s\S]*?)(?=\nFUNCTION RESPONSE:|\nUSER:|$)/)?.[1]?.trim();
  if (!user || !assistant) return undefined;
  const tools = typeof row.system === 'string' ? row.system : undefined;
  const callMatch = assistant.match(/<functioncall>\s*([\s\S]*?)(?:<\|endoftext\|>|$)/);
  if (!callMatch) {
    // When-not-to-call: plain reply, no function invoked.
    return { query: user, tools, calls: [], plainReply: assistant.replace(/<\|endoftext\|>/g, '').trim() };
  }
  const calls = normalizeCalls(callMatch[1].trim());
  return calls ? { query: user, tools, calls } : undefined;
}

function parseToolAce(row: any): Parsed | undefined {
  const { user, assistant } = conversationTurns(row);
  if (!user || !assistant) return undefined;
  const asJson = normalizeCalls(assistant.trim());
  if (asJson) return { query: user, tools: row.system, calls: asJson };
  if (!assistant.trim().startsWith('[')) {
    // Missing-parameter / no-suitable-function reply in plain text.
    const plain = assistant.trim();
    return plain ? { query: user, tools: row.system, calls: [], plainReply: plain } : undefined;
  }
  // "[ApiName(arg=value, other='x'), Other()]" — split top-level calls crudely.
  const inner = assistant.trim().replace(/^\[|\]$/g, '');
  const calls: ToolCall[] = [];
  let unparsedArgs = false;
  for (const m of inner.matchAll(/([A-Za-z_][\w.]*)\s*\(([^()]*)\)/g)) {
    const argText = m[2].trim();
    let args: any = {};
    if (argText) {
      try {
        args = JSON.parse(`{${argText.replace(/'/g, '"').replace(/(\w+)\s*=/g, '"$1":')}}`);
      } catch { args = { _raw: argText }; unparsedArgs = true; }
    }
    calls.push({ name: m[1], arguments: args });
  }
  return calls.length ? { query: user, tools: row.system, calls, unparsedArgs } : undefined;
}

const PARSERS: Record<Exclude<FunctionCallingKind, 'auto'>, (row: any) => Parsed | undefined> = {
  xlam: parseXlam, hermes: parseHermes, glaive: parseGlaive, toolace: parseToolAce,
};

function detectKind(row: any): Exclude<FunctionCallingKind, 'auto'> | undefined {
  if (row.answers !== undefined || row.query !== undefined) return 'xlam';
  if (typeof row.chat === 'string') return 'glaive';
  const { assistant } = conversationTurns(row);
  if (assistant?.includes('<tool_call>')) return 'hermes';
  const conv = parseMaybeJson(row.conversations ?? row.messages);
  const sys = Array.isArray(conv)
    ? conv.find((m: any) => String(m?.from ?? m?.role ?? '').toLowerCase() === 'system')?.value
    : row.system;
  if (typeof sys === 'string' && sys.includes('<schema>')) return 'hermes';
  if (assistant) return 'toolace';
  return undefined;
}

export function convertFunctionCalling(rows: any[], opts: FunctionCallingOpts): ConverterResult {
  const gate = assertLicence(opts);
  const out = new Collector(gate, opts.limit);
  for (const [i, row] of (rows ?? []).entries()) {
    if (out.full) break;
    if (!isObj(row)) { out.drop('row_not_an_object'); continue; }
    const kind = opts.sourceKind && opts.sourceKind !== 'auto' ? opts.sourceKind : detectKind(row);
    if (!kind) { out.drop('unknown_source_shape'); continue; }
    const parsed = PARSERS[kind](row);
    if (!parsed) { out.drop(`unparseable_${kind}`); continue; }

    if (parsed.jsonMode !== undefined) {
      out.add({
        converter: 'function-calling', task: 'builder', language: 'en',
        category: 'external:json-mode', auxiliary: true,
        messages: [
          { role: 'system', content: parsed.system! },
          { role: 'user', content: parsed.query },
          { role: 'assistant', content: json(parsed.jsonMode) },
        ],
        raw: { input: { query: parsed.query }, output: parsed.jsonMode },
        meta: { source_row: i + 1, source_kind: kind, json_mode: true },
      });
      continue;
    }
    if (!parsed.calls.length && parsed.plainReply) {
      // Glaive when-not-to-call -> question response (ChangeResponse shape).
      if (parsed.plainReply.length > 600) { out.drop('question_too_long'); continue; }
      const output = { kind: 'question', question: parsed.plainReply };
      out.add({
        converter: 'function-calling', task: 'change', language: 'en',
        category: 'external:function-calling-no-call', auxiliary: true,
        messages: [
          { role: 'system', content: 'You are Tectonic\'s assistant. If no tool fits the request, ask one short clarifying question as JSON {"kind":"question","question":"…"}.' },
          { role: 'user', content: parsed.query },
          { role: 'assistant', content: json(output) },
        ],
        raw: { input: { query: parsed.query, tools: parsed.tools ?? null }, output, expect: 'question' },
        meta: { source_row: i + 1, source_kind: kind, no_call: true },
      });
      continue;
    }
    if (!parsed.calls.length) { out.drop('no_tool_calls'); continue; }
    const output = { tool_calls: parsed.calls };
    out.add({
      converter: 'function-calling', task: 'builder', language: 'en',
      category: 'external:function-calling', auxiliary: true,
      messages: [
        {
          role: 'system',
          content: 'You are Tectonic\'s ERP builder assistant. Choose tool calls for the request and reply with only JSON {"tool_calls":[{"name":"…","arguments":{…}}]}.'
            + (parsed.tools !== undefined ? `\nTools: ${typeof parsed.tools === 'string' ? parsed.tools : json(parsed.tools)}` : ''),
        },
        { role: 'user', content: parsed.query },
        { role: 'assistant', content: json(output) },
      ],
      raw: { input: { query: parsed.query, tools: parsed.tools ?? null }, output },
      meta: {
        source_row: i + 1, source_kind: kind, calls: parsed.calls.length,
        ...(parsed.unparsedArgs ? { arguments_unparsed: true } : {}),
      },
    });
  }
  return out.result();
}

export const FUNCTION_CALLING_SMOKE_FIXTURES: any[] = [
  { query: 'Show overdue invoices for March', tools: '[{"name":"list_invoices","parameters":{"type":"object"}}]', answers: '[{"name":"list_invoices","arguments":{"status":"overdue","month":"2026-03"}}]' },
  { system: 'You are helpful. <tools>[{"name":"get_stock"}]</tools>', conversations: [{ from: 'human', value: 'How much rice is in stock?' }, { from: 'gpt', value: '<tool_call>{"name":"get_stock","arguments":{"item":"rice"}}</tool_call>' }] },
  { system: 'Functions: get_weather(city)', chat: 'USER: What is the weather in Lahore?\nASSISTANT: <functioncall> {"name":"get_weather","arguments":{"city":"Lahore"}} <|endoftext|>' },
  { system: 'Functions: get_weather(city)', chat: 'USER: Tell me a joke about rain.\nASSISTANT: Why did the cloud stay home? It felt under the weather. Which city should I check for you?' },
  { system: 'APIs: create_customer(name, city)', conversations: [{ from: 'user', value: 'Add customer Ali from Karachi' }, { from: 'assistant', value: "[create_customer(name='Ali', city='Karachi')]" }] },
  { conversations: [{ from: 'system', value: 'Answer in JSON. <schema>{"type":"object","properties":{"city":{"type":"string"}}}</schema>' }, { from: 'human', value: 'Record a shop in Lahore as JSON' }, { from: 'gpt', value: '{"city":"Lahore"}' }] },
];

if (isMain(import.meta.url)) smokeMain('function-calling', convertFunctionCalling, FUNCTION_CALLING_SMOKE_FIXTURES);
