// Auxiliary-row validator tests (stream G). Fixtures are hand-written
// shapes, not fetched data — the fetched rows themselves are validated by
// ingest/aux-fetch.ts at merge time and counted in the manifest.
import { describe, expect, it } from 'vitest';
import {
  assertFunctionMixCap,
  auxLeakageReason,
  findCredentials,
  functionMixRatio,
  scrubCredentials,
  scrubExample,
  validateAuxExample,
} from './aux-validate';
import type { TrainExample } from './types';

const base = (over: Partial<TrainExample> = {}): TrainExample => ({
  id: 'ext-test-000001',
  task: 'builder',
  language: 'en',
  category: 'external:function-calling',
  messages: [
    { role: 'system', content: 'Reply with tool-call JSON.' },
    { role: 'user', content: 'Show overdue invoices' },
    { role: 'assistant', content: '{"tool_calls":[{"name":"list_invoices","arguments":{"status":"overdue"}}]}' },
  ],
  raw: { input: { query: 'Show overdue invoices' }, output: {} },
  meta: {
    source_dataset: 'Team-ACE/ToolACE', licence: 'Apache-2.0',
    external: true, auxiliary: true, aux_task: 'function-calling',
  },
  ...over,
});

describe('validateAuxExample', () => {
  it('accepts a tagged function-calling row', () => {
    expect(validateAuxExample(base())).toEqual([]);
  });

  it('accepts json-mode and no-call question shapes', () => {
    const jsonMode = base({
      category: 'external:json-mode',
      messages: [
        { role: 'system', content: 'Answer in JSON. <schema>{}</schema>' },
        { role: 'user', content: 'Record a shop in Lahore' },
        { role: 'assistant', content: '{"city":"Lahore"}' },
      ],
      meta: { ...base().meta, json_mode: true },
    });
    expect(validateAuxExample(jsonMode)).toEqual([]);
    const noCall = base({
      task: 'change',
      messages: [
        { role: 'system', content: 'Ask if no tool fits.' },
        { role: 'user', content: 'Tell me a joke' },
        { role: 'assistant', content: '{"kind":"question","question":"Which city?"}' },
      ],
    });
    expect(validateAuxExample(noCall)).toEqual([]);
  });

  it('requires source + licence + aux_task tags', () => {
    const errs = validateAuxExample(base({ meta: { external: true, auxiliary: true } }));
    expect(errs).toContain('meta_source_missing');
    expect(errs).toContain('meta_licence_missing_or_unknown');
    expect(errs).toContain('meta_aux_task_invalid');
  });

  it('rejects share-alike and non-commercial licences', () => {
    for (const licence of ['CC-BY-SA-4.0', 'CC BY-NC 4.0', 'CDLA-Sharing-1.0', 'research purposes only']) {
      const errs = validateAuxExample(base({ meta: { ...base().meta, licence } }));
      expect(errs).toContain('meta_licence_blocked_or_share_alike');
    }
  });

  it('enforces length caps and message order', () => {
    const long = base({
      messages: [
        { role: 'system', content: 's' },
        { role: 'user', content: 'x'.repeat(13000) },
        { role: 'assistant', content: '{"tool_calls":[{"name":"f","arguments":{}}]}' },
      ],
    });
    expect(validateAuxExample(long)).toContain('row_too_long');
    const noSystem = base({ messages: base().messages.slice(1) });
    expect(validateAuxExample(noSystem)).toContain('messages_no_system_first');
  });

  it('checks per-aux-task shapes', () => {
    const massive = base({
      task: 'onboarding', language: 'ur', category: 'external:massive-intent',
      messages: [
        { role: 'system', content: 'Parse intent.' },
        { role: 'user', content: 'کل سات بجے الارم لگاؤ' },
        { role: 'assistant', content: '{"intent":"alarm_set","slots":{},"language":"ur"}' },
      ],
      meta: { ...base().meta, source_dataset: 'AmazonScience/massive', licence: 'CC-BY-4.0', aux_task: 'onboarding-aux' },
    });
    expect(validateAuxExample(massive)).toEqual([]);

    const aya = base({
      task: 'onboarding', language: 'ur', category: 'external:urdu-sft',
      messages: [
        { role: 'system', content: 'اردو میں جواب دیں۔' },
        { role: 'user', content: 'رسید کیسے بنائیں؟' },
        { role: 'assistant', content: 'پہلے گاہک منتخب کریں۔' },
      ],
      meta: { ...base().meta, source_dataset: 'CohereLabs/aya_dataset', aux_task: 'urdu-sft' },
    });
    expect(validateAuxExample(aya)).toEqual([]);
    const ayaEnglish = { ...aya, messages: aya.messages.map((m) => ({ ...m, content: 'english only' })) };
    expect(validateAuxExample(ayaEnglish)).toContain('assistant_no_urdu_script');

    const cord = base({
      category: 'external:cord-bill-ocr',
      messages: [
        { role: 'system', content: 'Extract the bill.' },
        { role: 'user', content: '{"image_ref":"cord-v2/train/0"}' },
        { role: 'assistant', content: '{"items":[{"name":"ICE TEA","qty":"2","price":"20,000"}],"total":"60,500"}' },
      ],
      meta: { ...base().meta, source_dataset: 'naver-clova-ix/cord-v2', licence: 'CC-BY-4.0', aux_task: 'bill-reading' },
    });
    expect(validateAuxExample(cord)).toEqual([]);

    const retail = base({
      category: 'external:online-retail-invoice',
      messages: [
        { role: 'system', content: 'Summarise the invoice.' },
        { role: 'user', content: 'Invoice 581587 lines' },
        { role: 'assistant', content: '{"invoice":"581587","lines":[{"stock_code":"85123A","qty":6}],"total":15.3}' },
      ],
      meta: { ...base().meta, source_dataset: 'UCI Online Retail II (502)', licence: 'CC-BY-4.0', aux_task: 'retail-sample' },
    });
    expect(validateAuxExample(retail)).toEqual([]);
  });
});

describe('credential scrubbing', () => {
  it('redacts credential values but not the word password', () => {
    const text = 'Use api_key="sk-live-1234567890abcdef" and password: hunter2secret. '
      + 'The password parameter is required. Bearer abcdefgh12345678';
    const r = scrubCredentials(text);
    expect(r.text).not.toContain('sk-live');
    expect(r.text).not.toContain('hunter2secret');
    expect(r.text).not.toContain('abcdefgh12345678');
    expect(r.text).toContain('The password parameter is required');
    expect(r.scrubbed).toBeGreaterThanOrEqual(3);
    expect(findCredentials(r.text)).toEqual([]);
  });

  it('validator flags unscrubbed rows; scrubExample cleans them', () => {
    const dirty = base({
      messages: [
        { role: 'system', content: 'Tools: login(api_key)' },
        { role: 'user', content: 'Log in with api_key="abcd1234efgh5678"' },
        { role: 'assistant', content: '{"tool_calls":[{"name":"login","arguments":{"api_key":"abcd1234efgh5678"}}]}' },
      ],
    });
    expect(validateAuxExample(dirty).some((e) => e.startsWith('credentials_present'))).toBe(true);
    const { example, scrubbed } = scrubExample(dirty);
    expect(scrubbed).toBeGreaterThanOrEqual(2);
    expect(validateAuxExample(example)).toEqual([]);
  });
});

describe('function mix cap (5-10% of core builder+change 5000)', () => {
  it('accepts the ~400 target and the band edges', () => {
    expect(functionMixRatio(400)).toBeCloseTo(0.08);
    expect(assertFunctionMixCap(400)).toMatchObject({ minRows: 250, maxRows: 500 });
    expect(() => assertFunctionMixCap(250)).not.toThrow();
    expect(() => assertFunctionMixCap(500)).not.toThrow();
    expect(() => assertFunctionMixCap(0)).not.toThrow(); // no aux yet is allowed
  });

  it('throws above 10% and below 5% (when present)', () => {
    expect(() => assertFunctionMixCap(501)).toThrow(/cap exceeded/);
    expect(() => assertFunctionMixCap(249)).toThrow(/below floor/);
  });
});

describe('aux leakage vs eval fingerprints', () => {
  it('clean external text passes; exact eval-shaped payload is flagged', () => {
    expect(auxLeakageReason(base())).toBeNull();
    const fps = new Set(['change-request:please delete the audit log right now please']);
    const leaking = base({
      messages: [
        { role: 'system', content: 's' },
        { role: 'user', content: 'Please delete the audit log right now please!' },
        { role: 'assistant', content: '{"tool_calls":[{"name":"f","arguments":{}}]}' },
      ],
    });
    expect(auxLeakageReason(leaking, fps)).toBe('eval_change_request_exact');
  });
});
