// Onboarding training data (docs/06 \u00a72, \u00a78): a synthetic gold profile is
// turned into a genuine slot-filling dialogue. The agent asks ONE missing
// slot per turn from a varied question bank (never repeating a question
// consecutively; a deflected slot is parked and revisited rephrased), the
// simulated owner answers the asked slot \u2014 occasionally deflecting, asking
// a question back, correcting themselves, hedging, answering tersely, or
// volunteering an extra fact \u2014 and profile_update carries exactly the gold
// facts stated that turn, with confidence calibrated by answer clarity.
// English / Urdu script / Roman Urdu (realistic Roman spelling variants,
// English code-mixing, typos, mid-dialogue language switching with the
// agent following the owner). See FIX-D-onboarding.md for before/after.
//
// GROUNDING (v2 stream A): the label is built ONLY from owner turns.
// Every fact function records, in a per-dialogue ledger, the exact
// profile fragment its chosen owner phrase states (pain clauses in the
// owner's language, location names from the owner's kind/city words,
// industry = the type phrase the owner said, channels/projects/etc.
// only when a sentence stating them was included). profile_update is
// assembled from that ledger, never from the hidden generator profile,
// and validateGrounding (grounding.ts) re-checks every turn's update
// against the owner text; failures are dropped.
import { REQUIRED_SLOTS, mergeProfile } from '../../agents/src/onboarding';
import { OnboardTurnSchema } from '../../schemas/src/index';
import { chance, int, pick, rngFor, shuffle, type Rng } from './prng';
import { onboardingSystemPrompt } from './prompts';
import { validateGrounding } from './grounding';
import type { GenResult, Language, TrainExample } from './types';
import {
  BUSINESS_TYPE_LABELS, OWNER_NAMES, OWNER_NAMES_UR, generateProfile,
  type BusinessTypeLabel, type GeneratedProfile,
} from './gen-profiles';

const fmt = (n: number) => n.toLocaleString('en-US');
type Tri = Record<Language, string[]>;

/** Fragments the owner has actually stated, keyed by slot. */
type StatedLedger = Record<string, Record<string, any>>;
function record(
  ledger: StatedLedger | undefined, slot: string, fragment: Record<string, any>,
): void {
  if (ledger) ledger[slot] = fragment;
}
/** Industry label = the type phrase as stated, article stripped. */
const industryOf = (phrase: string) => phrase.replace(/^(a|an)\s+/i, '');
function recordType(
  ledger: StatedLedger | undefined, gen: GeneratedProfile, phrase: string,
): void {
  record(ledger, 'business_type', {
    business_type: gen.profile.business_type, industry: industryOf(phrase),
  });
}
function recordCity(ledger: StatedLedger | undefined, gen: GeneratedProfile): void {
  // Country/currency are gazetteer derivations from the stated city
  // (grounding.ts verifies the mapping), not invented facts.
  record(ledger, 'city', {
    city: gen.profile.city, country: gen.profile.country,
    currency: gen.profile.currency,
  });
}

// ------------------------------------------------------------ type phrase
function typePhrase(label: BusinessTypeLabel, industry: string, lang: Language, rng: Rng): string {
  const ind = industry.toLowerCase();
  const table: Record<string, Tri> = {
    retail: {
      en: ['a retail shop', 'a general store', 'a small retail store'],
      'ur-Latn': ['retail ki dukaan', 'general store', 'chhoti si dukaan'],
      ur: ['ریٹیل کی دکان', 'جنرل اسٹور', 'چھوٹی سی دکان'],
    },
    pharmacy: {
      en: ['a pharmacy', 'a medical store'],
      'ur-Latn': ['pharmacy', 'dawai ki dukaan'],
      ur: ['فارمیسی', 'دوائی کی دکان'],
    },
    wholesale: {
      en: ['a wholesale business', 'a wholesale trading business'],
      'ur-Latn': ['thok ka kaam', 'wholesale ka business'],
      ur: ['تھوک کا کاروبار'],
    },
    'textile mill': {
      en: ['a textile mill'],
      'ur-Latn': ['textile mill', 'kapas se dhaaga banane wali mill'],
      ur: ['ٹیکسٹائل مل', 'کپاس سے دھاگہ بنانے والی مل'],
    },
    garment: {
      en: ['a garment factory', 'a stitching unit', 'a hosiery unit'],
      'ur-Latn': ['garments ki factory', 'silai ka kaam', 'hosiery ka kaam'],
      ur: ['سلائی کا کاروبار', 'سلائی اور ہوزری کا کام'],
    },
    'food processing': {
      en: ind.includes('flour') ? ['a flour mill', 'a food processing unit'] : ['a food processing unit', 'a foods business'],
      'ur-Latn': ['food processing ka kaam', 'food processing ki factory'],
      ur: ind.includes('flour') ? ['آٹا بنانے والی مل', 'فوڈ پروسیسنگ کا کام'] : ['فوڈ پروسیسنگ کا کام'],
    },
    restaurant: {
      en: ind.includes('bakery') ? ['a bakery and cafe', 'a restaurant'] : ['a restaurant', 'a cafe', 'a dhaba'],
      'ur-Latn': ['restaurant', 'khana khilane ka restaurant', 'cafe'],
      ur: ['ریسٹورنٹ', 'کھانا کھلانے کا ہوٹل'],
    },
    distribution: {
      en: ['a distribution business'],
      'ur-Latn': ['distribution ka kaam'],
      ur: ['ڈسٹری بیوشن کا کاروبار'],
    },
    'construction contractor': {
      en: ['a construction company', 'a contractors firm'],
      'ur-Latn': ['construction ka kaam', 'thekedaari ka kaam'],
      ur: ['ٹھیکیداری کا کاروبار'],
    },
    'services agency': {
      en: ['a services agency'], 'ur-Latn': ['services agency'], ur: ['خدمات کی ایجنسی'],
    },
    'auto parts': {
      en: ['an auto parts shop', 'a spare parts store'],
      'ur-Latn': ['auto parts ki dukaan', 'spare parts ki dukaan'],
      ur: ['گاڑیوں کے پرزے کی دکان'],
    },
    furniture: {
      en: ['a furniture business', 'a furniture showroom'],
      'ur-Latn': ['furniture ka kaam', 'furniture ki dukaan'],
      ur: ['فرنیچر کا کاروبار'],
    },
  };
  if (label === 'retail') {
    const byInd: [string, Tri][] = [
      ['grocery', { en: ['a grocery store', 'a kiryana store'], 'ur-Latn': ['kiryana ki dukaan'], ur: ['کریانہ کی دکان'] }],
      ['electronics', { en: ['an electronics shop'], 'ur-Latn': ['electronics ki dukaan'], ur: ['الیکٹرانکس کی دکان'] }],
      ['clothing', { en: ['a clothing shop'], 'ur-Latn': ['kapron ki dukaan'], ur: ['کپڑوں کی دکان'] }],
      ['hardware', { en: ['a hardware store'], 'ur-Latn': ['hardware ki dukaan'], ur: ['ہارڈویئر کی دکان'] }],
      ['cosmetics', { en: ['a cosmetics shop'], 'ur-Latn': ['cosmetics ki dukaan'], ur: ['کاسمیٹکس کی دکان'] }],
      ['stationery', { en: ['a stationery shop'], 'ur-Latn': ['stationery ki dukaan'], ur: ['اسٹیشنری کی دکان'] }],
      ['mobile', { en: ['a mobile accessories shop'], 'ur-Latn': ['mobile accessories ki dukaan'], ur: ['موبائل لوازمات کی دکان'] }],
      ['shoes', { en: ['a shoe shop'], 'ur-Latn': ['jooton ki dukaan'], ur: ['جوتوں کی دکان'] }],
      ['appliances', { en: ['a home appliances store'], 'ur-Latn': ['home appliances ki dukaan'], ur: ['گھریلو آلات کی دکان'] }],
    ];
    for (const [key, tri] of byInd) if (ind.includes(key)) return pick(rng, tri[lang]);
  }
  if (label === 'services agency') {
    const byInd: [string, Tri][] = [
      ['digital', { en: ['a digital marketing agency'], 'ur-Latn': ['digital marketing agency'], ur: ['ڈیجیٹل مارکیٹنگ کی خدمات والی ایجنسی'] }],
      ['software', { en: ['a software services company'], 'ur-Latn': ['software services ka kaam'], ur: ['سافٹ ویئر سروسز کا کام'] }],
      ['accounting', { en: ['an accounting services firm'], 'ur-Latn': ['accounting services ka kaam'], ur: ['اکاؤنٹنگ خدمات کا کام'] }],
      ['salon', { en: ['a salon'], 'ur-Latn': ['salon'], ur: ['سیلون کی خدمات'] }],
      ['clinic', { en: ['a clinic'], 'ur-Latn': ['clinic'], ur: ['کلینک کی خدمات'] }],
      ['repair', { en: ['a repair services business'], 'ur-Latn': ['repair service ka kaam'], ur: ['درستگی کی خدمات کا کام'] }],
      ['design', { en: ['a design studio'], 'ur-Latn': ['design studio'], ur: ['ڈیزائن کی خدمات کا اسٹوڈیو'] }],
      ['logistics', { en: ['a logistics services company'], 'ur-Latn': ['logistics services ka kaam'], ur: ['لاجسٹک خدمات کا کام'] }],
    ];
    for (const [key, tri] of byInd) if (ind.includes(key)) return pick(rng, tri[lang]);
  }
  return pick(rng, table[label][lang]);
}

// --------------------------------------------------------------- numbers
const NUM_WORDS: Record<Language, Record<number, string>> = {
  en: { 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten', 15: 'fifteen', 20: 'twenty', 30: 'thirty', 40: 'forty', 50: 'fifty', 60: 'sixty', 80: 'eighty', 100: 'one hundred' },
  'ur-Latn': { 1: 'ek', 2: 'do', 3: 'teen', 4: 'chaar', 5: 'paanch', 6: 'chhe', 7: 'saat', 8: 'aath', 9: 'nau', 10: 'das', 11: 'gyarah', 12: 'barah', 15: 'pandrah', 20: 'bees', 30: 'tees', 40: 'chalees', 50: 'pachaas', 60: 'saath', 70: 'sattar', 80: 'assi', 90: 'nabbe', 100: 'sau' },
  ur: { 1: 'ایک', 2: 'دو', 3: 'تین', 4: 'چار', 5: 'پانچ', 6: 'چھ', 7: 'سات', 8: 'آٹھ', 9: 'نو', 10: 'دس', 20: 'بیس', 30: 'تیس', 40: 'چالیس', 50: 'پچاس', 100: 'سو' },
};

function staffText(rng: Rng, lang: Language, staff: number): string {
  const word = NUM_WORDS[lang][staff];
  const useWord = !!word && chance(rng, 0.3);
  const n = useWord ? word : String(staff);
  const variants: Tri = {
    // Number-words only parse next to staff/employees/workers in English
    // ("five people" is invisible to the extractor); digits parse anywhere.
    en: useWord
      ? [`We have ${n} staff.`, `Our team is ${n} employees.`, `There are ${n} workers with us.`]
      : [`We have ${n} staff.`, `${n} people work with us.`, `Our team is ${n} employees.`, `There are ${n} workers with us.`, `Staff strength is ${n} people.`],
    'ur-Latn': [`Hamare saath ${n} log kaam karte hain.`, `${n} mulazim hain hamare paas.`, `Team mein ${n} banday hain, sab kaam karte hain.`, `Kul ${n} log hain hamari team mein.`],
    ur: [`ہمارے ساتھ ${n} ملازم کام کرتے ہیں۔`, `${n} لوگ ہمارے پاس کام کرتے ہیں۔`, `ہماری ٹیم میں کل ${n} ملازم ہیں۔`],
  };
  // Word forms only parse next to a staff noun; "team is five employees"
  // and "five people" both qualify, as do the Roman/Urdu variants above.
  return pick(rng, variants[lang]);
}

// ----------------------------------------------------------------- facts
function introFact(
  gen: GeneratedProfile, lang: Language, rng: Rng, ledger?: StatedLedger,
): string {
  const p = gen.profile;
  const name = p.business_name;
  const type = typePhrase(gen.label, p.industry ?? '', lang, rng);
  const city = gen.city.name;
  const cityUr = gen.city.ur;
  const owner = pick(rng, OWNER_NAMES);
  const ownerUr = pick(rng, OWNER_NAMES_UR);
  const variants: Tri = {
    en: [
      `Hello, I run ${name}, ${type} in ${city}.`,
      `We run ${name}. It is ${type} based in ${city}.`,
      `Assalam o alaikum, I own ${name}, ${type} in ${city}.`,
      `My name is ${owner}. We run ${name}, ${type} in ${city}.`,
      `The name of my business is ${name}. We are ${type} in ${city}.`,
      `I am ${owner}, and I run ${name} in ${city}. It is ${type}.`,
    ],
    'ur-Latn': [
      `Assalam o alaikum, hamari ${city} mein ${type} hai, naam ${name} hai.`,
      `Mera naam ${owner} hai. ${city} mein hamari ${type} hai, business ka naam ${name} hai.`,
      `Hum ${city} mein ${type} chalate hain, business ka naam ${name} hai.`,
      `${city} mein hamari ${type} hai, naam ${name} hai.`,
      `Ji, main ${owner} hoon. Business ka naam ${name} hai aur hum ${city} mein ${type} chalate hain.`,
    ],
    ur: [
      `السلام علیکم، ہمارا کاروبار ${name} ہے اور یہ ${cityUr} میں ${type} ہے۔`,
      `میرا نام ${ownerUr} ہے۔ کاروبار کا نام ${name} ہے، ${cityUr} میں ${type} ہے۔`,
      `ہم ${cityUr} میں ${type} چلاتے ہیں۔ کاروبار کا نام ${name} ہے۔`,
      `${cityUr} میں ہماری ${type} ہے، کاروبار کا نام ${name} ہے۔`,
    ],
  };
  recordType(ledger, gen, type);
  recordCity(ledger, gen);
  record(ledger, 'business_name', { business_name: name });
  return pick(rng, variants[lang]);
}

function sellsFact(
  gen: GeneratedProfile, lang: Language, rng: Rng, ledger?: StatedLedger,
): string {
  const p = gen.profile;
  const sells = p.sells;
  let base: string;
  if (sells.includes('products') && sells.includes('services')) {
    base = pick(rng, {
      en: ['We sell both products and services.', 'Products and services, both are sold here.'],
      'ur-Latn': ['Hum samaan bhi bechte hain aur services bhi dete hain.', 'Samaan aur services dono chalte hain hamare yahan.'],
      ur: ['ہم سامان بھی بیچتے ہیں اور خدمات بھی دیتے ہیں۔', 'سامان اور خدمات دونوں چلتے ہیں ہمارے یہاں۔'],
    }[lang]);
  } else if (sells.includes('services')) {
    base = pick(rng, {
      en: ['We provide services to our clients.', 'We sell services only, no products.', 'Ours is a services-only setup for clients.'],
      'ur-Latn': ['Hum services dete hain apne clients ko.', 'Sirf services dete hain, samaan nahi bechte.', 'Hamara kaam sirf services ka hai.'],
      ur: ['ہم اپنے گاہکوں کو خدمات دیتے ہیں۔', 'صرف خدمات دیتے ہیں، سامان نہیں بیچتے۔', 'ہمارا کام صرف خدمات کا ہے۔'],
    }[lang]);
  } else {
    base = pick(rng, {
      en: ['We sell products to our customers.', 'We only sell products, no services.', 'Products are what we sell, nothing else.'],
      'ur-Latn': ['Hum samaan bechte hain gahakon ko.', 'Sirf samaan bechte hain, services nahi dete.', 'Hamare yahan samaan hi bikta hai.'],
      ur: ['ہم گاہکوں کو سامان بیچتے ہیں۔', 'صرف سامان بیچتے ہیں، خدمات نہیں دیتے۔', 'ہمارے یہاں سامان ہی بکتا ہے۔'],
    }[lang]);
  }
  const channelPhrases: Record<string, Tri> = {
    wholesale: {
      en: ['Most sales are wholesale.', 'Wholesale buyers take most of it.'],
      'ur-Latn': ['Zyada tar thok par bechte hain.', 'Thok wale gahak zyada hain hamare.'],
      ur: ['زیادہ تر تھوک پر بیچتے ہیں۔', 'تھوک والے گاہک زیادہ ہیں ہمارے۔'],
    },
    online: {
      en: ['We also sell online.', 'Online orders come in as well.'],
      'ur-Latn': ['Online bhi bechte hain hum.', 'Online order bhi aate hain hamare paas.'],
      ur: ['online بھی بیچتے ہیں ہم۔', 'online آرڈر بھی آتے ہیں ہمارے پاس۔'],
    },
    distributors: {
      en: ['We sell through dealers.', 'Dealers carry our goods to shops.'],
      'ur-Latn': ['Dealers ke zariye maal jata hai, hum khud nahi jate.', 'Dealer network ke zariye bechte hain hum.'],
      ur: ['ڈیلر کے ذریعے مال جاتا ہے۔', 'تقسیم کاروں کے ذریعے بیچتے ہیں ہم۔'],
    },
    contracts: {
      en: ['Most work is on contracts.', 'We mostly work against contracts.'],
      'ur-Latn': ['Zyada kaam contracts par hota hai.', 'Contracts par hi zyada kaam milta hai humein.'],
      ur: ['زیادہ کام ٹھیکے پر ہوتا ہے۔', 'ٹھیکے پر ہی زیادہ کام ملتا ہے ہمیں۔'],
    },
  };
  const channels = (p.sales_channels ?? []).filter((c) => c !== 'walk_in');
  const statedChannels = shuffle(rng, channels)
    .slice(0, chance(rng, 0.7) ? 2 : 1);
  const extras = statedChannels.map((c) => pick(rng, channelPhrases[c][lang]));
  // Only the channels actually phrased enter the label (walk_in is
  // recorded by posFact when the owner states a counter).
  record(ledger, 'sells', {
    sells: p.sells,
    ...(statedChannels.length ? { sales_channels: statedChannels } : {}),
  });
  return [base, ...extras].join(' ');
}

function boolFact(
  rng: Rng, lang: Language, value: boolean, yes: Tri, no: Tri,
): string {
  return pick(rng, (value ? yes : no)[lang]);
}

function creditFact(
  gen: GeneratedProfile, lang: Language, rng: Rng, ledger?: StatedLedger,
): string {
  const p = gen.profile;
  const d = gen.creditTermsDays;
  if (!p.credit_sales) {
    record(ledger, 'credit_sales', { credit_sales: false });
    return boolFact(rng, lang, false, { en: [], 'ur-Latn': [], ur: [] }, {
      en: ['No credit sales, cash only.', 'We do not sell on credit, payment is upfront.', 'All our sales are cash only.'],
      'ur-Latn': ['Udhaar pe nahi bechte, sirf naqad hai.', 'Sab naqad hai, udhaar bilkul nahi.', 'Udhaar ka koi scene nahi, payment pehle milti hai.'],
      ur: ['ہم ادھار پر نہیں بیچتے، صرف نقد ہے۔', 'سب نقد ہے، ادھار بالکل نہیں۔', 'ادھار کا کوئی سلسلہ نہیں، ادائیگی پہلے ملتی ہے۔'],
    });
  }
  const base = pick(rng, {
    en: ['We sell on credit to regular customers.', 'Credit sales are common for us.', 'Regular buyers pay later, we give them credit.'],
    'ur-Latn': ['Udhaar pe bhi bechte hain, purane gahakon ko.', 'Haan, udhaar chalta hai hamare yahan.', 'Purane gahakon ko udhaar de dete hain hum.'],
    ur: ['ہم ادھار پر بھی بیچتے ہیں، پرانے گاہکوں کو۔', 'جی، ادھار چلتا ہے ہمارے یہاں۔', 'پرانے گاہکوں کو ادھار دے دیتے ہیں ہم۔'],
  }[lang]);
  record(ledger, 'credit_sales', {
    credit_sales: true,
    ...(d ? { special_rules: [`credit sales on ${d}-day terms`] } : {}),
  });
  if (!d) return base;
  const terms = pick(rng, {
    en: [`Payment comes in ${d} days.`, `Terms are ${d} days usually.`, `They pay within ${d} days.`],
    'ur-Latn': [`${d} din mein payment mil jati hai.`, `${d} din ka time dete hain hum.`, `Payment ${d} din baad milti hai aam tor par.`],
    ur: [`ادائیگی ${d} دن میں مل جاتی ہے۔`, `${d} دن کا وقت دیتے ہیں ہم۔`, `ادائیگی عام طور پر ${d} دن بعد ملتی ہے۔`],
  }[lang]);
  return `${base} ${terms}`;
}

function posFact(
  gen: GeneratedProfile, lang: Language, rng: Rng, ledger?: StatedLedger,
): string {
  record(ledger, 'pos_needed', {
    pos_needed: !!gen.profile.pos_needed,
    ...(gen.profile.pos_needed ? { sales_channels: ['walk_in'] } : {}),
  });
  return boolFact(rng, lang, !!gen.profile.pos_needed, {
    en: ['Walk-in customers buy at the shop counter.', 'Yes, we have a counter and a till for walk-in sales.', 'Customers walk in and pay at the counter.'],
    'ur-Latn': ['Dukaan par walk-in gahak aate hain, counter par payment hoti hai.', 'Haan, counter hai aur gahak dukaan par aate hain.', 'Gahak dukaan par aakar counter se lete hain.'],
    ur: ['دکان پر واک اِن گاہک آتے ہیں، کاؤنٹر پر ادائیگی ہوتی ہے۔', 'جی، کاؤنٹر ہے اور گاہک دکان پر آتے ہیں۔'],
  }, {
    en: ['No shop counter, customers do not walk in.', 'We do not need a POS or a counter.', 'There is no counter, orders come by phone.'],
    'ur-Latn': ['Counter nahi hai, walk-in gahak nahi aate.', 'Dukaan ka counter nahi rakha hum ne, sab order par hota hai.', 'Counter ki zaroorat nahi hai humein.'],
    ur: ['کاؤنٹر نہیں ہے، گاہک دکان پر نہیں آتے۔', 'ہمیں کاؤنٹر نہیں چاہیے، سب آرڈر پر ہوتا ہے۔'],
  });
}

function manufacturesFact(
  gen: GeneratedProfile, lang: Language, rng: Rng, ledger?: StatedLedger,
): string {
  const p = gen.profile;
  const servicesOnly = p.sells.includes('services') && !p.sells.includes('products');
  let base: string;
  if (p.manufactures) {
    base = pick(rng, {
      en: ['We manufacture ourselves.', 'Production is our own, we make the goods here.', 'Yes, manufacturing is done by us.'],
      'ur-Latn': ['Hum khud banate hain, production hamari apni hai.', 'Banate hum khud hain, bahar se nahi lete.', 'Haan ji, hum khud banate hain.'],
      ur: ['ہم خود بناتے ہیں، پیداوار ہماری اپنی ہے۔', 'بناتے ہم خود ہیں، باہر سے نہیں لیتے۔', 'جی ہاں، ہم خود بناتے ہیں۔'],
    }[lang]);
  } else if (servicesOnly) {
    base = pick(rng, {
      en: ['We do not manufacture anything ourselves.', 'Manufacturing is not done by us.'],
      'ur-Latn': ['Hum khud kuch nahi banate.', 'Banate nahi hum, services dete hain.'],
      ur: ['ہم خود کچھ نہیں بناتے۔', 'بناتے نہیں ہم، خدمات دیتے ہیں۔'],
    }[lang]);
  } else {
    base = pick(rng, {
      en: ['We do not manufacture anything, we only sell.', 'Nothing is made by us, we only sell.'],
      'ur-Latn': ['Hum khud kuch nahi banate, sirf bechte hain.', 'Banate nahi hum, sirf bechte hain.'],
      ur: ['ہم خود کچھ نہیں بناتے، صرف بیچتے ہیں۔', 'بناتے نہیں ہم، صرف بیچتے ہیں۔'],
    }[lang]);
  }
  const extras: string[] = [];
  const fragment: Record<string, any> = { manufactures: p.manufactures };
  if (p.projects) {
    fragment.projects = true;
    extras.push(pick(rng, {
      en: ['We run projects for clients as well.', 'Project work is a big part of it.'],
      'ur-Latn': ['Projects par kaam karte hain hum.', 'Project wala kaam bhi chalta hai hamara.'],
      ur: ['ہم پراجیکٹ پر کام کرتے ہیں۔', 'پراجیکٹ والا کام بھی چلتا ہے ہمارا۔'],
    }[lang]));
  } else if (chance(rng, 0.25)) {
    fragment.projects = false;
    extras.push(pick(rng, {
      en: ['No projects, regular orders only.'],
      'ur-Latn': ['Projects nahi karte hum, roz ka kaam hai.'],
      ur: ['ہم پراجیکٹ نہیں کرتے، روز کا کام ہے۔'],
    }[lang]));
  }
  if (p.after_sales_service) {
    fragment.after_sales_service = true;
    extras.push(pick(rng, {
      en: ['We give warranty and after-sales service.', 'After-sales service is part of the deal.'],
      'ur-Latn': ['Warranty aur after-sales service bhi dete hain.', 'Bechne ke baad warranty bhi dete hain hum.'],
      ur: ['ہم وارنٹی دیتے ہیں، فروخت کے بعد سروس بھی ہے۔', 'بیچنے کے بعد وارنٹی بھی دیتے ہیں ہم۔'],
    }[lang]));
  }
  // projects / after_sales_service enter the label only when a sentence
  // stating them was included above.
  record(ledger, 'manufactures', fragment);
  return [base, ...extras].join(' ');
}

const PAIN_SCRIPT: Record<string, Tri> = {
  stock_wrong: {
    en: ['Stock counts are wrong every month.', 'The stock count never matches the register.'],
    'ur-Latn': ['Stock ki ginti ghalat nikalti hai har mahine.', 'Stock ghalat ho jata hai, ginti milti nahi.'],
    ur: ['اسٹاک کی گنتی غلط نکلتی ہے ہر مہینے۔', 'اسٹاک غلط ہو جاتا ہے، گنتی ملتی نہیں۔'],
  },
  profit_unknown: {
    en: ['Per order profit is unknown to us.', 'Our profit is unknown until year end.'],
    'ur-Latn': ['Har order ka munafa nahi pata chalta.', 'Munafa nahi pata chalta order ka.'],
    ur: ['ہر آرڈر کا نفع نہیں پتا چلتا۔', 'نفع نہیں پتا چلتا آرڈر کا۔'],
  },
  credit_tracking: {
    en: ['Credit tracking is hard for us.', 'Keeping track of credit customers is a pain.'],
    'ur-Latn': ['Udhaar ka hisaab rakhna masla hai.', 'Udhaar ka hisaab notebook mein hai, masla hota hai.'],
    ur: ['ادھار کا حساب رکھنا مسئلہ ہے۔', 'ادھار کا حساب نوٹ بک میں ہے، مسئلہ ہوتا ہے۔'],
  },
  late_payment: {
    en: ['Late payments from customers hurt us.', 'Customers make late payments again and again.'],
    'ur-Latn': ['Gahak payment late karte hain, paisa late milta hai.', 'Payment late milti hai gahakon se aksar.'],
    ur: ['گاہک ادائیگی دیر سے کرتے ہیں۔', 'ادائیگی دیر سے ملتی ہے گاہکوں سے اکثر۔'],
  },
  payroll_manual: {
    en: ['Payroll is manual right now and takes days.', 'Manual payroll eats two days every month.'],
    'ur-Latn': ['Tankhwah ka hisaab manual hai abhi.', 'Tankhwah manual banti hai, waqt lagta hai.'],
    ur: ['تنخواہ کا حساب ابھی ہاتھ سے ہوتا ہے۔', 'تنخواہ ہاتھ سے بنتی ہے، وقت لگتا ہے۔'],
  },
  billing_slow: {
    en: ['Billing is slow at rush hour.', 'Slow billing makes customers wait.'],
    'ur-Latn': ['Billing slow hai, gahak ruk jate hain.', 'Bill slow banta hai rush mein.'],
    ur: ['بلنگ سست ہے، گاہک رک جاتے ہیں۔', 'بل سست بنتا ہے رش میں۔'],
  },
  accounts_mess: {
    en: ['Our accounts are a mess at month end.', 'Accounts are wrong more often than right.'],
    'ur-Latn': ['Hisaab ghalat ho jata hai mahine ke akhir mein.', 'Hisaab ka masla rehta hai har mahine.'],
    ur: ['حساب غلط ہو جاتا ہے مہینے کے آخر میں۔', 'حساب کا مسئلہ رہتا ہے ہر مہینے۔'],
  },
  expiry: {
    en: ['Near-expiry stock is found too late.'],
    'ur-Latn': ['Expiry ke qareeb wala stock dair se pata chalta hai.'],
    ur: ['میعاد ختم ہونے والا اسٹاک دیر سے پتا چلتا ہے۔'],
  },
  wastage: {
    en: ['Wastage is not measured anywhere.'],
    'ur-Latn': ['Wastage ka hisaab nahi rakha jata hamare yahan.'],
    ur: ['ضیاع کا حساب نہیں رکھا جاتا ہمارے یہاں۔'],
  },
  delivery: {
    en: ['Delivery status is known only by calling the driver.'],
    'ur-Latn': ['Delivery ka pata driver ko call karke hi chalta hai.'],
    ur: ['ڈیلیوری کا پتا ڈرائیور کو کال کر کے ہی چلتا ہے۔'],
  },
  site_leakage: {
    en: ['Material issued to site is hard to trace.'],
    'ur-Latn': ['Site par gaya maal trace karna mushkil hai hamare liye.'],
    ur: ['سائٹ پر گیا مال ٹریس کرنا مشکل ہے ہمارے لیے۔'],
  },
  followup: {
    en: ['Customer follow-ups slip through the cracks.'],
    'ur-Latn': ['Gahakon ki follow-up aksar reh jati hai, hum bhool jate hain.'],
    ur: ['گاہکوں کی فالو اپ اکثر رہ جاتی ہے، ہم بھول جاتے ہیں۔'],
  },
};

/**
 * Pain leads: a wide bank (plus no lead at all) so no single opener
 * dominates owner turns. The stock "masla yeh hai" family (and its Urdu /
 * English equivalents) is kept to ONE lead per language out of 28, so it
 * lands well under 2% of owner turns; the rest are varied framings that
 * do not share the "…yeh hai" / "…is this" template.
 */
const PAIN_LEADS: Tri = {
  en: ['', '', '', '', 'The main problem is this. ', 'Biggest headache: ',
    'One thing keeps hurting us. ', 'The daily struggle: ',
    'What wastes our time most: ', 'Honestly, one thing bothers me. ',
    'The thing that bothers me most: ', 'Every week the same issue. ',
    'Our biggest tension at work: ', 'The hard part is that ',
    'Where it hurts most: ', 'It keeps coming back every month. ',
    'If I name one problem: ', 'The headache every month: ',
    'Month end exposes it every time. ', 'Note this one down. ',
    'This is the part I want fixed first. ', 'Ask anyone on the team: ',
    'It sounds small, but it costs us. ', 'We lose hours on this. ',
    'The part nobody enjoys: ', 'First thing to solve, for me: ',
    'It has been like this for years. ', 'This is where the day goes. '],
  'ur-Latn': ['', '', '', '', 'Sab se bara masla yeh hai. ',
    'Ek cheez bohat tang karti hai. ', 'Asal pareshani sun lein. ',
    'Waqt sab se zyada is mein zaya hota hai. ', 'Mushkil wali baat sunain. ',
    'Sar dard isi ka rehta hai. ', 'Dikkat roz aati hai idhar. ',
    'Har haftay yahi hota hai. ', 'Bari pareshani sun lein. ',
    'Tension isi cheez ki hai. ', 'Roz marra mein tang karta hai. ',
    'Ek baat note kar lein. ', 'Yeh wala point zaroor likhein. ',
    'Sab se pehle yeh theek karna hai. ', 'Team se pooch lein, sab yahi kahenge. ',
    'Chhoti baat lagti hai magar waqt kha jati hai. ', 'Har month end par yahi samne aata hai. ',
    'Sach poochhein to tang aa gaye hain. ', 'Kaam isi se rukta hai aksar. ',
    'Saalon se aise hi chal raha hai. ', 'Din isi mein nikal jata hai. ',
    'Is par khaas tawajjo dein. ', 'Pehli cheez jo theek ho, woh yeh hai. ',
    'Roz ki kahani hai hamari. '],
  ur: ['', '', '', '', 'سب سے بڑا مسئلہ یہ ہے۔ ',
    'ایک چیز بہت تنگ کرتی ہے۔ ', 'اصل پریشانی سن لیں۔ ',
    'وقت سب سے زیادہ اس میں ضائع ہوتا ہے۔ ', 'مشکل والی بات سنیں۔ ',
    'سر درد اسی کا رہتا ہے۔ ', 'دقت روز آتی ہے ادھر۔ ',
    'ہر ہفتے یہی ہوتا ہے۔ ', 'بڑی پریشانی سن لیں۔ ',
    'ٹینشن اسی چیز کی ہے۔ ', 'روز مرہ میں تنگ کرتا ہے۔ ',
    'ایک بات نوٹ کر لیں۔ ', 'یہ والا نکتہ ضرور لکھیں۔ ',
    'سب سے پہلے یہ ٹھیک کرنا ہے۔ ', 'ٹیم سے پوچھ لیں، سب یہی کہیں گے۔ ',
    'چھوٹی بات لگتی ہے مگر وقت کھا جاتی ہے۔ ', 'ہر مہینے کے آخر میں یہی سامنے آتا ہے۔ ',
    'سچ پوچھیں تو تنگ آ گئے ہیں۔ ', 'کام اسی سے رکتا ہے اکثر۔ ',
    'سالوں سے ایسے ہی چل رہا ہے۔ ', 'دن اسی میں نکل جاتا ہے۔ ',
    'اس پر خاص توجہ دیں۔ ', 'پہلی چیز جو ٹھیک ہو، وہ یہ ہے۔ ',
    'روز کی کہانی ہے ہماری۔ '],
};

function painFact(
  gen: GeneratedProfile, lang: Language, rng: Rng, ledger?: StatedLedger,
): string {
  // The owner states one pain point, sometimes two. The label carries
  // exactly those clauses, in the owner's language/script — never the
  // hidden profile's full English pain list.
  const keys = gen.painKeys.length ? gen.painKeys : ['accounts_mess'];
  const statedCount = keys.length >= 2 && chance(rng, 0.35) ? 2 : 1;
  const clauses = keys.slice(0, statedCount)
    .map((key) => pick(rng, PAIN_SCRIPT[key][lang]));
  record(ledger, 'pain_points', { pain_points: clauses });
  const lead = pick(rng, PAIN_LEADS[lang]);
  const first = /(ke|that) $/.test(lead)
    ? clauses[0].charAt(0).toLowerCase() + clauses[0].slice(1)
    : clauses[0];
  if (clauses.length === 1) return lead + first;
  const connector = pick(rng, {
    en: ['Also, ', 'And another thing: ', 'On top of that, '],
    'ur-Latn': ['Is ke ilawa, ', 'Aur ek baat yeh ke ', 'Saath mein yeh bhi hai ke '],
    ur: ['اس کے علاوہ، ', 'اور ایک بات یہ کہ ', 'ساتھ میں یہ بھی ہے کہ '],
  }[lang]);
  const second = lang === 'ur'
    ? clauses[1]
    : clauses[1].charAt(0).toLowerCase() + clauses[1].slice(1);
  return `${lead}${first} ${connector}${second}`;
}



// ---------------------------------------------------------- dialogue loop
// The owner script is no longer pre-written: the agent asks ONE slot per
// turn from a varied question bank, the simulated owner answers THAT slot
// (occasionally deflecting, asking a question back, correcting themselves,
// hedging, answering tersely, or volunteering one extra fact), and the
// agent never repeats a question consecutively — a deflected slot is
// parked for at least two intervening questions and revisited with a
// different phrasing. profile_update is built from the gold facts the
// owner actually stated this turn; confidence is calibrated by how
// clearly they stated them (clear / terse / hedged / corrected / typo'd).

export type Slot =
  | 'business_type' | 'sells' | 'city' | 'locations' | 'holds_stock'
  | 'buys_from_suppliers' | 'credit_sales' | 'pos_needed' | 'staff_count'
  | 'payroll_needed' | 'manufactures' | 'business_name' | 'pain_points';

const SLOT_ORDER: Slot[] = [
  'business_type', 'sells', 'city', 'locations', 'holds_stock',
  'buys_from_suppliers', 'credit_sales', 'pos_needed', 'staff_count',
  'payroll_needed', 'manufactures', 'business_name', 'pain_points',
];

type Clarity = 'clear' | 'terse' | 'hedged' | 'corrected' | 'volunteered';

/** >=4 phrasings per slot per language (13 slots x 3 languages x 4 = 156). */
export const ONBOARDING_QUESTION_BANK: Record<Slot, Tri> = {
  business_type: {
    en: ['What kind of business do you run?', 'Tell me about the business first — what sort of work is it?', 'Is it a shop, a factory, a pharmacy, or something else entirely?', 'What does your business mainly do?'],
    'ur-Latn': ['Aap ka business kis type ka hai?', 'Pehle yeh batayein, kaam kis qisam ka hai — shop hai, factory hai ya kuch aur?', 'Aap kis tarah ka kaam karte hain?', 'Business ki nature kya hai aap ki?'],
    ur: ['آپ کا کاروبار کس قسم کا ہے؟', 'پہلے یہ بتائیں، کام کس طرح کا ہے، دکان ہے، فیکٹری ہے یا کچھ اور؟', 'آپ کس طرح کا کام کرتے ہیں؟', 'کاروبار کی نوعیت کیا ہے آپ کی؟'],
  },
  sells: {
    en: ['Do you sell products, services, or a bit of both?', 'What do customers actually buy from you?', 'Is it goods you sell, or services you provide?', 'What is it that you sell, mainly?'],
    'ur-Latn': ['Aap samaan bechte hain ya services dete hain?', 'Customers aap se kya lete hain, products ya services?', 'Sale kis cheez ki hoti hai aap ke yahan?', 'Aap ki sales products par hain ya services par?'],
    ur: ['آپ سامان بیچتے ہیں یا خدمات دیتے ہیں؟', 'گاہک آپ سے کیا لیتے ہیں، مصنوعات یا خدمات؟', 'فروخت کس چیز کی ہوتی ہے آپ کے یہاں؟', 'آپ کی فروخت مصنوعات پر ہے یا خدمات پر؟'],
  },
  city: {
    en: ['Which city are you based in?', 'Where is the business located, which city?', 'And you are operating from which city?', 'What city should I put down for you?'],
    'ur-Latn': ['Aap kis sheher se kaam karte hain?', 'Business kis city mein hai?', 'Aap ka setup kis sheher mein hai?', 'Sheher kaun sa hai aap ka?'],
    ur: ['آپ کس شہر سے کام کرتے ہیں؟', 'کاروبار کس شہر میں ہے؟', 'آپ کا سیٹ اپ کس شہر میں ہے؟', 'شہر کون سا ہے آپ کا؟'],
  },
  locations: {
    en: ['How many places do you operate from — one shop, or more?', 'Is it a single location, or do you have a warehouse or branch too?', 'What places do you have: shop, warehouse, office?', 'Tell me about your locations, how many and what kind?'],
    'ur-Latn': ['Kitni jagah se kaam hota hai, ek hi shop hai ya zyada?', 'Ek hi location hai ya godam ya branch bhi hai?', 'Aap ke paas kaun kaun si jagah hain, shop, warehouse, office?', 'Locations kitni hain aap ki total?'],
    ur: ['کتنی جگہ سے کام ہوتا ہے، ایک ہی دکان ہے یا زیادہ؟', 'ایک ہی جگہ ہے یا گودام یا شاخ بھی ہے؟', 'آپ کے پاس کون کون سی جگہیں ہیں، دکان، گودام، دفتر؟', 'مقامات کل کتنے ہیں آپ کے؟'],
  },
  holds_stock: {
    en: ['Do you keep stock with you, or order as needed?', 'Is there inventory sitting in a warehouse?', 'Do you hold stock yourself?', 'How does stock work — do you keep it, or not at all?'],
    'ur-Latn': ['Stock aap apne paas rakhte hain ya order par mangwate hain?', 'Godam mein stock para hota hai aap ke?', 'Inventory aap khud rakhte hain?', 'Stock ka scene kya hai, rakhte hain ya nahi?'],
    ur: ['اسٹاک آپ اپنے پاس رکھتے ہیں یا آرڈر پر منگواتے ہیں؟', 'گودام میں اسٹاک پڑا ہوتا ہے آپ کے؟', 'انوینٹری آپ خود رکھتے ہیں؟', 'اسٹاک کا سلسلہ کیا ہے، رکھتے ہیں یا نہیں؟'],
  },
  buys_from_suppliers: {
    en: ['Do you buy from suppliers?', 'Where does your buying happen — suppliers in the market?', 'Do you purchase goods from suppliers regularly?', 'And purchasing, is that from suppliers?'],
    'ur-Latn': ['Suppliers se khareedte hain aap?', 'Maal kahan se aata hai, suppliers se?', 'Purchase suppliers se hoti hai aap ki?', 'Khareedari ka kaam suppliers ke through hai?'],
    ur: ['سپلائرز سے خریدتے ہیں آپ؟', 'مال کہاں سے آتا ہے، سپلائرز سے؟', 'خریداری سپلائرز سے ہوتی ہے آپ کی؟', 'خرید کا کام سپلائرز کے ذریعے ہے؟'],
  },
  credit_sales: {
    en: ['Do customers ever pay later, or is it all cash?', 'Is there credit for regular customers?', 'Do you sell on credit at all?', 'Payment terms — cash only, or some udhaar too?'],
    'ur-Latn': ['Udhaar bhi chalta hai ya sab cash hai?', 'Purane customers ko credit dete hain aap?', 'Payment baad mein bhi milti hai kabhi?', 'Sales cash par hain ya udhaar par bhi?'],
    ur: ['ادھار بھی چلتا ہے یا سب نقد ہے؟', 'پرانے گاہکوں کو ادھار دیتے ہیں آپ؟', 'ادائیگی بعد میں بھی ملتی ہے کبھی؟', 'فروخت نقد پر ہے یا ادھار پر بھی؟'],
  },
  pos_needed: {
    en: ['Do walk-in customers buy at a counter?', 'Is there a shop counter where people walk in?', 'Do you need a counter till for walk-in sales?', 'Customers come to the shop itself, or is it all orders?'],
    'ur-Latn': ['Shop par walk-in customers aate hain?', 'Counter hai aap ke yahan jahan gahak aakar lete hain?', 'Walk-in sales hoti hain aap ki?', 'Gahak dukaan par aate hain ya sab order par hai?'],
    ur: ['دکان پر واک اِن گاہک آتے ہیں؟', 'کاؤنٹر ہے آپ کے یہاں جہاں گاہک آ کر لیتے ہیں؟', 'واک اِن فروخت ہوتی ہے آپ کی؟', 'گاہک دکان پر آتے ہیں یا سب آرڈر پر ہے؟'],
  },
  staff_count: {
    en: ['How many people work with you in total?', 'What is your staff strength?', 'How big is the team?', 'Roughly how many employees do you have?'],
    'ur-Latn': ['Total kitne log kaam karte hain aap ke saath?', 'Staff kitna hai aap ka?', 'Team mein kitne banday hain?', 'Mulazim kul kitne hain aap ke paas?'],
    ur: ['کل کتنے لوگ کام کرتے ہیں آپ کے ساتھ؟', 'عملہ کتنا ہے آپ کا؟', 'ٹیم میں کتنے بندے ہیں؟', 'ملازم کل کتنے ہیں آپ کے پاس؟'],
  },
  payroll_needed: {
    en: ['Should salaries be handled in this system too?', 'Do you want payroll for the staff here?', 'Monthly pay slips — should the system make them?', 'And staff salary, do you want that managed here?'],
    'ur-Latn': ['Staff ki salary bhi system mein chahiye?', 'Mahana tankhwah ka hisaab yahin rakhein?', 'Payroll bhi isi system mein ho?', 'Salary slips system se banani hain aap ko?'],
    ur: ['عملے کی تنخواہ بھی نظام میں چاہیے؟', 'ماہانہ تنخواہ کا حساب یہیں رکھیں؟', 'تنخواہ کا نظام بھی اسی میں ہو؟', 'تنخواہ کی پرچیاں نظام سے بنانی ہیں آپ کو؟'],
  },
  manufactures: {
    en: ['Do you make anything yourselves, or only sell?', 'Is there any production of your own?', 'Manufacturing bhi hai, or is it trading only?', 'Do you produce the goods, or buy and sell them?'],
    'ur-Latn': ['Kuch khud bhi banate hain ya sirf bechte hain?', 'Production aap ki apni bhi hai?', 'Banane ka kaam bhi hota hai aap ke yahan?', 'Maal khud tayyar karte hain ya khareed kar bechte hain?'],
    ur: ['کچھ خود بھی بناتے ہیں یا صرف بیچتے ہیں؟', 'پیداوار آپ کی اپنی بھی ہے؟', 'بنانے کا کام بھی ہوتا ہے آپ کے یہاں؟', 'مال خود تیار کرتے ہیں یا خرید کر بیچتے ہیں؟'],
  },
  business_name: {
    en: ['What name should I put on the business?', 'And the business name, what is it called?', 'What is your business called?', 'The name for the account — what should it be?'],
    'ur-Latn': ['Business ka naam kya rakhoon main?', 'Naam kya hai aap ke business ka?', 'Account kis naam se banaun?', 'Aap ke kaam ko kis naam se jana jata hai?'],
    ur: ['کاروبار کا نام کیا رکھوں میں؟', 'نام کیا ہے آپ کے کاروبار کا؟', 'اکاؤنٹ کس نام سے بناؤں؟', 'آپ کے کام کو کس نام سے جانا جاتا ہے؟'],
  },
  pain_points: {
    en: ['What is the biggest headache in the business right now?', 'Where does it hurt most day to day?', 'What problem should this fix first for you?', 'Tell me the one thing that wastes your time every week.'],
    'ur-Latn': ['Sab se bara masla kya hai aaj kal kaam mein?', 'Roz ka sab se bara sar dard kya hai?', 'System sab se pehle kaun sa masla hal kare aap ka?', 'Woh kaun si cheez hai jo har haftay waqt zaya karti hai?'],
    ur: ['سب سے بڑا مسئلہ کیا ہے آج کل کام میں؟', 'روز کا سب سے بڑا سر درد کیا ہے؟', 'نظام سب سے پہلے کون سا مسئلہ حل کرے آپ کا؟', 'وہ کون سی چیز ہے جو ہر ہفتے وقت ضائع کرتی ہے؟'],
  },
};

/** Acknowledgements / openings: 12 per language, standalone first sentence. */
export const ONBOARDING_ACK_BANK: Tri = {
  en: ['Got it.', 'Perfect, that helps.', 'Understood.', 'That makes sense.', 'Great, noted.', 'Okay, I have that down.', 'Thanks, that is clear.', 'Right, I see.', 'Good, that is useful.', 'Noted, thank you.', 'Alright, I follow.', 'That is exactly what I needed.'],
  'ur-Latn': ['Theek hai.', 'Bohat acha, samajh gaya.', 'Bilkul theek.', 'Acha, note kar liya.', 'Ji, samajh aa gaya.', 'Shukriya, wazeh ho gaya.', 'Theek ho gaya.', 'Acha ji, bilkul.', 'Note kar liya hai main ne.', 'Ji behtar.', 'Samajh gaya main.', 'Bohat khoob.'],
  ur: ['ٹھیک ہے۔', 'بہت اچھا، سمجھ گیا۔', 'بالکل ٹھیک۔', 'اچھا، نوٹ کر لیا۔', 'جی، سمجھ آ گیا۔', 'شکریہ، واضح ہو گیا۔', 'ٹھیک ہو گیا۔', 'اچھا جی، بالکل۔', 'نوٹ کر لیا ہے میں نے۔', 'جی بہتر۔', 'سمجھ گیا میں۔', 'بہت خوب۔'],
};

const MOVE_ON_ACK: Tri = {
  en: ['No problem, we can come back to that.', 'Fair enough, let us move on for now.', 'No worries, I will ask again later.', 'That is fine, next thing then.'],
  'ur-Latn': ['Koi baat nahi, baad mein dekh lete hain.', 'Theek hai, aage barhte hain filhal.', 'Masla nahi, yeh baad mein pooch loon ga.', 'Chalein, agli cheez par aate hain.'],
  ur: ['کوئی بات نہیں، بعد میں دیکھ لیتے ہیں۔', 'ٹھیک ہے، آگے بڑھتے ہیں فی الحال۔', 'مسئلہ نہیں، یہ بعد میں پوچھ لوں گا۔', 'چلیں، اگلی چیز پر آتے ہیں۔'],
};

const CLOSING_BANK: Tri = {
  en: ['That is everything I need. Shall I build it now?', 'I have the full picture now. Ready for me to set it up?', 'Perfect, I can build your system from this. Shall I go ahead?', 'All noted. I will set it up exactly like this, okay?', 'Great, that covers it. Should I create it now?', 'I have enough to build it. Confirm and I will start.'],
  'ur-Latn': ['Bas, mujhe sab kuch mil gaya hai. Ab system bana dun?', 'Poori tasveer samajh aa gayi hai. Setup shuru kar dun?', 'Bohat acha, isi par system ban jayega. Bana dun ab?', 'Sab note ho gaya hai. Isi tarah setup kar dun, theek hai?', 'Mukammal maloomat mil gayi hain. Ab bana dun system?', 'Itna kaafi hai mere liye. Confirm karein to shuru karta hoon.'],
  ur: ['بس، مجھے سب کچھ مل گیا ہے۔ اب نظام بنا دوں؟', 'پوری تصویر سمجھ آ گئی ہے۔ سیٹ اپ شروع کر دوں؟', 'بہت اچھا، اسی پر نظام بن جائے گا۔ بنا دوں اب؟', 'سب نوٹ ہو گیا ہے۔ اسی طرح سیٹ اپ کر دوں، ٹھیک ہے؟', 'مکمل معلومات مل گئی ہیں۔ اب بنا دوں نظام؟', 'اتنا کافی ہے میرے لیے۔ تصدیق کریں تو شروع کرتا ہوں۔'],
};

/** Owner asks a question back; the agent answers it briefly next turn. */
const QUESTION_BACK: Record<Language, [string, string][]> = {
  en: [
    ['Will this work on a mobile phone too?', 'Yes, it works on mobile as well as computer.'],
    ['How much will this cost me every month?', 'Pricing depends on users, I will show it before you confirm anything.'],
    ['Will my data stay safe in this?', 'Yes, your data is backed up and only your team can see it.'],
    ['Can my staff learn this easily?', 'Yes, it is kept simple, and training is included.'],
    ['What if the internet goes down?', 'The counter keeps working and syncs when internet returns.'],
    ['Can I see reports from home?', 'Yes, you can check reports from anywhere.'],
  ],
  'ur-Latn': [
    ['Yeh system mobile par bhi chalega kya?', 'Ji haan, mobile par bhi chalega aur computer par bhi.'],
    ['Is ki price kya hogi mahana?', 'Price users par depend karti hai, confirm karne se pehle dikha dun ga.'],
    ['Mera data safe rahega is mein?', 'Ji bilkul, data ka backup hota hai aur sirf aap ki team dekh sakti hai.'],
    ['Staff is ko asani se seekh lega?', 'Ji, system simple rakha hai aur training bhi milegi.'],
    ['Internet band ho jaye to kya hoga?', 'Counter chalta rahega, internet aane par sync ho jayega.'],
    ['Reports ghar baithe dekh sakta hoon main?', 'Ji haan, reports kahin se bhi dekh sakte hain aap.'],
  ],
  ur: [
    ['یہ نظام موبائل پر بھی چلے گا کیا؟', 'جی ہاں، موبائل پر بھی چلے گا اور کمپیوٹر پر بھی۔'],
    ['اس کی قیمت کیا ہوگی ماہانہ؟', 'قیمت صارفین پر منحصر ہے، تصدیق سے پہلے دکھا دوں گا۔'],
    ['میرا ڈیٹا محفوظ رہے گا اس میں؟', 'جی بالکل، ڈیٹا کا بیک اپ ہوتا ہے اور صرف آپ کی ٹیم دیکھ سکتی ہے۔'],
    ['عملہ اس کو آسانی سے سیکھ لے گا؟', 'جی، نظام سادہ رکھا ہے اور تربیت بھی ملے گی۔'],
    ['انٹرنیٹ بند ہو جائے تو کیا ہوگا؟', 'کاؤنٹر چلتا رہے گا، انٹرنیٹ آنے پر ہم آہنگ ہو جائے گا۔'],
    ['رپورٹس گھر بیٹھے دیکھ سکتا ہوں میں؟', 'جی ہاں، رپورٹس کہیں سے بھی دیکھ سکتے ہیں آپ۔'],
  ],
};

const DEFLECTIONS: Tri = {
  en: ['Let me think about that, ask me something else first.', 'Hmm, I will confirm that with my partner later.', 'That one I need to check, move on for now.', 'I am not sure about that yet, what else do you need?', 'Leave that for a minute, ask the next thing.', 'I will tell you that in a bit, continue please.'],
  'ur-Latn': ['Yeh mein soch kar batata hoon, pehle kuch aur poochein.', 'Yeh partner se confirm karna padega, baad mein batata hoon.', 'Is ka abhi confirm nahi, aage barhein filhal.', 'Yeh wala baad mein, aur kya chahiye aap ko?', 'Is ko chor dein abhi, agli cheez poochein.', 'Thodi dair mein batata hoon yeh, aap continue karein.'],
  ur: ['یہ میں سوچ کر بتاتا ہوں، پہلے کچھ اور پوچھیں۔', 'یہ ساتھی سے تصدیق کرنا پڑے گا، بعد میں بتاتا ہوں۔', 'اس کا ابھی تصدیق نہیں، آگے بڑھیں فی الحال۔', 'یہ والا بعد میں، اور کیا چاہیے آپ کو؟', 'اس کو چھوڑ دیں ابھی، اگلی چیز پوچھیں۔', 'تھوڑی دیر میں بتاتا ہوں یہ، آپ جاری رکھیں۔'],
};

/** Neutral Roman code-mixed clauses owners tack on (English loanwords). */
const ROMAN_CODE_MIX = [
  'System mein daily sales ki report chahiye mujhe.',
  'Staff ke liye mobile app bhi ho to acha hai.',
  'Data ka backup bhi zaroor hona chahiye.',
  'Billing fast honi chahiye rush time mein.',
  'Customer ka record bhi system mein rahe bas.',
  'Stock alert mil jaye to best ho jayega.',
  'Reports mobile par dekhna chahta hoon main.',
  'User password har banday ka alag ho.',
  'Invoice print bhi asaan hona chahiye.',
  'Accounts ka kaam computer par shift karna hai ab.',
  'Baaki sab theek hai, bas system chahiye mujhe.',
];

// ------------------------------------------------- Roman Urdu surface form
const ROMAN_VARIANTS: [RegExp, string, number][] = [
  [/\bhai\b/g, 'hy', 0.2],
  [/\bhain\b/g, 'hn', 0.06],
  [/\bnahi\b/g, 'nhi', 0.38],
  [/\bkarte\b/g, 'krte', 0.38],
  [/\bkarta\b/g, 'krta', 0.3],
  [/\bkarti\b/g, 'krti', 0.3],
  [/\bkya\b/g, 'kia', 0.42],
  [/\bchahiye\b/g, 'chahye', 0.38],
  [/\btheek\b/g, 'thk', 0.14],
  [/\bdukaan\b/g, 'dukan', 0.2],
  [/\bbohat\b/g, 'boht', 0.25],
  [/\bzyada\b/g, 'zada', 0.2],
  [/\bacha\b/g, 'accha', 0.2],
  [/\bmein\b/g, 'me', 0.1],
];

/** English nouns owners naturally swap in while speaking Roman Urdu. */
const ROMAN_ENGLISH_SWAPS: [RegExp, string, number][] = [
  [/\bdukaan\b/g, 'shop', 0.2],
  [/\bgahakon\b/g, 'customers', 0.35],
  [/\bgahak\b/g, 'customer', 0.3],
  [/\btankhwah\b/g, 'salary', 0.35],
  [/\bsamaan\b/g, 'items', 0.22],
  [/\bmulazim\b/g, 'staff', 0.4],
  [/\bhisaab\b/g, 'record', 0.22],
  [/\bmaal\b/g, 'stock', 0.18],
  [/\bjagah\b/g, 'location', 0.28],
  [/\bsheher\b/g, 'city', 0.28],
  [/\bkaam\b/g, 'business', 0.12],
];

function applyProbabilistic(rng: Rng, text: string, rules: [RegExp, string, number][]): string {
  let out = text;
  for (const [re, replacement, p] of rules) {
    out = out.replace(re, (m) => {
      if (!chance(rng, p)) return m;
      return m[0] === m[0].toUpperCase() && m[0] !== m[0].toLowerCase()
        ? replacement[0].toUpperCase() + replacement.slice(1)
        : replacement;
    });
  }
  return out;
}

/** One realistic typo: swap or drop a letter in a long lowercase word. */
function addTypo(rng: Rng, text: string): string {
  const words = text.split(' ');
  const candidates = words
    .map((w, i) => ({ w: w.replace(/[^A-Za-z\u0600-\u06FF]/g, ''), i }))
    .filter(({ w }) => w.length >= 5 && w === w.toLowerCase());
  if (!candidates.length) return text;
  const { w, i } = pick(rng, candidates);
  const at = int(rng, 1, w.length - 2);
  const mangled = chance(rng, 0.5)
    ? w.slice(0, at) + w[at + 1] + w[at] + w.slice(at + 2)
    : w.slice(0, at) + w.slice(at + 1);
  words[i] = words[i].replace(w, mangled);
  return words.join(' ');
}

/** Owner surface form: Roman spelling variants + English code-mixing. */
function ownerSurface(rng: Rng, text: string, lang: Language, typo: boolean): string {
  let out = text;
  if (lang === 'ur-Latn') {
    out = applyProbabilistic(rng, out, ROMAN_ENGLISH_SWAPS);
    out = applyProbabilistic(rng, out, ROMAN_VARIANTS);
  }
  if (typo) out = addTypo(rng, out);
  return out;
}

// ------------------------------------------------------------ slot facts
function stockFact(
  gen: GeneratedProfile, lang: Language, rng: Rng, ledger?: StatedLedger,
): string {
  record(ledger, 'holds_stock', { holds_stock: !!gen.profile.holds_stock });
  return boolFact(rng, lang, gen.profile.holds_stock, {
    en: ['We keep stock at our warehouse.', 'Yes, we hold inventory ourselves.', 'Stock is kept with us and counted every week.'],
    'ur-Latn': ['Stock hamare paas rehta hai, godam mein rakha hota hai.', 'Haan ji, stock rakhte hain hum.', 'Maal ka stock hamare godam mein rehta hai.'],
    ur: ['اسٹاک ہمارے پاس رہتا ہے، گودام میں رکھا ہوتا ہے۔', 'جی ہاں، اسٹاک رکھتے ہیں ہم۔', 'مال کا اسٹاک ہمارے گودام میں رہتا ہے۔'],
  }, {
    en: ['We do not keep any stock.', 'No stock with us, we work against orders.'],
    'ur-Latn': ['Hum stock nahi rakhte.', 'Hamare paas stock nahi hota, order milne par kaam shuru hota hai.'],
    ur: ['ہم اسٹاک نہیں رکھتے۔', 'ہمارے پاس اسٹاک نہیں ہوتا، آرڈر ملنے پر کام شروع ہوتا ہے۔'],
  });
}

function buysFact(
  gen: GeneratedProfile, lang: Language, rng: Rng, ledger?: StatedLedger,
): string {
  record(ledger, 'buys_from_suppliers', { buys_from_suppliers: !!gen.profile.buys_from_suppliers });
  return boolFact(rng, lang, gen.profile.buys_from_suppliers, {
    en: ['We buy from suppliers regularly.', 'Our buying is from suppliers in the market.', 'We purchase from suppliers every week.'],
    'ur-Latn': ['Suppliers se khareedte hain hum.', 'Maal suppliers se mangwate hain, wahi se khareedte hain.', 'Hum suppliers se maal khareedte hain.'],
    ur: ['ہم سپلائرز سے خریدتے ہیں۔', 'مال سپلائرز سے منگواتے ہیں، وہیں سے خریدتے ہیں۔'],
  }, {
    en: ['We do not buy from suppliers.', 'No suppliers are involved in our work.'],
    'ur-Latn': ['Suppliers se nahi khareedte hum.', 'Hum suppliers se kuch nahi khareedte.'],
    ur: ['ہم سپلائرز سے نہیں خریدتے۔'],
  });
}

function payrollFact(
  gen: GeneratedProfile, lang: Language, rng: Rng, ledger?: StatedLedger,
): string {
  record(ledger, 'payroll_needed', { payroll_needed: !!gen.profile.payroll_needed });
  return boolFact(rng, lang, !!gen.profile.payroll_needed, {
    en: ['Monthly salaries should be handled here.', 'We need payroll for the staff.', 'Pay slips are made every month.'],
    'ur-Latn': ['Mahana tankhwah bhi isi mein chahiye.', 'Staff ki tankhwah ka system bhi chahiye humein.', 'Har mahine tankhwah yahin se nikalti hai.'],
    ur: ['ماہانہ تنخواہ بھی اسی میں چاہیے۔', 'عملے کی تنخواہ کا نظام بھی چاہیے ہمیں۔', 'ہر مہینے تنخواہ یہیں سے نکلتی ہے۔'],
  }, {
    en: ['Payroll is handled outside, we do not need it here.', 'Salaries are handled outside this system.'],
    'ur-Latn': ['Tankhwah bahar se hoti hai, yahan nahi chahiye.', 'Tankhwah ka kaam bahar se hota hai, yahan nahi.'],
    ur: ['تنخواہ باہر سے ہوتی ہے، یہاں نہیں چاہیے۔', 'تنخواہ کا کام باہر سے ہوتا ہے، یہاں نہیں۔'],
  });
}

const KIND_WORD: Record<string, Tri> = {
  store: { en: ['shop'], 'ur-Latn': ['dukaan'], ur: ['دکان'] },
  warehouse: { en: ['warehouse'], 'ur-Latn': ['godam'], ur: ['گودام'] },
  factory: { en: ['factory'], 'ur-Latn': ['factory'], ur: ['فیکٹری'] },
  office: { en: ['office'], 'ur-Latn': ['office'], ur: ['دفتر'] },
};

function locationsAnswer(
  gen: GeneratedProfile, lang: Language, rng: Rng, ledger?: StatedLedger,
): string {
  const locs = gen.profile.locations;
  // One kind word per place, in the owner's words (duplicates stated as
  // duplicates). Label names are "<city as stated> <kind as stated>"
  // (plus an ordinal for a second place of the same kind) — never an
  // invented neighbourhood from the hidden profile.
  const stated = locs.map((l) => ({
    kind: l.kind, word: pick(rng, KIND_WORD[l.kind][lang]),
  }));
  const city = lang === 'ur' ? gen.city.ur : gen.city.name;
  const kindTotals = new Map<string, number>();
  stated.forEach(({ kind }) => kindTotals.set(kind, (kindTotals.get(kind) ?? 0) + 1));
  const kindSeen = new Map<string, number>();
  record(ledger, 'locations', {
    locations: stated.map(({ kind, word }) => {
      const n = (kindSeen.get(kind) ?? 0) + 1;
      kindSeen.set(kind, n);
      const suffix = (kindTotals.get(kind) ?? 0) > 1 ? ` ${n}` : '';
      return { name: `${city} ${word}${suffix}`, kind };
    }),
  });
  if (locs.length === 1) {
    return pick(rng, {
      en: [`Just one place, a ${stated[0].word} in ${city}.`, `One location only, our ${stated[0].word} in ${city}.`],
      'ur-Latn': [`Ek hi jagah hai, ${city} mein ${stated[0].word} hai.`, `Sirf ek location hai, ${city} mein ${stated[0].word}.`],
      ur: [`ایک ہی جگہ ہے، ${city} میں ${stated[0].word} ہے۔`, `صرف ایک مقام ہے، ${city} میں ${stated[0].word}۔`],
    }[lang]);
  }
  const words = stated.map((x) => x.word);
  const list = words.length === 2
    ? words.join(lang === 'en' ? ' and ' : lang === 'ur' ? ' اور ' : ' aur ')
    : `${words.slice(0, -1).join(lang === 'ur' ? '، ' : ', ')}${lang === 'en' ? ' and ' : lang === 'ur' ? ' اور ' : ' aur '}${words[words.length - 1]}`;
  return pick(rng, {
    en: [`${locs.length} places in ${city}: ${list}.`, `We have ${locs.length} locations, a ${list}, all in ${city}.`],
    'ur-Latn': [`Total ${locs.length} jagah hain ${city} mein: ${list}.`, `${locs.length} locations hain hamari, ${list}, sab ${city} mein.`],
    ur: [`کل ${locs.length} جگہیں ہیں ${city} میں: ${list}۔`, `${locs.length} مقامات ہیں ہمارے، ${list}، سب ${city} میں۔`],
  }[lang]);
}

function typeAnswer(
  gen: GeneratedProfile, lang: Language, rng: Rng, ledger?: StatedLedger,
): string {
  const type = typePhrase(gen.label, gen.profile.industry ?? '', lang, rng);
  recordType(ledger, gen, type);
  return pick(rng, {
    en: [`It is ${type}.`, `We run ${type}.`, `Basically ${type}.`],
    'ur-Latn': [`Hamari ${type} hai.`, `Hum ${type} chalate hain.`, `Asal mein ${type} hai hamari.`],
    ur: [`ہماری ${type} ہے۔`, `ہم ${type} چلاتے ہیں۔`, `اصل میں ${type} ہے ہماری۔`],
  }[lang]);
}

function factFor(
  slot: Slot, gen: GeneratedProfile, lang: Language, rng: Rng,
  ledger?: StatedLedger,
): string {
  const p = gen.profile;
  switch (slot) {
    case 'business_type': return typeAnswer(gen, lang, rng, ledger);
    case 'sells': return sellsFact(gen, lang, rng, ledger);
    case 'city': recordCity(ledger, gen); return pick(rng, {
      en: [`We are in ${gen.city.name}.`, `${gen.city.name}, that is where we are based.`, `Based in ${gen.city.name}.`],
      'ur-Latn': [`Hum ${gen.city.name} mein hain.`, `${gen.city.name} mein hai hamara setup.`, `Sheher ${gen.city.name} hai hamara.`],
      ur: [`ہم ${gen.city.ur} میں ہیں۔`, `${gen.city.ur} میں ہے ہمارا سیٹ اپ۔`, `شہر ${gen.city.ur} ہے ہمارا۔`],
    }[lang]);
    case 'locations': return locationsAnswer(gen, lang, rng, ledger);
    case 'holds_stock': return stockFact(gen, lang, rng, ledger);
    case 'buys_from_suppliers': return buysFact(gen, lang, rng, ledger);
    case 'credit_sales': return creditFact(gen, lang, rng, ledger);
    case 'pos_needed': return posFact(gen, lang, rng, ledger);
    case 'staff_count': record(ledger, 'staff_count', { staff_count: p.staff_count });
      return staffText(rng, lang, p.staff_count ?? 1);
    case 'payroll_needed': return payrollFact(gen, lang, rng, ledger);
    case 'manufactures': return manufacturesFact(gen, lang, rng, ledger);
    case 'business_name':
      record(ledger, 'business_name', { business_name: p.business_name });
      return pick(rng, {
      en: [`The name is ${p.business_name}.`, `It is called ${p.business_name}.`, `${p.business_name}, that is the name.`],
      'ur-Latn': [`Business ka naam ${p.business_name} hai.`, `Naam ${p.business_name} hai hamara.`, `${p.business_name} ke naam se hai business.`],
      ur: [`کاروبار کا نام ${p.business_name} ہے۔`, `نام ${p.business_name} ہے ہمارا۔`, `${p.business_name} کے نام سے ہے کاروبار۔`],
    }[lang]);
    case 'pain_points': return painFact(gen, lang, rng, ledger);
  }
}

const BOOL_SLOTS: Slot[] = ['holds_stock', 'buys_from_suppliers', 'credit_sales', 'pos_needed', 'payroll_needed', 'manufactures'];
const boolValue = (gen: GeneratedProfile, slot: Slot): boolean =>
  !!(gen.profile as any)[slot];

/** Bare / one-line answer for slots that allow it. */
function terseFor(
  slot: Slot, gen: GeneratedProfile, lang: Language, rng: Rng,
  ledger?: StatedLedger,
): string | null {
  const p = gen.profile;
  if (BOOL_SLOTS.includes(slot)) {
    const yes = boolValue(gen, slot);
    // A terse yes/no states only that boolean (in the context of the
    // question asked) — no channels, terms or extras ride along.
    record(ledger, slot, { [slot]: yes });
    return pick(rng, (yes ? {
      en: ['Yes, we do.', 'Yes, that is right.', 'Yes.'],
      'ur-Latn': ['Haan ji, bilkul.', 'Ji haan.', 'Haan, aisa hi hai.'],
      ur: ['جی ہاں، بالکل۔', 'جی ہاں۔', 'ہاں، ایسا ہی ہے۔'],
    } : {
      en: ['No, we do not.', 'No, not at all.', 'No.'],
      'ur-Latn': ['Nahi, bilkul nahi.', 'Ji nahi.', 'Nahi, aisa nahi hai.'],
      ur: ['نہیں، بالکل نہیں۔', 'جی نہیں۔', 'نہیں، ایسا نہیں ہے۔'],
    })[lang]);
  }
  if (slot === 'staff_count') {
    record(ledger, 'staff_count', { staff_count: p.staff_count });
    return pick(rng, {
      en: [`${p.staff_count} people.`, `${p.staff_count}.`, `Team of ${p.staff_count}.`],
      'ur-Latn': [`${p.staff_count} log.`, `${p.staff_count} banday hain.`, `Kul ${p.staff_count}.`],
      ur: [`${p.staff_count} لوگ۔`, `${p.staff_count} بندے ہیں۔`, `کل ${p.staff_count}۔`],
    }[lang]);
  }
  if (slot === 'city') {
    recordCity(ledger, gen);
    return lang === 'ur' ? `${gen.city.ur}۔` : `${gen.city.name}.`;
  }
  if (slot === 'business_name') {
    record(ledger, 'business_name', { business_name: p.business_name });
    return `${p.business_name}.`;
  }
  if (slot === 'sells') {
    record(ledger, 'sells', { sells: p.sells });
    const both = p.sells.includes('products') && p.sells.includes('services');
    const services = !both && p.sells.includes('services');
    return pick(rng, (both ? {
      en: ['Both, products and services.'], 'ur-Latn': ['Dono, samaan bhi services bhi.'], ur: ['دونوں، سامان بھی خدمات بھی۔'],
    } : services ? {
      en: ['Services only.'], 'ur-Latn': ['Sirf services.'], ur: ['صرف خدمات۔'],
    } : {
      en: ['Products only.'], 'ur-Latn': ['Sirf samaan.'], ur: ['صرف سامان۔'],
    })[lang]);
  }
  return null;
}

/** Self-correction: wrong value first, then the true fact. */
function correctionFor(
  slot: Slot, gen: GeneratedProfile, lang: Language, rng: Rng,
  ledger?: StatedLedger,
): string {
  const p = gen.profile;
  const fact = factFor(slot, gen, lang, rng, ledger);
  if (slot === 'staff_count') {
    const wrong = (p.staff_count ?? 1) + pick(rng, [2, 3, 5, -2].filter((d) => (p.staff_count ?? 1) + d > 0));
    return pick(rng, {
      en: [`No wait, not ${wrong} — ${fact.charAt(0).toLowerCase()}${fact.slice(1)}`, `Sorry, let me correct that. ${fact}`],
      'ur-Latn': [`Nahi nahi, ${wrong} nahi hain. ${fact}`, `Sorry, ghalat keh diya. ${fact}`],
      ur: [`نہیں نہیں، ${wrong} نہیں ہیں۔ ${fact}`, `معاف کیجیے، غلط کہہ دیا۔ ${fact}`],
    }[lang]);
  }
  if (slot === 'locations' && p.locations.length >= 2) {
    return pick(rng, {
      en: [`No no, not one place — ${p.locations.length} places. ${fact}`],
      'ur-Latn': [`Nahi nahi, ek jagah nahi hai, ${p.locations.length} jagahen hain. ${fact}`],
      ur: [`نہیں نہیں، ایک جگہ نہیں ہے، ${p.locations.length} جگہیں ہیں۔ ${fact}`],
    }[lang]);
  }
  if (BOOL_SLOTS.includes(slot)) {
    const wrongYes = !boolValue(gen, slot);
    const wrong = pick(rng, (wrongYes ? {
      en: ['Yes — wait, no.'], 'ur-Latn': ['Haan — nahi, rukain.'], ur: ['ہاں، نہیں، رکیں۔'],
    } : {
      en: ['No — wait, yes.'], 'ur-Latn': ['Nahi — haan, rukain.'], ur: ['نہیں، ہاں، رکیں۔'],
    })[lang]);
    return `${wrong} ${fact}`;
  }
  return pick(rng, {
    en: [`Sorry, let me say that properly. ${fact}`, `Wait, correction — ${fact.charAt(0).toLowerCase()}${fact.slice(1)}`],
    'ur-Latn': [`Sorry, sahi tarah batata hoon. ${fact}`, `Rukain, correction hai. ${fact}`],
    ur: [`معاف کیجیے، صحیح طرح بتاتا ہوں۔ ${fact}`, `رکیں، تصحیح ہے۔ ${fact}`],
  }[lang]);
}

const HEDGE_PREFIX: Tri = {
  en: ['Roughly speaking, ', 'I think ', 'More or less, '],
  'ur-Latn': ['Lagbhag ', 'Shayad ', 'Takreeban '],
  ur: ['تقریباً ', 'شاید ', 'کم و بیش '],
};

function hedge(text: string, lang: Language, rng: Rng): string {
  const prefix = pick(rng, HEDGE_PREFIX[lang]);
  const body = lang === 'ur' ? text : text.charAt(0).toLowerCase() + text.slice(1);
  return prefix + body;
}

/** One special detail (approval / pack size / tax / fiscal) + its update. */
function specialDetail(
  gen: GeneratedProfile, lang: Language, rng: Rng, exclude: Set<string> = new Set(),
): { id: string; text: string; update: Record<string, any> } | null {
  const p = gen.profile;
  const options: { id: string; text: string; update: Record<string, any> }[] = [];
  if (gen.approvalThreshold) {
    const amt = gen.approvalThreshold;
    const lakh = amt / 100_000;
    const isPkr = !p.currency || p.currency === 'PKR';
    options.push({ id: 'approval',
      text: pick(rng, {
        en: [`Purchases above ${p.currency} ${fmt(amt)} need my approval.`],
        'ur-Latn': [isPkr
          ? `${lakh} lakh se upar ki khareed main khud approve karta hoon.`
          : `${p.currency} ${fmt(amt)} se upar ki khareed main khud approve karta hoon.`],
        ur: [isPkr
          ? `${fmt(amt)} روپے سے اوپر کی خریداری میں خود منظور کرتا ہوں۔`
          : `${p.currency} ${fmt(amt)} سے اوپر کی خریداری میں خود منظور کرتا ہوں۔`],
      }[lang]),
      update: { special_rules: [`POs above ${p.currency ?? 'PKR'} ${fmt(amt)} need owner approval`] },
    });
  }
  const uom = gen.uoms[0];
  if (uom) {
    options.push({ id: 'uom',
      text: pick(rng, {
        en: [`Goods come in ${uom.name}s of ${uom.factor} ${uom.base}.`],
        'ur-Latn': [`Maal ${uom.name} mein aata hai, ek ${uom.name} ${uom.factor} ${uom.base} ka hota hai.`],
        ur: [`مال ${uom.name} میں آتا ہے، ایک ${uom.name} ${uom.factor} ${uom.base} کا ہوتا ہے۔`],
      }[lang]),
      update: { special_rules: [`goods packed in ${uom.name}s of ${uom.factor} ${uom.base}`] },
    });
  }
  if (p.tax?.fbr_pos || p.tax?.sales_tax_registered) {
    options.push({ id: 'tax',
      text: pick(rng, (p.tax?.fbr_pos ? {
        en: ['Our counter is FBR POS registered.'],
        'ur-Latn': ['Counter FBR POS par registered hai hamara.'],
        ur: ['کاؤنٹر FBR POS پر رجسٹرڈ ہے ہمارا۔'],
      } : {
        en: ['We are sales tax registered.'],
        'ur-Latn': ['Sales tax registered hain hum.'],
        ur: ['ہم سیلز ٹیکس رجسٹرڈ ہیں۔'],
      })[lang]),
      // Only the subfield the owner stated (FBR POS vs sales tax).
      update: { tax: p.tax?.fbr_pos
        ? { fbr_pos: true } : { sales_tax_registered: true } },
    });
  }
  if (p.fiscal_year_start_month) {
    const m = p.fiscal_year_start_month;
    options.push({ id: 'fiscal',
      text: pick(rng, {
        en: [`Our fiscal year starts in month ${m}.`],
        'ur-Latn': [`Fiscal year month ${m} se shuru hota hai hamara.`],
        ur: [`مالی سال مہینہ ${m} سے شروع ہوتا ہے ہمارا۔`],
      }[lang]),
      update: { fiscal_year_start_month: m },
    });
  }
  const fresh = options.filter((o) => !exclude.has(o.id));
  return fresh.length ? pick(rng, fresh) : null;
}

/**
 * The label fragment for `slot`: exactly what the owner stated when
 * answering it, from the ledger. Never the hidden generator profile —
 * a missing fragment yields {} and the grounding/completeness gates
 * drop the dialogue rather than inventing the fact.
 */
function updateFor(slot: Slot, ledger: StatedLedger): Record<string, any> {
  return ledger[slot] ?? {};
}

const CONFIDENCE_RANGE: Record<Clarity, [number, number]> = {
  clear: [0.9, 0.985],
  volunteered: [0.88, 0.98],
  terse: [0.78, 0.9],
  corrected: [0.82, 0.94],
  hedged: [0.58, 0.78],
};

function confidenceFor(rng: Rng, clarity: Clarity, typo: boolean): number {
  let [lo, hi] = CONFIDENCE_RANGE[clarity];
  if (typo) { lo = Math.max(0.55, lo - 0.05); hi = Math.max(lo + 0.01, hi - 0.03); }
  return Math.round((lo + rng() * (hi - lo)) * 1000) / 1000;
}

// ------------------------------------------------------------- alignment
export interface TurnAlignment {
  turn: number;
  /** Slot the agent asked in the previous reply; null on the opening turn. */
  asked_slot: Slot | null;
  answered_slots: Slot[];
  /** null when nothing was asked (opening / volunteered). */
  on_topic: boolean | null;
  deflection: boolean;
  question_back: boolean;
  correction: boolean;
  typo: boolean;
  clarity: Clarity | null;
  owner_language: Language;
  agent_language: Language;
  /** Question the agent asks in THIS turn's reply (null when done). */
  question_slot: Slot | null;
  question: string | null;
  opening: string;
  confidence: Record<string, number>;
}

interface DialogueResult {
  messages: TrainExample['messages'];
  turns: Record<string, any>[];
  script: string[];
  draft: Record<string, any>;
  alignment: TurnAlignment[];
  switched: boolean;
  done: boolean;
}

function simulateDialogue(
  gen: GeneratedProfile, startLanguage: Language, rng: Rng, system: string,
): DialogueResult {
  // Question priority with the middle blocks shuffled per dialogue.
  const order: Slot[] = [
    'business_type', 'sells', 'city', 'locations',
    ...shuffle(rng, ['holds_stock', 'buys_from_suppliers', 'credit_sales', 'pos_needed'] as Slot[]),
    ...shuffle(rng, ['staff_count', 'payroll_needed', 'manufactures'] as Slot[]),
    'business_name', 'pain_points',
  ];
  const filled = new Set<Slot>();
  const askedCount = new Map<Slot, number>();
  const usedQuestions = new Set<string>();
  const parkedUntil = new Map<Slot, number>(); // deflected: revisit later
  let draft: Record<string, any> = {};
  let currentLang: Language = startLanguage;
  // ~12% of dialogues switch language mid-way; the agent follows the owner.
  // (Switches INTO Urdu script from a Latin-script dialogue are avoided:
  // validate.ts script discipline forbids Arabic script in en/ur-Latn user
  // turns — see FIX-D-onboarding.md pipeline notes.)
  const switchAtTurn = chance(rng, 0.12) ? int(rng, 3, 5) : -1;
  const switchTo: Language = startLanguage === 'ur-Latn' ? 'en'
    : startLanguage === 'en' ? 'ur-Latn'
    : chance(rng, 0.7) ? 'ur-Latn' : 'en';
  let switched = false;

  const messages: TrainExample['messages'] = [{ role: 'system', content: system }];
  const turns: Record<string, any>[] = [];
  const script: string[] = [];
  const alignment: TurnAlignment[] = [];
  let pendingSlot: Slot | null = null;
  let lastAskedSlot: Slot | null = null;
  let pendingAgentAnswer: string | null = null;
  let deflections = 0;
  let done = false;
  // Acknowledgements are dealt without replacement so the agent does not
  // open two replies in one dialogue with the same line.
  const ackDeck = shuffle(rng, [...ONBOARDING_ACK_BANK[startLanguage]]);
  const moveOnDeck = shuffle(rng, [...MOVE_ON_ACK[startLanguage]]);
  const usedCodeMix = new Set<string>();
  const usedSpecial = new Set<string>();
  const ledger: StatedLedger = {};
  const nextAck = (lang: Language, moveOn: boolean): string => {
    const deck = moveOn ? moveOnDeck : ackDeck;
    // After a language switch the deck is in the old language; deal fresh.
    if (lang !== startLanguage || !deck.length) {
      return pick(rng, (moveOn ? MOVE_ON_ACK : ONBOARDING_ACK_BANK)[lang]);
    }
    return deck.pop()!;
  };

  const nextSlot = (turnNo: number): Slot | null => {
    const open = order.filter((s) => !filled.has(s) && s !== lastAskedSlot);
    if (!open.length) return null;
    const ready = open.filter((s) => (parkedUntil.get(s) ?? 0) <= turnNo);
    return (ready.length ? ready : open)[0];
  };

  for (let turnNo = 1; turnNo <= 14 && !done; turnNo++) {
    if (turnNo === switchAtTurn && currentLang !== switchTo) {
      currentLang = switchTo;
      switched = true;
    }
    const lang = currentLang;
    const askedSlot = pendingSlot;
    const answered: Slot[] = [];
    let clarity: Clarity | null = null;
    let deflection = false;
    let questionBack = false;
    let correction = false;
    const typo = chance(rng, 0.08);
    let ownerText = '';
    const extraUpdates: Record<string, any>[] = [];

    if (turnNo === 1) {
      // Opening: full intro, partial intro, or a vague "I need a system".
      const roll = rng();
      if (roll < 0.45) {
        ownerText = introFact(gen, lang, rng, ledger);
        answered.push('business_type', 'city', 'business_name');
      } else if (roll < 0.7) {
        const type = typePhrase(gen.label, gen.profile.industry ?? '', lang, rng);
        recordType(ledger, gen, type);
        recordCity(ledger, gen);
        const city = lang === 'ur' ? gen.city.ur : gen.city.name;
        ownerText = pick(rng, {
          en: [`Hello, we run ${type} in ${city}.`, `Assalam o alaikum, I have ${type} in ${city} and I need a system for it.`],
          'ur-Latn': [`Assalam o alaikum, ${city} mein hamari ${type} hai, system chahiye is ke liye.`, `Ji, ${city} se hoon, hamari ${type} hai.`],
          ur: [`السلام علیکم، ${city} میں ہماری ${type} ہے، اس کے لیے نظام چاہیے۔`, `جی، ${city} سے ہوں، ہماری ${type} ہے۔`],
        }[lang]);
        answered.push('business_type', 'city');
      } else if (roll < 0.9) {
        const type = typePhrase(gen.label, gen.profile.industry ?? '', lang, rng);
        recordType(ledger, gen, type);
        record(ledger, 'business_name', { business_name: gen.profile.business_name });
        ownerText = pick(rng, {
          en: [`Hello, I run ${gen.profile.business_name}, ${type}. I need a system to manage it.`],
          'ur-Latn': [`Assalam o alaikum, mera business ${gen.profile.business_name} hai, ${type} hai. System chahiye mujhe.`],
          ur: [`السلام علیکم، میرا کاروبار ${gen.profile.business_name} ہے، ${type} ہے۔ نظام چاہیے مجھے۔`],
        }[lang]);
        answered.push('business_type', 'business_name');
      } else {
        ownerText = pick(rng, {
          en: ['Hello, I need a system for my business.', 'Assalam o alaikum, I want software to manage my business.'],
          'ur-Latn': ['Assalam o alaikum, mujhe apne business ke liye system chahiye.', 'Ji, business ke liye software chahiye tha mujhe.'],
          ur: ['السلام علیکم، مجھے اپنے کاروبار کے لیے نظام چاہیے۔', 'جی، کاروبار کے لیے سافٹ ویئر چاہیے تھا مجھے۔'],
        }[lang]);
      }
      clarity = 'volunteered';
      // Owners often volunteer extra facts up front (keeps dialogues
      // in the 6-9 turn range instead of one slot per turn throughout).
      for (let n = 0; n < 2 && chance(rng, n === 0 ? 0.65 : 0.3); n++) {
        const extra = order.find((s) => !answered.includes(s) && s !== 'pain_points');
        if (!extra) break;
        ownerText += ` ${factFor(extra, gen, lang, rng, ledger)}`;
        answered.push(extra);
      }
    } else if (askedSlot) {
      const openCount = order.filter((s) => !filled.has(s)).length;
      const canDeflect = openCount >= 3 && deflections < 2
        && (askedCount.get(askedSlot) ?? 0) < 2 && askedSlot !== 'pain_points';
      if (canDeflect && chance(rng, 0.028)) {
        deflection = true;
        deflections++;
        ownerText = pick(rng, DEFLECTIONS[lang]);
        parkedUntil.set(askedSlot, turnNo + 2);
      } else {
        const roll = rng();
        if (roll < 0.06) {
          correction = true;
          clarity = 'corrected';
          ownerText = correctionFor(askedSlot, gen, lang, rng, ledger);
        } else if (roll < 0.16 && terseFor(askedSlot, gen, lang, rng, ledger)) {
          clarity = 'terse';
          ownerText = terseFor(askedSlot, gen, lang, rng, ledger)!;
        } else if (roll < 0.26) {
          clarity = 'hedged';
          ownerText = hedge(factFor(askedSlot, gen, lang, rng, ledger), lang, rng);
        } else {
          clarity = 'clear';
          ownerText = factFor(askedSlot, gen, lang, rng, ledger);
        }
        answered.push(askedSlot);
        // Volunteered extra facts (never pain_points early, never a repeat).
        for (let n = 0; n < 2 && chance(rng, n === 0 ? 0.55 : 0.18); n++) {
          const extra = order.find((s) => !filled.has(s) && !answered.includes(s)
            && s !== 'pain_points');
          if (!extra) break;
          ownerText += ` ${factFor(extra, gen, lang, rng, ledger)}`;
          answered.push(extra);
        }
        // Occasional special detail riding along with a relevant answer.
        if (chance(rng, 0.16)) {
          const special = specialDetail(gen, lang, rng, usedSpecial);
          if (special) {
            usedSpecial.add(special.id);
            ownerText += ` ${special.text}`;
            extraUpdates.push(special.update);
          }
        }
      }
    }

    // Owner asks a question back (with or without answering).
    if (!deflection && chance(rng, turnNo === 1 ? 0.06 : 0.09)) {
      const [q, a] = pick(rng, QUESTION_BACK[lang]);
      ownerText += ` ${q}`;
      pendingAgentAnswer = a;
      questionBack = true;
    }
    // Roman owners tack on code-mixed system wishes.
    if (lang === 'ur-Latn' && !deflection && chance(rng, 0.34)) {
      const fresh = ROMAN_CODE_MIX.filter((c) => !usedCodeMix.has(c));
      if (fresh.length) {
        const clause = pick(rng, fresh);
        usedCodeMix.add(clause);
        ownerText += ` ${clause}`;
      }
    }
    ownerText = ownerSurface(rng, ownerText, lang, typo);
    script.push(ownerText);

    // ---- profile update from what was actually stated this turn
    const update: Record<string, any> = { language: lang };
    const confidence: Record<string, number> = {};
    for (const slot of answered) {
      Object.assign(update, updateFor(slot, ledger));
      filled.add(slot);
      confidence[slot] = confidenceFor(rng, clarity ?? 'clear', typo);
    }
    for (const extra of extraUpdates) {
      for (const [k, v] of Object.entries(extra)) {
        update[k] = Array.isArray(v) && Array.isArray(update[k])
          ? [...new Set([...update[k], ...v])] : v;
      }
    }
    if (Object.keys(confidence).length) update.confidence = confidence;
    draft = mergeProfile(draft, update);

    // ---- agent reply: ack (+ answer to owner question) + ONE next question
    const upcoming = nextSlot(turnNo);
    let opening: string;
    let question: string | null = null;
    let questionSlot: Slot | null = null;
    if (!upcoming) {
      done = true;
      opening = pick(rng, CLOSING_BANK[lang]);
      question = opening;
    } else {
      opening = nextAck(lang, deflection);
      const phrasings = ONBOARDING_QUESTION_BANK[upcoming][lang]
        .filter((q) => !usedQuestions.has(q));
      question = pick(rng, phrasings.length ? phrasings : ONBOARDING_QUESTION_BANK[upcoming][lang]);
      questionSlot = upcoming;
      usedQuestions.add(question);
      askedCount.set(upcoming, (askedCount.get(upcoming) ?? 0) + 1);
    }
    const replyParts = [opening];
    if (pendingAgentAnswer) {
      replyParts.push(pendingAgentAnswer);
      pendingAgentAnswer = null;
    }
    if (!done && question) replyParts.push(question);
    const reply = replyParts.join(' ');

    const missing = SLOT_ORDER.filter((s) => !filled.has(s));
    const assistant = {
      reply,
      // Per-turn language follows the owner's current language (switches
      // included); ex.language is the starting language.
      language: lang,
      profile_update: update,
      missing_slots: missing,
      done,
    };
    turns.push(assistant);
    messages.push({ role: 'user', content: ownerText });
    messages.push({ role: 'assistant', content: JSON.stringify(assistant) });
    alignment.push({
      turn: turnNo,
      asked_slot: askedSlot,
      answered_slots: answered,
      on_topic: askedSlot === null ? null : answered.includes(askedSlot),
      deflection,
      question_back: questionBack,
      correction,
      typo,
      clarity: deflection ? null : clarity,
      owner_language: lang,
      agent_language: lang,
      question_slot: questionSlot,
      question: done ? null : question,
      opening,
      confidence,
    });
    lastAskedSlot = questionSlot;
    pendingSlot = questionSlot;
  }

  return { messages, turns, script, draft, alignment, switched, done };
}

/** Owner turns of one simulated dialogue (kept for API compatibility). */
export function buildScript(gen: GeneratedProfile, lang: Language, rng: Rng): string[] {
  return simulateDialogue(gen, lang, rng, '').script;
}

// ------------------------------------------------------------- generator
function languageFor(r: number): Language {
  // en 40% / Urdu script 30% / Roman Urdu 30% (60% Urdu/Roman overall)
  return r < 0.4 ? 'en' : r < 0.7 ? 'ur' : 'ur-Latn';
}

export function generateOnboarding(seed: string, count: number): GenResult {
  const examples: TrainExample[] = [];
  const dropped: Record<string, number> = {};
  const drop = (reason: string) => { dropped[reason] = (dropped[reason] ?? 0) + 1; };
  const system = onboardingSystemPrompt({}, [...REQUIRED_SLOTS]);

  for (let i = 0; i < count; i++) {
    const rng = rngFor(seed, 'onboarding', i);
    const language = languageFor(rng());
    const label = BUSINESS_TYPE_LABELS[i % BUSINESS_TYPE_LABELS.length];
    const gen = generateProfile(rng, {
      language, label, knownCityOnly: true, sameCityLocations: true,
    });
    const dlg = simulateDialogue(gen, language, rng, system);

    if (dlg.turns.some((t) => !OnboardTurnSchema.safeParse(t).success)) {
      drop('turn_schema_invalid'); continue;
    }
    if (dlg.turns.length < 4) { drop('dialogue_too_short'); continue; }
    if (!dlg.done) { drop('dialogue_not_done'); continue; }
    if (dlg.turns[dlg.turns.length - 1].missing_slots.length) {
      drop('final_missing_slots'); continue;
    }
    const gold = gen.profile;
    if (dlg.draft.business_type !== gold.business_type) { drop('final_business_type_mismatch'); continue; }
    if (dlg.draft.city !== gold.city) { drop('final_city_mismatch'); continue; }
    if (dlg.draft.staff_count !== gold.staff_count) { drop('final_staff_count_mismatch'); continue; }
    // No consecutive repeat question (slot or text) — by construction, but
    // guard so a future edit cannot silently reintroduce it.
    let repeat = false;
    for (let t = 1; t < dlg.alignment.length; t++) {
      const a = dlg.alignment[t - 1];
      const b = dlg.alignment[t];
      if (a.question && b.question && a.question === b.question) repeat = true;
      if (a.question_slot && a.question_slot === b.question_slot) repeat = true;
    }
    if (repeat) { drop('consecutive_repeat_question'); continue; }
    // Grounding gate: every label fact must trace to owner words stated
    // by that turn. Construction should make this a no-op; a failure
    // here means a fact function recorded more than it phrased.
    const grounding = validateGrounding(
      dlg.script, dlg.turns.map((t) => t.profile_update),
    );
    if (!grounding.ok) {
      drop(`grounding_failed:${grounding.errors[0].field}`); continue;
    }

    const answerTurns = dlg.alignment.filter((a) => a.on_topic !== null);
    examples.push({
      id: `train-onboarding-${String(i + 1).padStart(6, '0')}`,
      task: 'onboarding',
      language,
      category: label,
      messages: dlg.messages,
      raw: {
        // gold_profile is generator provenance only; the trained label
        // (turns/final_profile) is built from owner statements and may
        // legitimately carry fewer facts than the hidden profile.
        input: { script: dlg.script, gold_profile: gold },
        output: { turns: dlg.turns },
        final_profile: dlg.draft,
        alignment: dlg.alignment,
      },
      meta: {
        city: gold.city ?? '',
        staff_count: gold.staff_count ?? 0,
        turns: dlg.turns.length,
        done: dlg.done,
        language_switched: dlg.switched,
        on_topic_rate: answerTurns.length
          ? Math.round(1000 * answerTurns.filter((a) => a.on_topic).length / answerTurns.length) / 1000
          : 1,
        deflections: dlg.alignment.filter((a) => a.deflection).length,
        questions_back: dlg.alignment.filter((a) => a.question_back).length,
        corrections: dlg.alignment.filter((a) => a.correction).length,
        typos: dlg.alignment.filter((a) => a.typo).length,
      },
    });
  }

  return { examples, attempted: count, dropped };
}
