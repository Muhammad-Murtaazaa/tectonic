/**
 * Model gateway: the only place that talks to Ollama (docs/02 §6, docs/06 §7).
 * AI proposes; code decides — callers validate every result before use.
 * When Ollama is not configured/reachable this throws ModelUnavailableError
 * (code MODEL_TIMEOUT) and callers fall back to deterministic agents.
 * Health never fakes ok: a reachable server missing a required model is
 * reported degraded, and `ok` is true only when both agent models exist.
 */

export type ModelKind = 'onboarding' | 'builder' | 'teacher';
export interface ChatMsg { role: 'system' | 'user' | 'assistant' | 'tool'; content: string }

export interface ModelCall {
  model?: ModelKind | string;
  system?: string;
  messages: ChatMsg[];
  /** JSON Schema passed to Ollama as `format` for constrained decoding. */
  schema?: Record<string, any> | 'json';
  temperature?: number;
  timeoutMs?: number;
  /** Extra attempts after the first (default 1: retry once, docs/06 §7). Clamped 0..3. */
  retries?: number;
  /** Base backoff between transport retries, doubled per attempt (default 250ms). */
  retryDelayMs?: number;
  maxTokens?: number;
  agent?: string;
  tenantId?: string;
  ctx?: { tenantId?: string; userId?: string };
  /** When passed, every call is logged to store.data.aiCalls (redacted, truncated). */
  store?: any;
  fetchFn?: typeof fetch;
  /** Explicit '' means "not configured" and does NOT fall back to OLLAMA_URL. */
  url?: string;
  tools?: any[];
}

export type ModelFailureReason =
  | 'not_configured' | 'timeout' | 'unavailable' | 'http' | 'invalid_json' | 'validation' | 'empty';

export class ModelUnavailableError extends Error {
  code = 'MODEL_TIMEOUT' as const;
  reason: ModelFailureReason;
  status?: number;
  constructor(
    message = 'The model is unavailable right now. I used the built-in rules instead.',
    reason: ModelFailureReason = 'unavailable',
    status?: number,
  ) {
    super(message); this.name = 'ModelUnavailableError'; this.reason = reason; this.status = status;
  }
}

const MODEL_ENV: Record<ModelKind, [string, string]> = {
  onboarding: ['MODEL_ONBOARDING', 'gemma4:e4b'],
  builder: ['MODEL_BUILDER', 'qwen3:14b'],
  teacher: ['MODEL_TEACHER', 'qwen3:32b'],
};

export function ollamaUrl(call?: Pick<ModelCall, 'url'>): string | null {
  const raw = (call?.url !== undefined ? call.url : process.env.OLLAMA_URL || '').trim();
  return raw ? raw.replace(/\/+$/, '') : null;
}
export function resolveModel(model: ModelKind | string = 'builder'): string {
  const key = String(model || 'builder').trim() || 'builder';
  const entry = (MODEL_ENV as any)[key];
  return entry ? ((process.env[entry[0]] || '').trim() || entry[1]) : key;
}
export function configuredModels(): Record<ModelKind, string> {
  return { onboarding: resolveModel('onboarding'), builder: resolveModel('builder'), teacher: resolveModel('teacher') };
}
export function modelConfigured(call?: Pick<ModelCall, 'url'>): boolean { return !!ollamaUrl(call); }

const clamp = (n: number, lo: number, hi: number, fallback: number) =>
  Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;

/** Docs/06 §7: onboarding 8s, builder/change 15s (teacher/import share the builder budget). */
function timeoutFor(call: ModelCall): number {
  const kind = String(call.model || 'builder').trim();
  return clamp(call.timeoutMs ?? (kind === 'onboarding' ? 8000 : 15000), 100, 120000, 15000);
}

/** Strip secrets/PII before anything reaches ai_calls. Best-effort, defence in depth. */
export function redactForLog(text: string): string {
  return String(text || '')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\b(api[_-]?key|access[_-]?token|auth[_-]?token|password|passwd|secret|authorization)\b(\s*[:=]\s*|\s+)("[^"]*"|'[^']*'|\S+)/gi, '$1=[redacted]')
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi, '$1[redacted]@')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    .replace(/\b\d{5}-\d{7}-\d\b/g, '[cnic]')
    .replace(/\b(?:\+92|0)3\d{2}[-\s]?\d{7}\b/g, '[phone]')
    .replace(/\b(?:\d[ -]?){12,18}\d\b/g, '[number]');
}

function logCall(call: ModelCall, tag: string, ms: number, tokensIn: number, tokensOut: number, outcome: string, response?: string) {
  const store = call.store;
  if (!store?.insert || !store?.data?.aiCalls) return;
  try {
    store.insert('aiCalls', {
      tenantId: call.tenantId || call.ctx?.tenantId || '',
      agent: call.agent || 'unknown', model: tag, modelTag: tag,
      ms, tokens: tokensIn + tokensOut, tokensIn, tokensOut, outcome,
      // Messages only (system prompt excluded); redacted + truncated, never raw secrets/PII.
      prompt: redactForLog(JSON.stringify(call.messages)).slice(0, 4000),
      response: redactForLog(response || '').slice(0, 4000),
      at: new Date().toISOString(),
    });
  } catch { /* logging must never break the call */ }
}

function body(call: ModelCall, stream: boolean) {
  const messages: ChatMsg[] = [];
  if (call.system) messages.push({ role: 'system', content: call.system });
  messages.push(...call.messages);
  const b: any = {
    model: resolveModel(call.model || 'builder'),
    messages, stream, keep_alive: '30m',
    options: { temperature: clamp(call.temperature ?? 0.1, 0, 2, 0.1), num_ctx: 8192 },
  };
  if (call.maxTokens !== undefined) b.options.num_predict = Math.max(1, Math.floor(clamp(call.maxTokens, 1, 32768, 1)));
  if (call.schema) b.format = call.schema;
  if (call.tools) b.tools = call.tools;
  if (/qwen3/i.test(b.model)) b.think = false;
  return b;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function postChat(call: ModelCall, stream: boolean): Promise<Response> {
  const url = ollamaUrl(call);
  if (!url) throw new ModelUnavailableError('No model server is configured (OLLAMA_URL is not set).', 'not_configured');
  if (!call.messages?.length) throw new ModelUnavailableError('The model call had no messages.', 'validation');
  const fetchFn = call.fetchFn || fetch;
  const timeoutMs = timeoutFor(call);
  const baseDelay = clamp(call.retryDelayMs ?? 250, 0, 5000, 250);
  let lastErr: any;
  const attempts = 1 + Math.floor(clamp(call.retries ?? 1, 0, 3, 1));
  for (let i = 0; i < attempts; i++) {
    if (i > 0) {
      const retryAfter = Number(lastErr?.retryAfterMs);
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter, 5000)
        : Math.min(baseDelay * 2 ** (i - 1), 2000));
    }
    try {
      const res = await fetchFn(`${url}/api/chat`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body(call, stream)),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        const retryAfterSec = Number(res.headers?.get?.('retry-after'));
        try { await (res.body as any)?.cancel?.(); } catch { /* ignore */ }
        const err = new ModelUnavailableError(`The model server answered ${res.status}.`, 'http', res.status) as any;
        if (Number.isFinite(retryAfterSec) && retryAfterSec > 0) err.retryAfterMs = retryAfterSec * 1000;
        throw err;
      }
      return res;
    } catch (e: any) {
      lastErr = e;
      // Client errors will not heal on retry — except 408/429, which are transient.
      if (e instanceof ModelUnavailableError && e.status && e.status >= 400 && e.status < 500
        && e.status !== 408 && e.status !== 429) break;
      if (e instanceof ModelUnavailableError && e.reason === 'validation') break;
    }
  }
  if (lastErr instanceof ModelUnavailableError) throw lastErr;
  const timedOut = lastErr?.name === 'TimeoutError' || lastErr?.name === 'AbortError';
  throw new ModelUnavailableError(
    timedOut ? 'The model took too long to answer.' : 'I could not reach the model server.',
    timedOut ? 'timeout' : 'unavailable',
  );
}

type Parser<T> = { parse: (x: any) => T } | ((x: any) => T);

/** Tolerate a code fence / double-encoded JSON; anything else must parse as-is. */
function parseModelJson(text: string): any {
  let t = String(text || '').trim();
  const fence = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) t = fence[1].trim();
  const parsed = JSON.parse(t);
  if (typeof parsed === 'string') {
    const inner = parsed.trim();
    if (inner.startsWith('{') || inner.startsWith('[')) return JSON.parse(inner);
  }
  return parsed;
}

/**
 * Constrained JSON call. `parser` is a Zod schema (or plain function);
 * on malformed output / schema failure the call is retried once with a
 * correction note (never echoing the bad output back), then throws.
 */
export async function callJson<T = any>(call: ModelCall, parser?: Parser<T>): Promise<{ data: T; ms: number; tokens: number; model: string }> {
  const tag = resolveModel(call.model || 'builder');
  const started = Date.now();
  let lastErr: any;
  let attemptCall = call;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await postChat({ ...attemptCall, retries: attempt === 0 ? call.retries : 0 }, false);
      let j: any;
      try { j = await res.json(); } catch {
        throw new ModelUnavailableError('The model did not return valid JSON.', 'invalid_json');
      }
      if (j?.error) throw new ModelUnavailableError('The model server reported an error.', 'unavailable');
      const text: string = typeof j?.message?.content === 'string' ? j.message.content : '';
      const tokensIn = Number(j?.prompt_eval_count || 0);
      const tokensOut = Number(j?.eval_count || 0);
      let parsed: any;
      try { parsed = parseModelJson(text); } catch {
        throw new ModelUnavailableError('The model did not return valid JSON.', 'invalid_json');
      }
      let data: T;
      try {
        data = parser ? (typeof parser === 'function' ? parser(parsed) : parser.parse(parsed)) : parsed;
      } catch {
        // Parser/Zod messages can echo received values; never pass them through.
        throw new ModelUnavailableError('The model reply did not match the expected shape.', 'validation');
      }
      const ms = Date.now() - started;
      logCall(call, tag, ms, tokensIn, tokensOut, 'ok', text);
      return { data, ms, tokens: tokensIn + tokensOut, model: tag };
    } catch (e: any) {
      lastErr = e;
      const retryable = e instanceof ModelUnavailableError
        && (e.reason === 'invalid_json' || e.reason === 'validation');
      if (!retryable || attempt === 1) break;
      attemptCall = {
        ...call,
        messages: [...call.messages, {
          role: 'user',
          content: 'Your previous reply was not valid JSON matching the required schema. Reply with only the JSON object, no other text.',
        }],
      };
    }
  }
  const ms = Date.now() - started;
  const err = lastErr instanceof ModelUnavailableError ? lastErr
    : new ModelUnavailableError('The model call failed.', 'unavailable');
  logCall(call, tag, ms, 0, 0, err.reason);
  throw err;
}

/** Streaming chat text (NDJSON from Ollama -> yielded text chunks). */
export async function* chatStream(call: ModelCall): AsyncGenerator<string> {
  const tag = resolveModel(call.model || 'builder');
  const started = Date.now();
  let full = ''; let tokensIn = 0; let tokensOut = 0;
  let outcome = 'ok'; let reader: any = null; let finished = false;
  try {
    const res = await postChat(call, true);
    if (!res.body) {
      const j: any = await res.json().catch(() => null);
      if (!j || j.error) throw new ModelUnavailableError('The model server reported an error.', 'unavailable');
      const text = typeof j?.message?.content === 'string' ? j.message.content : '';
      if (!text) throw new ModelUnavailableError('The model returned an empty reply.', 'empty');
      full = text; finished = true;
      yield text;
      return;
    }
    reader = (res.body as any).getReader();
    const decoder = new TextDecoder();
    let buf = ''; let sawParsedLine = false; let sawGarbage = false;
    const handleLine = (line: string): string => {
      if (!line.trim()) return '';
      let j: any;
      try { j = JSON.parse(line); } catch { sawGarbage = true; return ''; }
      sawParsedLine = true;
      if (j?.error) throw new ModelUnavailableError('The model server reported an error.', 'unavailable');
      tokensIn = Math.max(tokensIn, Number(j?.prompt_eval_count || 0));
      tokensOut = Math.max(tokensOut, Number(j?.eval_count || 0));
      return typeof j?.message?.content === 'string' ? j.message.content : '';
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n'); buf = lines.pop() || '';
      for (const line of lines) {
        const chunk = handleLine(line);
        if (chunk) { full += chunk; yield chunk; }
      }
    }
    if (buf.trim()) {
      const chunk = handleLine(buf);
      if (chunk) { full += chunk; yield chunk; }
    }
    finished = true;
    if (!sawParsedLine && sawGarbage) throw new ModelUnavailableError('The model did not return valid JSON.', 'invalid_json');
    if (!full) throw new ModelUnavailableError('The model returned an empty reply.', 'empty');
  } catch (e: any) {
    const err = e instanceof ModelUnavailableError ? e
      : new ModelUnavailableError(
        e?.name === 'TimeoutError' || e?.name === 'AbortError'
          ? 'The model took too long to answer.' : 'I could not reach the model server.',
        e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'timeout' : 'unavailable',
      );
    outcome = err.reason;
    throw err;
  } finally {
    if (!finished && reader) { try { await reader.cancel(); } catch { /* ignore */ } }
    if (outcome === 'ok' && !finished) outcome = 'aborted';
    logCall(call, tag, Date.now() - started, tokensIn, tokensOut, outcome, full);
  }
}

export async function chatText(call: ModelCall): Promise<{ text: string; ms: number; model: string }> {
  const started = Date.now(); let text = '';
  for await (const chunk of chatStream(call)) text += chunk;
  return { text, ms: Date.now() - started, model: resolveModel(call.model || 'builder') };
}

function safeUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    u.username = ''; u.password = ''; u.search = ''; u.hash = '';
    return u.toString().replace(/\/+$/, '');
  } catch { return '[invalid url]'; }
}

const modelPresent = (wanted: string, models: string[]) => {
  const norm = (m: string) => (m.includes(':') ? m : `${m}:latest`);
  return models.some((m) => norm(m) === norm(wanted));
};

/**
 * Health probe for /api/health and agent status. Never throws, never fakes ok:
 * `ok` requires the server up AND both agent models present; a reachable
 * server missing a model is `degraded` (agents still 'ollama' if at least
 * one required model exists, else deterministic fallback).
 */
export async function health(opts: { url?: string; fetchFn?: typeof fetch; timeoutMs?: number } = {}) {
  const url = ollamaUrl(opts);
  const configured = configuredModels();
  const required = [configured.onboarding, configured.builder];
  if (!url) {
    return { ok: false, ollama: 'unavailable' as const, degraded: true, url: null, models: [] as string[], missing: required, configured, agents: 'deterministic-fallback' as const };
  }
  try {
    const res = await (opts.fetchFn || fetch)(`${url}/api/tags`, {
      signal: AbortSignal.timeout(clamp(opts.timeoutMs ?? 1500, 100, 30000, 1500)),
    });
    if (!res.ok) throw new Error(String(res.status));
    const j: any = await res.json();
    const models: string[] = (Array.isArray(j?.models) ? j.models : [])
      .map((m: any) => m?.name).filter((n: any) => typeof n === 'string' && n);
    const missing = required.filter((m) => !modelPresent(m, models));
    const anyPresent = missing.length < required.length;
    return {
      ok: missing.length === 0,
      ollama: (missing.length === 0 ? 'ok' : 'degraded') as 'ok' | 'degraded',
      degraded: missing.length > 0,
      url: safeUrl(url), models, missing, configured,
      agents: (anyPresent ? 'ollama' : 'deterministic-fallback') as 'ollama' | 'deterministic-fallback',
    };
  } catch {
    return { ok: false, ollama: 'unavailable' as const, degraded: true, url: safeUrl(url), models: [] as string[], missing: required, configured, agents: 'deterministic-fallback' as const };
  }
}
export const gatewayHealth = health;

/** Best-effort warm-up of both agent models so first real calls are not cold loads. */
export async function warmUp(opts: { url?: string; fetchFn?: typeof fetch } = {}): Promise<boolean> {
  if (!ollamaUrl(opts)) return false;
  const warm = (model: ModelKind) => chatText({
    model, messages: [{ role: 'user', content: 'ping' }],
    temperature: 0, maxTokens: 1, timeoutMs: 30000, retries: 0,
    fetchFn: opts.fetchFn, url: opts.url, agent: 'warmup',
  }).then(() => true).catch(() => false);
  const [onboarding, builder] = await Promise.all([warm('onboarding'), warm('builder')]);
  return onboarding && builder;
}
