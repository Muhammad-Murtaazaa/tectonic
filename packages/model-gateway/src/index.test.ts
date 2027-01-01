import { describe, it, expect } from 'vitest';
import { callJson, chatStream, health, ollamaUrl, redactForLog } from './index';

const jsonRes = (payload: any, status = 200, headers: Record<string, string> = {}) => ({
  ok: status >= 200 && status < 300, status,
  headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
  json: async () => payload, body: null,
}) as any;
const store = () => ({ data: { aiCalls: [] as any[] }, insert(c: string, r: any) { (this.data as any)[c].push(r); return r; } });
const msg = [{ role: 'user' as const, content: 'hi' }];

describe('model-gateway QA', () => {
  it('explicit empty url does not fall back to env; trailing slashes stripped', () => {
    const prev = process.env.OLLAMA_URL;
    process.env.OLLAMA_URL = 'http://env.test:11434/';
    try {
      expect(ollamaUrl({ url: '' })).toBeNull();
      expect(ollamaUrl({ url: ' http://x.test/// ' })).toBe('http://x.test');
      expect(ollamaUrl({})).toBe('http://env.test:11434');
    } finally { if (prev === undefined) delete process.env.OLLAMA_URL; else process.env.OLLAMA_URL = prev; }
  });

  it('health: reachable but models missing is degraded, never ok', async () => {
    const up = (models: string[]) => (async () => jsonRes({ models: models.map((name) => ({ name })) })) as any;
    const none = await health({ url: 'http://o.test', fetchFn: up([]) });
    expect(none).toMatchObject({ ok: false, ollama: 'degraded', degraded: true, agents: 'deterministic-fallback' });
    expect(none.missing.length).toBe(2);
    const one = await health({ url: 'http://o.test', fetchFn: up(['qwen3:14b']) });
    expect(one).toMatchObject({ ok: false, ollama: 'degraded', agents: 'ollama' });
    const both = await health({ url: 'http://user:pw@o.test', fetchFn: up(['qwen3:14b', 'gemma4:e4b']) });
    expect(both).toMatchObject({ ok: true, ollama: 'ok', degraded: false, agents: 'ollama' });
    expect(both.url).not.toContain('pw');
    const down = await health({ url: '' });
    expect(down).toMatchObject({ ok: false, ollama: 'unavailable', agents: 'deterministic-fallback' });
  });

  it('429 is retried with backoff; other 4xx are not', async () => {
    let calls = 0;
    const flaky = (async () => (++calls === 1
      ? jsonRes({}, 429)
      : jsonRes({ message: { content: '{"a":1}' } }))) as any;
    const res = await callJson({ url: 'http://o.test', messages: msg, fetchFn: flaky, retryDelayMs: 1 });
    expect(res.data).toEqual({ a: 1 }); expect(calls).toBe(2);

    let calls404 = 0;
    const missing = (async () => { calls404++; return jsonRes({}, 404); }) as any;
    await expect(callJson({ url: 'http://o.test', messages: msg, fetchFn: missing, retryDelayMs: 1 }))
      .rejects.toMatchObject({ code: 'MODEL_TIMEOUT', reason: 'http', status: 404 });
    expect(calls404).toBe(1);
  });

  it('malformed JSON retries once with correction, then MODEL_TIMEOUT/invalid_json', async () => {
    const bodies: any[] = [];
    let calls = 0;
    const badThenGood = (async (_u: any, init: any) => {
      bodies.push(JSON.parse(init.body));
      return jsonRes({ message: { content: ++calls === 1 ? 'not json' : '```json\n{"a":2}\n```' } });
    }) as any;
    const res = await callJson({ url: 'http://o.test', messages: msg, fetchFn: badThenGood, schema: { type: 'object' } });
    expect(res.data).toEqual({ a: 2 });
    expect(bodies[0].format).toEqual({ type: 'object' });
    expect(bodies[1].messages.at(-1).content).toMatch(/not valid JSON/);

    const s = store();
    const alwaysBad = (async () => jsonRes({ message: { content: '<html>oops</html>' } })) as any;
    await expect(callJson({ url: 'http://o.test', messages: msg, fetchFn: alwaysBad, store: s, agent: 'change' }))
      .rejects.toMatchObject({ code: 'MODEL_TIMEOUT', reason: 'invalid_json' });
    expect(s.data.aiCalls.at(-1).outcome).toBe('invalid_json');
  });

  it('non-JSON response body and parser failure are contained, no value leakage', async () => {
    const html = (async () => ({ ok: true, status: 200, headers: { get: () => null }, body: null, json: async () => { throw new SyntaxError('secret-value'); } })) as any;
    await expect(callJson({ url: 'http://o.test', messages: msg, fetchFn: html }))
      .rejects.toMatchObject({ code: 'MODEL_TIMEOUT', reason: 'invalid_json' });

    const good = (async () => jsonRes({ message: { content: '{"a":"secret-value"}' } })) as any;
    const err: any = await callJson({ url: 'http://o.test', messages: msg, fetchFn: good },
      () => { throw new Error('bad secret-value'); }).catch((e) => e);
    expect(err).toMatchObject({ code: 'MODEL_TIMEOUT', reason: 'validation' });
    expect(err.message).not.toContain('secret-value');
  });

  it('ai_calls log redacts secrets/PII and splits tokens', async () => {
    const s = store();
    const ok = (async () => jsonRes({
      message: { content: '{"reply":"call 0300-1234567"}' }, prompt_eval_count: 3, eval_count: 4,
    })) as any;
    await callJson({
      url: 'http://o.test', store: s, agent: 'onboarding', tenantId: 't1', fetchFn: ok,
      messages: [{ role: 'user', content: 'password=hunter2 email a@b.com cnic 35202-1234567-1 phone 0300-1234567' }],
    });
    const row = s.data.aiCalls.at(-1);
    expect(row).toMatchObject({ outcome: 'ok', tokens: 7, tokensIn: 3, tokensOut: 4, tenantId: 't1' });
    for (const leaked of ['hunter2', 'a@b.com', '35202-1234567-1', '0300-1234567']) {
      expect(row.prompt).not.toContain(leaked);
      expect(row.response).not.toContain(leaked);
    }
    expect(redactForLog('Authorization: Bearer abc.def')).not.toContain('abc.def');
  });

  it('chatStream: garbage-only and error lines throw instead of fake ok', async () => {
    const garbage = (async () => new Response('not ndjson\n', { status: 200 })) as any;
    await expect(async () => {
      for await (const _ of chatStream({ url: 'http://o.test', messages: msg, fetchFn: garbage })) { /* drain */ }
    }).rejects.toMatchObject({ code: 'MODEL_TIMEOUT', reason: 'invalid_json' });

    const errLine = (async () => new Response('{"error":"model not found"}\n', { status: 200 })) as any;
    await expect(async () => {
      for await (const _ of chatStream({ url: 'http://o.test', messages: msg, fetchFn: errLine })) { /* drain */ }
    }).rejects.toMatchObject({ code: 'MODEL_TIMEOUT' });
  });

  it('timeout is MODEL_TIMEOUT/timeout and retries are clamped', async () => {
    let calls = 0;
    const hang = ((_u: any, init: any) => new Promise((_res, rej) => {
      calls++;
      init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'TimeoutError' })));
    })) as any;
    await expect(callJson({ url: 'http://o.test', messages: msg, fetchFn: hang, timeoutMs: 100, retries: 99, retryDelayMs: 1 }))
      .rejects.toMatchObject({ code: 'MODEL_TIMEOUT', reason: 'timeout' });
    expect(calls).toBe(4); // 1 + clamped 3 retries
  });
});
