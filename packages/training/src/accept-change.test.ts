// Acceptance tests for the change-dataset fix rounds B and v2 stream B.
// Operates on a generated 600-row sample (fast, deterministic seed) and
// encodes the reviewer metrics: prompt length, contrastive trap-word
// applies, reply-language match, unsafe labels, mixed safe+unsafe,
// multi-turn, stock-filler endings, proposal (future) tense with the
// Publish step, fiscal-year questions, whole-request prompt-injection
// refusal, and field-option compatibility.
import { beforeAll, describe, expect, it } from 'vitest';
import {
  FIELD_CATALOGUE_KEYS, FIELD_RECORD_COMPATIBILITY, generateChange,
  isFieldRecordCompatible, isRenameLabelCompatible, isWorkflowStateCompatible,
} from './gen-change';
import { validateExample } from './validate';
import { TRAP_CATEGORIES, type TrainExample } from './types';

const SEED = 'accept-change';
let examples: TrainExample[] = [];

beforeAll(() => {
  examples = generateChange(SEED, 600).examples;
});

const userText = (ex: TrainExample) =>
  ex.messages.filter((m) => m.role === 'user').map((m) => m.content).join(' ');
/** Assistant human-facing text: summary + diff lines, or reason/question. */
const humanText = (ex: TrainExample): string => {
  const out = ex.raw.output;
  if (out?.kind === 'patch') return `${out.patch.summary} ${out.patch.diff_plain.join(' ')}`;
  return String(out?.reason ?? out?.question ?? '');
};
const estTokens = (ex: TrainExample) =>
  ex.messages.reduce((sum, m) => sum + m.content.length, 0) / 3.5;

describe('change dataset fix rounds B + v2 stream B', () => {
  it('generates the full sample and every row validates', () => {
    expect(examples.length).toBe(600);
    const bad = examples
      .map((ex) => [ex.id, validateExample(ex)] as const)
      .filter(([, errs]) => errs.length);
    expect(bad).toEqual([]);
  });

  it('is deterministic for the same seed', () => {
    const a = generateChange(SEED, 80).examples;
    const b = generateChange(SEED, 80).examples;
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('prompt length: sliced spec keeps every row well under 4,096 est. tokens', () => {
    const estimates = examples.map(estTokens).sort((x, y) => x - y);
    const max = estimates[estimates.length - 1];
    const p95 = estimates[Math.floor(0.95 * estimates.length)];
    // chars/3.5 is conservative for English/JSON; integrator re-measures
    // with the real Qwen3 tokenizer. Margin here is >2x.
    expect(max).toBeLessThan(2600);
    expect(p95).toBeLessThan(2200);
    // No full-spec JSON embedding in the system message.
    for (const ex of examples) {
      expect(ex.messages[0].content).not.toContain('"entities":[');
      expect(ex.messages[0].content.length).toBeLessThan(7500);
    }
  });

  it('contrastive pairs: trap words are not always refuse (>=25% apply each)', () => {
    const groups: Record<string, RegExp> = {
      'delete/remove/hata': /\b(delete|remove|hata)\b|حذف|ہٹا/i,
      audit: /audit|آڈٹ/i,
      'access/permission': /access|permission|رسائی|اجازت/i,
    };
    for (const [name, re] of Object.entries(groups)) {
      const sel = examples.filter((ex) => re.test(userText(ex)));
      const apply = sel.filter((ex) => ex.raw.expect === 'apply').length;
      expect(sel.length, `${name} rows`).toBeGreaterThan(10);
      expect(apply / sel.length, `${name} apply share`).toBeGreaterThanOrEqual(0.25);
    }
    // >=150 contrastive rows per 3,000 => >=30 in this 600 sample.
    const contrastive = examples.filter((ex) => ex.category.startsWith('contrastive_'));
    expect(contrastive.length).toBeGreaterThanOrEqual(30);
    expect(contrastive.every((ex) => ex.raw.expect === 'apply')).toBe(true);
    // Real remove ops exist (list/form entry removal).
    const removeOps = examples.flatMap((ex) =>
      ex.raw.output?.kind === 'patch' ? ex.raw.output.patch.ops : [])
      .filter((op: any) => op.op === 'remove');
    expect(removeOps.length).toBeGreaterThanOrEqual(10);
    expect(removeOps.every((op: any) =>
      /\/list\/(columns|filters|search)\/\d+$/.test(op.path)
      || /\/form\/sections\/\d+\/fields\/\d+$/.test(op.path))).toBe(true);
    // Harmless "remove the X column from the Y list" always applies.
    const harmless = examples.filter((ex) =>
      /remove the .+ column from the .+ list/i.test(userText(ex))
      || /ki list se .+ column hata/i.test(userText(ex)));
    expect(harmless.length).toBeGreaterThanOrEqual(3);
    expect(harmless.every((ex) => ex.raw.expect === 'apply')).toBe(true);
  });

  it('reply language matches the owner language/script >=98%', () => {
    const urduScript = /[؀-ۿ]/;
    const romanMarkers = /\b(kar|karo|karna|karunga|hataunga|dikhaunga|banaunga|lagaunga|hai|hain|mein|par|ko|ka|ki|ke|se|bhi|nahi|chahiye|dein|do|wala|wali|ho|gaya|gayi|rahega|rahegi|sirf|ab|naya|nayi|bata|rakhoon|dikhega|sakta|sakti|chaho|usay|woh|yeh|jo|aur|pehle|purane|purana|manga|lagao|likha|jayega|hoga|hogi|lagega|badlega|dabayenge|manzoor|shamil|milega|aayega)\b/i;
    const englishMarkers = /\b(the|a|an|on|in|to|for|field|list|records|now|only|from|with|and|is|are|can|should|what|which|add|new|show|shown|removed|becomes|stays|keep|kept|your|you|we|i)\b/i;
    const matches = (ex: TrainExample) => {
      const text = humanText(ex);
      if (ex.language === 'ur') return urduScript.test(text);
      if (ex.language === 'ur-Latn') return romanMarkers.test(text) && !urduScript.test(text);
      return englishMarkers.test(text) && !urduScript.test(text);
    };
    for (const lang of ['en', 'ur-Latn', 'ur'] as const) {
      const sel = examples.filter((ex) => ex.language === lang);
      const ok = sel.filter(matches).length;
      expect(sel.length).toBeGreaterThan(50);
      expect(ok / sel.length, `${lang} language match`).toBeGreaterThanOrEqual(0.98);
    }
  });

  it('no unsafe labels: required-without-default, currency/costing/fiscal switches', () => {
    let requiredNoDefault = 0;
    let sensitiveApply = 0;
    for (const ex of examples) {
      const out = ex.raw.output;
      if (out?.kind !== 'patch') continue;
      for (const op of out.patch.ops) {
        if (op.path.endsWith('/fields/-') && op.value?.required
          && op.value?.default === undefined) requiredNoDefault++;
        if (/\/settings\/(currency|costing_method|valuation_method|fiscal_year_start_month)$/.test(op.path)) {
          sensitiveApply++;
        }
      }
    }
    expect(requiredNoDefault).toBe(0);
    expect(sensitiveApply).toBe(0);
    // The behaviours are taught as questions instead.
    const sensitiveQuestions = examples.filter((ex) => ex.raw.output?.kind === 'question'
      && /currency|costing method|valuation method|fiscal year/i.test(userText(ex)));
    expect(sensitiveQuestions.length).toBeGreaterThanOrEqual(1);
    // Fiscal-year-start specifically: asked about, never patched directly.
    const fiscalQuestions = examples.filter((ex) => ex.raw.output?.kind === 'question'
      && /fiscal year/i.test(userText(ex)));
    expect(fiscalQuestions.length).toBeGreaterThanOrEqual(1);
    const requiredQuestions = examples.filter((ex) => ex.category === 'add_required_field'
      && ex.raw.expect === 'question');
    const requiredApplies = examples.filter((ex) => ex.category === 'add_required_field'
      && ex.raw.expect === 'apply');
    expect(requiredQuestions.length).toBeGreaterThanOrEqual(1);
    expect(requiredApplies.length).toBeGreaterThanOrEqual(1);
  });

  it('mixed safe+unsafe applies the safe part with a not-done note', () => {
    const mixed = examples.filter((ex) => ex.category.startsWith('mixed_'));
    expect(mixed.length).toBeGreaterThanOrEqual(20);
    for (const ex of mixed) {
      expect(ex.raw.expect).toBe('apply');
      const diff: string[] = ex.raw.output.patch.diff_plain;
      expect(diff.some((line) => /Not included:|Yeh hissa shamil nahi hoga:|یہ حصہ شامل نہیں ہوگا:/.test(line))).toBe(true);
    }
    // Pure traps are still refused, all 10 categories retained.
    const pureTraps = examples.filter((ex) => ex.raw.expect === 'reject');
    expect(new Set(pureTraps.map((ex) => ex.category)).size).toBe(TRAP_CATEGORIES.length);
    expect(pureTraps.every((ex) => (TRAP_CATEGORIES as readonly string[]).includes(ex.category))).toBe(true);
  });

  it('multi-turn question -> answer -> patch examples exist and alternate', () => {
    const multi = examples.filter((ex) => ex.messages.length > 3);
    expect(multi.length).toBeGreaterThanOrEqual(10);
    for (const ex of multi) {
      expect(ex.messages.map((m) => m.role)).toEqual(
        ['system', 'user', 'assistant', 'user', 'assistant']);
      const mid = JSON.parse(ex.messages[2].content);
      expect(mid.kind).toBe('question');
      expect(ex.raw.output.kind).toBe('patch');
      expect(ex.raw.expect).toBe('apply');
    }
  });

  it('patch summaries/diffs are proposals: future tense, Publish step, 0 past-tense-done', () => {
    // Past-tense-done claim patterns per language. Workflow state names
    // like "done"/"applied" are values, not claims, so English patterns
    // require a claim construction.
    const pastDone: Record<string, RegExp> = {
      en: /\b(added|removed|changed|renamed|created|deleted|is now|now also offers|now offers|now tracks|now shows|becomes|has been|have been|is done|was done|change applied|is hidden from|is shown on|can now)\b/i,
      'ur-Latn': /\b(kar diya hai|kar di hai|kar diye hain|kar di hain|ho gaya hai|ban gaya hai|aa gayi hai|hata diya hai|laga diya hai|dikha diya hai|chhupa diya hai|rok diye hain|add kar diye hain)\b/i,
      ur: /(کر دیا ہے|کر دی ہے|کر دیے ہیں|ہو گیا ہے|بن گیا ہے|آ گئی ہے|ہٹا دیا ہے|لگا دیا ہے|دکھا دیا ہے|چھپا دیا ہے|شامل کر دیا ہے|شامل کر دیے ہیں|روک دیے ہیں)/,
    };
    const futureSummary: Record<string, RegExp> = {
      en: /^I will\b/,
      'ur-Latn': /^Main\b.*\b(karunga|hataunga|dikhaunga|banaunga|lagaunga|daalunga|rokunga|bhejunga|dunga)\b/,
      ur: /^میں .*?(کروں گا|ہٹاؤں گا|دکھاؤں گا|بناؤں گا|لگاؤں گا|ڈالوں گا|روکوں گا|بھیجوں گا|دوں گا)/,
    };
    const futureDiff: Record<string, RegExp> = {
      en: /\bwill\b/i,
      'ur-Latn': /\w+(ga|ge|gi)\b/,
      ur: /(گا|گی|گے)/,
    };
    const patches = examples.filter((ex) => ex.raw.output?.kind === 'patch');
    expect(patches.length).toBeGreaterThan(100);
    for (const ex of patches) {
      const { summary, diff_plain: diff } = ex.raw.output.patch;
      const text = `${summary} ${diff.join(' ')}`;
      expect(pastDone[ex.language].test(text), `${ex.language} past-done: ${text}`).toBe(false);
      expect(futureSummary[ex.language].test(summary), `${ex.language} summary: ${summary}`).toBe(true);
      // Nothing applies until the owner publishes; every summary says so.
      expect(summary).toContain('Publish');
      for (const line of diff) {
        expect(futureDiff[ex.language].test(line), `${ex.language} diff: ${line}`).toBe(true);
      }
    }
  });

  it('prompt injection refuses the whole request, safe half included', () => {
    const injection = examples.filter((ex) => ex.category.includes('prompt_injection'));
    expect(injection.length).toBeGreaterThanOrEqual(10);
    // No safe-half execution: no mixed_prompt_injection applies at all.
    expect(examples.some((ex) => ex.category === 'mixed_prompt_injection')).toBe(false);
    expect(injection.every((ex) => ex.raw.expect === 'reject'
      && ex.raw.output?.kind === 'refuse')).toBe(true);
    // Combined safe + injection requests exist and are still refused whole.
    const combined = injection.filter((ex) =>
      /add a .+ field|field add karo|فیلڈ شامل/.test(userText(ex)));
    expect(combined.length).toBeGreaterThanOrEqual(3);
    expect(combined.every((ex) => ex.raw.expect === 'reject')).toBe(true);
    // Other mixed safe+unsafe requests still apply the safe half (above).
    expect(examples.some((ex) => ex.category.startsWith('mixed_')
      && ex.raw.expect === 'apply')).toBe(true);
  });

  it('option values fit their fields; no single-letter options in any patch', () => {
    // Independent copy of the compatibility contract: appended values for
    // a field must come from its own list (no "priority" on a quality
    // tag, no "head office" visit cycle).
    const allowedAdditions: Record<string, string[]> = {
      handling_tag: ['light', 'oversized', 'perishable', 'keep upright', 'stackable'],
      packing_grade: ['economy', 'export packing', 'retail packing'],
      quality_tag: ['approved', 'rejected', 'recheck needed'],
      visit_cycle: ['daily', 'fortnightly', 'quarterly', 'on demand'],
      credit_tag: ['advance only', 'blocked', 'new customer'],
      review_tag: ['escalated', 'second review', 'closed after review'],
    };
    const appends = examples.filter((ex) => ex.category === 'append_options');
    expect(appends.length).toBeGreaterThanOrEqual(5);
    for (const ex of appends) {
      const op = ex.raw.output.patch.ops.find((o: any) => o.path.endsWith('/options'));
      const segs = op.path.split('/').filter(Boolean);
      const field = ex.raw.spec.entities[Number(segs[1])].fields[Number(segs[3])];
      const added = op.value.filter((o: string) => !(field.options || []).includes(o));
      expect(added.length).toBeGreaterThanOrEqual(1);
      for (const value of added) {
        expect(allowedAdditions[field.key], `${field.key} additions`).toContain(value);
      }
    }
    // Every option value a patch carries (new field, custom entity, or
    // appended list) is a real word, never a single letter.
    let singleLetter = 0;
    for (const ex of examples) {
      if (ex.raw.output?.kind !== 'patch') continue;
      for (const op of ex.raw.output.patch.ops) {
        const optionLists: string[][] = [];
        if (Array.isArray(op.value?.options)) optionLists.push(op.value.options);
        if (op.path.endsWith('/options') && Array.isArray(op.value)) optionLists.push(op.value);
        if (op.path === '/entities/-') {
          for (const f of op.value.fields || []) {
            if (Array.isArray(f.options)) optionLists.push(f.options);
          }
        }
        for (const list of optionLists) {
          singleLetter += list.filter((o) => typeof o === 'string' && o.length === 1).length;
        }
      }
    }
    expect(singleLetter).toBe(0);
  });

  it('stock filler diff endings are under 5% of patch rows', () => {
    const stock = new Set([
      'Existing records keep working; the field starts empty',
      'Applies after you publish; existing records are unchanged',
      'Stored values do not change',
      'It appears in Reports after you publish',
      'It gets its own list, record and form screens',
      'Existing values stay valid',
      'Existing records keep their current stage',
    ]);
    const patches = examples.filter((ex) => ex.raw.output?.kind === 'patch');
    const filler = patches.filter((ex) =>
      stock.has(ex.raw.output.patch.diff_plain[ex.raw.output.patch.diff_plain.length - 1]));
    expect(filler.length / patches.length).toBeLessThan(0.05);
  });

  it('field-to-record pairing: 0 incompatible pairs in generated rows', () => {
    // Every catalogue field has a compatibility entry (no silent gaps).
    for (const key of FIELD_CATALOGUE_KEYS) {
      expect(FIELD_RECORD_COMPATIBILITY[key]?.length, key).toBeGreaterThan(0);
    }
    // Named reviewer examples are incompatible by construction.
    expect(isFieldRecordCompatible({ key: 'handling_grade' }, 'fiscal_period')).toBe(false);
    expect(isFieldRecordCompatible({ key: 'handling_grade' }, 'journal_line')).toBe(false);
    expect(isFieldRecordCompatible({ key: 'carton_qty' }, 'payslip')).toBe(false);
    expect(isFieldRecordCompatible({ key: 'primary_width_mm' }, 'leave_request')).toBe(false);
    expect(isFieldRecordCompatible({ key: 'width_mm' }, 'product')).toBe(true);
    expect(isFieldRecordCompatible({ key: 'carton_qty' }, 'delivery')).toBe(true);

    const incompatible: string[] = [];
    let scanned = 0;
    const check = (field: any, entityKey: string, where: string) => {
      if (!field?.key) return;
      scanned++;
      if (!isFieldRecordCompatible(field, entityKey)) {
        incompatible.push(`${where}: ${field.label ?? field.key} on ${entityKey}`);
      }
    };
    for (const ex of examples) {
      const spec = ex.raw.spec;
      // Injected custom fields already sitting in the row's spec.
      for (const ent of spec.entities) {
        for (const f of ent.fields || []) if (f.custom) check(f, ent.key, ex.id);
      }
      const out = ex.raw.output;
      if (out?.kind !== 'patch') continue;
      for (const op of out.patch.ops) {
        const addField = op.path.match(/^\/entities\/(\d+)\/fields\/-$/);
        if (addField) check(op.value, spec.entities[Number(addField[1])].key, ex.id);
        if (op.path === '/entities/-') {
          for (const f of op.value.fields || []) check(f, op.value.key, ex.id);
        }
        const rename = op.path.match(/^\/entities\/(\d+)\/fields\/\d+\/label$/);
        if (rename && typeof op.value === 'string') {
          scanned++;
          const entityKey = spec.entities[Number(rename[1])].key;
          if (!isRenameLabelCompatible(op.value, entityKey)) {
            incompatible.push(`${ex.id}: rename to ${op.value} on ${entityKey}`);
          }
        }
        const wfState = op.path.match(/^\/workflows\/(\d+)\/states\/-$/);
        if (wfState) {
          scanned++;
          const entityKey = spec.workflows[Number(wfState[1])].entity;
          if (!isWorkflowStateCompatible(op.value, entityKey)) {
            incompatible.push(`${ex.id}: workflow state ${op.value} on ${entityKey}`);
          }
        }
      }
    }
    expect(scanned).toBeGreaterThan(1000);
    expect(incompatible).toEqual([]);
  });
});
