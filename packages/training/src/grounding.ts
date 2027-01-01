// Grounding validator for onboarding labels (Tectonic v2 stream A).
//
// A profile_update / final profile is grounded only if every fact in it
// traces to words the owner actually said (in owner turns up to that
// point). Checks are token/substring based and script-aware: Urdu script,
// Roman Urdu spelling variants (hai/hy, nahi/nhi, dukaan/dukan) and the
// English loanwords Roman owners code-mix (dukaan/shop, tankhwah/salary)
// are treated as the same token via synonym groups, and a one-edit typo
// in a long word still traces. Anything else — an invented neighbourhood
// in a location name, an English pain point in an Urdu dialogue, industry
// detail the owner never mentioned ("tractor parts" for "auto parts"),
// a staff count / amount the owner never stated — is rejected.
//
// Deterministic gazetteer inference is the one exception: country and
// currency may be derived from a stated city, but only with the correct
// mapping for that city.

export interface GroundingError {
  field: string;
  value: unknown;
  reason: string;
}

export interface GroundingResult {
  ok: boolean;
  errors: GroundingError[];
}

const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿ]/;

/** Lowercase, strip punctuation, fold Roman spelling variants. */
export function normalizeGroundingText(text: string): string {
  return ` ${text.toLowerCase().replace(/[.,;:!?؟۔،"“”'’()[\]{}]/g, ' ')} `
    .replace(/\s+/g, ' ');
}

const VARIANT_FOLD: Record<string, string> = {
  hy: 'hai', hn: 'hain', nhi: 'nahi', krte: 'karte', krta: 'karta',
  krti: 'karti', kia: 'kya', chahye: 'chahiye', thk: 'theek',
  dukan: 'dukaan', boht: 'bohat', zada: 'zyada', accha: 'acha',
};

/** Content tokens: folded variants, light Latin stemming (cartons->carton). */
const NO_STEM = new Set(['bees', 'this', 'yes', 'business', 'sales']);
export function groundingTokens(text: string): string[] {
  return normalizeGroundingText(text).trim().split(/[\s-]+/).filter(Boolean)
    .map((t) => {
      const folded = VARIANT_FOLD[t] ?? t;
      return /^[a-z][a-z]*s$/.test(folded) && folded.length > 4
        && !folded.endsWith('ss') && !NO_STEM.has(folded)
        ? folded.slice(0, -1) : folded;
    });
}

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'of', 'for', 'to', 'in', 'on', 'is', 'are',
  'ki', 'ka', 'ke', 'ko', 'mein', 'me', 'se', 'par', 'bhi', 'hai', 'hain', 'e',
  'aur', 'yeh', 'woh', 'hum', 'hamari', 'hamara', 'hamare', 'aap',
  'کی', 'کا', 'کے', 'کو', 'میں', 'سے', 'پر', 'بھی', 'ہے', 'ہیں', 'اور',
  'یہ', 'وہ', 'ہم', 'ہماری', 'ہمارا', 'ہمارے', 'آپ',
]);

/** Cross-language / code-mix equivalences: any member traces any other. */
const SYNONYM_GROUPS: string[][] = [
  ['dukaan', 'shop', 'store', 'outlet', 'دکان', 'اسٹور'],
  ['godam', 'warehouse', 'گودام'],
  ['factory', 'plant', 'mill', 'فیکٹری', 'مل'],
  ['office', 'دفتر'],
  ['dawai', 'medical', 'pharmacy', 'chemist', 'دوائی', 'فارمیسی'],
  ['samaan', 'product', 'item', 'goods', 'سامان'],
  ['service', 'خدمات', 'سروس', 'سروسز'],
  ['tankhwah', 'salary', 'salarie', 'payroll', 'تنخواہ'],
  ['mulazim', 'staff', 'employee', 'worker', 'banday', 'banda', 'log', 'people', 'team', 'ملازم', 'بندے', 'لوگ'],
  ['gahak', 'customer', 'buyer', 'گاہک'],
  ['udhaar', 'credit', 'ادھار'],
  ['naqad', 'cash', 'نقد'],
  ['hisaab', 'record', 'account', 'حساب'],
  ['maal', 'stock', 'inventory', 'مال', 'اسٹاک'],
  ['jagah', 'location', 'place', 'جگہ', 'جگہیں', 'مقام', 'مقامات'],
  ['sheher', 'city', 'شہر'],
  ['kaam', 'business', 'work', 'کام', 'کاروبار'],
  ['khareed', 'khareedte', 'khareedari', 'purchase', 'buy', 'buying', 'خرید', 'خریدتے', 'خریداری'],
  ['supplier', 'سپلائر', 'سپلائرز'],
  ['bechte', 'sell', 'sale', 'بیچتے', 'فروخت'],
  ['banate', 'manufacture', 'manufacturing', 'production', 'make', 'بناتے', 'پیداوار'],
  ['counter', 'till', 'کاؤنٹر'],
  ['warranty', 'وارنٹی'],
  ['project', 'پراجیکٹ'],
  ['approval', 'approve', 'manzuri', 'manzoor', 'منظوری', 'منظور'],
  ['owner', 'khud', 'خود'],
  ['term', 'time', 'din', 'day', 'وقت', 'دن'],
  ['thok', 'wholesale', 'تھوک'],
  ['dealer', 'distributor', 'distribution', 'ڈیلر', 'تقسیم'],
  ['contract', 'thekedaari', 'theka', 'ٹھیکے', 'ٹھیکیداری'],
  ['online', 'آن لائن'],
  ['kapra', 'kapron', 'cloth', 'clothing', 'کپڑوں', 'کپڑا'],
  ['joota', 'jooton', 'shoe', 'جوتوں'],
  ['khana', 'food', 'کھانا'],
  ['silai', 'stitching', 'garment', 'سلائی'],
  ['hosiery', 'ہوزری'],
  ['kapas', 'cotton', 'کپاس'],
  ['dhaaga', 'yarn', 'دھاگہ'],
  ['aata', 'flour', 'آٹا'],
  ['furniture', 'فرنیچر'],
  ['gaari', 'gaariyon', 'auto', 'vehicle', 'گاڑیوں', 'گاڑی'],
  ['purza', 'purzay', 'part', 'spare', 'پرزے'],
  ['mobile', 'موبائل'],
  ['electronics', 'الیکٹرانکس'],
  ['hardware', 'ہارڈویئر'],
  ['cosmetics', 'کاسمیٹکس'],
  ['stationery', 'اسٹیشنری'],
  ['kiryana', 'grocery', 'کریانہ'],
  ['general', 'جنرل'],
  ['retail', 'ریٹیل'],
  ['restaurant', 'cafe', 'dhaba', 'hotel', 'ریسٹورنٹ', 'ہوٹل'],
  ['agency', 'ایجنسی'],
  ['digital', 'ڈیجیٹل'],
  ['marketing', 'مارکیٹنگ'],
  ['software', 'سافٹ'],
  ['salon', 'سیلون'],
  ['clinic', 'کلینک'],
  ['repair', 'درستگی'],
  ['design', 'ڈیزائن'],
  ['logistics', 'لاجسٹک'],
  ['accounting', 'اکاؤنٹنگ'],
  ['textile', 'ٹیکسٹائل'],
  ['bakery', 'baker'],
  ['appliance', 'آلات'],
  ['accessory', 'accessorie', 'لوازمات'],
  ['packed', 'packing', 'aata', 'آتا'],
  ['sales', 'sale', 'sell', 'bechte', 'bikta', 'فروخت', 'بیچتے'],
  ['tax', 'ٹیکس'],
];

const SYNONYMS = new Map<string, Set<string>>();
for (const group of SYNONYM_GROUPS) {
  for (const word of group) {
    const set = SYNONYMS.get(word) ?? new Set<string>();
    group.forEach((w) => set.add(w));
    SYNONYMS.set(word, set);
  }
}

function editDistanceAtMost1(a: string, b: string): boolean {
  // Adjacent transposition (serviecs/services) is one typo.
  if (a.length === b.length) {
    const diff = [...a].map((c, i) => (c === b[i] ? -1 : i)).filter((i) => i >= 0);
    if (diff.length === 2 && diff[1] === diff[0] + 1
      && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]]) return true;
  }
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; let j = 0; let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** Does one label token trace to the owner's tokens (variant/synonym/typo)? */
export function tokenTraces(token: string, ownerTokens: Set<string>): boolean {
  if (ownerTokens.has(token)) return true;
  const syn = SYNONYMS.get(token);
  if (syn) for (const s of syn) if (ownerTokens.has(s)) return true;
  // Hyphenated names (Al-Falah, Gulshan-e-Iqbal): every part must trace.
  if (token.includes('-')) {
    return token.split('-').filter(Boolean)
      .every((part) => tokenTraces(part, ownerTokens));
  }
  // Typo tolerance also applies through synonyms (salary -> salarie ->
  // owner typo saarie) and plural forms (slip -> slips -> owner sips).
  const candidates = [token, ...(syn ?? [])]
    .flatMap((c) => [c, `${c}s`, c.endsWith('s') ? c.slice(0, -1) : c]);
  for (const candidate of candidates) {
    if (candidate.length < 4) continue;
    for (const owner of ownerTokens) {
      if (owner.length >= 3 && owner[0] === candidate[0]
        && editDistanceAtMost1(candidate, owner)) return true;
    }
  }
  return false;
}

const contentTokens = (text: string): string[] =>
  groundingTokens(text).filter((t) => !STOPWORDS.has(t));

/** Fraction of a label phrase's content tokens that trace to owner text. */
export function traceShare(phrase: string, ownerTokens: Set<string>): number {
  const tokens = contentTokens(phrase);
  if (!tokens.length) return 1;
  return tokens.filter((t) => tokenTraces(t, ownerTokens)).length / tokens.length;
}

/** Numbers the owner stated: digits, number words, lakh amounts. */
const NUMBER_WORDS: Record<string, number> = {
  ek: 1, do: 2, teen: 3, chaar: 4, char: 4, paanch: 5, panch: 5,
  chhe: 6, chhay: 6, saat: 7, aath: 8, nau: 9, das: 10, gyarah: 11,
  barah: 12, pandrah: 15, bees: 20, tees: 30, chalees: 40, pachaas: 50,
  saath: 60, sattar: 70, assi: 80, nabbe: 90, sau: 100,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, eighty: 80,
  hundred: 100,
  'ایک': 1, 'دو': 2, 'تین': 3, 'چار': 4, 'پانچ': 5, 'چھ': 6, 'سات': 7,
  'آٹھ': 8, 'نو': 9, 'دس': 10, 'بیس': 20, 'تیس': 30, 'چالیس': 40,
  'پچاس': 50, 'سو': 100,
};

export function statedNumbers(ownerText: string): Set<number> {
  const numbers = new Set<number>();
  const text = ownerText.replace(/(\d),(?=\d)/g, '$1');
  for (const m of text.matchAll(/\d+(?:\.\d+)?/g)) numbers.add(Number(m[0]));
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*(?:lakh|لاکھ)/gi)) {
    numbers.add(Number(m[1]) * 100_000);
  }
  const tokens = groundingTokens(ownerText);
  tokens.forEach((t, i) => {
    if (NUMBER_WORDS[t] !== undefined) numbers.add(NUMBER_WORDS[t]);
    // "5 lakh" / "2.5 lakh" / "۵ لاکھ" style approval amounts.
    if ((t === 'lakh' || t === 'لاکھ') && i > 0) {
      const prev = tokens[i - 1].replace(/,/g, '');
      const n = /^\d+(?:\.\d+)?$/.test(prev) ? Number(prev) : NUMBER_WORDS[prev];
      if (n !== undefined) numbers.add(n * 100_000);
    }
  });
  return numbers;
}

/** City gazetteer: stated city (either script) -> country/currency. */
const CITY_GAZETTEER: Record<string, { ur: string; country: string; currency: string }> = {
  Karachi: { ur: 'کراچی', country: 'PK', currency: 'PKR' },
  Lahore: { ur: 'لاہور', country: 'PK', currency: 'PKR' },
  Faisalabad: { ur: 'فیصل آباد', country: 'PK', currency: 'PKR' },
  Rawalpindi: { ur: 'راولپنڈی', country: 'PK', currency: 'PKR' },
  Islamabad: { ur: 'اسلام آباد', country: 'PK', currency: 'PKR' },
  Multan: { ur: 'ملتان', country: 'PK', currency: 'PKR' },
  Gujranwala: { ur: 'گوجرانوالہ', country: 'PK', currency: 'PKR' },
  Peshawar: { ur: 'پشاور', country: 'PK', currency: 'PKR' },
  Hyderabad: { ur: 'حیدرآباد', country: 'PK', currency: 'PKR' },
  Sialkot: { ur: 'سیالکوٹ', country: 'PK', currency: 'PKR' },
  Quetta: { ur: 'کوئٹہ', country: 'PK', currency: 'PKR' },
  Bahawalpur: { ur: 'بہاولپور', country: 'PK', currency: 'PKR' },
  Sargodha: { ur: 'سرگودھا', country: 'PK', currency: 'PKR' },
  Sukkur: { ur: 'سکھر', country: 'PK', currency: 'PKR' },
  Abbottabad: { ur: 'ایبٹ آباد', country: 'PK', currency: 'PKR' },
  Larkana: { ur: 'لاڑکانہ', country: 'PK', currency: 'PKR' },
  Mardan: { ur: 'مردان', country: 'PK', currency: 'PKR' },
  Kasur: { ur: 'قصور', country: 'PK', currency: 'PKR' },
  Sheikhupura: { ur: 'شیخوپورہ', country: 'PK', currency: 'PKR' },
  Jhang: { ur: 'جھنگ', country: 'PK', currency: 'PKR' },
  Dubai: { ur: 'دبئی', country: 'AE', currency: 'AED' },
  Sharjah: { ur: 'شارجہ', country: 'AE', currency: 'AED' },
  Riyadh: { ur: 'ریاض', country: 'SA', currency: 'SAR' },
};

const KIND_WORDS: Record<string, string[]> = {
  store: ['shop', 'store', 'outlet', 'dukaan', 'دکان'],
  warehouse: ['warehouse', 'godown', 'گودام'],
  factory: ['factory', 'plant', 'mill', 'فیکٹری', 'مل'],
  office: ['office', 'دفتر'],
};

const BOOLEAN_KEYWORDS: Record<string, string[]> = {
  holds_stock: ['stock', 'inventory', 'اسٹاک'],
  buys_from_suppliers: ['supplier', 'سپلائر', 'سپلائرز', 'khareedte', 'خریدتے'],
  credit_sales: ['udhaar', 'credit', 'ادھار', 'naqad', 'cash', 'نقد'],
  pos_needed: ['counter', 'walk-in', 'کاؤنٹر'],
  payroll_needed: ['tankhwah', 'salary', 'payroll', 'تنخواہ', 'slip'],
  manufactures: ['banate', 'banane', 'manufacture', 'manufacturing', 'production', 'made', 'make', 'بناتے', 'بنانے', 'پیداوار'],
  projects: ['project', 'پراجیکٹ'],
  after_sales_service: ['warranty', 'after sales', 'وارنٹی'],
};

const BUSINESS_TYPE_KEYWORDS: Record<string, string[]> = {
  retail: ['shop', 'store', 'dukaan', 'دکان', 'retail', 'mart'],
  pharmacy: ['pharmacy', 'medical', 'dawai', 'chemist', 'دوائی', 'فارمیسی'],
  wholesale_trading: ['wholesale', 'thok', 'تھوک', 'trading'],
  manufacturing: ['mill', 'factory', 'مل', 'فیکٹری', 'silai', 'سلائی', 'garment', 'stitching', 'hosiery', 'ہوزری', 'furniture', 'فرنیچر', 'manufacture', 'production', 'پیداوار', 'processing', 'پروسیسنگ', 'food', 'فوڈ'],
  restaurant: ['restaurant', 'cafe', 'dhaba', 'ریسٹورنٹ', 'ہوٹل', 'کھانا'],
  distribution: ['distribution', 'ڈسٹری'],
  construction: ['construction', 'contractor', 'thekedaari', 'ٹھیکیداری'],
  services: ['service', 'agency', 'خدمات', 'سروسز', 'ایجنسی', 'salon', 'سیلون', 'clinic', 'کلینک', 'studio', 'اسٹوڈیو'],
  other: [],
};

const CHANNEL_KEYWORDS: Record<string, string[]> = {
  walk_in: ['walk-in', 'counter', 'کاؤنٹر'],
  wholesale: ['wholesale', 'thok', 'تھوک'],
  online: ['online'],
  distributors: ['dealer', 'distributor', 'ڈیلر', 'تقسیم'],
  contracts: ['contract', 'ٹھیکے'],
};

const AFFIRMATION = /\b(haan|ji|yes|nahi|nhi|no|bilkul)\b|جی|ہاں|نہیں/i;

function splitSentences(text: string): string[] {
  return text.split(/(?<=[.۔!?؟])\s+/).map((s) => s.trim()).filter(Boolean);
}

/**
 * Validate one profile (a turn's profile_update or a final profile)
 * against the owner text available at that point. `latestOwnerTurn` is
 * the turn that prompted this update (for terse yes/no answers, whose
 * meaning comes from the question asked).
 */
export function validateGroundedProfile(
  ownerText: string,
  profile: Record<string, any>,
  latestOwnerTurn = '',
): GroundingResult {
  const errors: GroundingError[] = [];
  const fail = (field: string, value: unknown, reason: string) =>
    errors.push({ field, value, reason });
  const ownerTokens = new Set(groundingTokens(ownerText));
  const numbers = statedNumbers(ownerText);
  const hasKeyword = (words: string[]) =>
    words.some((w) => groundingTokens(w)
      .every((t) => tokenTraces(t, ownerTokens)));

  if (profile.business_name !== undefined) {
    const name = String(profile.business_name);
    const inOwner = normalizeGroundingText(ownerText)
      .includes(normalizeGroundingText(name).trim());
    if (!inOwner && traceShare(name, ownerTokens) < 1) {
      fail('business_name', name, 'business name not stated by owner');
    }
  }

  if (profile.city !== undefined) {
    const city = String(profile.city);
    const gaz = CITY_GAZETTEER[city];
    const stated = tokenTraces(city.toLowerCase(), ownerTokens)
      || (gaz ? groundingTokens(gaz.ur)
        .every((t) => tokenTraces(t, ownerTokens)) : false)
      || traceShare(city, ownerTokens) === 1;
    if (!stated) fail('city', city, 'city not stated by owner');
    if (gaz) {
      if (profile.country !== undefined && profile.country !== gaz.country) {
        fail('country', profile.country, `country does not match stated city ${city}`);
      }
      if (profile.currency !== undefined && profile.currency !== gaz.currency) {
        fail('currency', profile.currency, `currency does not match stated city ${city}`);
      }
    } else if (profile.country !== undefined || profile.currency !== undefined) {
      fail('country', profile.country, 'country/currency without a stated known city');
    }
  } else if (profile.country !== undefined || profile.currency !== undefined) {
    fail('country', profile.country, 'country/currency stated without a city');
  }

  if (profile.business_type !== undefined) {
    const words = BUSINESS_TYPE_KEYWORDS[String(profile.business_type)];
    if (words && words.length && !hasKeyword(words)) {
      fail('business_type', profile.business_type, 'business type not stated by owner');
    }
  }

  if (profile.industry !== undefined) {
    const industry = String(profile.industry);
    const untraced = contentTokens(industry)
      .filter((t) => !tokenTraces(t, ownerTokens));
    if (untraced.length) {
      fail('industry', industry,
        `industry detail not stated by owner: ${untraced.join(', ')}`);
    }
  }

  if (profile.locations !== undefined) {
    const locations = profile.locations as { name: string; kind: string }[];
    if (locations.length > 1 && !numbers.has(locations.length)) {
      fail('locations', locations.length,
        'location count exceeds the count the owner stated');
    }
    for (const loc of locations) {
      // A trailing ordinal ("Multan dukaan 2") is formatting for a second
      // place of the same kind, not a fact; the rest must be owner words.
      const name = String(loc.name).replace(/\s+\d+$/, '');
      const untraced = contentTokens(name)
        .filter((t) => !tokenTraces(t, ownerTokens));
      if (untraced.length) {
        fail('locations', loc.name,
          `location name uses words the owner never said: ${untraced.join(', ')}`);
      }
      const kindWords = KIND_WORDS[loc.kind];
      if (kindWords && !hasKeyword(kindWords)) {
        fail('locations', loc, `location kind ${loc.kind} not stated by owner`);
      }
    }
  }

  if (profile.pain_points !== undefined) {
    const pains = profile.pain_points as string[];
    // Each pain must match a DISTINCT owner sentence: that bounds the
    // label count by the number of pains the owner actually stated and
    // forces the owner's language/script (an English pain cannot match
    // an Urdu/Roman owner sentence token-wise).
    const sentences = splitSentences(ownerText)
      .map((s) => new Set(groundingTokens(s)));
    const used = new Set<number>();
    for (const pain of pains) {
      let best = -1; let bestShare = 0;
      sentences.forEach((tokens, i) => {
        if (used.has(i)) return;
        const share = traceShare(pain, tokens);
        if (share > bestShare) { bestShare = share; best = i; }
      });
      if (best < 0 || bestShare < 0.6) {
        fail('pain_points', pain,
          'pain point does not trace to a distinct owner statement '
          + '(invented, extra, or wrong language/script)');
      } else {
        used.add(best);
        const ownerSentence = splitSentences(ownerText)[best];
        if (ARABIC.test(ownerSentence) !== ARABIC.test(pain)) {
          fail('pain_points', pain,
            'pain point script does not match the owner statement');
        }
      }
    }
  }

  if (profile.staff_count !== undefined
    && !numbers.has(Number(profile.staff_count))) {
    fail('staff_count', profile.staff_count, 'staff count not stated by owner');
  }
  if (profile.fiscal_year_start_month !== undefined
    && !numbers.has(Number(profile.fiscal_year_start_month))) {
    fail('fiscal_year_start_month', profile.fiscal_year_start_month,
      'fiscal month not stated by owner');
  }

  if (profile.sells !== undefined) {
    for (const item of profile.sells as string[]) {
      const words = item === 'products'
        ? ['samaan', 'product', 'item', 'سامان', 'bechte', 'بیچتے']
        : ['service', 'خدمات'];
      if (!hasKeyword(words)) {
        fail('sells', item, 'sells value not stated by owner');
      }
    }
  }
  if (profile.sales_channels !== undefined) {
    for (const channel of profile.sales_channels as string[]) {
      const words = CHANNEL_KEYWORDS[channel];
      if (words && !hasKeyword(words)) {
        fail('sales_channels', channel, 'sales channel not stated by owner');
      }
    }
  }

  for (const [field, words] of Object.entries(BOOLEAN_KEYWORDS)) {
    if (profile[field] === undefined) continue;
    // Polarity comes from the owner's sentence; here we only require the
    // topic to have been raised by the owner, or a terse yes/no answer
    // to the question about it.
    if (!hasKeyword(words) && !AFFIRMATION.test(latestOwnerTurn)) {
      fail(field, profile[field], `${field} not stated by owner`);
    }
  }

  if (profile.tax !== undefined) {
    if (profile.tax.fbr_pos !== undefined
      && !/\bfbr\b/i.test(ownerText)) {
      fail('tax.fbr_pos', profile.tax.fbr_pos, 'FBR POS not stated by owner');
    }
    if (profile.tax.sales_tax_registered !== undefined
      && !hasKeyword(['tax', 'ٹیکس'])) {
      fail('tax.sales_tax_registered', profile.tax.sales_tax_registered,
        'sales tax registration not stated by owner');
    }
  }

  if (profile.special_rules !== undefined) {
    for (const rule of profile.special_rules as string[]) {
      const ruleNumbers = [...String(rule).replace(/(\d),(?=\d)/g, '$1')
        .matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
      const invented = ruleNumbers.filter((n) => !numbers.has(n));
      if (invented.length) {
        fail('special_rules', rule,
          `rule amount/count not stated by owner: ${invented.join(', ')}`);
      }
      const ruleWords = String(rule).replace(/[\d,]+(?:\.\d+)?/g, ' ')
        .replace(/\b(PKR|AED|SAR|day|days)\b/gi, ' ');
      if (traceShare(ruleWords, ownerTokens) < 0.35) {
        fail('special_rules', rule, 'special rule does not trace to owner words');
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Validate every turn's profile_update against the owner turns up to and
 * including that turn (a fact may not appear in the label before the
 * owner states it).
 */
export function validateGrounding(
  ownerTurns: string[],
  profileUpdates: Record<string, any>[],
): GroundingResult {
  const errors: GroundingError[] = [];
  profileUpdates.forEach((update, i) => {
    const ownerText = ownerTurns.slice(0, i + 1).join(' ');
    const result = validateGroundedProfile(ownerText, update, ownerTurns[i] ?? '');
    for (const e of result.errors) {
      errors.push({ ...e, reason: `turn ${i + 1}: ${e.reason}` });
    }
  });
  return { ok: errors.length === 0, errors };
}
