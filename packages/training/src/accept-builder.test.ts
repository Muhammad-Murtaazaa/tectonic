// FIX-C acceptance tests for the free-text builder dataset.
// Generated sample = the full 2,000-row deterministic builder set; gold
// checks read data/gold/gold-builder.jsonl. These encode the reviewer
// defects so they cannot regress silently.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BusinessProfileSchema, ModulePlanSchema } from '../../schemas/src/index';
import { closureHolds, normalizePlan } from '../../core/src/plan';
import { categoryShares, chartTemplateFor, generateBuilder } from './gen-builder';
import {
  AREAS_BY_CITY, BAZAAR_AREAS, BUSINESS_TYPE_LABELS, CITIES,
  SEED_BUSINESS_TYPES, generateProfile, seedCityRule, painAllowedFor,
} from './gen-profiles';
import { rngFor } from './prng';

const { examples } = generateBuilder('tectonic-train-v0', 2000);
const ARABIC = /[\u0600-\u06FF]/;
const ROMAN_MARKERS = /\b(hai|hain|mein|mera|meri|hum|udhaar|godam|dukaan|khareed|manzuri|banday|kaam|chahiye|wala|walay|gahak|tankhwah|karobar)\b/i;

const sentenceCount = (s: string) =>
  s.split(/(?<=[.!؟۔])\s+/).filter(Boolean).length;
const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

const rows = examples.map((ex) => ({
  ex,
  description: ex.raw.input.description as string,
  profile: ex.raw.output.profile as any,
  plan: ex.raw.output.plan as any,
  modules: (ex.raw.output.plan.modules as any[]).map((m) => m.key as string),
}));

describe('builder row format v2', () => {
  it('keeps ~2,000 deterministic rows, free-text in, {profile, plan} out', () => {
    expect(examples.length).toBe(2000);
    const again = generateBuilder('tectonic-train-v0', 50).examples;
    expect(again.map((e) => e.messages)).toEqual(
      examples.slice(0, 50).map((e) => e.messages));
    for (const { ex, description, profile, plan } of rows) {
      expect(ex.messages[1].content).toBe(description);
      expect(() => JSON.parse(description)).toThrow(); // not a profile dump
      expect(JSON.parse(ex.messages[2].content)).toEqual({ profile, plan });
      expect(ex.raw.input.profile).toEqual(profile);
      expect(BusinessProfileSchema.safeParse(profile).success).toBe(true);
      expect(ModulePlanSchema.safeParse(plan).success).toBe(true);
      expect(plan.modules[0].key).toBe('finance');
      expect(closureHolds(plan.modules.map((m: any) => m.key))).toBe(true);
      const normalized = normalizePlan(plan).modules.map((m) => m.key).sort();
      expect(normalized).toEqual(plan.modules.map((m: any) => m.key).sort());
      // No invented name: either the owner said it, or the field is
      // omitted. Placeholder descriptors are banned (v2 stream C).
      expect(profile.business_name === undefined
        || description.includes(profile.business_name)).toBe(true);
      expect(profile.business_name ?? '')
        .not.toMatch(/unnamed|naam nahi bataya|نام نہیں بتایا/);
    }
  });

  it('samples all 464 seed business types across >=14 categories', () => {
    expect(new Set(examples.map((e) => e.meta?.seed_id)).size).toBe(464);
    expect(new Set(examples.map((e) => e.category)).size).toBeGreaterThanOrEqual(14);
    expect(SEED_BUSINESS_TYPES).toHaveLength(464);
    for (const s of SEED_BUSINESS_TYPES) {
      expect(s.provenance).not.toMatch(/SMEDA/i);
      expect(JSON.stringify(s)).not.toMatch(/SMEDA/);
    }
  });
});

describe('language is real, not a tag', () => {
  it('ur rows are Urdu script, ur-Latn rows carry Roman Urdu, en is clean', () => {
    for (const { ex, description, plan } of rows) {
      if (ex.language === 'ur') {
        expect(ARABIC.test(description)).toBe(true);
        const letters = description.replace(/[^\p{L}]/gu, '');
        const arabic = [...letters].filter((c) => ARABIC.test(c)).length;
        expect(arabic / letters.length).toBeGreaterThan(0.4);
      } else {
        expect(ARABIC.test(description)).toBe(false);
      }
      if (ex.language === 'ur-Latn') expect(ROMAN_MARKERS.test(description)).toBe(true);
      // Reasons in the owner's language/script.
      for (const m of plan.modules) {
        if (ex.language === 'ur') expect(ARABIC.test(m.reason)).toBe(true);
        else expect(ARABIC.test(m.reason)).toBe(false);
      }
    }
    const romanReasons = rows.filter((r) => r.ex.language === 'ur-Latn')
      .flatMap((r) => r.plan.modules.map((m: any) => m.reason));
    const marked = romanReasons.filter((r: string) => ROMAN_MARKERS.test(r)).length;
    expect(marked / romanReasons.length).toBeGreaterThan(0.8);
  });

  it('finance reasons use many templates per language, not one pattern', () => {
    for (const lang of ['en', 'ur-Latn', 'ur'] as const) {
      const reasons = rows.filter((r) => r.ex.language === lang)
        .map((r) => r.plan.modules[0].reason as string);
      const skeleton = (s: string) => s.replace(/\d[\d,]*/g, 'N')
        .replace(/[A-Z][\w&' -]{2,40}?(?= is| are| ka| ki| mein| سے| کا| کی| میں|\.|,)/g, 'X');
      const counts = new Map<string, number>();
      for (const r of reasons) counts.set(skeleton(r), (counts.get(skeleton(r)) ?? 0) + 1);
      expect(counts.size).toBeGreaterThanOrEqual(10);
      expect(Math.max(...counts.values()) / reasons.length).toBeLessThan(0.25);
    }
  });

  it('no filler sentence skeleton reaches 5% of rows', () => {
    const counts = new Map<string, number>();
    for (const { description, profile } of rows) {
      const seen = new Set<string>();
      for (const sentence of description.split(/(?<=[.!؟۔])\s+/)) {
        let norm = sentence.replace(/\d[\d,]*/g, 'N')
          .replaceAll(profile.city ?? '', 'X')
          .replaceAll(profile.industry ?? '', 'X');
        if (profile.business_name) norm = norm.replaceAll(profile.business_name, 'X');
        if (!seen.has(norm)) { seen.add(norm); counts.set(norm, (counts.get(norm) ?? 0) + 1); }
      }
    }
    expect(Math.max(...counts.values()) / rows.length).toBeLessThan(0.05);
  });
});

describe('generator bug fixes', () => {
  it('Gulf rows use local currency limits and a non-PK chart', () => {
    const gulf = rows.filter((r) => ['AED', 'SAR'].includes(r.profile.currency));
    expect(gulf.length).toBeGreaterThan(50);
    for (const { description, profile, plan } of gulf) {
      const all = description + JSON.stringify(profile) + JSON.stringify(plan);
      expect(all).not.toMatch(/PKR|lakh|لاکھ/i);
      expect(plan.modules[0].settings.chart_template).toBe('gulf_sme_generic');
      const purchasing = plan.modules.find((m: any) => m.key === 'purchasing');
      if (purchasing?.settings.approval_threshold) {
        expect(purchasing.settings.approval_currency).toBe(profile.currency);
      }
    }
  });

  it('every neighbourhood belongs to its location city', () => {
    const cityNames = CITIES.map((c) => c.name).sort((a, b) => b.length - a.length);
    const allAreas = new Map<string, string[]>();
    for (const [city, areas] of Object.entries(AREAS_BY_CITY)) {
      for (const a of areas) allAreas.set(a, [...(allAreas.get(a) ?? []), city]);
    }
    for (const { profile } of rows) {
      for (const loc of profile.locations) {
        let rest = loc.name as string;
        let locCity = profile.city as string;
        for (const c of cityNames) {
          if (rest.startsWith(`${c} `)) { locCity = c; rest = rest.slice(c.length + 1); break; }
        }
        for (const [area, cities] of allAreas) {
          if (rest.startsWith(`${area} `)) expect(cities).toContain(locCity);
        }
      }
    }
  });

  it('no credit contradictions', () => {
    for (const { profile, plan } of rows) {
      const sales = plan.modules.find((m: any) => m.key === 'sales');
      const rules = (profile.special_rules ?? []).join(' ');
      if (profile.credit_sales === false) {
        expect(sales.settings.credit_control).toBe(false);
        expect(sales.settings.credit_terms_days).toBeUndefined();
        expect(rules).not.toMatch(/credit terms|udhaar \d|ادھار \d/i);
      }
      if (profile.credit_sales === undefined) {
        expect(sales.settings.credit_control).toBeUndefined();
        expect(sales.settings.credit_terms_days).toBeUndefined();
      }
      if (sales.settings.credit_terms_days) expect(profile.credit_sales).toBe(true);
    }
  });

  it('payroll asked for -> people module (documented micro deferral aside)', () => {
    for (const { ex, profile, modules } of rows) {
      if (profile.payroll_needed === true) expect(modules).toContain('people');
      if (String(ex.meta?.judgement).includes('payroll_micro_deferral')) {
        expect(modules).not.toContain('people');
      }
    }
  });

  it('chart template follows sector, never trading for services/construction', () => {
    expect(chartTemplateFor('construction contractor', 'PK')).toBe('generic_construction');
    expect(chartTemplateFor('services agency', 'PK')).toBe('generic_services');
    expect(chartTemplateFor('agriculture and livestock', 'PK')).toBe('generic_agriculture');
    expect(chartTemplateFor('retail', 'AE')).toBe('gulf_sme_generic');
    for (const { ex, profile, plan } of rows) {
      expect(plan.modules[0].settings.chart_template)
        .toBe(chartTemplateFor(ex.category, profile.country));
      if (['services agency', 'construction contractor'].includes(ex.category)
        && profile.country === 'PK') {
        expect(plan.modules[0].settings.chart_template).not.toBe('pk_sme_trading');
      }
    }
  });

  it('walk-in unknown always asks, never silently guesses POS', () => {
    let unknown = 0;
    for (const { profile, plan, modules } of rows) {
      if (profile.pos_needed === undefined) {
        unknown++;
        expect(modules).not.toContain('pos');
        expect(plan.questions.some((q: string) =>
          /walk-in|counter|کاؤنٹر/i.test(q))).toBe(true);
      }
      if (profile.pos_needed === true) expect(modules).toContain('pos');
    }
    expect(unknown).toBeGreaterThan(100);
  });

  it('module decisions are judgement, not 100% boolean copy', () => {
    const map: Record<string, string> = {
      inventory: 'holds_stock', purchasing: 'buys_from_suppliers',
      manufacturing: 'manufactures', people: 'payroll_needed',
      projects: 'projects', service: 'after_sales_service', pos: 'pos_needed',
    };
    let total = 0; let copied = 0;
    for (const { profile, modules } of rows) {
      for (const [mod, field] of Object.entries(map)) {
        if (profile[field] !== undefined) {
          total++;
          if (modules.includes(mod) === profile[field]) copied++;
        }
      }
    }
    expect(copied / total).toBeLessThan(0.99);
    const judgementRows = examples.filter((e) => e.raw.judgement.length > 0).length;
    expect(judgementRows / examples.length).toBeGreaterThan(0.2);
    // Some profile fields are genuinely unknown/inferred, not all explicit.
    const withUnknown = examples.filter((e) => String(e.meta?.unknown).length > 0).length;
    expect(withUnknown / examples.length).toBeGreaterThan(0.3);
  });
});

describe('gold set format v2', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const gold = readFileSync(resolve(here, '../data/gold/gold-builder.jsonl'), 'utf8')
    .split('\n').filter(Boolean).map((l) => JSON.parse(l));

  it('150 rows, free-text + extracted profile + plan, agent-authored label', () => {
    expect(gold).toHaveLength(150);
    for (const g of gold) {
      const { description, profile } = g.raw.input;
      const { plan } = g.raw.output;
      expect(g.messages[1].content).toBe(description);
      expect(JSON.parse(g.messages[2].content)).toEqual({ profile, plan });
      expect(g.raw.output.profile).toEqual(profile);
      expect(g.meta.gold).toBe(true);
      expect(g.meta.authored_by).toBe('agent');
      expect(g.meta.review_status).toBe('pending-human-review');
      expect(BusinessProfileSchema.safeParse(profile).success).toBe(true);
      expect(ModulePlanSchema.safeParse(plan).success).toBe(true);
      expect(closureHolds(plan.modules.map((m: any) => m.key))).toBe(true);
      expect(profile.business_name === undefined
        || description.toLowerCase().includes(profile.business_name.toLowerCase()))
        .toBe(true);
      expect(profile.business_name ?? '')
        .not.toMatch(/unnamed|naam nahi bataya|نام نہیں بتایا/);
      if (profile.payroll_needed === true) {
        expect(plan.modules.map((m: any) => m.key)).toContain('people');
      }
      if (['services', 'construction'].includes(profile.business_type)) {
        expect(plan.modules[0].settings.chart_template).not.toBe('pk_sme_trading');
      }
    }
  });

  it('manufacturing rule applied consistently (radiator/mithai/biscuit)', () => {
    const byId = Object.fromEntries(gold.map((g: any) => [g.id, g]));
    const mods = (id: string) => byId[id].raw.output.plan.modules.map((m: any) => m.key);
    // Biscuit maker for distributors + mithai karkhana: manufacturing.
    expect(mods('gold-builder-063')).toContain('manufacturing');
    expect(mods('gold-builder-061')).toContain('manufacturing');
    // Radiator workshop job-work + own-counter bakery kitchen: documented
    // exceptions, no manufacturing module, judgement note on the row.
    expect(mods('gold-builder-113')).not.toContain('manufacturing');
    expect(byId['gold-builder-113'].meta.judgement_note).toMatch(/manufacturing/i);
    expect(mods('gold-builder-058')).not.toContain('manufacturing');
    expect(byId['gold-builder-058'].meta.judgement_note).toMatch(/manufacturing/i);
  });
});

describe('v2 stream C: builder/profile quality', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const gold = readFileSync(resolve(here, '../data/gold/gold-builder.jsonl'), 'utf8')
    .split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const seedById = new Map(SEED_BUSINESS_TYPES.map((s) => [s.seed_id, s]));

  it('descriptions mix terse/vague with detailed, near gold length for a substantial share', () => {
    const goldDesc = gold.map((g: any) => g.raw.input.description as string);
    const goldSent = avg(goldDesc.map(sentenceCount));
    const goldWords = avg(goldDesc.map(wordCount));
    const desc = rows.map((r) => r.description);
    const sent = desc.map(sentenceCount);
    const words = desc.map(wordCount);
    // v1: ~10.8 sentences / ~94 words vs gold ~3.0 / ~39 (checklist rows).
    expect(avg(sent)).toBeLessThan(6.5);
    expect(avg(words)).toBeLessThan(58);
    // Substantial share near gold length.
    expect(sent.filter((n) => n <= 4).length / sent.length).toBeGreaterThan(0.35);
    expect(words.filter((n) => n <= Math.ceil(goldWords * 1.2)).length / words.length)
      .toBeGreaterThan(0.3);
    expect(goldSent).toBeLessThan(4); // sanity: gold really is short
    // Detailed extraction-rich rows are kept, not flattened away.
    expect(sent.filter((n) => n >= 9).length / sent.length).toBeGreaterThan(0.1);
    const styles = new Map<string, number>();
    for (const ex of examples) {
      const st = String(ex.meta?.description_style);
      styles.set(st, (styles.get(st) ?? 0) + 1);
    }
    expect((styles.get('terse') ?? 0) / examples.length).toBeGreaterThan(0.35);
    expect((styles.get('detailed') ?? 0) / examples.length).toBeGreaterThan(0.1);
    // Terse rows really are near gold length.
    const terse = rows.filter((r) => r.ex.meta?.description_style === 'terse');
    expect(avg(terse.map((r) => sentenceCount(r.description))))
      .toBeLessThan(goldSent + 1);
    // Judgement rows kept.
    const judgementRows = examples.filter((e) => e.raw.judgement.length > 0).length;
    expect(judgementRows / examples.length).toBeGreaterThan(0.2);
  });

  it('negation scope: no "do not sell on credit for every customer" mislabels', () => {
    // That phrase means SOME customers get credit; v1 labelled all such
    // rows credit_sales=false (combo cross-product of head x tail).
    const ambiguous = [
      /do not sell on credit for every/i,
      /nahi bechte har gahak/i,
      /نہیں بیچتے ہر گاہک/,
      /udhaar bilkul nahi chalta har/i,
    ];
    for (const { description, profile } of rows) {
      for (const re of ambiguous) expect(description).not.toMatch(re);
      if (profile.credit_sales === false) {
        expect(description).not.toMatch(/for every customer/i);
      }
    }
    // Unambiguous cash-only phrasing exists in all three languages.
    const cashOnly = rows.filter((r) => r.profile.credit_sales === false
      && /no credit|cash only|kisi ko bhi nahi|کسی کو بھی نہیں|naqad hi chalta|نقد ہی چلتا/i
        .test(r.description));
    expect(cashOnly.length).toBeGreaterThan(30);
    expect(new Set(cashOnly.map((r) => r.ex.language)).size).toBe(3);
  });

  it('business names never contradict the trade (reviewer lexicon, 0 allowed)', () => {
    // Reviewer-style check: EVERY trade word in the name must be backed by
    // the industry/trade text. Covers every suffix the generator can emit,
    // including the substring traps (fabricator, attar, bhatta, parlour,
    // canteen) and generic-claim suffixes (General Store, Agency, Studio,
    // Marketing, Mobile) that used to land on unrelated trades.
    const lexicon: [RegExp, RegExp][] = [
      [/\bTextiles\b|Textile Mills|Spinning Mills|Weaving Mills|\bFabrics\b|\bDenim\b|Ginning|Canvas|Tarpaulin|Towels/i,
        /textile|spinning|weaving|fabric\b|yarn|loom|towel|canvas|denim|cotton|tarpaulin|bedding|curtain/i],
      [/Carpets|Rugs/i, /carpet|rug|durree|flooring/i],
      [/Hosiery|Socks/i, /hosiery|socks/i],
      [/Garments|Apparel|Clothing|Garment Industries|Uniforms|Tailors|Boutique/i,
        /garment|apparel|clothing|knitwear|uniform|sportswear|stitching|boutique|tailor|fashion|jeans|undergarments|shalwar|workwear|cloth retail/i],
      [/Leather|Footwear|Shoes|Tannery/i, /leather|footwear|shoes|chappal|sandal|bags|belts|tannery/i],
      [/Bedding/i, /bedding|home textiles/i],
      [/Curtains/i, /curtain/i],
      [/Upholstery/i, /upholstery|curtain|sofa/i],
      [/Electronics|Electricals|Appliances/i,
        /electronic|electrical|fridge|refrigerat|air condition|appliance|mobile|computer|laptop|solar|cctv|led|fan|batter|charger|power bank|washing machine|geyser|water heater|switch|socket|generator|transformer|automation/i],
      [/\bMobile\b|Cellular/i, /mobile|easypaisa|jazzcash|telecom|charger|power bank/i],
      [/Computers|Networking/i, /computer|laptop|typing|composing|networking|internet cafe/i],
      [/\bInternet\b/i, /internet/i],
      [/Telecom/i, /telecom|internet service/i],
      [/Automation/i, /automation/i],
      [/\bLED\b|Lights/i, /led|lights/i],
      [/\bFans\b/i, /fans/i],
      [/Batteries/i, /batteries|battery/i],
      [/Payments/i, /payment|easypaisa|jazzcash/i],
      [/Pharmacy|Medical Store|Chemist|Medical Hall|Medicose/i,
        /pharmacy|medical store|chemist|herbal|unani|homeopathic|medicine/i],
      [/Surgical Instruments/i, /surgical instruments/i],
      [/\bMedical\b|\bSurgical\b|Healthcare/i,
        /medical|surgical|mobility|wheelchair|clinic|hospital|healthcare|vaccination|rehabilitation|old age|medicine|pharmacy/i],
      [/\bPharma\b|Pharmaceuticals|Laboratories|Herbal/i, /pharmaceutical|herbal|pharma/i],
      [/Dental Clinic/i, /dental/i],
      [/Eye Clinic/i, /eye clinic/i],
      [/Physiotherapy/i, /physiotherapy/i],
      [/Veterinary Clinic/i, /veterinary/i],
      [/\bClinic\b/i, /clinic/i],
      [/Diagnostics/i, /diagnostic|mri|ct scan/i],
      [/Laboratory/i, /laboratory|diagnostic|blood bank|mri|ct scan|centre|center/i],
      [/Blood Bank/i, /blood bank/i],
      [/Hospital/i, /hospital/i],
      [/Medical Centre/i, /hospital|clinic/i],
      [/Ambulance/i, /ambulance/i],
      [/Meat Shop|Meat House/i, /meat|butcher|beef|mutton/i],
      [/Broast/i, /broast/i],
      [/Shawarma/i, /shawarma/i],
      [/Pizza/i, /pizza/i],
      [/Biryani/i, /biryani|pulao/i],
      [/\bBBQ\b/i, /bbq|karahi/i],
      [/Dhaba/i, /dhaba|truck hotel/i],
      [/Restaurant|\bKitchen\b|Food Point|Snacks/i,
        /restaurant|dhaba|bbq|karahi|biryani|pulao|fast food|franchise|broast|desi food|pizza|shawarma|samosa|pakora|nashta|breakfast|cloud kitchen|catering|canteen|chinese/i],
      [/Paan|Refreshments/i, /paan/i],
      [/Cafe|Coffee/i, /cafe|coffee shop/i],
      [/Bakers|Bakery/i, /bakery|bakers|bread/i],
      [/Sweets|Mithai/i, /sweets|mithai|sweet shop/i],
      [/\bFoods\b|Food Industries|Food Products/i,
        /food|flour|rice|oil|ghee|spice|biscuit|snack|frozen|pickle|dates|dry fruit|coffee roasting|noodles|gur|jaggery|salt processing|dairy|sweets|mithai|atta|maida|semolina|chips|pasta|chutney|catering|canteen|preserved|bread|cloud kitchen|fruit and vegetable/i],
      [/Flour Mills/i, /flour mill|flour milling|atta|semolina|maida/i],
      [/\bGrain\b|\bFlour\b/i, /flour|grain|semolina|maida|atta/i],
      [/Rice Mills/i, /rice/i],
      [/Edible Oils|Oil Mills/i, /edible oil|ghee|cooking oil|oil expeller/i],
      [/Spices/i, /spices|masala/i],
      [/Feeds|Feed Mills/i, /feed/i],
      [/Ice Factory/i, /ice factory/i],
      [/Mineral Water/i, /mineral water/i],
      [/\bWater\b/i, /mineral water|water purifier|water tanker|water bowser/i],
      [/Dry Fruits/i, /dry fruit/i],
      [/Fish Farm/i, /fish farm|shrimp|trout|inland fish/i],
      [/Fisheries|Seafood|Fish Meal|\bFish\b/i, /fish|shrimp|trout|fishing/i],
      [/Dairy Farm/i, /dairy farm/i],
      [/\bDairy\b|\bMilk\b/i, /dairy|milk/i],
      [/Poultry|Egg Centre|\bEggs\b/i, /poultry|quail|egg/i],
      [/Honey|Apiary/i, /honey|apiary/i],
      [/Nursery|Plants/i, /nursery|plants/i],
      [/Mushroom Farm/i, /mushroom/i],
      [/Orchards/i, /orchard|mango|olive|apple|date palm/i],
      [/Livestock/i, /goat|sheep|livestock/i],
      [/Flowers|Florist/i, /flower|florist/i],
      [/\bFarms\b|\bFarm\b|Agro Farms/i,
        /farm|orchard|livestock|dairy|poultry|fish|shrimp|trout|honey|quail|goat|sheep|nursery|mushroom|olive|apple|mango|date|vegetable|wheat|cotton|sugarcane|onion|flower|fodder|milk|egg|fruit grading/i],
      [/\bAgro\b/i, /agro|seed|fertiliser|fertilizer|pesticide|agriculture inputs|tractor hire|thresher|spray|fruit grading|cotton seed|farm|orchard/i],
      [/\bSeeds\b/i, /seed|agriculture inputs/i],
      [/Fertilizers/i, /fertiliser|fertilizer|agriculture inputs/i],
      [/Pesticides/i, /pesticide/i],
      [/Auto Parts|Spare Parts|Parts House|Auto Accessories/i,
        /auto|spare|motorcycle|tractor|tyre|battery|radiator|vehicle|car accessories|accessories|parts|truck|bus/i],
      [/Motors|Auto Workshop/i,
        /motorcycle|car repair|car ac|ac repair|air condition|truck|rickshaw|diesel|cng|used car|car showroom|rent-a-car|car wash|car detailing|conversion|tyre|puncture|alignment|retreading/i],
      [/\bWorkshop\b/i, /workshop|repair|lathe|machining|retreading|tyre|puncture|alignment|conversion|cng|lpg/i],
      [/\bWorks\b/i,
        /works|workshop|repair|lathe|machining|foundry|cutlery|hand tools|wire|gas cylinder|weighbridge|pumps|tractor trolley|fabricator|fabrication|woodwork|joinery|carpenter|wooden doors|furniture/i],
      [/Tyres/i, /tyre/i],
      [/Bicycles|Cycles/i, /bicycle/i],
      [/\bTractors\b/i, /tractor/i],
      [/Rent a Car/i, /rent-a-car/i],
      [/\bCars\b|\bAuto\b/i, /used car|car|auto|accessories|parts|truck|bus|motorcycle|tractor|tyre|workshop|conversion|cng/i],
      [/Furniture|Furnishers/i, /furniture|sofa|upholstery|cabinets|charpai|cane|bamboo|mattress|foam/i],
      [/Wood Works/i, /wood|furniture|cabinet|carpenter|joinery|woodwork|cane|bamboo|charpai/i],
      [/Sofa House/i, /sofa|upholstery/i],
      [/Cabinets/i, /cabinets|wooden doors/i],
      [/Doors|Windows/i, /doors|windows/i],
      [/Interiors/i, /interior|cabinets|woodwork|joinery/i],
      [/Plastic|Plastics/i, /plastic|foam sheets/i],
      [/Foam|Mattress/i, /foam|mattress/i],
      [/Timber|Saw Mills/i, /timber|saw mill/i],
      [/\bWood\b/i, /wood|wooden|timber|crates|furniture|cabinet|carpenter|joinery|woodwork|cane|bamboo|charpai/i],
      [/Crates/i, /crates/i],
      [/Pencils/i, /pencil/i],
      [/Builders/i, /construction|builder|building|housing scheme|developer/i],
      [/\bConstruction\b/i, /construction|building|road|infrastructure|developer/i],
      [/Developers/i, /developer|housing|building construction|^construction$/i],
      [/Contractors/i,
        /contractor|contracting|construction|electrical|plumbing|plumber|hvac|mason|painting|road|interior|sewerage|drainage|pipeline|earthwork|excavation|piling|ceiling|waterproofing|fire fighting|demolition|scaffolding|labour|manpower|woodwork|joinery|carpenter|plastering/i],
      [/Engineering/i,
        /engineering|contractor|fabricator|fabrication|machinery|pumps|generator|transformer|steel|cutlery|hand tools|wire|gas cylinder|weighbridge|tractor trolley|solar|hvac|structural|sewerage|drainage|pipeline|earthwork|piling|ceiling|waterproofing|fire fighting|demolition|scaffolding|labour|iron gate|grill|galvanised|sheet|aluminium|utensils|lathe|machining/i],
      [/Associates/i, /contractor|mason|plastering|consultancy|accounting|law|legal|visa|structural|scaffolding|piling|labour|manpower|sewerage|drainage|pipeline|earthwork|excavation|ceiling|waterproofing|fire fighting|demolition|interior|electrical|plumbing|hvac|painting|road|construction|building/i],
      [/Architects/i, /architectural/i],
      [/\bStudio\b|Designs/i, /studio|photo printing|fitness|photography|architectural|design/i],
      [/Surveyors/i, /surveying|land measurement/i],
      [/Concrete/i, /precast concrete/i],
      [/\bTiles\b/i, /tiles|sanitary|ceramic|pavers|roof tiles/i],
      [/Sanitary/i, /sanitary|plumbing supplies/i],
      [/Building Materials/i, /building materials|precast concrete|tiles|pavers|cement and steel/i],
      [/Hardware/i, /hardware|building materials|paint shop|plumbing supplies/i],
      [/\bTools\b/i, /hardware|tools/i],
      [/Plumbing/i, /plumbing|plumber/i],
      [/Paints/i, /paint/i],
      [/Cement/i, /cement/i],
      [/\bSteel\b|Metals/i, /steel|iron|metal|foundry|cast iron|galvanised|wire|chain-link|weighbridge|cutlery|hand tools|aluminium|utensils|gas cylinder|sheet/i],
      [/Foundry/i, /foundry|cast iron/i],
      [/Aluminium/i, /aluminium/i],
      [/Utensils/i, /utensils/i],
      [/UPVC/i, /upvc/i],
      [/Fabricators/i, /fabricator|fabrication|signboard|iron gate|grill/i],
      [/\bSigns\b/i, /signboard/i],
      [/HVAC/i, /hvac/i],
      [/Granite/i, /granite/i],
      [/Marble/i, /marble|onyx/i],
      [/\bStone\b/i, /marble|onyx|granite|silica|sand|gravel|mining|quarry|salt|coal/i],
      [/Gems|Gemstones/i, /gemstone|lapidary/i],
      [/Mining/i, /mining|quarry|coal|salt/i],
      [/\bMinerals\b/i, /mining|quarry|silica|coal|salt|sand|gravel|marble/i],
      [/\bCoal\b/i, /coal/i],
      [/\bSalt\b/i, /salt mining|rock salt/i],
      [/Silica/i, /silica/i],
      [/\bSand\b|Gravel/i, /sand|gravel/i],
      [/Glass/i, /glass/i],
      [/Soap|Detergents/i, /soap|detergent|cleaners/i],
      [/Cosmetics/i, /cosmetics|shampoo|personal care/i],
      [/\bBeauty\b/i, /cosmetics|shampoo|personal care|beautician|beauty|salon|parlour/i],
      [/Adhesives/i, /adhesives|glue/i],
      [/Candles/i, /candles/i],
      [/Fireworks/i, /fireworks|match/i],
      [/Consumer Goods/i, /candles|fireworks|soap|detergent/i],
      [/Chemicals/i,
        /chemical|soap|detergent|paint manufacturing|adhesives|glue|pesticide|dyes|lubricating|fireworks|match|water treatment/i],
      [/Dyes/i, /dyes|textile chemicals/i],
      [/Lubricants|\bOils\b/i, /lubricating oil|edible oil|ghee/i],
      [/Printers|Printing/i, /printing|printers|press|photocopy|photo|flex|banner|screen printing|labels|stickers|newspaper|signboard/i],
      [/\bPress\b/i, /printing press|newspaper/i],
      [/Photo Lab/i, /photo printing/i],
      [/Photocopy/i, /photocopy/i],
      [/Stationery/i, /stationery|books|notebooks|registers|pencil/i],
      [/\bBooks\b/i, /books|stationery/i],
      [/Notebooks/i, /notebooks/i],
      [/\bPaper\b/i, /paper|notebooks|registers|packaging|disposable|packing|thermocol|styrofoam|corrugated|boxes|board/i],
      [/Packaging|Boxes/i, /packaging|paper|corrugated|boxes|disposable|thermocol|crates|foam sheets|fruit grading/i],
      [/Recycling|Scrap/i, /recycling|scrap/i],
      [/Machinery/i, /machinery|sewing machines/i],
      [/Sewing Machines|\bMachines\b/i, /sewing machines|machinery/i],
      [/Music|Instruments/i, /musical instruments|surgical instruments|dance and music/i],
      [/Toys|Gifts/i, /toys|gifts/i],
      [/Jewellers|Jewellery|\bGold\b/i, /jewellery|gold/i],
      [/Watches/i, /watch retail|watch shop/i],
      [/Sports/i, /sports/i],
      [/Kitchenware|Crockery/i, /kitchenware|crockery/i],
      [/Departmental Store/i, /departmental/i],
      [/General Store|Kiryana/i, /general|grocery|kiryana|cigarette|pan shop/i],
      [/Super Store|\bMart\b|Cash and Carry/i,
        /supermarket|cash and carry|departmental|general|grocery|kiryana|cigarette|pan shop/i],
      [/\bStore\b/i, /shop|store|retail|outlet|online|e-commerce|selling|corner|grocery|kiryana|general|supermarket|mart|cigarette|pan|pharmacy|medicine|medical/i],
      [/Salon|Beauty Parlour/i, /salon|grooming|beauty|parlour|mehndi/i],
      [/\bSpa\b|Wellness/i, /spa|massage/i],
      [/Laundry|Dry Cleaners/i, /laundry|dry cleaners/i],
      [/Photography/i, /photography/i],
      [/Fitness|\bGym\b/i, /fitness|gym/i],
      [/Coworking|Workspace/i, /coworking/i],
      [/Gaming|Games/i, /gaming/i],
      [/Snooker Club|\bClub\b/i, /snooker/i],
      [/Swimming Pool|\bPool\b/i, /swimming pool/i],
      [/Banquet|\bHall\b/i, /banquet|marriage hall|community hall|medical hall|pharmacy|medicine/i],
      [/Hostel|Residences|Apartments/i, /hostel|apartments/i],
      [/Motel|Hotel|\bInn\b/i, /hotel|motel/i],
      [/Day Care/i, /day care/i],
      [/Pest Control/i, /pest control/i],
      [/Car Wash/i, /car wash|car detailing/i],
      [/Movers/i, /shifting|movers/i],
      [/Rentals/i, /rental/i],
      [/Events|Decor/i, /events|decoration|dj|sound system|banquet|wedding|tent|catering equipment/i],
      [/Cleaning Services/i, /cleaning services|septic tank cleaning|cleaning company/i],
      [/Driving School|Driving Institute/i, /driving/i],
      [/Sports Academy/i, /sports academy/i],
      [/Beauty Institute/i, /beautician/i],
      [/Montessori|Kindergarten/i, /montessori|kindergarten|preschool/i],
      [/\bSchool\b/i, /school|montessori|kindergarten|preschool|day care|teaching|tutoring|education|coaching|tuition|institute|driving/i],
      [/Academy|Institute/i,
        /school|academy|coaching|teaching|education|institute|tuition|tutoring|montessori|kindergarten|preschool|day care|driving|sports academy|dance|music academy|beautician/i],
      [/Software/i, /software|web development/i],
      [/Solutions/i,
        /software|web development|bpo|call center|call centre|data entry|translation|computer networking|internet service|home automation|business services|services|agency/i],
      [/\bBPO\b|Call Centre/i, /bpo|call center|call centre/i],
      [/Recruitment|\bHR\b/i, /recruitment|hr/i],
      [/Clearing/i, /customs clearing|clearing agency/i],
      [/Facility Management/i, /facility management/i],
      [/Marketing|Media/i, /marketing|advertising/i],
      [/Consultants/i, /consultancy|consultants|accounting|law|legal|visa|structural|architectural|hr recruitment|surveying|land measurement/i],
      [/Travels|Tours/i, /tour|travel/i],
      [/Courier/i, /courier/i],
      [/Warehousing|Storage/i, /warehousing|storage/i],
      [/Logistics|Transport/i,
        /logistics|transport|trucking|cargo|bus service|van|wagon|ride-hailing|school van|water bowser|water tanker|dumper|earth-moving|loading|unloading|customs clearing|movers|shifting|refrigerated|oil tanker|warehousing|storage/i],
      [/Online Store/i, /online|e-commerce|social media selling/i],
      [/\bServices\b/i,
        /services|service|agency|repair|maintenance|cleaning|pest|car wash|car detailing|ambulance|tractor hire|thresher|spray|data entry|translation|facility management|rental|loading|unloading|surveying|land measurement|solar|installation|contractor|agent|shop|payment|easypaisa|jazzcash|photocopy|printing/i],
      [/\bAgency\b/i, /clearing agency|commission agency|indenting/i],
      [/Distributors|Distribution/i, /distribution|distributor|agency house|household cleaning products|lpg/i],
      [/Traders|Trading|Commission Agents/i,
        /wholesale|wholesaler|trading|trader|dealer|import|commission|indenting|auction|kabari/i],
      [/Perfumes|Attar|Fragrances/i, /perfume|attar/i],
      [/Bricks|Brick Kiln/i, /bricks|brick|bhatta/i],
      [/Ice Cream/i, /ice cream/i],
      [/\bGas\b/i, /lpg/i],
      [/\bCNG\b|Filling Station|Petrol Pump/i, /cng|petrol|filling station/i],
      [/Generators/i, /generator/i],
      [/Transformers/i, /transformer/i],
      [/Pumps/i, /pumps|water pump/i],
      [/Heaters/i, /water heaters|geyser/i],
      [/Purifiers/i, /water purifier/i],
      [/Accessories/i, /car accessories|mobile accessories|chargers|power banks|leather accessories/i],
      [/\bCare\b|\bCentre\b/i, /day care|vaccination|rehabilitation|old age|centre|center|egg|medical|clinic|hospital|call|care/i],
    ];
    const contradictions: string[] = [];
    let tradeNames = 0;
    const checkName = (name: string | undefined, industry: string) => {
      if (!name) return;
      let matched = false;
      for (const [word, ok] of lexicon) {
        if (word.test(name)) {
          matched = true;
          if (!ok.test(industry)) contradictions.push(`${name} :: ${industry}`);
        }
      }
      if (matched) tradeNames++;
    };
    // Builder rows: name vs seed trade.
    for (const { ex, profile } of rows) {
      const seed = seedById.get(String(ex.meta?.seed_id))!;
      checkName(profile.business_name, seed.name);
    }
    // Every seed trade and every label industry, sampled directly, so a
    // contradiction cannot hide in a seed the builder sample missed.
    const rng = rngFor('accept-trade-names');
    for (const seed of SEED_BUSINESS_TYPES) {
      for (let i = 0; i < 12; i++) {
        const gen = generateProfile(rng, { language: 'en', seed });
        checkName(gen.profile.business_name, seed.name);
      }
    }
    for (const label of BUSINESS_TYPE_LABELS) {
      for (let i = 0; i < 300; i++) {
        const gen = generateProfile(rng, { language: 'en', label });
        checkName(gen.profile.business_name, gen.profile.industry ?? label);
      }
    }
    expect(tradeNames).toBeGreaterThan(200); // trade names still occur
    expect(contradictions).toEqual([]);
  });

  it('plausibility: climate cities, bazaar areas, pain phrases match business/staff', () => {
    for (const { ex, description, profile } of rows) {
      const seed = seedById.get(String(ex.meta?.seed_id))!;
      const rule = seedCityRule(seed.name);
      if (rule) expect(rule.cities).toContain(profile.city);
      // No farm/mine/factory/warehouse addressed inside a dense bazaar.
      for (const loc of profile.locations) {
        for (const area of BAZAAR_AREAS) {
          if (loc.name.startsWith(`${area} `)) {
            expect(['factory', 'warehouse']).not.toContain(loc.kind);
            expect(['agriculture and livestock', 'primary production'])
              .not.toContain(ex.category);
          }
        }
      }
      // Expiry/shelf problems only for shelf-expiry businesses.
      if (/expiry|expired/i.test(description)) {
        expect(painAllowedFor('expiry', ex.category, 99)).toBe(true);
      }
      if (/on the shelf/i.test(description)) {
        expect(['agriculture and livestock', 'primary production',
          'services agency', 'construction contractor']).not.toContain(ex.category);
      }
      // Handmade salary sheet only where there is a team to pay.
      if (/salary sheet is made by hand|tankhwah ki sheet|تنخواہ کی شیٹ/i.test(description)) {
        expect(profile.staff_count).toBeGreaterThanOrEqual(6);
      }
      // Billing queue only with a counter.
      if (/billing queue|billing ki line|بلنگ کی لائن/i.test(description)) {
        expect(profile.pos_needed).toBe(true);
      }
    }
    // The named examples occur and are plausible.
    const trout = rows.filter((r) => /trout/i.test(r.description));
    expect(trout.length).toBeGreaterThan(0);
    for (const r of trout) {
      expect(['Gilgit', 'Abbottabad', 'Mansehra', 'Mingora', 'Muzaffarabad'])
        .toContain(r.profile.city);
    }
    const mushroom = rows.filter((r) => /mushroom/i.test(r.description));
    expect(mushroom.length).toBeGreaterThan(0);
    for (const r of mushroom) {
      for (const loc of r.profile.locations) {
        expect(loc.name).not.toMatch(/Raja Bazaar/);
      }
    }
  });

  it('category mix rebalanced across 16 categories, seeds still sampled', () => {
    const counts = new Map<string, number>();
    for (const ex of examples) counts.set(ex.category, (counts.get(ex.category) ?? 0) + 1);
    expect(counts.size).toBe(16);
    // v1: services agency 604 (30%), auto parts 10, pharmacy 24, textile 41.
    for (const [cat, n] of counts) {
      expect(n / examples.length, cat).toBeGreaterThanOrEqual(0.025);
      expect(n / examples.length, cat).toBeLessThanOrEqual(0.12);
    }
    expect(counts.get('services agency')! / examples.length).toBeLessThan(0.12);
    for (const cat of ['auto parts', 'pharmacy', 'textile mill']) {
      expect(counts.get(cat)!, cat).toBeGreaterThanOrEqual(55);
    }
    // Every seed still sampled within 2,000 rows.
    expect(new Set(examples.map((e) => e.meta?.seed_id)).size).toBe(464);
    const shares = categoryShares();
    expect([...shares.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });

  it('no placeholder business names, synthetic or gold; absent name instead', () => {
    const placeholder = /unnamed .* business in|naam nahi bataya|نام نہیں بتایا/;
    expect(rows.filter((r) => placeholder.test(r.profile.business_name ?? '')))
      .toHaveLength(0);
    expect(gold.filter((g: any) =>
      placeholder.test(g.raw.output.profile.business_name ?? ''))).toHaveLength(0);
    // Absent-name rows exist in both (owner never gave a name).
    expect(rows.filter((r) => r.profile.business_name === undefined).length)
      .toBeGreaterThan(200);
    expect(gold.filter((g: any) =>
      g.raw.output.profile.business_name === undefined).length).toBeGreaterThan(0);
    // Schema accepts the absent name (stream F made it optional).
    for (const { profile } of rows) {
      expect(BusinessProfileSchema.safeParse(profile).success).toBe(true);
    }
  });
});
