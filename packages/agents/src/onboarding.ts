// Onboarding agent (docs/06 §2): deterministic slot-filling from free text
// in English, Urdu script and Roman Urdu. One question per turn, in the
// user's language and script. Ollama via @tectonic/model-gateway is an
// optional enhancer only when its env is set; the deterministic path always
// works and always wins on conflicts.
import { detectLanguage, normalizeDigits, type Language } from './language';

export type { Language };
export { detectLanguage };

export interface ProfileLocation { name: string; kind: 'store' | 'warehouse' | 'factory' | 'office' }
export interface DraftProfile {
  business_name?: string; business_type?: string; industry?: string;
  country?: string; city?: string; language?: Language; currency?: string;
  fiscal_year_start_month?: number; locations?: ProfileLocation[];
  staff_count?: number; sells?: string[]; sales_channels?: string[];
  buys_from_suppliers?: boolean; holds_stock?: boolean; manufactures?: boolean;
  credit_sales?: boolean; pos_needed?: boolean; payroll_needed?: boolean;
  projects?: boolean; after_sales_service?: boolean;
  tax?: { sales_tax_registered?: boolean; fbr_pos?: boolean };
  pain_points?: string[]; special_rules?: string[];
  confidence?: Record<string, number>;
  [key: string]: any;
}

export interface OnboardInput {
  message?: string; text?: string;
  profile?: DraftProfile; draft?: DraftProfile;
  turn?: number; turnCount?: number;
  pendingSlot?: string; askedSlot?: string; pending_slot?: string;
}
export interface Extracted {
  approval_threshold?: number; bale_uom?: { name: 'bale'; base: 'kg'; factor?: number };
  credit_terms_days?: number; owner_name?: string;
}
export interface OnboardTurn {
  reply: string; language: Language;
  profile_update: DraftProfile; profile: DraftProfile;
  missing_slots: string[]; done: boolean; next_slot: string | null;
  extracted: Extracted; turn: number;
}

/** Question priority: what they sell -> where -> stock -> buying -> credit
 *  -> walk-in -> staff/payroll -> making -> name -> pain points. */
export const REQUIRED_SLOTS = [
  'business_type', 'sells', 'city', 'locations', 'holds_stock',
  'buys_from_suppliers', 'credit_sales', 'pos_needed', 'staff_count',
  'payroll_needed', 'manufactures', 'business_name', 'pain_points',
] as const;

const BOOLEAN_SLOTS = ['holds_stock', 'buys_from_suppliers', 'credit_sales', 'pos_needed', 'payroll_needed', 'manufactures'];

// ---------------------------------------------------------------- cities
// [english, urdu, country, currency]
const CITIES: [string, string, string, string][] = [
  ['Faisalabad', 'فیصل آباد', 'PK', 'PKR'], ['Lahore', 'لاہور', 'PK', 'PKR'],
  ['Karachi', 'کراچی', 'PK', 'PKR'], ['Islamabad', 'اسلام آباد', 'PK', 'PKR'],
  ['Rawalpindi', 'راولپنڈی', 'PK', 'PKR'], ['Multan', 'ملتان', 'PK', 'PKR'],
  ['Peshawar', 'پشاور', 'PK', 'PKR'], ['Quetta', 'کوئٹہ', 'PK', 'PKR'],
  ['Hyderabad', 'حیدرآباد', 'PK', 'PKR'], ['Sialkot', 'سیالکوٹ', 'PK', 'PKR'],
  ['Gujranwala', 'گوجرانوالہ', 'PK', 'PKR'], ['Bahawalpur', 'بہاولپور', 'PK', 'PKR'],
  ['Sargodha', 'سرگودھا', 'PK', 'PKR'], ['Abbottabad', 'ایبٹ آباد', 'PK', 'PKR'],
  ['Sukkur', 'سکھر', 'PK', 'PKR'], ['Larkana', 'لاڑکانہ', 'PK', 'PKR'],
  ['Mardan', 'مردان', 'PK', 'PKR'], ['Kasur', 'قصور', 'PK', 'PKR'],
  ['Sheikhupura', 'شیخوپورہ', 'PK', 'PKR'], ['Jhang', 'جھنگ', 'PK', 'PKR'],
  ['Dubai', 'دبئی', 'AE', 'AED'], ['Abu Dhabi', 'ابوظہبی', 'AE', 'AED'],
  ['Sharjah', 'شارجہ', 'AE', 'AED'], ['Riyadh', 'ریاض', 'SA', 'SAR'],
  ['Jeddah', 'جدہ', 'SA', 'SAR'], ['Dammam', 'دمام', 'SA', 'SAR'],
  ['Doha', 'دوحہ', 'QA', 'QAR'], ['Muscat', 'مسقط', 'OM', 'OMR'],
  ['Kuwait City', 'کویت', 'KW', 'KWD'], ['Manama', 'منامہ', 'BH', 'BHD'],
];

const NUM_WORDS: Record<string, number> = {
  ek: 1, do: 2, teen: 3, chaar: 4, char: 4, paanch: 5, panch: 5, chhe: 6,
  chhay: 6, saat: 7, aath: 8, nau: 9, das: 10, gyarah: 11, barah: 12,
  pandrah: 15, bees: 20, tees: 30, chalees: 40, pachaas: 50, saath: 60,
  sattar: 70, assi: 80, nabbe: 90, sau: 100,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40,
  fifty: 50, sixty: 60, eighty: 80, hundred: 100,
  'ایک': 1, 'دو': 2, 'تین': 3, 'چار': 4, 'پانچ': 5, 'چھ': 6, 'سات': 7,
  'آٹھ': 8, 'نو': 9, 'دس': 10, 'بیس': 20, 'تیس': 30, 'چالیس': 40, 'پچاس': 50, 'سو': 100,
};

const has = (t: string, re: RegExp) => re.test(t);
const fmtNum = (n: number) => n.toLocaleString('en-US');

// ------------------------------------------------------------- negation
// A keyword mention is negated when a negator (EN / Roman Urdu / Urdu
// script) sits within a few tokens either side of it: "we do not
// manufacture", "udhaar pe nahi bechte", "ہم ادھار پر نہیں بیچتے".
// "not just cash" / "sirf naqad nahi" style partial negation does not
// negate the keyword before it. Clause punctuation stops the window so a
// negator in the previous sentence cannot flip the next one.
const NEGATORS = new Set([
  'no', 'not', 'never', "don't", 'dont', "doesn't", 'doesnt', "isn't",
  "aren't", "can't", 'cannot', 'without', 'nahi', 'nahin', 'na',
  'نہیں', 'نہ', 'مت',
]);
const PARTIAL_AFTER_NEGATOR = new Set(['just', 'only', 'sirf', 'صرف', 'بس']);

function tokenize(t: string): { tok: string; index: number }[] {
  const out: { tok: string; index: number }[] = [];
  const re = /[^\s,;۔.،!?؟:()"]+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) out.push({ tok: m[0], index: m.index });
  return out;
}

/** Classify every occurrence of `re` in `t` as negated or positive. */
export function mentionPolarity(t: string, re: RegExp): { positive: boolean; negated: boolean } {
  const tokens = tokenize(t);
  const global = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
  let positive = false;
  let negated = false;
  let m: RegExpExecArray | null;
  while ((m = global.exec(t))) {
    if (!m[0]) { global.lastIndex++; continue; }
    const start = m.index;
    const end = start + m[0].length;
    // Tokens overlapping / adjacent to the match, by position.
    let first = tokens.findIndex((x) => x.index + x.tok.length > start);
    if (first < 0) first = tokens.length;
    let last = first;
    while (last + 1 < tokens.length && tokens[last + 1].index < end) last++;
    let isNeg = false;
    const check = (i: number, direction: 'before' | 'after') => {
      const entry = tokens[i];
      if (!entry || !NEGATORS.has(entry.tok)) return;
      // "not just/only …" negates what follows the partial, not the keyword.
      if (direction === 'after' && PARTIAL_AFTER_NEGATOR.has(tokens[i + 1]?.tok ?? '')) return;
      if (direction === 'before' && PARTIAL_AFTER_NEGATOR.has(tokens[i + 1]?.tok ?? '')
        && i + 1 < first) return;
      // Clause boundary between negator and keyword stops the negation,
      // unless the negator is immediately beside the keyword.
      const between = direction === 'before'
        ? t.slice(entry.index + entry.tok.length, start)
        : t.slice(end, entry.index);
      if (/[;۔.،,]/.test(between) && Math.abs(i - (direction === 'before' ? first : last)) > 1) return;
      isNeg = true;
    };
    for (let i = Math.max(0, first - 6); i < first; i++) check(i, 'before');
    for (let i = last + 1; i <= Math.min(tokens.length - 1, last + 4); i++) check(i, 'after');
    if (isNeg) negated = true; else positive = true;
  }
  return { positive, negated };
}

/** True when `re` is mentioned at least once without negation. */
const hasPositive = (t: string, re: RegExp) => mentionPolarity(t, re).positive;
/**
 * Boolean slot from keyword mentions: an unnegated mention wins, a purely
 * negated mention is an explicit false, no mention leaves the slot alone.
 */
function slotFromMentions(t: string, re: RegExp): boolean | undefined {
  const { positive, negated } = mentionPolarity(t, re);
  if (positive) return true;
  if (negated) return false;
  return undefined;
}

function parseAmount(t: string): number | undefined {
  // "5 lakh", "paanch lakh", "۵ لاکھ", "500,000", "500k", "1.5 crore"
  const mult: [RegExp, number][] = [
    [/(crore|کروڑ)/, 10_000_000], [/(lakh|lac|لاکھ)/, 100_000],
    [/(million)/, 1_000_000], [/(hazaar|hazar|ہزار|thousand)/, 1_000],
  ];
  for (const [re, m] of mult) {
    const digit = t.match(new RegExp(`([0-9][0-9,]*(?:\\.[0-9]+)?)\\s*${re.source}`));
    if (digit) return Math.round(parseFloat(digit[1].replace(/,/g, '')) * m);
    const word = t.match(new RegExp(`(${Object.keys(NUM_WORDS).join('|')})\\s+${re.source}`));
    if (word) return NUM_WORDS[word[1]] * m;
  }
  const k = t.match(/([0-9][0-9,]*(?:\.[0-9]+)?)\s*k\b/);
  if (k) return Math.round(parseFloat(k[1].replace(/,/g, '')) * 1000);
  const plain = t.match(/(?:pkr|rs\.?|روپے)?\s*([0-9][0-9,]{3,})/);
  if (plain) return parseInt(plain[1].replace(/,/g, ''), 10);
  return undefined;
}

// ------------------------------------------------------------- extraction
export function extractProfileUpdate(
  message: string, profile: DraftProfile = {}, pendingSlot?: string,
): { update: DraftProfile; extracted: Extracted } {
  const raw = normalizeDigits(String(message ?? '')).trim();
  const t = ` ${raw.toLowerCase()} `;
  const language = detectLanguage(raw);
  const u: DraftProfile = { language };
  const extracted: Extracted = {};
  const conf: Record<string, number> = {};
  const rules: string[] = [...(profile.special_rules ?? [])];
  const addRule = (r: string) => { if (!rules.includes(r)) rules.push(r); };

  // Owner name (never the business name): "mera naam Ayesha hai"
  const owner = raw.match(/(?:mera naam|my name is|میرا نام)\s+([A-Za-z\u0600-\u06FF][A-Za-z\u0600-\u06FF ]{1,30}?)(?:\s+hai|\s+ہے|\.|,|$)/i)
    ?? raw.match(/(?:^|,\s*)I am\s+([A-Z][A-Za-z ]{1,30}?)(?:\.|,|$)/);
  if (owner && !/business|dukaan|shop|company|mill/i.test(raw.slice(0, owner.index! + 12))) {
    extracted.owner_name = owner[1].trim();
  }

  // ---- business name
  const namePatterns: RegExp[] = [
    /(?:business|shop|store|company|mill|factory|dukaan|brand|firm)(?:\s+ka)?\s+naam\s+(?:hai\s+)?["“]?([^"”.,\n]{2,60}?)(?:\s+hai|\s+ہے|\.|,|$)/i,
    /(?:کاروبار|دکان|کمپنی|مل)\s+کا\s+نام\s+([^۔,\n]{2,60}?)(?:\s+ہے|۔|,|$)/,
    /(?:called|named)\s+["“]?([^"”.,\n]{2,60}?)(?:\.|,|$)/i,
    /(?:name of (?:my|our) (?:business|shop|company|store) is)\s+["“]?([^"”.,\n]{2,60}?)(?:\.|,|$)/i,
    /(?:[Ii] run|[Ii] own|[Ww]e run|[Ww]e own|[Hh]amari|[Hh]amara|[Mm]eri|[Mm]era)\s+(?:a\s+|an\s+|ek\s+)?([A-Z][A-Za-z0-9&' -]{2,50}?)(?:\s+in\s+|\s+at\s+|,|\.|$)/,
    /^([A-Z][A-Za-z0-9&' -]{2,50}?)\s+(?:is|hai)\s+(?:a|an|ek)?\s*(?:textile|pharmacy|shop|store|mill|factory|restaurant|business|company)/,
    /(?:^|[,،]\s*)naam\s+["“]?([^"”.,\n]{2,60}?)(?:\s+hai|\.|,|$)/i,
    /(?:ہمارا کاروبار|کاروبار کا نام)\s+([^۔,\n]{2,60}?)(?:\s+ہے|۔|,|$)/,
  ];
  for (const re of namePatterns) {
    const m = raw.match(re);
    if (m) {
      const name = m[1].replace(/\s+(hai|ہے)$/i, '').trim();
      // Reject captures that are really a description, not a name: a bare
      // generic noun, or an all-lowercase phrase ("a small shop").
      if (name && !/^(ek|a|an|the|textile mill|pharmacy|shop|store|mill|factory|small shop|business)$/i.test(name)
        && !(/^[a-z0-9&' -]+$/.test(name)) && !/\b(mein|naam)\b/i.test(name)
        && name.split(/\s+/).length <= 6) { u.business_name = name; break; }
    }
  }
  // A pending name question must not swallow a sentence about something else
  // (the Rehman script answers the name question with an approval rule).
  const looksLikeOtherSlot = /(approve|approval|lakh|لاکھ|udhaar|ادھار|khareed|bechte|log kaam|staff|dukaan bhi|stock|gaanthon|tankhwah)/i.test(raw);
  if (!u.business_name && pendingSlot === 'business_name' && raw.length >= 2 && raw.length <= 80
    && !looksLikeOtherSlot && raw.split(/\s+/).length <= 7
    && !/^(haan|yes|nahi|no|ہاں|نہیں)\b/i.test(raw)) {
    u.business_name = raw.replace(/^(naam|name)\s+(hai\s+|is\s+)?/i, '').replace(/\s+(hai|ہے)\.?$/i, '').trim();
  }

  // ---- cities + locations
  // Drop UI placeholder locations; they are not real places.
  const locations: ProfileLocation[] = [...(profile.locations ?? [])]
    .filter((l) => l?.name?.trim() && !/^main location$/i.test(l.name.trim()));
  const addLoc = (name: string, kind: ProfileLocation['kind']) => {
    if (!locations.some((l) => l.name.toLowerCase() === name.toLowerCase())) locations.push({ name, kind });
  };
  let mainCity: (typeof CITIES)[number] | undefined;
  const cityHits: { city: (typeof CITIES)[number]; index: number; origin: boolean }[] = [];
  for (const city of CITIES) {
    for (const form of [city[0].toLowerCase(), city[1]]) {
      let i = t.indexOf(form.toLowerCase());
      while (i >= 0) {
        const after = t.slice(i + form.length, i + form.length + 14);
        const before = t.slice(Math.max(0, i - 14), i);
        // "Multan se kapas khareedte" / "buy cotton from Multan" = supplier origin.
        const origin = /^\s*(se|سے)\b/.test(after) || /(from|se|سے)\s*$/.test(before);
        cityHits.push({ city, index: i, origin });
        i = t.indexOf(form.toLowerCase(), i + form.length);
      }
    }
  }
  cityHits.sort((a, b) => a.index - b.index);
  const KIND_WORDS: [RegExp, ProfileLocation['kind'], string][] = [
    [/\b(mill|مل)\b/g, 'factory', 'mill'],
    [/(factory|فیکٹری|plant)/g, 'factory', 'factory'],
    [/(dukaan|dukan|shop|store|دکان|outlet|branch|showroom)/g, 'store', 'shop'],
    [/(warehouse|godam|godown|گودام)/g, 'warehouse', 'warehouse'],
    [/(office|دفتر)/g, 'office', 'office'],
  ];
  for (const hit of cityHits) {
    if (!hit.origin) {
      // Nearest kind word to this city mention wins, so a list like
      // "Lahore shop, Lahore warehouse" yields both places.
      const lo = Math.max(0, hit.index - 45);
      const window = t.slice(lo, hit.index + 60);
      let best: { dist: number; kind: ProfileLocation['kind']; label: string } | null = null;
      for (const [re, kind, label] of KIND_WORDS) {
        re.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = re.exec(window))) {
          const kindStart = lo + m.index;
          const kindEnd = kindStart + m[0].length;
          const cityEnd = hit.index + hit.city[0].length;
          const dist = kindEnd <= hit.index ? hit.index - kindEnd
            : kindStart >= cityEnd ? kindStart - cityEnd : 0;
          if (!best || dist < best.dist) best = { dist, kind, label };
        }
      }
      // A negated kind ("do not need a shop counter" near the city) is not
      // a location; only add when the kind word itself is unnegated.
      if (best && hasPositive(t, new RegExp(
        best.label === 'mill' ? '\\b(mill|مل)\\b'
        : best.label === 'factory' ? '(factory|فیکٹری|plant)'
        : best.label === 'shop' ? '(dukaan|dukan|shop|store|دکان|outlet|branch|showroom)'
        : best.label === 'warehouse' ? '(warehouse|godam|godown|گودام)'
        : '(office|دفتر)'))) {
        addLoc(`${hit.city[0]} ${best.label}`, best.kind);
      }
    }
    if (!hit.origin && !mainCity) mainCity = hit.city;
  }
  if (mainCity && (!profile.city || pendingSlot === 'city')) {
    u.city = mainCity[0]; u.country = mainCity[2]; u.currency = mainCity[3];
  }
  if (!u.city && pendingSlot === 'city' && raw.length <= 40 && !cityHits.length
    && !/^(haan|yes|nahi|no)$/i.test(raw.trim())) {
    u.city = raw.replace(/\s+(mein|میں|hai|ہے)\.?$/i, '').trim();
  }

  // ---- business type / industry (manufacturing signals win over a side shop)
  // "after-sales service" is a service desk, not the business type and not
  // what they sell; strip it before type/sells detection.
  const tCore = t.replace(/after[- ]?sales(\s+service)?/g, ' ')
    .replace(/فروخت کے بعد سروس/g, ' ');
  const typeRules: [RegExp, string, string][] = [
    [/(textile mill|kapas|dhaaga|dhaga|kapra|کپاس|دھاگہ|کپڑا|ٹیکسٹائل)/, 'manufacturing', 'textiles'],
    [/(garment|stitching|silai|سلائی|hosiery)/, 'manufacturing', 'garments'],
    [/(food processing|flour mill|\bfoods\b|آٹا|فوڈ پروسیسنگ)/, 'manufacturing', 'food processing'],
    [/(pharmacy|medical store|dawaai|dawai|دوائی|فارمیسی|chemist)/, 'pharmacy', 'pharmacy'],
    [/(restaurant|cafe|café|dhaba|khana|کھانا|ریسٹورنٹ|bakery|bakers)/, 'restaurant', 'food'],
    [/(construction|contractor|thekedaar|ٹھیکیدار|building material|\bbuilders\b)/, 'construction', 'construction'],
    [/(distribution|distributor|agency house|ڈسٹری بیوشن)/, 'distribution', 'distribution'],
    [/(furniture|فرنیچر)/, 'manufacturing', 'furniture'],
    [/(auto parts|spare parts|گاڑیوں کے پرزے)/, 'retail', 'auto parts'],
    [/(factory|فیکٹری|manufactur|banate hain|banata|بناتے|production|mill\b|مل ہے|ہماری مل)/, 'manufacturing', profile.industry ?? 'manufacturing'],
    [/(wholesale|thok|تھوک|\btraders\b)/, 'wholesale_trading', profile.industry ?? 'wholesale'],
    [/(salon|clinic|consult|agency|repair|service|خدمات|سروس|software|design studio)/, 'services', 'services'],
    [/(dukaan|dukan|shop|store|دکان|retail|mart|general store)/, 'retail', profile.industry ?? 'retail'],
  ];
  for (const [re, type, industry] of typeRules) {
    // Negated mentions never set the type: "we do not manufacture" must
    // not turn a retail shop into a manufacturer.
    if (hasPositive(tCore, re)) {
      // A side shop / wholesale channel must not downgrade a known specific
      // business type (mill that also sells wholesale stays manufacturing).
      const generic = ['retail', 'wholesale_trading', 'services', 'other'].includes(type);
      if (!(profile.business_type && generic && profile.business_type !== type)) {
        u.business_type = type; u.industry = industry;
      }
      break;
    }
  }
  const bizType = u.business_type ?? profile.business_type;

  // Default location from city + type when none was named.
  const cityForLoc = u.city ?? profile.city;
  if (cityForLoc && bizType && locations.length === 0) {
    if (bizType === 'manufacturing') addLoc(u.industry === 'textiles' ? `${cityForLoc} mill` : `${cityForLoc} factory`, 'factory');
    else if (['retail', 'pharmacy', 'restaurant'].includes(bizType)) addLoc(`${cityForLoc} shop`, 'store');
    else if (['wholesale_trading', 'distribution'].includes(bizType)) addLoc(`${cityForLoc} warehouse`, 'warehouse');
    else addLoc(`${cityForLoc} office`, 'office');
  }
  // A named kind with no city: "ek dukaan bhi hai" after a known city.
  if (cityForLoc && has(t, /(dukaan|dukan|shop|دکان)/) && !locations.some((l) => l.kind === 'store')
    && bizType !== 'retail' && bizType !== 'pharmacy') {
    // Only when the shop is somewhere else / additional; city-named shops handled above.
    if (has(t, /(bhi hai|also have|another|dusri|دوسری)/) && cityHits.some((h) => h.city[0] !== cityForLoc)) {
      const other = cityHits.find((h) => h.city[0] !== cityForLoc && !h.origin);
      if (other) addLoc(`${other.city[0]} shop`, 'store');
    }
  }
  if (locations.length) u.locations = locations;

  // ---- sells / channels
  // Explicit mentions decide; a generic "sell/bechte" alone does not add
  // products to a services business, and after-sales service (stripped in
  // tCore) never pollutes sells. Negated mentions remove the entry.
  const sells = new Set<string>(profile.sells ?? []);
  const productMention = mentionPolarity(tCore,
    /(kapas|dhaaga|kapra|کپاس|دھاگہ|کپڑا|products?|goods|items?|samaan|سامان|مصنوعات|dawaai|medicines?|khana|furniture|parts)/);
  const serviceMention = mentionPolarity(tCore,
    /(services?|خدمات|consult|repair|salon|clinic)/);
  if (productMention.positive) sells.add('products');
  else if (productMention.negated) sells.delete('products');
  if (serviceMention.positive) sells.add('services');
  else if (serviceMention.negated) sells.delete('services');
  // "products only / sirf samaan" (and the mirror) vetoes type inference
  // for the other half even though that half is never named.
  const productsOnly = has(tCore, /((products?|samaan|سامان|مصنوعات)\s+only|only\s+(products?|samaan)|sirf\s+(products?|samaan)|صرف\s+(سامان|مصنوعات))/);
  const servicesOnly = has(tCore, /((services?|خدمات)\s+only|only\s+services?|sirf\s+services?|صرف\s+خدمات)/);
  if (productsOnly) sells.delete('services');
  if (servicesOnly) sells.delete('products');
  if (!productMention.positive && !productMention.negated && !servicesOnly
    && ['manufacturing', 'retail', 'wholesale_trading', 'pharmacy', 'restaurant', 'distribution'].includes(bizType ?? '')) {
    sells.add('products');
  }
  // A restaurant sells food and the dining service around it, even when
  // the owner only names one half ("products bechte hain" from a
  // restaurant owner). An explicit negation / "only" above still wins.
  if (!serviceMention.positive && !serviceMention.negated && !productsOnly
    && ['services', 'restaurant'].includes(bizType ?? '')) {
    sells.add('services');
  }
  if (sells.size) u.sells = [...sells];

  const channels = new Set<string>(profile.sales_channels ?? []);
  if (hasPositive(t, /(wholesale|thok|تھوک)/)) channels.add('wholesale');
  if (hasPositive(t, /(walk[- ]?in|dukaan|dukan|shop|counter|دکان|retail)/)) channels.add('walk_in');
  if (hasPositive(t, /(online|website|instagram|daraz|e-?commerce)/)) channels.add('online');
  if (hasPositive(t, /(distributors?|dealers?|ڈیلر)/)) channels.add('distributors');
  if (hasPositive(t, /(contracts?|tenders?|ٹھیکے)/)) channels.add('contracts');
  if (channels.size) u.sales_channels = [...channels];

  // ---- booleans: mention polarity in EN / Roman Urdu / Urdu script.
  // An explicit false is never overwritten by an inference below.
  const setSlot = (slot: string, value: boolean | undefined, confidence: number) => {
    if (value === undefined) return;
    (u as any)[slot] = value;
    conf[slot] = confidence;
  };

  // Credit: keyword polarity, plus cash-only phrasing with no credit word.
  if (has(t, /(sirf naqad|cash only|only cash|naqad pe hi|payment is upfront|payment pehle|ادائیگی پہلے|صرف نقد)/)
    && !hasPositive(t, /(udhaar|udhar|ادھار|credit)/)) {
    setSlot('credit_sales', false, 0.95);
  } else {
    setSlot('credit_sales', slotFromMentions(t,
      /(udhaar|udhar|ادھار|credit|on account|khata|کھاتہ)/), 0.95);
    if (u.credit_sales === undefined && has(t, /(baad mein payment|payment baad|payment \d+ din baad|ادائیگی بعد)/)) {
      setSlot('credit_sales', true, 0.85);
    }
  }

  // POS: counter/till/walk-in are explicit; shop/store/dukaan are weaker
  // (a shop in the business name or location list) and do not overwrite an
  // explicit false already on the profile.
  // "POs" (plural purchase orders, "POs above PKR 250,000 need owner
  // approval") lowercases to "pos" and must never read as point-of-sale:
  // mask those mentions before scoring the acronym. The original casing
  // decides ("POs" = purchase orders, "POS" = point of sale); a lowercase
  // "pos" in purchase/approval context is masked too, while a bare
  // lowercase "pos" still counts (owners type it that way).
  const tPos = t.replace(/\bpos\b/g, (m, offset: number) => {
    const original = raw.slice(offset - 1, offset + 2);
    if (original === 'POs') return '   ';
    if (original !== 'POS') {
      const around = t.slice(Math.max(0, offset - 40), offset + 43);
      if (/(purchase|approval|approve|above|threshold|owner)/.test(around)) return '   ';
    }
    return m;
  });
  const posWords = mentionPolarity(t, /(counter|walk[- ]?in|register|till|کاؤنٹر|ٹل|point of sale)/);
  const posAcronym = mentionPolarity(tPos, /\bpos\b/);
  const posExplicit = (posWords.positive || posAcronym.positive) ? true
    : (posWords.negated || posAcronym.negated) ? false : undefined;
  if (posExplicit !== undefined) setSlot('pos_needed', posExplicit, 0.9);
  else {
    const posWeak = slotFromMentions(t, /(dukaan|dukan|shop|store|دکان)/);
    if (posWeak === false) setSlot('pos_needed', false, 0.85);
    else if (posWeak === true && profile.pos_needed !== false) setSlot('pos_needed', true, 0.8);
  }

  setSlot('holds_stock', slotFromMentions(t,
    /(stock|inventory|اسٹاک|godam|godown|گودام|warehouse|gaanthon|gaanth|گانٹھ|bales?|raw material|kacha maal)/), 0.9);
  if (u.holds_stock === undefined && has(t, /(services only|sirf services|صرف خدمات)/)) {
    setSlot('holds_stock', false, 0.85);
  }

  setSlot('buys_from_suppliers', slotFromMentions(t,
    /(khareedte|khareedta|khareedti|خریدتے|خریدتا|buy from|buying|suppliers?|سپلائرز|vendors?|purchase karte|mangwate)/), 0.95);

  // Manufactures: explicit mention first; business-type inference only
  // fills an unknown slot and never overwrites an explicit false.
  const mfg = slotFromMentions(t,
    /(banate|banata|banati|بناتے|بناتا|manufactur|production|mill hai|textile mill|ہماری مل|factory hai|تیار)/);
  if (mfg !== undefined) setSlot('manufactures', mfg, 0.95);
  else if (has(t, /(sirf bechte|only sell|صرف بیچتے)/)) setSlot('manufactures', false, 0.9);
  else if (profile.manufactures === undefined) {
    if (bizType === 'manufacturing') setSlot('manufactures', true, 0.9);
    else if (['services', 'restaurant', 'pharmacy'].includes(bizType ?? '')) {
      setSlot('manufactures', false, 0.8);
    }
  }

  // Payroll: "handled outside / bahar se hoti hai / باہر سے" is an explicit
  // no even though the negator sits far from the keyword.
  if (has(t, /(payroll|tankhwah|tankha|تنخواہ|salaries)/)
    && has(t, /(handled outside|bahar se|باہر سے|yahan nahi chahiye|یہاں نہیں چاہیے|do not need it here)/)) {
    setSlot('payroll_needed', false, 0.95);
  } else {
    setSlot('payroll_needed', slotFromMentions(t,
      /(payroll|tankhwah|tankha|تنخواہ|salaries|salary system|pay slips?)/), 0.95);
  }

  // Projects are not construction-only (agencies and furniture run them).
  setSlot('projects', slotFromMentions(t,
    /(projects?|پراجیکٹ|پروجیکٹس|sites? pe kaam|سائٹ پر کام)/), 0.9);
  setSlot('after_sales_service', slotFromMentions(t,
    /(after[- ]?sales|warranty|service visits?|field service|مرمت|فروخت کے بعد سروس)/), 0.9);

  // Bare yes/no answers the pending (or first missing boolean) question.
  const bare = raw.trim().toLowerCase().replace(/[.!۔]+$/, '');
  const isYes = /^(haan|han|ji|ji haan|yes|yeah|yep|bilkul|theek hai|ok|okay|ہاں|جی|جی ہاں)$/.test(bare)
    || /^(haan|ji haan|yes|ہاں|جی ہاں)[,،]/.test(bare);
  const isNo = /^(nahi|nahin|no|nope|bilkul nahi|نہیں|جی نہیں)$/.test(bare);
  if (isYes || isNo) {
    const target = (pendingSlot && BOOLEAN_SLOTS.includes(pendingSlot)) ? pendingSlot
      : BOOLEAN_SLOTS.find((s) => (profile as any)[s] === undefined && (u as any)[s] === undefined);
    if (target && (u as any)[target] === undefined) (u as any)[target] = isYes;
  }

  // ---- staff count
  const staffDigit = t.match(/([0-9][0-9,]*)\s*(log|logon|staff|employees?|workers?|mulazim|banday|aadmi|people|persons?|افراد|ملازم|لوگ|بندے)/)
    || t.match(/(?:staff|team|employees?|workers?|mulazim|ملازم)\s*(?:of|hai|hain|is|:)?\s*([0-9][0-9,]*)/)
    || (pendingSlot === 'staff_count' ? t.match(/^\s*([0-9][0-9,]*)\s*$/) : null);
  if (staffDigit) u.staff_count = parseInt(staffDigit[1].replace(/,/g, ''), 10);
  else {
    const w = t.match(new RegExp(`(${Object.keys(NUM_WORDS).join('|')})\\s+(log|mulazim|staff|banday|workers?|employees?|ملازم|لوگ|افراد)`));
    if (w) u.staff_count = NUM_WORDS[w[1]];
  }
  const staff = u.staff_count ?? profile.staff_count;
  if (staff !== undefined && staff >= 5 && u.payroll_needed === undefined && profile.payroll_needed === undefined) {
    u.payroll_needed = true; conf.payroll_needed = 0.7; // inferred; builder suggests people, not forces it
  }

  // ---- approval threshold ("5 lakh se upar ki PO main khud approve karti hoon")
  if (has(t, /(approve|approval|manzuri|منظوری|po\b|purchase order|se upar|سے اوپر|above|over|se zyada)/)) {
    const amount = parseAmount(t);
    if (amount && amount >= 1000) {
      extracted.approval_threshold = amount;
      addRule(`POs above PKR ${fmtNum(amount)} need owner approval`);
    }
  }

  // ---- bale UoM ("kapas gaanthon mein aati hai, ek gaanth 170 kilo")
  if (has(t, /(gaanth|gaanthon|bale|گانٹھ)/)) {
    const kg = t.match(/([0-9][0-9,]*(?:\.[0-9]+)?)\s*(kilo|kg|کلو|kilograms?)/)
      || t.match(/(?:gaanth|bale|گانٹھ)[^0-9]{0,20}([0-9][0-9,]*)/);
    const factor = kg ? parseFloat(kg[1].replace(/,/g, '')) : undefined;
    extracted.bale_uom = { name: 'bale', base: 'kg', ...(factor ? { factor } : {}) };
    u.holds_stock = true;
    if (factor) addRule(`cotton bought in bales of ${factor} kg`);
    else addRule('cotton bought in bales');
  }

  // ---- credit terms ("udhaar pe, 30 din" / "payment 45 din baad")
  const terms = t.match(/([0-9]+)\s*(din|days?|دن)/);
  if (terms && (u.credit_sales || profile.credit_sales
    || has(t, /(udhaar|credit|ادھار|payment [0-9]+ din baad|baad mein payment)/))) {
    extracted.credit_terms_days = parseInt(terms[1], 10);
    addRule(`credit sales on ${extracted.credit_terms_days}-day terms`);
  }

  // ---- tax / currency / fiscal
  if (has(t, /(sales tax|fbr|tax registered|ntn|ٹیکس)/)) {
    u.tax = { ...(profile.tax ?? {}), sales_tax_registered: true, ...(has(t, /fbr\s*pos/) ? { fbr_pos: true } : {}) };
  }
  const cur = t.match(/\b(pkr|aed|sar|qar|omr|kwd|bhd|usd)\b/);
  if (cur) u.currency = cur[1].toUpperCase();
  if (has(t, /(pakistan|پاکستان)/) && !u.country) { u.country = 'PK'; u.currency = u.currency ?? 'PKR'; }
  const months: Record<string, number> = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
  const fy = t.match(/(?:fiscal year|saal|year)\s+(?:starts?|shuru)\s+(?:in\s+)?([a-z]+)/);
  if (fy && months[fy[1]]) u.fiscal_year_start_month = months[fy[1]];
  // Numeric forms: "fiscal year starts in month 1", "fiscal year month 7 se
  // shuru hota hai", "مالی سال مہینہ 1 سے شروع ہوتا ہے". An explicit statement
  // always overrides the July default already on the profile.
  const fyNum = t.match(/(?:fiscal year|مالی سال)[^0-9]{0,30}?(?:month|مہینہ)\s*([0-9]{1,2})\b/)
    ?? t.match(/(?:month|مہینہ)\s*([0-9]{1,2})\s*(?:se shuru|سے شروع)/);
  if (fyNum) {
    const month = parseInt(fyNum[1], 10);
    if (month >= 1 && month <= 12) u.fiscal_year_start_month = month;
  }

  // ---- pain points
  const painMap: [RegExp, string][] = [
    [/(stock.*(ghalat|wrong|count|ginti)|ginti ghalat|اسٹاک.*غلط|counts? wrong)/, 'stock counts wrong'],
    [/(munafa nahi|profit.*(nahi|don'?t know|unknown)|نفع.*نہیں|order ka munafa|per order profit)/, "don't know profit per order"],
    [/(udhaar.*(hisaab|hisab|tracking|masla)|credit.*(tracking|follow)|ادھار کا حساب)/, 'credit tracking is hard'],
    [/(payment.*(late|der)|late payments?|paisa late|ادائیگی.*دیر)/, 'late customer payments'],
    [/(tankhwah.*(manual|hisaab)|payroll.*manual|تنخواہ کا حساب)/, 'payroll done manually'],
    [/(billing.*(slow|der)|bill.*slow|invoice.*der)/, 'billing is slow'],
    [/(hisaab.*(ghalat|masla)|accounts? (mess|wrong)|حساب.*غلط)/, 'accounts do not tally'],
  ];
  const pains = new Set<string>(profile.pain_points ?? []);
  for (const [re, label] of painMap) if (has(t, re)) pains.add(label);
  if (pendingSlot === 'pain_points') {
    if (has(t, /(koi masla nahi|no problem|nothing|koi khaas nahi|کوئی مسئلہ نہیں|none)/)) u.pain_points = [...pains];
    else if (pains.size === (profile.pain_points ?? []).length && raw.length >= 3 && !isYes && !isNo
      && !/(currency|fiscal year|set it up|setup kar|سیٹ اپ|bas itna)/i.test(raw)) {
      pains.add(raw.slice(0, 200));
    }
  }
  if (pains.size || u.pain_points) u.pain_points = [...pains].slice(0, 10);

  if (rules.length) u.special_rules = rules.slice(0, 10);
  if (Object.keys(conf).length) u.confidence = { ...(profile.confidence ?? {}), ...conf };

  // Defaults for a fresh draft (schema-required, Pakistan-first).
  if (profile.country === undefined && u.country === undefined) u.country = 'PK';
  if (profile.currency === undefined && u.currency === undefined) u.currency = u.country === 'PK' ? 'PKR' : 'PKR';
  if (profile.fiscal_year_start_month === undefined && u.fiscal_year_start_month === undefined) u.fiscal_year_start_month = 7;

  return { update: u, extracted };
}

// ------------------------------------------------------------------ merge
export function mergeProfile(profile: DraftProfile = {}, update: DraftProfile = {}): DraftProfile {
  const out: DraftProfile = { ...profile };
  for (const [k, v] of Object.entries(update)) {
    if (v === undefined) continue;
    if (k === 'tax' || k === 'confidence') (out as any)[k] = { ...((out as any)[k] ?? {}), ...(v as object) };
    else if (k === 'locations') {
      const seen = new Map<string, ProfileLocation>();
      for (const l of [...(out.locations ?? []), ...(v as ProfileLocation[])]) seen.set(`${l.name.toLowerCase()}|${l.kind}`, l);
      out.locations = [...seen.values()];
    } else if (Array.isArray(v)) {
      out[k] = [...new Set([...(Array.isArray(out[k]) ? out[k] : []), ...v])];
    } else out[k] = v;
  }
  return out;
}

export function missingSlots(profile: DraftProfile = {}): string[] {
  return REQUIRED_SLOTS.filter((s) => {
    const v = (profile as any)[s];
    if (s === 'pain_points') return v === undefined; // [] = "no pain points", answered
    return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
  });
}

// --------------------------------------------------------------- questions
const QUESTIONS: Record<string, Record<Language, string>> = {
  business_type: {
    en: 'What kind of business is it, for example a shop, a factory, a pharmacy or a service?',
    'ur-Latn': 'Aap ka kaam kis qisam ka hai, masalan dukaan, factory, pharmacy ya koi service?',
    ur: 'آپ کا کام کس قسم کا ہے، مثلاً دکان، فیکٹری، فارمیسی یا کوئی سروس؟',
  },
  sells: {
    en: 'What do you sell, products or services?',
    'ur-Latn': 'Aap kya bechte hain, samaan ya services?',
    ur: 'آپ کیا بیچتے ہیں، سامان یا سروسز؟',
  },
  city: {
    en: 'Which city are you based in?',
    'ur-Latn': 'Aap kis sheher mein hain?',
    ur: 'آپ کس شہر میں ہیں؟',
  },
  locations: {
    en: 'Where do you work from, a shop, a warehouse, a factory or an office?',
    'ur-Latn': 'Aap kahan se kaam karte hain, dukaan, godam, factory ya office?',
    ur: 'آپ کہاں سے کام کرتے ہیں، دکان، گودام، فیکٹری یا دفتر؟',
  },
  holds_stock: {
    en: 'Do you keep stock or raw material with you?',
    'ur-Latn': 'Kya aap apne paas stock ya kacha maal rakhte hain?',
    ur: 'کیا آپ اپنے پاس اسٹاک یا کچا مال رکھتے ہیں؟',
  },
  buys_from_suppliers: {
    en: 'Do you buy from suppliers?',
    'ur-Latn': 'Kya aap suppliers se khareedte hain?',
    ur: 'کیا آپ سپلائرز سے خریدتے ہیں؟',
  },
  credit_sales: {
    en: 'Do you sell on credit, or is it all cash?',
    'ur-Latn': 'Kya aap udhaar pe bhi bechte hain, ya sab naqad hai?',
    ur: 'کیا آپ ادھار پر بھی بیچتے ہیں، یا سب نقد ہے؟',
  },
  pos_needed: {
    en: 'Do walk-in customers buy from a shop counter?',
    'ur-Latn': 'Kya dukaan par walk-in gahak bhi aate hain?',
    ur: 'کیا دکان پر واک اِن گاہک بھی آتے ہیں؟',
  },
  staff_count: {
    en: 'How many people work with you?',
    'ur-Latn': 'Aap ke saath kitne log kaam karte hain?',
    ur: 'آپ کے ساتھ کتنے لوگ کام کرتے ہیں؟',
  },
  payroll_needed: {
    en: 'Should I set up monthly salaries for your staff?',
    'ur-Latn': 'Kya main aap ke staff ki mahana tankhwah ka hisaab bhi bana dun?',
    ur: 'کیا میں آپ کے عملے کی ماہانہ تنخواہ کا حساب بھی بنا دوں؟',
  },
  manufactures: {
    en: 'Do you make anything yourself, or do you only sell?',
    'ur-Latn': 'Kya aap kuch khud bhi banate hain, ya sirf bechte hain?',
    ur: 'کیا آپ کچھ خود بھی بناتے ہیں، یا صرف بیچتے ہیں؟',
  },
  business_name: {
    en: 'What is the name of your business?',
    'ur-Latn': 'Aap ke business ka naam kya hai?',
    ur: 'آپ کے کاروبار کا نام کیا ہے؟',
  },
  pain_points: {
    en: 'What is the biggest headache in running it today?',
    'ur-Latn': 'Aaj kal kaam mein sab se bara masla kya hai?',
    ur: 'آج کل کام میں سب سے بڑا مسئلہ کیا ہے؟',
  },
};

function factsLine(profile: DraftProfile, update: DraftProfile, language: Language, extracted: Extracted): string {
  const facts: string[] = [];
  if (update.business_name) facts.push(update.business_name);
  if (update.city) facts.push(update.city);
  for (const l of update.locations ?? []) {
    if (!(profile.locations ?? []).some((p) => p.name === l.name)) facts.push(l.name);
  }
  if (update.staff_count) facts.push(language === 'en' ? `${update.staff_count} staff`
    : language === 'ur' ? `${update.staff_count} ملازم` : `${update.staff_count} log`);
  if (extracted.bale_uom?.factor) facts.push(language === 'ur'
    ? `ایک گانٹھ ${extracted.bale_uom.factor} کلو`
    : language === 'ur-Latn' ? `ek gaanth ${extracted.bale_uom.factor} kilo`
    : `one bale is ${extracted.bale_uom.factor} kg`);
  if (extracted.approval_threshold) facts.push(language === 'en'
    ? `you approve purchases above PKR ${fmtNum(extracted.approval_threshold)}`
    : language === 'ur' ? `${fmtNum(extracted.approval_threshold)} روپے سے اوپر کی خریداری آپ منظور کرتے ہیں`
    : `PKR ${fmtNum(extracted.approval_threshold)} se upar ki khareed aap approve karte hain`);
  if (!facts.length) {
    return language === 'en' ? 'Got it.' : language === 'ur' ? 'ٹھیک ہے۔' : 'Theek hai.';
  }
  const joined = facts.slice(0, 4).join(', ');
  return language === 'en' ? `Got it: ${joined}.`
    : language === 'ur' ? `ٹھیک ہے، نوٹ کر لیا: ${joined}۔`
    : `Theek hai, note kar liya: ${joined}.`;
}

function doneLine(profile: DraftProfile, language: Language): string {
  const name = profile.business_name ?? (language === 'en' ? 'your business' : language === 'ur' ? 'آپ کا کاروبار' : 'aap ka business');
  const bits = [name, profile.city, profile.staff_count
    ? (language === 'en' ? `${profile.staff_count} staff` : language === 'ur' ? `${profile.staff_count} ملازم` : `${profile.staff_count} log`) : null,
    ...(profile.locations ?? []).map((l) => l.name)].filter(Boolean).join(', ');
  return language === 'en'
    ? `I have everything I need: ${bits}. Shall I build it now?`
    : language === 'ur'
      ? `مجھے سب کچھ مل گیا ہے: ${bits}۔ کیا میں اب بنا دوں؟`
      : `Mujhe sab kuch mil gaya hai: ${bits}. Kya main ab bana dun?`;
}

function finalize(
  profile: DraftProfile, update: DraftProfile, language: Language,
  extracted: Extracted, turn: number,
): OnboardTurn {
  const missing = missingSlots(profile);
  const done = missing.length === 0 || turn >= 10;
  const next = done ? null : missing[0];
  const reply = done
    ? doneLine(profile, language)
    : `${factsLine(profile, update, language, extracted)} ${QUESTIONS[next!][language]}`;
  return {
    reply, language, profile_update: update, profile,
    missing_slots: missing, done, next_slot: next, extracted, turn,
  };
}

/** One onboarding turn. Deterministic, synchronous, always available. */
export function onboardingTurn(input: OnboardInput | string): OnboardTurn {
  const inp: OnboardInput = typeof input === 'string' ? { message: input } : (input ?? {});
  const message = inp.message ?? inp.text ?? '';
  const profile = inp.profile ?? inp.draft ?? {};
  const turn = inp.turn ?? inp.turnCount ?? 1;
  const pending = inp.pendingSlot ?? inp.askedSlot ?? inp.pending_slot
    ?? missingSlots(profile)[0];
  let language = detectLanguage(message);
  // A bare greeting / yes / no carries no language signal; keep speaking
  // the language the conversation is already in.
  if (profile.language && profile.language !== language
    && /^(assalam( o| u)? alaikum|walaikum assalam|السلام علیکم|ok(ay)?|yes|no|haan|nahi|theek hai|ji|ہاں|نہیں|جی)[\s.!،,؟?]*$/i
      .test(message.trim())) {
    language = profile.language;
  }
  const { update, extracted } = extractProfileUpdate(message, profile, pending);
  update.language = language;
  const merged = mergeProfile(profile, update);
  merged.language = language;
  return finalize(merged, update, language, extracted, turn);
}
export const onboardTurn = onboardingTurn;
export const turn = onboardingTurn;

// ------------------------------------------------------- optional Ollama
const modelEnvSet = () => typeof process !== 'undefined' && !!(
  process.env.OLLAMA_URL || process.env.MODEL_ONBOARDING || process.env.OLLAMA_HOST || process.env.OLLAMA_BASE_URL
  || process.env.TECTONIC_OLLAMA_HOST);

async function tryGateway(prompt: string): Promise<any | null> {
  try {
    const spec = '@tectonic/model-gateway';
    const gw: any = await import(/* @vite-ignore */ /* webpackIgnore: true */ spec);
    const fn = gw.callJson ?? gw.chatJson ?? gw.completeJson ?? gw.generateJson
      ?? gw.default?.callJson;
    if (typeof fn !== 'function') return null;
    return await Promise.race([
      fn({ model: 'onboarding', agent: 'onboarding', temperature: 0.6, timeoutMs: 3000, retries: 0, messages: [{ role: 'user', content: prompt }] }),
      new Promise((resolve) => setTimeout(() => resolve(null), 3000)),
    ]);
  } catch { return null; }
}

const PROFILE_KEYS = new Set([
  'business_name', 'business_type', 'industry', 'country', 'city', 'language',
  'currency', 'fiscal_year_start_month', 'locations', 'staff_count', 'sells',
  'sales_channels', 'buys_from_suppliers', 'holds_stock', 'manufactures',
  'credit_sales', 'pos_needed', 'payroll_needed', 'projects',
  'after_sales_service', 'tax', 'pain_points', 'special_rules', 'confidence',
]);

/**
 * Same turn, but when an Ollama model is configured it may fill extra slots.
 * Deterministic extraction always wins; any model failure falls back silently.
 */
export async function onboardingTurnAsync(input: OnboardInput | string): Promise<OnboardTurn> {
  const base = onboardingTurn(input);
  if (!modelEnvSet() || base.done) return base;
  const message = typeof input === 'string' ? input : (input.message ?? input.text ?? '');
  const out = await tryGateway(
    `Extract business-profile slots as JSON {"profile_update":{...}} from this owner message. `
    + `Only facts actually said. Message: ${JSON.stringify(message)} `
    + `Current profile: ${JSON.stringify(base.profile)} Missing: ${base.missing_slots.join(',')}`);
  const raw = out?.data?.profile_update ?? out?.data ?? out?.profile_update ?? out?.profileUpdate ?? out;
  if (!raw || typeof raw !== 'object') return base;
  const clean: DraftProfile = {};
  for (const [k, v] of Object.entries(raw)) if (PROFILE_KEYS.has(k)) clean[k] = v;
  // Deterministic profile wins: merge model first, then the deterministic one.
  const merged = mergeProfile(clean, base.profile);
  merged.language = base.language;
  return finalize(merged, base.profile_update, base.language, base.extracted, base.turn);
}
