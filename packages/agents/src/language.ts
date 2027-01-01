// Language / script detection for onboarding (docs/06 §2).
// Deterministic: Urdu script by Unicode block, Roman Urdu vs English by
// keyword scoring. No model needed; the model gateway is only an enhancer.

export type Language = 'en' | 'ur' | 'ur-Latn';

/** Strong Roman-Urdu markers: one of these is enough on its own. */
const ROMAN_STRONG = [
  'udhaar', 'udhar', 'dukaan', 'dukan', 'kapas', 'gaanthon', 'gaanth',
  'khareedte', 'khareedta', 'khareedti', 'khareedna', 'bechte', 'bechta',
  'bechti', 'bechna', 'dhaaga', 'dhaga', 'kapra', 'kapda', 'chahiye',
  'assalam', 'walaikum', 'munafa', 'tankhwah', 'tankha', 'mulazim',
  'godam', 'naqad', 'lakh', 'hazaar', 'hazar', 'kilo', 'masla', 'maslay',
  'ghalat', 'pata', 'rakhte', 'rakhta', 'banate', 'banata', 'banati',
  'karte', 'karti', 'karta', 'hain', 'nahi', 'nahin', 'haan', 'acha',
  'achha', 'theek', 'mera', 'meri', 'hamari', 'hamara', 'humari',
  'aapki', 'aapka', 'aap', 'kya', 'kyun', 'kaise', 'kahan', 'kab',
  'zyada', 'ziada', 'chhoti', 'choti', 'bari', 'bara', 'logon', 'aadmi',
  'kaam', 'naam', 'wala', 'wali', 'wale', 'bhi', 'aur', 'lekin', 'magar',
  'phir', 'abhi', 'sirf', 'sab', 'kuch', 'bohat', 'bahut', 'thoda',
  'dawai', 'dawaai', 'khana', 'ghar', 'sheher', 'gaon', 'mill hai',
  'se upar', 'pe bech', 'par bech', 'din mein', 'mahina', 'saal',
  // Core verbs / function words owners use when code-switching around
  // English loanwords ("Currency PKR hai aur fiscal year month 7 se shuru
  // hota hai. Bas itna hi, setup kar dein."): without these, a few English
  // loanword sentences outweigh the Roman-Urdu frame around them.
  'shuru', 'hota', 'hoti', 'hote', 'bas', 'itna', 'itni', 'dein', 'kar',
  'karein', 'karna', 'karke', 'hamare', 'apne', 'apna', 'khud', 'pehle',
  'milti', 'milta', 'dete', 'deta', 'rehta', 'rehti', 'zaroorat', 'gahak',
  'aate', 'aata', 'mahana', 'bana', 'banayein', 'batayein', 'samajh',
  'chalta', 'chalti', 'lagta', 'lagti', 'rakhna', 'lena', 'dena',
];

/** Weaker markers: need at least two (they also occur in English text). */
const ROMAN_WEAK = [
  'hai', 'mein', 'hum', 'se', 'pe', 'par', 'ka', 'ki', 'ke', 'ko',
  'log', 'din', 'ek', 'do', 'teen', 'paanch', 'panch', 'das', 'bees',
  'stock hai', 'mill', 'shop hai', 'factory hai',
];

const ENGLISH_MARKERS = [
  'the', 'we', 'our', 'business', 'sell', 'sells', 'selling', 'buy',
  'buying', 'staff', 'employees', 'workers', 'shop', 'store', 'credit',
  'cash', 'stock', 'inventory', 'customers', 'suppliers', 'manufacture',
  'manufacturing', 'wholesale', 'retail', 'walk-in', 'walk in', 'payroll',
  'salary', 'salaries', 'approve', 'approval', 'above', 'warehouse',
  'factory', 'pharmacy', 'restaurant', 'services', 'products', 'name is',
  'i run', 'i own', 'we have', 'there are', 'people work', 'yes', 'no,',
  'we run', 'we sell', 'we buy', 'i am', 'counter', 'till', 'upfront',
  'regularly', 'provide', 'handled', 'outside', 'locations', 'currency',
  'fiscal', 'need', 'regular', 'anything', 'ourselves',
];

const wordIn = (text: string, phrase: string) =>
  new RegExp(`(^|[^a-z])${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`).test(text);

/**
 * Detect the language AND script of one user message.
 * - Any meaningful Urdu/Arabic-script share  -> 'ur'
 * - Roman-Urdu keyword score beats English   -> 'ur-Latn'
 * - Otherwise                                -> 'en'
 */
export function detectLanguage(text: string): Language {
  // A greeting alone must not flip the reply language: owners who write
  // "Assalam o alaikum, we run a retail business…" are writing English.
  // Strip greeting phrases (Latin + Urdu script) before scoring; the rest
  // of the message decides. A bare greeting scores nothing -> 'en' default,
  // and onboarding keeps the conversation language from the profile.
  const raw = String(text ?? '')
    .replace(/\b(assalam(?:\s*o|\s*u|\s*-)?\s*alaikum|assalamualaikum|walaikum\s*(?:assalam|salam)|salam\s*alaikum)\b/gi, ' ')
    .replace(/السلام\s*علیکم|وعلیکم\s*السلام/g, ' ');
  const letters = raw.replace(/[^\p{L}]/gu, '');
  if (!letters) return 'en';
  const urduChars = (raw.match(/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/g) ?? []).length;
  // A few Urdu words inside an English sentence still means: reply in Urdu.
  if (urduChars >= 3 && urduChars / Math.max(letters.length, 1) > 0.25) return 'ur';
  if (urduChars >= 8) return 'ur';

  const t = ` ${raw.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ')} `;
  let roman = 0;
  for (const w of ROMAN_STRONG) if (wordIn(t, w)) roman += 2;
  for (const w of ROMAN_WEAK) if (wordIn(t, w)) roman += 1;
  let english = 0;
  for (const w of ENGLISH_MARKERS) if (wordIn(t, w)) english += 1;

  if (roman >= 2 && roman >= english) return 'ur-Latn';
  return 'en';
}

export const isUrduScript = (text: string) => detectLanguage(text) === 'ur';

/** Urdu/Arabic-Indic digits -> ASCII, so number parsing works in all scripts. */
export function normalizeDigits(text: string): string {
  return String(text ?? '').replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (ch) => {
    const code = ch.charCodeAt(0);
    const base = code >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(code - base);
  });
}
