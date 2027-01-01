// Acceptance tests for the onboarding dialogue generator (FIX-D).
// Encodes the reviewer criteria on a generated 400-dialogue sample:
// no consecutive repeat question, owner answers the asked slot, question /
// opening / confidence diversity, realistic Roman Urdu (spelling variants,
// English code-mixing, typos, corrections, questions back, language
// switching), schema validity and the Urdu/Roman share. Alignment is read
// from raw.alignment (asked_slot vs answered_slots per turn).
import { describe, expect, it } from 'vitest';
import {
  ONBOARDING_ACK_BANK, ONBOARDING_QUESTION_BANK, generateOnboarding,
  type TurnAlignment,
} from './gen-onboarding';
import { validateExample } from './validate';
import {
  groundingTokens, tokenTraces, traceShare, validateGroundedProfile,
  validateGrounding,
} from './grounding';
import { DEFAULT_TRAIN_SEED } from './types';

const SAMPLE = generateOnboarding(DEFAULT_TRAIN_SEED, 400);
const EXAMPLES = SAMPLE.examples;
const ALIGNMENTS: TurnAlignment[][] = EXAMPLES.map((e) => e.raw.alignment);
const ALL_TURNS = ALIGNMENTS.flat();
const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;

/** English loanwords owners code-mix into Roman Urdu. */
const ENGLISH_LEXICON = new Set(
  ('shop stock sales staff system business counter customers customer suppliers '
    + 'products services service online order orders payment credit cash warehouse '
    + 'factory office team payroll salary salaries register billing invoice invoices '
    + 'delivery warranty regular wholesale retail general store medical items location '
    + 'city name mobile app data backup report reports daily fast rush time record '
    + 'alert best user password print accounts computer software price training support '
    + 'users account sync internet').split(' '),
);

function romanOwnerTokens(): string[] {
  const tokens: string[] = [];
  EXAMPLES.forEach((ex, i) => {
    const userTurns = ex.messages.filter((m) => m.role === 'user');
    ALIGNMENTS[i].forEach((a, t) => {
      if (a.owner_language !== 'ur-Latn') return;
      tokens.push(...userTurns[t].content.toLowerCase()
        .replace(/[^a-z\s-]/g, ' ').split(/\s+/).filter(Boolean));
    });
  });
  return tokens;
}

describe('onboarding acceptance: shape and validity', () => {
  it('generates the sample (only grounding drops allowed), all schema-valid', () => {
    expect(SAMPLE.attempted).toBe(400);
    // Grounding gate may drop ~0.1-0.3% (untraceable typo'd facts) — never
    // invent to fill the count.
    expect(EXAMPLES.length).toBeGreaterThanOrEqual(396);
    for (const reason of Object.keys(SAMPLE.dropped)) {
      expect(reason.startsWith('grounding_failed:')).toBe(true);
    }
    const bad = EXAMPLES.map((e) => [e.id, validateExample(e)] as const)
      .filter(([, errs]) => errs.length);
    expect(bad).toEqual([]);
  });

  it('keeps ~60% Urdu/Roman dialogues (>=30% required)', () => {
    const urdu = EXAMPLES.filter((e) => e.language !== 'en').length;
    expect(urdu / EXAMPLES.length).toBeGreaterThanOrEqual(0.3);
    expect(urdu / EXAMPLES.length).toBeGreaterThanOrEqual(0.5);
    expect(urdu / EXAMPLES.length).toBeLessThanOrEqual(0.7);
  });

  it('every dialogue finishes done, complete, matching gold type/city/staff', () => {
    for (const ex of EXAMPLES) {
      const turns = ex.raw.output.turns;
      const last = turns[turns.length - 1];
      expect(last.done).toBe(true);
      expect(last.missing_slots).toEqual([]);
      expect(turns.length).toBeGreaterThanOrEqual(4);
      expect(turns.length).toBeLessThanOrEqual(14);
      const gold = ex.raw.input.gold_profile;
      expect(ex.raw.final_profile.business_type).toBe(gold.business_type);
      expect(ex.raw.final_profile.city).toBe(gold.city);
      expect(ex.raw.final_profile.staff_count).toBe(gold.staff_count);
    }
    const lengths = EXAMPLES.map((e) => e.raw.output.turns.length).sort((a, b) => a - b);
    expect(lengths[Math.floor(lengths.length / 2)]).toBeLessThanOrEqual(9);
  });

  it('is deterministic for a seed and differs across seeds', () => {
    const a = generateOnboarding('accept-det', 60).examples;
    const b = generateOnboarding('accept-det', 60).examples;
    const c = generateOnboarding('accept-det-x', 60).examples;
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(c));
  });
});

describe('onboarding acceptance: question discipline', () => {
  it('never asks the same question (or slot) twice consecutively', () => {
    let repeats = 0;
    for (const alignment of ALIGNMENTS) {
      const seen = new Set<string>();
      for (let t = 0; t < alignment.length; t++) {
        const cur = alignment[t];
        if (cur.question) {
          // No question text is ever reused inside one dialogue.
          expect(seen.has(cur.question)).toBe(false);
          seen.add(cur.question);
        }
        if (t === 0) continue;
        const prev = alignment[t - 1];
        if (cur.question && prev.question === cur.question) repeats++;
        if (cur.question_slot && prev.question_slot === cur.question_slot) repeats++;
      }
    }
    expect(repeats).toBe(0);
  });

  it('owner answers the asked slot >=95% of the time (deflections move on)', () => {
    const answerTurns = ALL_TURNS.filter((a) => a.on_topic !== null);
    const onTopic = answerTurns.filter((a) => a.on_topic).length;
    expect(onTopic / answerTurns.length).toBeGreaterThanOrEqual(0.95);
    // Deflection exists (realism) but stays occasional.
    const deflections = ALL_TURNS.filter((a) => a.deflection).length;
    expect(deflections).toBeGreaterThan(0);
    expect(deflections / answerTurns.length).toBeLessThan(0.05);
    // A deflected slot is revisited later, never immediately re-asked.
    for (const alignment of ALIGNMENTS) {
      alignment.forEach((a, t) => {
        if (!a.deflection || !a.asked_slot) return;
        expect(alignment[t].question_slot).not.toBe(a.asked_slot);
        const revisited = alignment.slice(t + 1)
          .some((later) => later.question_slot === a.asked_slot
            || later.answered_slots.includes(a.asked_slot!));
        expect(revisited).toBe(true);
      });
    }
  });

  it('has >=100 distinct questions and >=20 distinct openings in sample', () => {
    const questions = new Set(ALL_TURNS.map((a) => a.question).filter(Boolean));
    expect(questions.size).toBeGreaterThanOrEqual(100);
    for (const lang of ['en', 'ur', 'ur-Latn'] as const) {
      const perLang = new Set(ALL_TURNS
        .filter((a) => a.agent_language === lang && a.question)
        .map((a) => a.question));
      expect(perLang.size).toBeGreaterThanOrEqual(30);
    }
    const openings = new Set(ALL_TURNS.map((a) => a.opening));
    expect(openings.size).toBeGreaterThanOrEqual(20);
    // The banks themselves carry the diversity (not fact interpolation).
    const bankQuestions = Object.values(ONBOARDING_QUESTION_BANK)
      .flatMap((tri) => Object.values(tri).flat());
    expect(new Set(bankQuestions).size).toBeGreaterThanOrEqual(100);
    const bankAcks = Object.values(ONBOARDING_ACK_BANK).flat();
    expect(new Set(bankAcks).size).toBeGreaterThanOrEqual(20);
  });

  it('confidence is spread out and calibrated by answer clarity', () => {
    const values = ALL_TURNS.flatMap((a) => Object.values(a.confidence));
    expect(new Set(values).size).toBeGreaterThanOrEqual(20);
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(0.5);
      expect(v).toBeLessThanOrEqual(1);
    }
    const mean = (clarity: string) => {
      const xs = ALL_TURNS.filter((a) => a.clarity === clarity)
        .flatMap((a) => Object.values(a.confidence));
      expect(xs.length).toBeGreaterThan(0);
      return xs.reduce((s, x) => s + x, 0) / xs.length;
    };
    expect(mean('hedged')).toBeLessThan(mean('terse'));
    expect(mean('terse')).toBeLessThan(mean('clear'));
    expect(mean('corrected')).toBeLessThan(mean('clear'));
  });
});

describe('onboarding acceptance: realistic owner language', () => {
  it('Roman Urdu uses spelling variants (hy/nhi/krte/kia all present)', () => {
    const tokens = romanOwnerTokens();
    const count = (w: string) => tokens.filter((t) => t === w).length;
    for (const variant of ['hy', 'nhi', 'krte', 'kia', 'chahye']) {
      expect(count(variant), variant).toBeGreaterThan(0);
    }
    // Standard spellings still dominate; variants are a realistic minority.
    expect(count('hai')).toBeGreaterThan(count('hy'));
    expect(count('nahi')).toBeGreaterThan(count('nhi'));
    expect(count('hy') / Math.max(1, count('hai') + count('hy'))).toBeGreaterThan(0.05);
  });

  it('Roman rows code-mix English at 10-25% of tokens', () => {
    const tokens = romanOwnerTokens();
    expect(tokens.length).toBeGreaterThan(1000);
    const english = tokens.filter((t) => ENGLISH_LEXICON.has(t)).length;
    const share = english / tokens.length;
    expect(share).toBeGreaterThanOrEqual(0.1);
    expect(share).toBeLessThanOrEqual(0.25);
  });

  it('typos, corrections and questions back all occur at realistic rates', () => {
    const typoRate = ALL_TURNS.filter((a) => a.typo).length / ALL_TURNS.length;
    expect(typoRate).toBeGreaterThan(0.03);
    expect(typoRate).toBeLessThan(0.15);
    const dialogueRate = (flag: 'correction' | 'question_back') =>
      ALIGNMENTS.filter((al) => al.some((a) => a[flag])).length / ALIGNMENTS.length;
    expect(dialogueRate('correction')).toBeGreaterThanOrEqual(0.1);
    expect(dialogueRate('question_back')).toBeGreaterThanOrEqual(0.1);
  });

  it('language switches mid-dialogue and the agent follows the owner', () => {
    const switched = ALIGNMENTS.filter(
      (al) => new Set(al.map((a) => a.owner_language)).size > 1,
    );
    expect(switched.length / ALIGNMENTS.length).toBeGreaterThanOrEqual(0.05);
    expect(switched.length / ALIGNMENTS.length).toBeLessThanOrEqual(0.25);
    // Agent language matches the owner's current language every turn, and
    // the reply script agrees (Urdu script iff agent_language is ur).
    EXAMPLES.forEach((ex, i) => {
      const assistantTurns = ex.raw.output.turns;
      ALIGNMENTS[i].forEach((a, t) => {
        expect(a.agent_language).toBe(a.owner_language);
        const reply: string = assistantTurns[t].reply;
        if (a.agent_language === 'ur') expect(ARABIC.test(reply)).toBe(true);
        else expect(ARABIC.test(reply)).toBe(false);
      });
    });
  });
});

describe('onboarding acceptance: grounding (label from owner turns only)', () => {
  const ownerTurns = (ex: (typeof EXAMPLES)[number]) =>
    ex.messages.filter((m) => m.role === 'user').map((m) => m.content);
  const painTurnLanguage = (i: number) => {
    const turn = ALIGNMENTS[i].findIndex((a) => a.answered_slots.includes('pain_points'));
    return ALIGNMENTS[i][turn]?.owner_language;
  };

  it('every turn update and final profile passes the grounding validator', () => {
    EXAMPLES.forEach((ex, i) => {
      const owners = ownerTurns(ex);
      const perTurn = validateGrounding(
        owners, ex.raw.output.turns.map((t: any) => t.profile_update),
      );
      expect(perTurn.errors, ex.id).toEqual([]);
      const final = validateGroundedProfile(
        owners.join(' '), ex.raw.final_profile, owners.join(' '),
      );
      expect(final.errors, ex.id).toEqual([]);
      void i;
    });
  });

  it('invented-location share is 0: location names use owner words only', () => {
    let total = 0; let invented = 0;
    for (const ex of EXAMPLES) {
      const ownerTokens = new Set(groundingTokens(ownerTurns(ex).join(' ')));
      for (const loc of ex.raw.final_profile.locations ?? []) {
        total++;
        const name = String(loc.name).replace(/\s+\d+$/, '');
        const untraced = groundingTokens(name)
          .filter((t) => !tokenTraces(t, ownerTokens));
        if (untraced.length) invented++;
      }
    }
    expect(total).toBeGreaterThan(400);
    expect(invented).toBe(0);
    expect(invented / total).toBe(0);
  });

  it('English pain points in Urdu/Roman dialogues are 0; pain count <= stated', () => {
    let urduRoman = 0; let englishPain = 0;
    EXAMPLES.forEach((ex, i) => {
      const lang = painTurnLanguage(i);
      const pains: string[] = ex.raw.final_profile.pain_points ?? [];
      expect(pains.length).toBeGreaterThanOrEqual(1);
      expect(pains.length).toBeLessThanOrEqual(2);
      if (lang === 'en') return;
      urduRoman++;
      for (const pain of pains) {
        // Urdu-script owner => Urdu-script pain. Roman owner => the pain
        // traces token-wise to the owner's Roman statement (an English
        // label sentence cannot), and carries no English function words.
        if (lang === 'ur' && !ARABIC.test(pain)) englishPain++;
        if (lang === 'ur-Latn'
          && /\b(the|never|always|only|every|month end|is wrong|are wrong)\b/i.test(pain)
          && traceShare(pain, new Set(groundingTokens(ownerTurns(ex).join(' ')))) < 0.6) {
          englishPain++;
        }
      }
      // Count <= stated: each label pain matches a distinct owner
      // sentence (validator), so extra invented pains cannot hide.
      const owners = ownerTurns(ex);
      const check = validateGroundedProfile(
        owners.join(' '), { pain_points: pains }, owners.join(' '),
      );
      expect(check.errors, ex.id).toEqual([]);
    });
    expect(urduRoman).toBeGreaterThan(150);
    expect(englishPain).toBe(0);
  });

  it('industry is exactly as stated: every industry token traces to owner', () => {
    let checked = 0;
    for (const ex of EXAMPLES) {
      const industry = ex.raw.final_profile.industry;
      expect(typeof industry).toBe('string');
      const ownerTokens = new Set(groundingTokens(ownerTurns(ex).join(' ')));
      expect(traceShare(industry, ownerTokens), `${ex.id}: ${industry}`).toBe(1);
      checked++;
    }
    expect(checked).toBe(EXAMPLES.length);
  });

  it('stock "masla yeh hai" opener <2% of owner turns, openers varied', () => {
    const openers = new Map<string, number>();
    let ownerTurnCount = 0;
    // Exact stock phrase in each language/script, anywhere in the turn
    // (not just as a prefix): Roman, Urdu script and the English template.
    const stock: Record<string, { re: RegExp; turns: number; hits: number }> = {
      'ur-Latn': { re: /masla yeh hai/i, turns: 0, hits: 0 },
      ur: { re: /مسئلہ یہ ہے/, turns: 0, hits: 0 },
      en: { re: /problem is this/i, turns: 0, hits: 0 },
    };
    let stockTotal = 0;
    for (const ex of EXAMPLES) {
      for (const turn of ownerTurns(ex)) {
        ownerTurnCount++;
        const opener = turn.trim().split(/\s+/).slice(0, 4).join(' ').toLowerCase();
        openers.set(opener, (openers.get(opener) ?? 0) + 1);
        const bucket = stock[ex.language];
        if (bucket) {
          bucket.turns++;
          if (bucket.re.test(turn)) { bucket.hits++; stockTotal++; }
        }
      }
    }
    const top = Math.max(...openers.values());
    expect(top / ownerTurnCount).toBeLessThan(0.05);
    // <2% overall and within each language's owner turns.
    expect(stockTotal / ownerTurnCount).toBeLessThan(0.02);
    for (const [lang, b] of Object.entries(stock)) {
      expect(b.turns, lang).toBeGreaterThan(100);
      expect(b.hits / b.turns, `${lang} stock opener share`).toBeLessThan(0.02);
    }
    // Varied openers: hundreds of distinct 4-word openings in the sample.
    expect(openers.size).toBeGreaterThan(300);
  });

  it('grounding validator rejects planted invented facts', () => {
    // Reviewer example: owner states two places in Multan, shop + godown.
    const urduOwner = 'کل 2 جگہیں ہیں ملتان میں: دکان اور گودام۔ '
      + 'ادھار کا حساب نوٹ بک میں ہے، مسئلہ ہوتا ہے۔';
    const grounded = validateGroundedProfile(urduOwner, {
      city: 'Multan', country: 'PK', currency: 'PKR',
      locations: [
        { name: 'ملتان دکان', kind: 'store' },
        { name: 'ملتان گودام', kind: 'warehouse' },
      ],
      pain_points: ['ادھار کا حساب نوٹ بک میں ہے، مسئلہ ہوتا ہے۔'],
    });
    expect(grounded.errors).toEqual([]);

    const planted: [string, Record<string, any>][] = [
      // Invented neighbourhoods in location names.
      [urduOwner, {
        locations: [
          { name: 'Shah Rukn-e-Alam store', kind: 'store' },
          { name: 'Bosan Road godown', kind: 'warehouse' },
        ],
      }],
      // English pain point in an Urdu dialogue.
      [urduOwner, { pain_points: ['udhaar khata is maintained in a notebook'] }],
      // More pain points than the owner stated.
      [urduOwner, {
        pain_points: [
          'ادھار کا حساب نوٹ بک میں ہے، مسئلہ ہوتا ہے۔',
          'اسٹاک کی گنتی غلط نکلتی ہے ہر مہینے۔',
          'بلنگ سست ہے، گاہک رک جاتے ہیں۔',
        ],
      }],
      // Industry detail the owner never said.
      ['Hello, I run an auto parts shop in Lahore.',
        { industry: 'tractor parts', business_type: 'retail' }],
      ['Hello, we run a medical store in Karachi.',
        { industry: 'herbal and unani medicines', business_type: 'pharmacy' }],
      ['Hum dawai ki dukaan chalate hain Multan mein.',
        { industry: 'herbal and unani medicines' }],
      // Name, city, counts and amounts never stated.
      ['Hello, I run a shop in Lahore with 5 staff.',
        { business_name: 'Golden Traders', city: 'Karachi', staff_count: 50 }],
      ['5 lakh se upar ki khareed main khud approve karta hoon.',
        { special_rules: ['POs above PKR 5,000,000 need owner approval'] }],
      // Location count beyond what was stated.
      ['Total 2 jagah hain Multan mein: dukaan aur godam.',
        {
          locations: [
            { name: 'Multan dukaan', kind: 'store' },
            { name: 'Multan godam', kind: 'warehouse' },
            { name: 'Multan office', kind: 'office' },
          ],
        }],
    ];
    for (const [owner, profile] of planted) {
      const result = validateGroundedProfile(owner, profile, owner);
      expect(result.ok, JSON.stringify(profile)).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    }
    // The grounded versions of the industry examples pass.
    expect(validateGroundedProfile(
      'Hello, I run an auto parts shop in Lahore.',
      { industry: 'auto parts shop', business_type: 'retail' },
    ).errors).toEqual([]);
    expect(validateGroundedProfile(
      'Hum dawai ki dukaan chalate hain Multan mein.',
      { industry: 'dawai ki dukaan', business_type: 'pharmacy', city: 'Multan' },
    ).errors).toEqual([]);
  });
});
