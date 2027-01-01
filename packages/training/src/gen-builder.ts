// Builder training data (docs/06 §3, §8) — FIX-C free-text format.
//
// Row format v2 (backward-compatible raw fields, see FIX-C-builder.md):
//   messages: system = BUILDER_FREETEXT_SYSTEM_PROMPT (below; prompts.ts
//     must adopt this exact text as BUILDER_SYSTEM_PROMPT),
//     user = the owner's free-text description in their own language/script,
//     assistant = JSON { profile, plan } — the extracted BusinessProfile
//     first (intermediate target), then the ModulePlan.
//   raw.input  = { description, profile }   (profile = extracted target)
//   raw.output = { profile, plan }          (mirrors the assistant JSON)
//   raw.assumptions / raw.judgement: explicit defaults and judgement calls.
// Descriptions mix terse/vague owner messages (near gold length),
// medium and detailed rows; unstated facts are unknown (omitted +
// question), and an ungiven business name is omitted, never a
// placeholder descriptor (schema must allow absent business_name).
//
// The model input contains NO yes/no flags to copy: facts are stated,
// cued ("udhaar khata", "godam", salary pain), inferred from the trade, or
// left unknown — unknown walk-in/credit/payroll becomes a question, never
// a silent guess. Businesses sample all 464 seed types
// (data/seeds/business-types.json), each seed used 4-5x per 2,000 rows.
import { BusinessProfileSchema, ModulePlanSchema } from '../../schemas/src/index';
import { chance, pick, rngFor, shuffle, type Rng } from './prng';
import type { GenResult, Language, TrainExample } from './types';
import { BUILDER_SYSTEM_PROMPT } from './prompts';
import {
  AREAS_BY_CITY, GULF_CATEGORIES, SEED_BUSINESS_TYPES, generateProfile,
  seedCategory, type GeneratedProfile, type SeedBusinessType,
} from './gen-profiles';

/** Free-text builder system prompt — canonical text lives in prompts.ts. */
export const BUILDER_FREETEXT_SYSTEM_PROMPT = BUILDER_SYSTEM_PROMPT;

type Tri = Record<Language, string[]>;
const fmt = (n: number) => n.toLocaleString('en-US');

/**
 * Combinatorial sentence pools: fragment groups per language, cross-product
 * joined. Keeps any single sentence skeleton under ~5% of rows (filler
 * ceiling) without hand-writing dozens of near-duplicates per fact.
 */
type ComboSpec = Record<Language, string[][]>;
function comboPool(spec: ComboSpec): Tri {
  const build = (groups: string[][]): string[] =>
    groups.reduce<string[]>((acc, g) =>
      acc.flatMap((a) => g.map((b) => (a ? `${a} ${b}` : b))), ['']);
  return { en: build(spec.en), 'ur-Latn': build(spec['ur-Latn']), ur: build(spec.ur) };
}

function languageFor(r: number): Language {
  return r < 0.5 ? 'en' : r < 0.8 ? 'ur-Latn' : 'ur';
}

/**
 * Chart template by sector + country. packages/modules ships only three PK
 * templates (pk_sme_trading/retail/manufacturing); construction, services,
 * agriculture, primary production and Gulf businesses must NOT be labelled
 * pk_sme_trading, so they get documented generic ids until the modules
 * package ships real templates (installer falls back to its standard chart
 * for unknown ids — see FIX-C-builder.md integrator notes).
 */
export function chartTemplateFor(category: string, country: string): string {
  if (country !== 'PK') return 'gulf_sme_generic';
  switch (category) {
    case 'textile mill': case 'garment': case 'food processing':
    case 'furniture': case 'other manufacturing': return 'pk_sme_manufacturing';
    case 'retail': case 'pharmacy': case 'restaurant': case 'auto parts':
      return 'pk_sme_retail';
    case 'wholesale': case 'distribution': case 'other trade':
      return 'pk_sme_trading';
    case 'construction contractor': return 'generic_construction';
    case 'services agency': return 'generic_services';
    case 'agriculture and livestock': return 'generic_agriculture';
    case 'primary production': return 'generic_primary_production';
    default: return 'generic_services';
  }
}

interface Slots {
  name: string; // display name or neutral phrase for reasons
  city: string; cityUr: string; seed: string; staff: number;
  terms?: number; locs: string; currency: string; threshold?: number;
}
const fill = (t: string, s: Slots) => t
  .replaceAll('{name}', s.name).replaceAll('{city}', s.city)
  .replaceAll('{cityUr}', s.cityUr).replaceAll('{seed}', s.seed)
  .replaceAll('{staff}', String(s.staff))
  .replaceAll('{terms}', String(s.terms ?? ''))
  .replaceAll('{locs}', s.locs).replaceAll('{currency}', s.currency)
  .replaceAll('{threshold}', s.threshold ? fmt(s.threshold) : '');

// Finance reasons: many skeletons per language (FIX-C: was 1 pattern).
const FINANCE_REASONS: Tri = {
  en: [
    'Every sale and purchase at {name} needs to post to proper books in {city}.',
    'Cash, bank and supplier balances for this {seed} must agree at month end.',
    'You need one ledger where daily takings and expenses stop living in notebooks.',
    'Profit on each order is a guess today; the books must show it clearly.',
    'Rent, salaries and utility bills in {city} need recording against the right heads.',
    'Owner drawings and business cash must stay separate from day one.',
    'Tax and bank reconciliation for {name} cannot be rebuilt from memory at year end.',
    'Advances from customers and payments to suppliers need a controlled ledger.',
    'Month-end closing should take hours, not a week of checking registers.',
    'With {staff} people handling money, every rupee needs an account behind it.',
    'Loans, advances and payables for this business belong in one trial balance.',
    'Daily cash in and cash out at {locs} must balance before you go home.',
  ],
  'ur-Latn': [
    '{name} ki har sale aur khareed ka hisaab ek hi khata mein ana chahiye.',
    'Naqad, bank aur supplier ke balance mahinay ke akhir par milne chahiyein.',
    'Roz ka lena dena copyon se nikal kar saaf hisaab mein hona chahiye.',
    'Har order par munafa kitna hai, yeh andazay se nahi hisaab se pata chale.',
    '{city} mein kiraya, tankhwah aur bill sahi mad mein likhne zaroori hain.',
    'Ghar ka kharcha aur karobar ka paisa alag alag rehna chahiye.',
    'Saal ke akhir par tax aur bank ka hisaab yaad se nahi banna chahiye.',
    'Gahakon ke advance aur supplier ki payment ek jagah control mein hon.',
    'Mahina band karna ek haftay ka kaam nahi, chand ghanton ka hona chahiye.',
    '{staff} banday paisay ko haath lagate hain, har rupay ka hisaab chahiye.',
    'Qarz, advance aur dena lena sab ek trial balance mein nazar aye.',
    '{locs} par roz ki naqad aamad aur kharch ghar janay se pehle milna chahiye.',
  ],
  ur: [
    '{name} کی ہر فروخت اور خرید کا حساب ایک ہی کھاتے میں آنا چاہیے۔',
    'نقد، بینک اور سپلائر کے بیلنس مہینے کے آخر پر ملنے چاہئیں۔',
    'روز کا لین دین کاپیوں سے نکل کر صاف حساب میں ہونا چاہیے۔',
    'ہر آرڈر پر منافع کتنا ہے، یہ اندازے سے نہیں حساب سے پتا چلے۔',
    '{cityUr} میں کرایہ، تنخواہ اور بل صحیح مد میں لکھنے ضروری ہیں۔',
    'گھر کا خرچ اور کاروبار کا پیسہ الگ الگ رہنا چاہیے۔',
    'سال کے آخر پر ٹیکس اور بینک کا حساب یاد سے نہیں بننا چاہیے۔',
    'گاہکوں کے ایڈوانس اور سپلائر کی ادائیگی ایک جگہ کنٹرول میں ہوں۔',
    'مہینہ بند کرنا ایک ہفتے کا کام نہیں، چند گھنٹوں کا ہونا چاہیے۔',
    '{staff} بندے پیسے کو ہاتھ لگاتے ہیں، ہر روپے کا حساب چاہیے۔',
    'قرض، ایڈوانس اور دینا لینا سب ایک ٹرائل بیلنس میں نظر آئے۔',
    '{locs} پر روز کی نقد آمد اور خرچ گھر جانے سے پہلے ملنا چاہیے۔',
  ],
};

const MODULE_REASONS: Record<string, Tri> = {
  inventory: {
    en: [
      'Stock at {locs} must match the register, not the other way round.',
      'You hold goods in {city} and need counts you can trust before reordering.',
      'Shelf quantity and book quantity disagree too often without live stock.',
      'Expiry, batches and slow items need tracking before they become losses.',
      'With stock spread over {locs}, transfers need a challan trail.',
      'Reorder points matter when the godown empties faster than expected.',
    ],
    'ur-Latn': [
      '{locs} ka stock register se milna chahiye, ulta nahi.',
      '{city} mein maal rakha hai, dobara mangwane se pehle sahi ginti chahiye.',
      'Shelf par kuch aur register mein kuch aur, yeh farq khatam hona chahiye.',
      'Expiry aur batch ka hisaab nuqsan se pehle nazar ana chahiye.',
      'Maal {locs} mein bikhra hai, transfer ka challan record zaroori hai.',
      'Godam khaali honay se pehle pata chal jaye ke kya mangwana hai.',
    ],
    ur: [
      '{locs} کا اسٹاک رجسٹر سے ملنا چاہیے، الٹا نہیں۔',
      '{cityUr} میں مال رکھا ہے، دوبارہ منگوانے سے پہلے صحیح گنتی چاہیے۔',
      'شیلف پر کچھ اور رجسٹر میں کچھ اور، یہ فرق ختم ہونا چاہیے۔',
      'ایکسپائری اور بیچ کا حساب نقصان سے پہلے نظر آنا چاہیے۔',
      'مال {locs} میں بکھرا ہے، منتقلی کا چالان ریکارڈ ضروری ہے۔',
      'گودام خالی ہونے سے پہلے پتا چل جائے کہ کیا منگوانا ہے۔',
    ],
  },
  purchasing: {
    en: [
      'Supplier orders and bills for {name} belong in one place, not loose slips.',
      'Buying rates change every week; purchase history must be one search away.',
      'Goods received against an order should never be paid for twice.',
      'You buy regularly in {city} and need payables aged by supplier.',
      'Approval above {currency} {threshold} only works if orders are recorded first.',
      'Short deliveries and damaged goods need claims against the right bill.',
    ],
    'ur-Latn': [
      '{name} ke supplier order aur bill ek jagah hon, parchiun mein nahi.',
      'Khareed ke rate har haftay badalte hain, purani khareed foran milni chahiye.',
      'Order ke against aya maal do dafa pay nahi hona chahiye.',
      '{city} mein baqaida khareed hai, supplier wise dena nazar ana chahiye.',
      '{currency} {threshold} se upar manzuri tabhi chalegi jab order pehle likha ho.',
      'Kam maal ya kharab maal ka claim sahi bill ke against jana chahiye.',
    ],
    ur: [
      '{name} کے سپلائر آرڈر اور بل ایک جگہ ہوں، پرچیوں میں نہیں۔',
      'خرید کے نرخ ہر ہفتے بدلتے ہیں، پرانی خرید فوراً ملنی چاہیے۔',
      'آرڈر کے مقابل آیا مال دو دفعہ ادا نہیں ہونا چاہیے۔',
      '{cityUr} میں باقاعدہ خرید ہے، سپلائر کے حساب سے دینا نظر آنا چاہیے۔',
      '{currency} {threshold} سے اوپر منظوری تبھی چلے گی جب آرڈر پہلے لکھا ہو۔',
      'کم مال یا خراب مال کا کلیم صحیح بل کے مقابل جانا چاہیے۔',
    ],
  },
  sales: {
    en: [
      'Invoices and payments for {name} need tracking beyond the day book.',
      'Udhaar balances must never depend on who remembers what.',
      'Credit on {terms}-day terms needs due dates and reminders, not phone calls.',
      'Quotations sent from {city} should not be forgotten after a week.',
      'Cash sales, credit sales and returns must show separately every day.',
      'Regular buyers in {city} need statements they cannot argue with.',
    ],
    'ur-Latn': [
      '{name} ke bill aur payment roz ke khata se agay track honay chahiyein.',
      'Udhaar ka balance kisi ki yaad par nahi chorna chahiye.',
      '{terms} din ke udhaar ki due date aur yaad dahani system se jaye.',
      '{city} se bheji quotation haftay baad bhool nahi jani chahiye.',
      'Naqad sale, udhaar sale aur wapsi roz alag alag nazar ayen.',
      '{city} ke purane gahakon ko aisi statement mile jis par behes na ho.',
    ],
    ur: [
      '{name} کے بل اور ادائیگی روز کے کھاتے سے آگے ٹریک ہونے چاہئیں۔',
      'ادھار کا بیلنس کسی کی یاد پر نہیں چھوڑنا چاہیے۔',
      '{terms} دن کے ادھار کی تاریخ اور یاد دہانی نظام سے جائے۔',
      '{cityUr} سے بھیجی کوٹیشن ہفتے بعد بھول نہیں جانی چاہیے۔',
      'نقد فروخت، ادھار فروخت اور واپسی روز الگ الگ نظر آئیں۔',
      '{cityUr} کے پرانے گاہکوں کو ایسی اسٹیٹمنٹ ملے جس پر بحث نہ ہو۔',
    ],
  },
  pos: {
    en: [
      'Walk-in customers at {locs} need a fast counter and a clean day end.',
      'Billing queues at rush hour cost sales; the till must keep up.',
      'Counter cash in {city} should reconcile shift by shift.',
      'Returns and exchanges at the counter need the original receipt trail.',
      'Daily counter totals must reach the books without retyping.',
    ],
    'ur-Latn': [
      '{locs} par walk-in gahak ko tez counter aur saaf day-end chahiye.',
      'Rush ke time billing ki line sale kharab karti hai, counter tez ho.',
      '{city} mein counter ki naqad shift ke hisaab se milni chahiye.',
      'Counter par wapsi aur tabdeeli ke liye purani raseed ka record chahiye.',
      'Roz ke counter total dobara likhe baghair khata mein jayen.',
    ],
    ur: [
      '{locs} پر واک اِن گاہک کو تیز کاؤنٹر اور صاف ڈے اینڈ چاہیے۔',
      'رش کے وقت بلنگ کی لائن فروخت خراب کرتی ہے، کاؤنٹر تیز ہو۔',
      '{cityUr} میں کاؤنٹر کی نقد شفٹ کے حساب سے ملنی چاہیے۔',
      'کاؤنٹر پر واپسی اور تبدیلی کے لیے پرانی رسید کا ریکارڈ چاہیے۔',
      'روز کے کاؤنٹر ٹوٹل دوبارہ لکھے بغیر کھاتے میں جائیں۔',
    ],
  },
  manufacturing: {
    en: [
      'You make what you sell in {city}, so work orders must follow each batch.',
      'Raw material in and finished goods out need costing per batch, not per guess.',
      'Wastage in production is invisible until work orders measure it.',
      'Lots, recipes and quality rejects belong on the production record.',
      'With {staff} people in production, output per shift must be visible.',
    ],
    'ur-Latn': [
      '{city} mein jo bechte hain woh khud banate hain, har batch ka work order chahiye.',
      'Kacha maal andar aur tayyar maal bahar, har batch ki laagat nikalni chahiye.',
      'Production ki zaya tab tak nazar nahi ati jab tak work order naap na le.',
      'Lot, recipe aur reject maal production record par hona chahiye.',
      '{staff} banday production mein hain, shift ki output nazar ani chahiye.',
    ],
    ur: [
      '{cityUr} میں جو بیچتے ہیں وہ خود بناتے ہیں، ہر بیچ کا ورک آرڈر چاہیے۔',
      'کچا مال اندر اور تیار مال باہر، ہر بیچ کی لاگت نکلنی چاہیے۔',
      'پیداوار کی ضیاع تب تک نظر نہیں آتی جب تک ورک آرڈر ناپ نہ لے۔',
      'لاٹ، ترکیب اور مسترد مال پیداواری ریکارڈ پر ہونا چاہیے۔',
      '{staff} بندے پیداوار میں ہیں، شفٹ کی پیداوار نظر آنی چاہیے۔',
    ],
  },
  people: {
    en: [
      'Salaries for {staff} staff should be computed here, not on a hand-made sheet.',
      'Attendance, overtime and advances for the team need one record.',
      'Piece-rate and monthly wages in {city} must reconcile before payday.',
      'Leave and late marks should feed pay slips without arguments.',
      'Staff loans and deductions need a ledger per employee.',
    ],
    'ur-Latn': [
      '{staff} bandon ki tankhwah yahin banni chahiye, haath ki sheet par nahi.',
      'Hazri, overtime aur advance ka record ek jagah hona chahiye.',
      '{city} mein piece-rate aur mahana ujrat tankhwah se pehle milni chahiye.',
      'Chhutti aur late ke nishan pay slip mein behes ke baghair jayen.',
      'Mulazim ke qarz aur katoti ka hisaab har banday ke naam par ho.',
    ],
    ur: [
      '{staff} بندوں کی تنخواہ یہیں بننی چاہیے، ہاتھ کی شیٹ پر نہیں۔',
      'حاضری، اوور ٹائم اور ایڈوانس کا ریکارڈ ایک جگہ ہونا چاہیے۔',
      '{cityUr} میں فی عدد اجرت اور ماہانہ تنخواہ ادائیگی سے پہلے ملنی چاہیے۔',
      'چھٹی اور لیٹ کے نشان پے سلپ میں بحث کے بغیر جائیں۔',
      'ملازم کے قرض اور کٹوتی کا حساب ہر بندے کے نام پر ہو۔',
    ],
  },
  projects: {
    en: [
      'Each job around {city} needs its own cost, advance and balance.',
      'Site material and labour must charge to the project that used them.',
      'Progress billing and retention cannot live in separate notebooks.',
      'Deadlines and tasks per client job need one board, not phone calls.',
    ],
    'ur-Latn': [
      '{city} ke har kaam ka kharcha, advance aur balance alag nazar aye.',
      'Site ka maal aur mazdoori usi project par parni chahiye jahan lagi.',
      'Progress billing aur retention alag copyon mein nahi reh sakti.',
      'Har client ke kaam ki deadline aur task ek jagah hon, phone par nahi.',
    ],
    ur: [
      '{cityUr} کے ہر کام کا خرچ، ایڈوانس اور بیلنس الگ نظر آئے۔',
      'سائٹ کا مال اور مزدوری اسی پراجیکٹ پر پڑنی چاہیے جہاں لگی۔',
      'پروگریس بلنگ اور ریٹینشن الگ کاپیوں میں نہیں رہ سکتی۔',
      'ہر گاہک کے کام کی آخری تاریخ اور کام ایک جگہ ہوں، فون پر نہیں۔',
    ],
  },
  service: {
    en: [
      'Warranty visits after the sale need job cards, not memory.',
      'Repair history per customer in {city} should be one search away.',
      'Spare parts used on a visit must bill to that job.',
      'Follow-ups and service due dates slip without a ticket list.',
    ],
    'ur-Latn': [
      'Sale ke baad warranty visit ka job card banna chahiye, yaad par nahi.',
      '{city} mein har gahak ki repair history ek search par mile.',
      'Visit par laga spare part usi kaam ke bill mein jana chahiye.',
      'Follow-up aur service ki tareekh ticket list ke baghair reh jati hai.',
    ],
    ur: [
      'فروخت کے بعد وارنٹی وزٹ کا جاب کارڈ بننا چاہیے، یاد پر نہیں۔',
      '{cityUr} میں ہر گاہک کی مرمت کی تاریخ ایک تلاش پر ملے۔',
      'وزٹ پر لگا اسپیئر پارٹ اسی کام کے بل میں جانا چاہیے۔',
      'فالو اپ اور سروس کی تاریخ ٹکٹ فہرست کے بغیر رہ جاتی ہے۔',
    ],
  },
};

const QUESTIONS: Record<string, Tri> = {
  walk_in: {
    en: ['Do walk-in customers buy from a shop counter, or is it all orders?',
      'Is there a counter where customers walk in and pay?',
      'Should the setup include a shop counter register?'],
    'ur-Latn': ['Walk-in gahak dukaan ke counter par ate hain ya sab order par hai?',
      'Counter hai jahan gahak akar payment karte hain?',
      'Dukaan ke counter ka register bhi chahiye ya nahi?'],
    ur: ['واک اِن گاہک دکان کے کاؤنٹر پر آتے ہیں یا سب آرڈر پر ہے؟',
      'کاؤنٹر ہے جہاں گاہک آ کر ادائیگی کرتے ہیں؟',
      'دکان کے کاؤنٹر کا رجسٹر بھی چاہیے یا نہیں؟'],
  },
  credit: {
    en: ['Do you sell on credit, or is everything cash?',
      'Do regular buyers take goods on udhaar?',
      'Is payment always upfront, or do some customers pay later?'],
    'ur-Latn': ['Udhaar par bechte hain ya sab naqad hai?',
      'Purane gahak udhaar le jate hain ya nahi?',
      'Payment hamesha pehle milti hai ya kuch gahak baad mein dete hain?'],
    ur: ['ادھار پر بیچتے ہیں یا سب نقد ہے؟',
      'پرانے گاہک ادھار لے جاتے ہیں یا نہیں؟',
      'ادائیگی ہمیشہ پہلے ملتی ہے یا کچھ گاہک بعد میں دیتے ہیں؟'],
  },
  payroll: {
    en: ['Should staff salaries and attendance be handled in the same system?',
      'Do you want payroll for the team here as well?',
      'Are salaries paid monthly through this setup or outside it?'],
    'ur-Latn': ['Staff ki tankhwah aur hazri bhi isi system mein chahiye?',
      'Team ki payroll yahan rakhni hai ya bahar se hoti hai?',
      'Tankhwah mahana isi hisaab se nikalti hai ya alag se?'],
    ur: ['عملے کی تنخواہ اور حاضری بھی اسی نظام میں چاہیے؟',
      'ٹیم کی تنخواہ یہاں رکھنی ہے یا باہر سے ہوتی ہے؟',
      'تنخواہ ماہانہ اسی حساب سے نکلتی ہے یا الگ سے؟'],
  },
  stock: {
    en: ['Do you keep stock or raw material with you?',
      'Is goods stock held at your place or bought per order?'],
    'ur-Latn': ['Stock ya kacha maal apne paas rakhte hain?',
      'Maal ka stock yahan rehta hai ya order par mangwate hain?'],
    ur: ['اسٹاک یا کچا مال اپنے پاس رکھتے ہیں؟',
      'مال کا اسٹاک یہاں رہتا ہے یا آرڈر پر منگواتے ہیں؟'],
  },
};

const PAIN_SENTENCES: Record<string, Tri> = {
  stock_wrong: {
    en: ['The stock register never matches what is actually in the godown.',
      'Monthly stock counting always differs from the book quantity.',
      'Godown quantity and register quantity rarely agree.', 'Stock shortfalls surface only at counting time.',
    ],
    'ur-Latn': ['Stock register godam ke asal maal se kabhi nahi milta.',
      'Har mahinay ginti register se alag nikalti hai.'],
    ur: ['اسٹاک رجسٹر گودام کے اصل مال سے کبھی نہیں ملتا۔',
      'ہر مہینے گنتی رجسٹر سے الگ نکلتی ہے۔'],
  },
  profit_unknown: {
    en: ['I cannot tell which orders actually made money.',
      'Margin per order is only a guess until year end.',
      'Which product lines earn and which lose is unclear.', 'Profit is only known when the year closes.',
    ],
    'ur-Latn': ['Samajh nahi ata kis order par asal munafa hua.',
      'Har order ka margin saal ke akhir tak andaza hi rehta hai.'],
    ur: ['سمجھ نہیں آتا کس آرڈر پر اصل منافع ہوا۔',
      'ہر آرڈر کا مارجن سال کے آخر تک اندازہ ہی رہتا ہے۔'],
  },
  credit_tracking: {
    en: ['The udhaar khata is still maintained in a notebook.',
      'Who owes what is checked from memory and old copies.',
      'Credit entries get missed in the daily rush.', 'Old udhaar balances are disputed every month.',
    ],
    'ur-Latn': ['Udhaar khata abhi tak copy par chalta hai.',
      'Kis ne kitna dena hai, yeh yaad aur purani copyon se dekhna parta hai.'],
    ur: ['ادھار کھاتا ابھی تک کاپی پر چلتا ہے۔',
      'کس نے کتنا دینا ہے، یہ یاد اور پرانی کاپیوں سے دیکھنا پڑتا ہے۔'],
  },
  late_payment: {
    en: ['Buyers stretch payment well beyond the agreed days.',
      'Collections take too many phone calls every month.',
      'Payments arrive weeks after delivery.', 'Due dates pass without anyone noticing.',
    ],
    'ur-Latn': ['Gahak payment tay shuda dinon se bohat agay le jate hain.',
      'Har mahinay wasooli ke liye bohat phone karne parte hain.'],
    ur: ['گاہک ادائیگی طے شدہ دنوں سے بہت آگے لے جاتے ہیں۔',
      'ہر مہینے وصولی کے لیے بہت فون کرنے پڑتے ہیں۔'],
  },
  payroll_manual: {
    en: ['The salary sheet is made by hand every month.',
      'Attendance and salary are reconciled manually and it takes days.',
      'Pay slips are calculated on paper each month.', 'Overtime records and pay never quite match.',
    ],
    'ur-Latn': ['Tankhwah ki sheet har mahinay haath se banti hai.',
      'Hazri aur tankhwah milane mein kai din lag jate hain.'],
    ur: ['تنخواہ کی شیٹ ہر مہینے ہاتھ سے بنتی ہے۔',
      'حاضری اور تنخواہ ملانے میں کئی دن لگ جاتے ہیں۔'],
  },
  billing_slow: {
    en: ['A billing queue builds up at rush hour.',
      'Invoices take too long to prepare when customers are waiting.',
      'Counter billing is slower than the customers.', 'Handwritten bills pile up at peak time.',
    ],
    'ur-Latn': ['Rush ke time billing ki line lag jati hai.',
      'Gahak khara ho to bill banane mein bohat waqt lagta hai.'],
    ur: ['رش کے وقت بلنگ کی لائن لگ جاتی ہے۔',
      'گاہک کھڑا ہو تو بل بنانے میں بہت وقت لگتا ہے۔'],
  },
  accounts_mess: {
    en: ['Cash book and bank never agree at month end.',
      'Expenses are recorded in three different places.',
      'Month-end closing takes a full week.', 'Cash in hand rarely matches the cash book.',
    ],
    'ur-Latn': ['Mahinay ke akhir par cash book aur bank kabhi nahi milte.',
      'Kharchay teen alag jaghon par likhe jate hain.'],
    ur: ['مہینے کے آخر پر کیش بک اور بینک کبھی نہیں ملتے۔',
      'خرچے تین الگ جگہوں پر لکھے جاتے ہیں۔'],
  },
  expiry: {
    en: ['Near-expiry items are found too late.',
      'Batch expiry dates are tracked on paper and get missed.',
      'Expired stock is discovered on the shelf.', 'Expiry checking depends on memory.',
    ],
    'ur-Latn': ['Expiry ke qareeb wala maal bohat dair se pata chalta hai.',
      'Batch ki expiry tareekh kagaz par hai aur reh jati hai.'],
    ur: ['ایکسپائری کے قریب والا مال بہت دیر سے پتا چلتا ہے۔',
      'بیچ کی ایکسپائری تاریخ کاغذ پر ہے اور رہ جاتی ہے۔'],
  },
  wastage: {
    en: ['Cutting and production wastage is not measured.',
      'Wastage quietly eats the margin every month.',
      'Offcuts and rejects are never weighed.', 'Daily wastage is nobody\'s number.',
    ],
    'ur-Latn': ['Katai aur production ki zaya naapi nahi jati.',
      'Zaya har mahinay chup chaap margin kha jati hai.'],
    ur: ['کٹائی اور پیداوار کی ضیاع ناپی نہیں جاتی۔',
      'ضیاع ہر مہینے چپ چاپ مارجن کھا جاتی ہے۔'],
  },
  delivery: {
    en: ['Delivery status is known only by calling the driver.',
      'Van returns are not reconciled daily.',
      'Which van carried what is unclear by evening.', 'Delivered and returned goods get mixed up.',
    ],
    'ur-Latn': ['Delivery ka pata driver ko phone karke hi chalta hai.',
      'Van ki wapsi ka hisaab roz nahi milta.'],
    ur: ['ڈیلیوری کا پتا ڈرائیور کو فون کر کے ہی چلتا ہے۔',
      'وین کی واپسی کا حساب روز نہیں ملتا۔'],
  },
  site_leakage: {
    en: ['Material issued to site is hard to trace.',
      'Site expenses come in late and incomplete.',
      'Site purchases bypass the office record.', 'Material at site disappears without a trace.',
    ],
    'ur-Latn': ['Site par gaya maal trace karna mushkil hai.',
      'Site ke kharchay dair se aur adhooray ate hain.'],
    ur: ['سائٹ پر گیا مال ٹریس کرنا مشکل ہے۔',
      'سائٹ کے خرچے دیر سے اور ادھورے آتے ہیں۔'],
  },
  followup: {
    en: ['Customer follow-ups slip through the cracks.',
      'Quotations are sent late and then forgotten.',
      'Promised callbacks are forgotten.', 'Old quotations are never chased.',
    ],
    'ur-Latn': ['Gahakon ka follow-up reh jata hai.',
      'Quotation dair se jati hai aur phir bhool jati hai.'],
    ur: ['گاہکوں کا فالو اپ رہ جاتا ہے۔',
      'کوٹیشن دیر سے جاتی ہے اور پھر بھول جاتی ہے۔'],
  },
};

type FlagState = 'explicit_true' | 'explicit_false' | 'cue_true' | 'inferred_false' | 'inferred_true' | 'unknown';

/**
 * Category shares (v2 stream C). Uniform seed cycling made the category
 * mix a mirror of seed counts: services agency 604/2,000 (30%) while auto
 * parts got 10, pharmacy 24, textile mill 41. Shares now follow
 * sqrt(seed count) with a floor and cap, so all 16 categories are
 * properly represented while bigger seed pools still get more rows.
 * Floor max(3%, seeds/2000) keeps every seed sampled within 2,000 rows
 * (services 140 seeds -> >=7%); cap 11% stops any category dominating.
 * Water-filling renormalisation after clamping.
 */
export function categoryShares(): Map<string, number> {
  const counts = new Map<string, number>();
  for (const s of SEED_BUSINESS_TYPES) {
    counts.set(seedCategory(s), (counts.get(seedCategory(s)) ?? 0) + 1);
  }
  const cats = [...counts.keys()];
  const floor = (c: string) => Math.max(0.03, (counts.get(c) ?? 0) / 2000);
  const cap = 0.11;
  const shares = new Map(cats.map((c) => [c, Math.sqrt(counts.get(c) ?? 1)]));
  for (let iter = 0; iter < 50; iter++) {
    const total = [...shares.values()].reduce((a, b) => a + b, 0);
    let clamped = false;
    for (const c of cats) {
      const s = (shares.get(c) ?? 0) / total;
      if (s > cap) { shares.set(c, cap * total); clamped = true; }
      else if (s < floor(c)) { shares.set(c, floor(c) * total); clamped = true; }
    }
    if (!clamped) break;
  }
  const total = [...shares.values()].reduce((a, b) => a + b, 0);
  for (const c of cats) shares.set(c, (shares.get(c) ?? 0) / total);
  return shares;
}

export function generateBuilder(seed: string, count: number): GenResult {
  const examples: TrainExample[] = [];
  const dropped: Record<string, number> = {};
  const drop = (reason: string) => { dropped[reason] = (dropped[reason] ?? 0) + 1; };
  // Stratified deterministic sequence (prefix-stable: row i does not
  // depend on count): deficit round-robin over category shares, seeds
  // cycled shuffled within each category so every seed is sampled before
  // any seed in that category repeats.
  const shares = categoryShares();
  const seedsByCategory = new Map<string, SeedBusinessType[]>();
  for (const s of SEED_BUSINESS_TYPES) {
    const c = seedCategory(s);
    seedsByCategory.set(c, [...(seedsByCategory.get(c) ?? []), s]);
  }
  for (const [c, list] of seedsByCategory) {
    seedsByCategory.set(c, shuffle(rngFor(seed, 'builder-seeds', c), list));
  }
  const assigned = new Map<string, number>();
  const seedCursor = new Map<string, number>();
  const nextSeed = (i: number): SeedBusinessType => {
    let best = ''; let bestDeficit = -Infinity;
    for (const [c, share] of shares) {
      const deficit = share * (i + 1) - (assigned.get(c) ?? 0);
      if (deficit > bestDeficit) { bestDeficit = deficit; best = c; }
    }
    assigned.set(best, (assigned.get(best) ?? 0) + 1);
    const list = seedsByCategory.get(best)!;
    const cursor = seedCursor.get(best) ?? 0;
    seedCursor.set(best, cursor + 1);
    return list[cursor % list.length];
  };

  for (let i = 0; i < count; i++) {
    const rng = rngFor(seed, 'builder', i);
    const language = languageFor(rng());
    const seedType = nextSeed(i);
    const category = seedCategory(seedType);
    const gen = generateProfile(rng, {
      language,
      seed: seedType,
      gulfAllowed: GULF_CATEGORIES.has(category),
      allowManufacturesOutside: true,
    });
    const row = buildRow(rng, gen, seedType, category, language);
    if (!row) { drop('row_schema_invalid'); continue; }
    examples.push({
      id: `train-builder-${String(i + 1).padStart(6, '0')}`,
      task: 'builder',
      language,
      category,
      messages: [
        { role: 'system', content: BUILDER_FREETEXT_SYSTEM_PROMPT },
        { role: 'user', content: row.description },
        { role: 'assistant', content: JSON.stringify({ profile: row.profile, plan: row.plan }) },
      ],
      raw: {
        input: { description: row.description, profile: row.profile },
        output: { profile: row.profile, plan: row.plan },
        assumptions: row.assumptions,
        judgement: row.judgement,
      },
      meta: {
        seed_id: seedType.seed_id,
        city: gen.city.name,
        currency: gen.city.currency,
        staff_count: row.profile.staff_count ?? 0,
        modules: row.plan.modules.length,
        questions: row.plan.questions.length,
        judgement: row.judgement.join(','),
        description_style: row.style,
        unknown: row.unknown.join(','),
      },
    });
  }
  return { examples, attempted: count, dropped };
}

function buildRow(
  rng: Rng, gen: GeneratedProfile, seedType: SeedBusinessType,
  category: string, lang: Language,
): {
  description: string; profile: any; plan: any;
  assumptions: string[]; judgement: string[]; unknown: string[];
  style: 'terse' | 'medium' | 'detailed';
} | null {
  const latent = gen.profile;
  const city = gen.city;
  const gulf = city.country !== 'PK';
  const staff = latent.staff_count ?? 5;
  const judgement: string[] = [];
  const assumptions: string[] = [];
  const unknown: string[] = [];
  const sentences: string[] = [];
  const specialRules: string[] = [];
  const painPoints: string[] = [];
  const confidence: Record<string, number> = {};

  // Description style (v2 stream C): owners do not write checklists.
  // Gold averages ~3 sentences / 39 words; v1 synthetic averaged
  // ~11 / 93 because every fact got a sentence. Mix terse/vague owner
  // messages (near gold length), medium, and detailed extraction-rich
  // rows. Facts a short description does not state become unknown in
  // the extracted profile (omitted + question), never silently filled.
  const styleRoll = rng();
  const style: 'terse' | 'medium' | 'detailed' =
    styleRoll < 0.45 ? 'terse' : styleRoll < 0.8 ? 'medium' : 'detailed';
  const mentionName = chance(rng,
    style === 'terse' ? 0.35 : style === 'medium' ? 0.6 : 0.75);
  const displayName = mentionName && latent.business_name
    ? latent.business_name
    : lang === 'en' ? 'your business' : lang === 'ur-Latn' ? 'aap ke karobar' : 'آپ کے کاروبار';

  // --- intro (combinatorial openers so no skeleton dominates) -------------
  const primaryLoc = latent.locations[0];
  const area = (AREAS_BY_CITY[city.name] ?? [])
    .find((a) => primaryLoc?.name.startsWith(`${a} `));
  const areaStated = !!area && !(style === 'terse' && chance(rng, 0.5));
  const place = lang === 'ur'
    ? (areaStated ? `${area}، ${city.ur}` : city.ur)
    : (areaStated ? `${area}, ${city.name}` : city.name);
  const seedName = seedType.name;
  const intro: Tri = {
    en: [
      `I run ${mentionName ? latent.business_name : 'a business'}, a ${seedName} in ${place}.`,
      `We are ${mentionName ? latent.business_name : 'based'} in ${place} — a ${seedName}.`,
      `Assalam o alaikum, mine is a ${seedName} in ${place}${mentionName ? `, called ${latent.business_name}` : ''}.`,
      `My business${mentionName ? ` ${latent.business_name}` : ''} is a ${seedName} operating from ${place}.`,
      `Here in ${place} we run a ${seedName}${mentionName ? ` under the name ${latent.business_name}` : ''}.`,
      `${mentionName ? latent.business_name : 'Our setup'} is a ${seedName} in ${place}.`,
    ],
    'ur-Latn': [
      `Mera ${place} mein ${seedName} ka kaam hai${mentionName ? `, naam ${latent.business_name} hai` : ''}.`,
      `Hum ${place} mein ${seedName} chalate hain${mentionName ? `, business ka naam ${latent.business_name} hai` : ''}.`,
      `Assalam o alaikum, ${place} mein hamara ${seedName} hai${mentionName ? `, ${latent.business_name} naam se` : ''}.`,
      `${mentionName ? latent.business_name : 'Hamara karobar'} ${place} mein hai, ${seedName} ka kaam hai.`,
      `Ji, ${place} se ${seedName} ka karobar karte hain hum${mentionName ? `, naam ${latent.business_name} hai` : ''}.`,
      `Hamari ${seedName} ${place} mein hai${mentionName ? ` aur naam ${latent.business_name} hai` : ''}.`,
    ],
    ur: [
      `میرا ${place} میں ${seedName} کا کاروبار ہے${mentionName ? `، نام ${latent.business_name} ہے` : ''}۔`,
      `ہم ${place} میں ${seedName} چلاتے ہیں${mentionName ? `، کاروبار کا نام ${latent.business_name} ہے` : ''}۔`,
      `السلام علیکم، ${place} میں ہمارا ${seedName} ہے${mentionName ? `، ${latent.business_name} نام سے` : ''}۔`,
      `${mentionName ? latent.business_name : 'ہمارا کاروبار'} ${place} میں ہے، ${seedName} کا کام ہے۔`,
      `جی، ${place} سے ${seedName} کا کاروبار کرتے ہیں ہم${mentionName ? `، نام ${latent.business_name} ہے` : ''}۔`,
      `ہماری ${seedName} ${place} میں ہے${mentionName ? ` اور نام ${latent.business_name} ہے` : ''}۔`,
    ],
  };
  sentences.push(pick(rng, intro[lang]));

  // --- pain first: it can cue credit / payroll / stock --------------------
  const painKey = gen.painKeys[0];
  const painSentence = painKey && PAIN_SENTENCES[painKey]
    ? pick(rng, PAIN_SENTENCES[painKey][lang]) : null;
  const painCuesCredit = painKey === 'credit_tracking' || painKey === 'late_payment';
  const painCuesPayroll = painKey === 'payroll_manual';

  // --- flag states ---------------------------------------------------------
  const state = (
    latentValue: boolean | undefined,
    pExplicitTrue: number, pCueTrue: number,
    pExplicitFalse: number, pInferredFalse: number,
  ): FlagState => {
    const r = rng();
    if (latentValue) {
      return r < pExplicitTrue ? 'explicit_true'
        : r < pExplicitTrue + pCueTrue ? 'cue_true' : 'unknown';
    }
    return r < pExplicitFalse ? 'explicit_false'
      : r < pExplicitFalse + pInferredFalse ? 'inferred_false' : 'unknown';
  };

  let creditState = state(latent.credit_sales, 0.55, 0.3, 0.6, 0.1);
  if (painCuesCredit && latent.credit_sales) creditState = 'cue_true';
  let posState = state(latent.pos_needed, 0.8, 0.15, 0.45, 0.35);
  // A described shop/dukaan with walk-in channel is a cue, never unknown.
  if (latent.pos_needed && (latent.sales_channels ?? []).includes('walk_in')
    && posState === 'unknown') posState = 'cue_true';
  let payrollState = state(latent.payroll_needed, 0.7, 0.2, 0.3, 0.2);
  if (painCuesPayroll && latent.payroll_needed) payrollState = 'cue_true';
  let mfgState = state(latent.manufactures, 0.75, 0.2, 0.25, 0.45);
  let projState = state(latent.projects, 0.7, 0.25, 0.1, 0.5);
  let svcState = state(latent.after_sales_service, 0.7, 0.25, 0.1, 0.5);

  // Judgement: micro family business mentions salaries but payroll module
  // is deferred with a documented note (staff <= 4, family helpers).
  const payrollDeferral = latent.payroll_needed && staff <= 6
    && payrollState !== 'unknown' && chance(rng, 0.5);
  if (payrollDeferral) judgement.push('payroll_micro_deferral');
  else if (payrollState === 'cue_true') judgement.push('payroll_pain_to_people');
  if (creditState === 'cue_true') judgement.push('udhaar_cue_credit');
  if (posState === 'unknown') judgement.push('walkin_unknown_ask');

  // Judgement: outsourced making in a making trade -> no manufacturing.
  const outsourced = !latent.manufactures
    && (['garment', 'furniture', 'food processing', 'textile mill'].includes(category)
      || /clothing|garment|boutique|furniture/.test(seedName.toLowerCase()))
    && chance(rng, 0.7);
  if (outsourced) judgement.push('outsourced_no_manufacturing');

  // Judgement: micro workshop making to order (gold manufacturing rule
  // exception) — manufactures, but no manufacturing module yet.
  const manufacturingDeferral = !!latent.manufactures && staff <= 7
    && ['other manufacturing', 'furniture', 'garment', 'auto parts'].includes(category)
    && chance(rng, 0.5);
  if (manufacturingDeferral) judgement.push('manufacturing_workshop_deferral');
  // Judgement: warranty handled by the brand/company, not this business —
  // after-sales mentioned, service module deferred with a note.
  const serviceDeferral = !!latent.after_sales_service && chance(rng, 0.12);
  if (serviceDeferral) judgement.push('service_brand_warranty_deferral');

  // Judgement: tiny cash bazaar buying -> purchasing deferred (gold-003).
  const purchasingDeferral = latent.buys_from_suppliers && !latent.manufactures
    && staff <= 6 && chance(rng, 0.4);
  if (purchasingDeferral) judgement.push('purchasing_micro_deferral');
  // Judgement: buys but holds no stock (services/other trade) — purchasing
  // would drag inventory in by closure, so payables sit in finance
  // (gold-095 pattern). Construction site material is the exception.
  const purchasingNoStockDeferral = latent.buys_from_suppliers && !latent.holds_stock
    && !latent.manufactures && latent.pos_needed !== true
    && category !== 'construction contractor' && !purchasingDeferral;
  if (purchasingNoStockDeferral) judgement.push('purchasing_no_stock_deferral');
  const purchasingDeferred = purchasingDeferral || purchasingNoStockDeferral;

  // --- which fact blocks this description actually states ------------------
  type Block = 'staff' | 'locs' | 'channels' | 'credit' | 'pos' | 'payroll'
    | 'mfg' | 'proj' | 'svc' | 'stock' | 'buying' | 'approval' | 'terms'
    | 'uom' | 'lot' | 'tax' | 'fbr' | 'pain' | 'closing';
  const statedState = (st: FlagState) =>
    st === 'explicit_true' || st === 'cue_true' || st === 'explicit_false';
  const blockWeights: [Block, number, boolean][] = [
    // [block, weight, available]
    ['pain', 10, !!painSentence],
    ['staff', 12, true],
    ['closing', 6, true],
    ['credit', 8, statedState(creditState)],
    ['pos', 6, statedState(posState)],
    ['payroll', 5, payrollDeferral || statedState(payrollState)],
    ['mfg', 5, outsourced || statedState(mfgState)],
    ['channels', 4, (latent.sales_channels ?? []).some((c) => c !== 'walk_in')],
    ['stock', 4, true],
    ['buying', 4, purchasingDeferral || !!latent.buys_from_suppliers],
    ['locs', 3, latent.locations.length > 1],
    ['proj', 3, statedState(projState)],
    ['svc', 3, statedState(svcState)],
    ['terms', 3, !!latent.credit_sales && !!gen.creditTermsDays],
    ['approval', 2, !!gen.approvalThreshold && !!latent.buys_from_suppliers && !purchasingDeferred],
    ['uom', 2, !!latent.holds_stock && gen.uoms.length > 0],
    ['lot', 2, !!latent.holds_stock
      && ['pharmacy', 'food processing', 'textile mill', 'garment'].includes(category)],
    ['tax', 1.5, !!latent.tax?.sales_tax_registered],
    ['fbr', 1.5, !gulf && !!latent.tax?.fbr_pos && !!latent.pos_needed],
  ];
  // Judgement rows keep their cue sentence even in a terse description:
  // the deferral/outsourcing fact is what makes the row a judgement row.
  const mustBlocks = new Set<Block>();
  if (payrollDeferral) mustBlocks.add('payroll');
  if (outsourced || manufacturingDeferral) mustBlocks.add('mfg');
  if (serviceDeferral) mustBlocks.add('svc');
  if (purchasingDeferral) mustBlocks.add('buying');
  if (purchasingNoStockDeferral) mustBlocks.add('stock');
  // Gold rows always state staff and always decide walk-in: counter
  // trades state the counter, other trades infer no counter. The
  // walk-in question is for genuinely ambiguous cases, not every shop.
  mustBlocks.add('staff'); // gold states staff on every row
  // A short Urdu description is mostly English seed/business names;
  // the Urdu closing ask keeps it genuinely Urdu-script.
  if (lang === 'ur' && style === 'terse') mustBlocks.add('closing');
  if (statedState(posState)
    && ['retail', 'pharmacy', 'restaurant', 'auto parts', 'furniture', 'other trade'].includes(category)) {
    mustBlocks.add('pos');
  }
  const targetSentences = style === 'detailed' ? Infinity
    : style === 'medium' ? pick(rng, [5, 5, 6, 6, 6, 7, 7])
    : pick(rng, [2, 3, 3, 3, 3, 4, 4]);
  const included = new Set<Block>(mustBlocks);
  if (style === 'detailed') {
    for (const [b] of blockWeights) included.add(b);
  } else {
    const ranked = blockWeights
      .filter(([b, , avail]) => avail && !mustBlocks.has(b))
      .map(([b, w]) => ({ b, key: Math.pow(rng(), 1 / w) }))
      .sort((a, b2) => b2.key - a.key);
    // Intro is sentence 1; must-blocks displace optional ones.
    let budget = Math.max(0, targetSentences - 1 - mustBlocks.size);
    for (const { b } of ranked) {
      if (budget <= 0) break;
      included.add(b); budget--;
    }
  }
  const inc = (b: Block) => included.has(b);
  /** Detailed rows keep v1 mention probabilities; a selected block in a
   *  short row always produces its sentence (that is the budget). */
  const gate = (b: Block, p: number) =>
    inc(b) && (style === 'detailed' ? chance(rng, p) : true);

  // A stated detail implies its flag: credit terms state credit, an
  // FBR counter states walk-in. Pull the flag block in with the detail.
  if (inc('terms')) included.add('credit');
  if (inc('fbr')) included.add('pos');
  // A billing-queue pain states there is a counter.
  if (inc('pain') && painKey === 'billing_slow' && latent.pos_needed) {
    included.add('pos');
    if (posState === 'unknown') posState = 'cue_true';
  }

  // Unstated flags are unknown, not extracted. Terse rows also drop
  // trade-inferred false assertions: a vague message supports questions,
  // not confident negatives.
  if (!inc('credit')) {
    // Credit is trade-inferable at the extremes (gold decides it on
    // ~3/4 of rows): cash counter trades infer no udhaar, wholesale /
    // manufacturing trades infer udhaar; the middle stays unknown.
    creditState = !latent.credit_sales
      && ['retail', 'restaurant', 'pharmacy'].includes(category) ? 'inferred_false'
      : latent.credit_sales
        && ['wholesale', 'distribution', 'textile mill', 'garment', 'food processing', 'other manufacturing', 'construction contractor'].includes(category)
        ? 'inferred_true' : 'unknown';
  }
  if (!inc('pos')) {
    // No counter is trade-inferable for factories/warehouses/offices
    // (gold decides walk-in on every row); a possible counter that the
    // description never mentions stays unknown and is asked about.
    posState = !latent.pos_needed
      && !['retail', 'pharmacy', 'restaurant', 'auto parts', 'furniture', 'other trade', 'services agency'].includes(category)
      ? 'inferred_false' : 'unknown';
  }
  if (!inc('payroll') && !payrollDeferral) payrollState = 'unknown';
  if (!inc('mfg') && !outsourced) mfgState = 'unknown';
  if (!inc('proj')) projState = 'unknown';
  if (!inc('svc')) svcState = 'unknown';
  if (style === 'terse') {
    if (payrollState === 'inferred_false') payrollState = 'unknown';
    if (mfgState === 'inferred_false') mfgState = 'unknown';
    if (projState === 'inferred_false') projState = 'unknown';
    if (svcState === 'inferred_false') svcState = 'unknown';
  }
  // Judgement labels must match what the description actually cues.
  for (let j = judgement.length - 1; j >= 0; j--) {
    if (judgement[j] === 'udhaar_cue_credit' && creditState !== 'cue_true') judgement.splice(j, 1);
    if (judgement[j] === 'payroll_pain_to_people'
      && !(payrollState === 'cue_true' && inc('pain'))) judgement.splice(j, 1);
    if (judgement[j] === 'walkin_unknown_ask' && posState !== 'unknown') judgement.splice(j, 1);
  }
  if (posState === 'unknown' && !judgement.includes('walkin_unknown_ask')) {
    judgement.push('walkin_unknown_ask');
  }

  // --- staff ---------------------------------------------------------------
  const staffMentioned = inc('staff');
  if (staffMentioned) {
    sentences.push(pick(rng, comboPool({
      en: [[`We are ${staff} people`, `Staff strength is ${staff}`, `${staff} people work with me`, `Our team is ${staff} people`, `${staff} staff work here`, `Total staff is ${staff}`],
        ['in total.', 'here.', 'including me.', 'at this place.', 'altogether.']],
      'ur-Latn': [[`Kul ${staff} banday hain`, `Hamare saath ${staff} log kaam karte hain`, `Team mein ${staff} banday hain`, `${staff} mulazim hain hamare paas`, `Staff ${staff} hai hamara`, `${staff} bandon ki team hai`],
        ['hum.', 'yahan.', 'main bhi shamil hoon.', 'is jagah par.', 'kul mila kar.']],
      ur: [[`کل ${staff} بندے ہیں`, `ہمارے ساتھ ${staff} لوگ کام کرتے ہیں`, `ٹیم میں ${staff} بندے ہیں`, `${staff} ملازم ہیں ہمارے پاس`, `عملہ ${staff} ہے ہمارا`, `${staff} بندوں کی ٹیم ہے`],
        ['ہم۔', 'یہاں۔', 'میں بھی شامل ہوں۔', 'اس جگہ پر۔', 'کل ملا کر۔']],
    })[lang]));
  }

  // --- locations / godam cue ----------------------------------------------
  const mentionedLocs = [area && !areaStated && primaryLoc?.name.startsWith(`${area} `)
    ? { ...primaryLoc, name: `${city.name} ${primaryLoc.name.slice(area.length + 1)}` }
    : primaryLoc];
  const extraLocs = latent.locations.slice(1);
  let godamCue = false;
  let locBudget = style === 'detailed' ? Infinity : 1;
  for (const loc of extraLocs) {
    if (!gate('locs', 0.75) || locBudget <= 0) continue;
    locBudget--;
    mentionedLocs.push(loc);
    if (loc.kind === 'warehouse') godamCue = true;
    const kindWord = {
      store: { en: 'another shop', 'ur-Latn': 'ek aur dukaan', ur: 'ایک اور دکان' },
      warehouse: { en: 'a godown', 'ur-Latn': 'godam', ur: 'گودام' },
      factory: { en: 'our production unit', 'ur-Latn': 'production unit', ur: 'پیداواری یونٹ' },
      office: { en: 'an office', 'ur-Latn': 'office', ur: 'دفتر' },
    }[loc.kind][lang];
    sentences.push(pick(rng, {
      en: [`We also have ${kindWord} (${loc.name}).`, `There is ${kindWord} as well: ${loc.name}.`],
      'ur-Latn': [`Saath mein ${kindWord} bhi hai, ${loc.name}.`, `Ek ${kindWord} bhi hai hamara, ${loc.name}.`],
      ur: [`ساتھ میں ${kindWord} بھی ہے، ${loc.name}۔`, `ایک ${kindWord} بھی ہے ہمارا، ${loc.name}۔`],
    }[lang]));
  }
  if (godamCue) judgement.push('godam_locations');

  // --- channels -------------------------------------------------------------
  const channelsMentioned = (latent.sales_channels ?? []).filter((c) => c !== 'walk_in');
  const channelSentence: Record<string, Tri> = {
    wholesale: comboPool({
      en: [['Most sales are wholesale', 'Wholesale buyers take most of our goods', 'The bulk of selling is wholesale'],
        ['to smaller shops.', 'from us every week.', 'in this market.']],
      'ur-Latn': [['Zyada tar thok par bechte hain', 'Thok wale gahak zyada hain hamare', 'Bara hissa thok par jata hai'],
        ['chhoti dukaanon ko.', 'har haftay.', 'is bazaar mein.']],
      ur: [['زیادہ تر تھوک پر بیچتے ہیں', 'تھوک والے گاہک زیادہ ہیں ہمارے', 'بڑا حصہ تھوک پر جاتا ہے'],
        ['چھوٹی دکانوں کو۔', 'ہر ہفتے۔', 'اس بازار میں۔']],
    }),
    online: comboPool({
      en: [['Online orders also come in', 'We sell online as well', 'Orders arrive through the internet too'],
        ['regularly.', 'every week.', 'from other cities.']],
      'ur-Latn': [['Online order bhi ate hain', 'Online bhi bechte hain hum', 'Internet se bhi order milte hain'],
        ['baqaida.', 'har haftay.', 'doosre shehron se.']],
      ur: [['آن لائن آرڈر بھی آتے ہیں', 'آن لائن بھی بیچتے ہیں ہم', 'انٹرنیٹ سے بھی آرڈر ملتے ہیں'],
        ['باقاعدہ۔', 'ہر ہفتے۔', 'دوسرے شہروں سے۔']],
    }),
    distributors: comboPool({
      en: [['Dealers carry our goods', 'We sell through distributors', 'Distribution is through dealers'],
        ['to shops in other towns.', 'not directly to shops.', 'across the region.']],
      'ur-Latn': [['Dealer hamara maal le jate hain', 'Distributor ke zariye bechte hain', 'Maal dealer network se jata hai'],
        ['doosre shehron ki dukaanon tak.', 'seedha dukaanon ko nahi.', 'poore ilaqay mein.']],
      ur: [['ڈیلر ہمارا مال لے جاتے ہیں', 'تقسیم کاروں کے ذریعے بیچتے ہیں', 'مال ڈیلر نیٹ ورک سے جاتا ہے'],
        ['دوسرے شہروں کی دکانوں تک۔', 'سیدھا دکانوں کو نہیں۔', 'پورے علاقے میں۔']],
    }),
    contracts: comboPool({
      en: [['Most work comes through contracts', 'We mostly work against contracts', 'Work is booked on contract'],
        ['with repeat clients.', 'month by month.', 'in this city.']],
      'ur-Latn': [['Zyada kaam contracts par milta hai', 'Kaam aksar thekay par hota hai', 'Contract par kaam chalta hai hamara'],
        ['purane clienton ke saath.', 'mahina ba mahina.', 'is sheher mein.']],
      ur: [['زیادہ کام معاہدوں پر ملتا ہے', 'کام اکثر ٹھیکے پر ہوتا ہے', 'معاہدے پر کام چلتا ہے ہمارا'],
        ['پرانے گاہکوں کے ساتھ۔', 'مہینہ بہ مہینہ۔', 'اس شہر میں۔']],
    }),
  };
  const mentionedChannels: string[] = [];
  let channelBudget = style === 'terse' ? 1 : style === 'medium' ? 2 : Infinity;
  for (const c of channelsMentioned) {
    if (gate('channels', 0.75) && channelBudget > 0 && channelSentence[c]) {
      channelBudget--;
      mentionedChannels.push(c);
      sentences.push(pick(rng, channelSentence[c][lang]));
    }
  }
  if (posState === 'explicit_true' || posState === 'cue_true') mentionedChannels.push('walk_in');

  // --- flag sentences ---------------------------------------------------------
  const flagSentence = (s: FlagState, yes: Tri, cue: Tri, no: Tri) => {
    if (s === 'explicit_true') sentences.push(pick(rng, yes[lang]));
    else if (s === 'cue_true') sentences.push(pick(rng, cue[lang]));
    else if (s === 'explicit_false') sentences.push(pick(rng, no[lang]));
  };
  if (inc('credit')) flagSentence(creditState, comboPool({
    en: [['We sell on credit', 'Credit sales are common for us', 'Regular customers buy on credit'],
      ['to regular customers.', 'in this trade.', 'every month.']],
    'ur-Latn': [['Purane gahakon ko udhaar de dete hain', 'Udhaar chalta hai hamare yahan', 'Gahakon ko udhaar mil jata hai'],
      ['hum.', 'is karobar mein.', 'har mahinay.']],
    ur: [['پرانے گاہکوں کو ادھار دے دیتے ہیں', 'ادھار چلتا ہے ہمارے یہاں', 'گاہکوں کو ادھار مل جاتا ہے'],
      ['ہم۔', 'اس کاروبار میں۔', 'ہر مہینے۔']],
  }), comboPool({
    en: [['Regular buyers take goods', 'Old customers settle later', 'Buyers take delivery first'],
      ['and pay at month end.', 'from their khata.', 'and clear the balance after.']],
    'ur-Latn': [['Purane gahak maal le jate hain', 'Khata chalta hai purane gahakon ka', 'Gahak maal pehle le jate hain'],
      ['hisaab mahinay ke akhir par hota hai.', 'aur payment baad mein ati hai.', 'balance baad mein saaf hota hai.']],
    ur: [['پرانے گاہک مال لے جاتے ہیں', 'کھاتا چلتا ہے پرانے گاہکوں کا', 'گاہک مال پہلے لے جاتے ہیں'],
      ['حساب مہینے کے آخر پر ہوتا ہے۔', 'اور ادائیگی بعد میں آتی ہے۔', 'بیلنس بعد میں صاف ہوتا ہے۔']],
  }), {
    // No-credit sentences are explicit, never combo cross-products:
    // "We do not sell on credit for every customer" means SOME customers
    // get credit, and was labelled credit_sales=false (v2 stream C).
    // Every variant below is unambiguously cash-only for everyone.
    en: [
      'We do not sell on credit to anyone.',
      'No credit for any customer, cash only.',
      'Every customer pays cash upfront.',
      'Everything is cash, payment is upfront.',
      'No udhaar at all here, for anyone.',
      'Cash only, always, no exceptions.',
      'We never give credit, not even to regulars.',
      'Payment first, then goods, that is the rule.',
      'Nobody takes goods on udhaar from us.',
      'All sales are cash sales here.',
      'Credit is simply not given at our shop.',
      'Whoever buys, pays on the spot.',
    ],
    'ur-Latn': [
      'Udhaar kisi ko bhi nahi dete.',
      'Sab naqad hai, payment pehle milti hai.',
      'Har gahak naqad deta hai, udhaar bilkul nahi.',
      'Udhaar pe nahi bechte, kisi ko bhi nahi.',
      'Naqad hi chalta hai hamare yahan, hamesha.',
      'Purane gahakon ko bhi udhaar nahi milta.',
      'Pehle payment, phir maal, yehi usool hai.',
      'Koi bhi udhaar nahi le jata hum se.',
      'Tamam sale naqad hoti hai yahan.',
      'Udhaar ka kaam hi nahi karte hum.',
    ],
    ur: [
      'ادھار کسی کو بھی نہیں دیتے۔',
      'سب نقد ہے، ادائیگی پہلے ملتی ہے۔',
      'ہر گاہک نقد دیتا ہے، ادھار بالکل نہیں۔',
      'ادھار پر نہیں بیچتے، کسی کو بھی نہیں۔',
      'نقد ہی چلتا ہے ہمارے یہاں، ہمیشہ۔',
      'پرانے گاہکوں کو بھی ادھار نہیں ملتا۔',
      'پہلے ادائیگی، پھر مال، یہی اصول ہے۔',
      'کوئی بھی ادھار نہیں لے جاتا ہم سے۔',
      'تمام فروخت نقد ہوتی ہے یہاں۔',
      'ادھار کا کام ہی نہیں کرتے ہم۔',
    ],
  });
  if (inc('pos')) flagSentence(posState, comboPool({
    en: [['Walk-in customers buy at the shop counter', 'Customers walk in and pay at the counter', 'The counter serves walk-in buyers'],
      ['all day.', 'in the shop.', 'every day.']],
    'ur-Latn': [['Dukaan par walk-in gahak ate hain', 'Gahak dukaan par akar counter se lete hain', 'Counter par gahak khare hote hain'],
      ['counter par payment hoti hai.', 'saara din.', 'roz.']],
    ur: [['دکان پر واک اِن گاہک آتے ہیں', 'گاہک دکان پر آ کر کاؤنٹر سے لیتے ہیں', 'کاؤنٹر پر گاہک کھڑے ہوتے ہیں'],
      ['کاؤنٹر پر ادائیگی ہوتی ہے۔', 'سارا دن۔', 'روز۔']],
  }), comboPool({
    en: [['The shop stays busy', 'People come to the dukaan', 'Customers keep coming in'],
      ['with buyers all day.', 'and buy over the counter.', 'from morning to night.']],
    'ur-Latn': [['Dukaan par saara din gahak ate rehte hain', 'Log dukaan par akar samaan lete hain', 'Gahakon ki aamad lagi rehti hai'],
      ['counter se.', 'subah se raat tak.', 'roz.']],
    ur: [['دکان پر سارا دن گاہک آتے رہتے ہیں', 'لوگ دکان پر آ کر سامان لیتے ہیں', 'گاہکوں کی آمد لگی رہتی ہے'],
      ['کاؤنٹر سے۔', 'صبح سے رات تک۔', 'روز۔']],
  }), comboPool({
    en: [['No shop counter', 'There is no counter here', 'Customers do not walk in'],
      ['orders come by phone.', 'everything is on order.', 'we work by booking.']],
    'ur-Latn': [['Counter nahi hai', 'Dukaan ka counter nahi rakha', 'Walk-in gahak nahi ate'],
      ['sab order par hota hai.', 'phone par order ata hai.', 'booking par kaam hai.']],
    ur: [['کاؤنٹر نہیں ہے', 'دکان کا کاؤنٹر نہیں رکھا', 'واک اِن گاہک نہیں آتے'],
      ['سب آرڈر پر ہوتا ہے۔', 'فون پر آرڈر آتا ہے۔', 'بکنگ پر کام ہے۔']],
  }));
  if (payrollDeferral && inc('payroll')) {
    sentences.push(pick(rng, comboPool({
      en: [['It is mostly family helpers', 'The team is mostly our own family', 'Helpers are from the family'],
        ['small salaries are settled from the drawer.', 'pay is settled informally.', 'there is no formal payroll.']],
      'ur-Latn': [['Zyada tar ghar ke banday hain', 'Team zyada tar apne ghar ki hai', 'Madadgaar ghar ke hi hain'],
        ['chhoti tankhwah drawer se de dete hain.', 'tankhwah aise hi de dete hain.', 'baqaida payroll nahi hai.']],
      ur: [['زیادہ تر گھر کے بندے ہیں', 'ٹیم زیادہ تر اپنے گھر کی ہے', 'مددگار گھر کے ہی ہیں'],
        ['چھوٹی تنخواہ دراز سے دے دیتے ہیں۔', 'تنخواہ ایسے ہی دے دیتے ہیں۔', 'باقاعدہ پے رول نہیں ہے۔']],
    })[lang]));
  } else if (inc('payroll')) {
    flagSentence(payrollState, comboPool({
      en: [['Monthly salaries should be handled', 'We need payroll and attendance', 'Staff pay must run'],
        ['in this system.', 'here too.', 'from the same place.']],
      'ur-Latn': [['Mahana tankhwah bhi chahiye', 'Staff ki tankhwah aur hazri rakhni hai', 'Payroll bhi isi mein ho'],
        ['isi system mein.', 'yahin par.', 'ek hi jagah se.']],
      ur: [['ماہانہ تنخواہ بھی چاہیے', 'عملے کی تنخواہ اور حاضری رکھنی ہے', 'پے رول بھی اسی میں ہو'],
        ['اسی نظام میں۔', 'یہیں پر۔', 'ایک ہی جگہ سے۔']],
    }), comboPool({
      en: [['Payday calculations eat two days', 'Overtime and advances are settled', 'Salary working takes days'],
        ['every month.', 'from a register.', 'by hand.']],
      'ur-Latn': [['Tankhwah ka hisaab do din kha jata hai', 'Overtime aur advance milana parta hai', 'Tankhwah ki sheet mein din lagte hain'],
        ['har mahinay.', 'register se.', 'haath se.']],
      ur: [['تنخواہ کا حساب دو دن کھا جاتا ہے', 'اوور ٹائم اور ایڈوانس ملانا پڑتا ہے', 'تنخواہ کی شیٹ میں دن لگتے ہیں'],
        ['ہر مہینے۔', 'رجسٹر سے۔', 'ہاتھ سے۔']],
    }), comboPool({
      en: [['Salaries are handled outside', 'Payroll is not needed', 'Staff pay runs separately'],
        ['this system.', 'here.', 'from the office.']],
      'ur-Latn': [['Tankhwah bahar se hoti hai', 'Payroll yahan nahi chahiye', 'Tankhwah ka kaam alag hai'],
        ['yahan nahi chahiye.', 'hamara.', 'office se.']],
      ur: [['تنخواہ باہر سے ہوتی ہے', 'پے رول یہاں نہیں چاہیے', 'تنخواہ کا کام الگ ہے'],
        ['یہاں نہیں چاہیے۔', 'ہمارا۔', 'دفتر سے۔']],
    }));
  }
  if (outsourced && inc('mfg')) {
    sentences.push(pick(rng, comboPool({
      en: [['Making is done by outside contractors', 'Production is outsourced', 'Outside units make for us'],
        ['we design, buy and sell.', 'we only sell the finished goods.', 'our job is buying and selling.']],
      'ur-Latn': [['Banana bahar ke thekedar se karwate hain', 'Production bahar se hoti hai', 'Bahar ki unit bana kar deti hai'],
        ['hum sirf bechte hain.', 'hum tayyar maal bechte hain.', 'hamara kaam khareed aur farokht hai.']],
      ur: [['بنانا باہر کے ٹھیکیدار سے کرواتے ہیں', 'پیداوار باہر سے ہوتی ہے', 'باہر کی یونٹ بنا کر دیتی ہے'],
        ['ہم صرف بیچتے ہیں۔', 'ہم تیار مال بیچتے ہیں۔', 'ہمارا کام خرید اور فروخت ہے۔']],
    })[lang]));
  } else if (inc('mfg')) {
    flagSentence(mfgState, comboPool({
      en: [['We manufacture ourselves', 'Production is our own', 'We make the goods here'],
        ['in our own unit.', 'on these premises.', 'with our own workers.']],
      'ur-Latn': [['Hum khud banate hain', 'Production hamari apni hai', 'Banate hum khud hain'],
        ['apni unit mein.', 'yahi jagah par.', 'apne karigaron se.']],
      ur: [['ہم خود بناتے ہیں', 'پیداوار ہماری اپنی ہے', 'بناتے ہم خود ہیں'],
        ['اپنی یونٹ میں۔', 'یہی جگہ پر۔', 'اپنے کاریگروں سے۔']],
    }), comboPool({
      en: [['Raw material comes in', 'Batches are made here', 'Input arrives and output leaves'],
        ['and finished goods go out from here.', 'and dispatched to buyers.', 'from this unit.']],
      'ur-Latn': [['Kacha maal ata hai', 'Batch yahin bante hain', 'Maal andar ata hai aur tayyar bahar jata hai'],
        ['aur tayyar maal yahin se jata hai.', 'aur gahakon ko bhejte hain.', 'is unit se.']],
      ur: [['کچا مال آتا ہے', 'بیچ یہیں بنتے ہیں', 'مال اندر آتا ہے اور تیار باہر جاتا ہے'],
        ['اور تیار مال یہیں سے جاتا ہے۔', 'اور گاہکوں کو بھیجتے ہیں۔', 'اس یونٹ سے۔']],
    }), comboPool({
      en: [['We do not manufacture anything', 'Nothing is made by us', 'Manufacturing is not our work'],
        ['ourselves.', 'we only trade.', 'at all.']],
      'ur-Latn': [['Hum khud kuch nahi banate', 'Banate nahi hum', 'Banana hamara kaam nahi'],
        ['sirf karobar karte hain.', 'bilkul nahi.', 'hum.']],
      ur: [['ہم خود کچھ نہیں بناتے', 'بناتے نہیں ہم', 'بنانا ہمارا کام نہیں'],
        ['صرف کاروبار کرتے ہیں۔', 'بالکل نہیں۔', 'ہم۔']],
    }));
  }
  if (inc('proj')) flagSentence(projState, comboPool({
    en: [['We run client projects', 'Each site job is tracked', 'Project work runs'],
      ['with separate budgets.', 'as its own project.', 'job by job.']],
    'ur-Latn': [['Client ke project chalte hain', 'Har site ka kaam chalta hai', 'Project wala kaam hai'],
      ['alag budget ke saath.', 'alag project ki tarah.', 'har job ke hisaab se.']],
    ur: [['گاہک کے پراجیکٹ چلتے ہیں', 'ہر سائٹ کا کام چلتا ہے', 'پراجیکٹ والا کام ہے'],
      ['الگ بجٹ کے ساتھ۔', 'الگ پراجیکٹ کی طرح۔', 'ہر جاب کے حساب سے۔']],
  }), comboPool({
    en: [['Every order has its own advance', 'Work is booked job by job', 'Each job carries its own cost'],
      ['cost and balance.', 'against deadlines.', 'and final payment.']],
    'ur-Latn': [['Har order ka advance alag hota hai', 'Kaam har job ki deadline se chalta hai', 'Har kaam ka kharcha alag hai'],
      ['kharcha aur balance bhi.', 'tareekh ke hisaab se.', 'aur aakhri payment bhi.']],
    ur: [['ہر آرڈر کا ایڈوانس الگ ہوتا ہے', 'کام ہر جاب کی آخری تاریخ سے چلتا ہے', 'ہر کام کا خرچ الگ ہے'],
      ['خرچ اور بیلنس بھی۔', 'تاریخ کے حساب سے۔', 'اور آخری ادائیگی بھی۔']],
  }), comboPool({
    en: [['No projects here', 'Projects are not our line', 'We do no project work'],
      ['it is regular daily business.', 'only daily orders.', 'at all.']],
    'ur-Latn': [['Projects nahi karte', 'Project wala kaam nahi hai', 'Thekay ka kaam nahi karte'],
      ['roz ka kaam hai.', 'sirf roz ke order hain.', 'hum.']],
    ur: [['پراجیکٹ نہیں کرتے', 'پراجیکٹ والا کام نہیں ہے', 'ٹھیکے کا کام نہیں کرتے'],
      ['روز کا کام ہے۔', 'صرف روز کے آرڈر ہیں۔', 'ہم۔']],
  }));
  if (inc('svc')) flagSentence(svcState, comboPool({
    en: [['We give warranty and after-sales service', 'After-sales visits are part of the deal', 'Service after sale is ours'],
      ['for our customers.', 'every time.', 'in this city.']],
    'ur-Latn': [['Warranty aur after-sales service dete hain', 'Bechne ke baad service hamari hai', 'Service visit bhi karte hain'],
      ['apne gahakon ko.', 'har dafa.', 'is sheher mein.']],
    ur: [['وارنٹی اور فروخت کے بعد سروس دیتے ہیں', 'بیچنے کے بعد سروس ہماری ہے', 'سروس وزٹ بھی کرتے ہیں'],
      ['اپنے گاہکوں کو۔', 'ہر دفعہ۔', 'اس شہر میں۔']],
  }), comboPool({
    en: [['Customers come back with warranty claims', 'Installed units need service visits', 'Repairs come back to us'],
      ['and repairs.', 'from our team.', 'after the sale.']],
    'ur-Latn': [['Gahak warranty claim ke liye wapas ate hain', 'Lagi machine ki service visit hoti hai', 'Marammat hamare paas wapas ati hai'],
      ['aur marammat bhi.', 'hamari team se.', 'sale ke baad.']],
    ur: [['گاہک وارنٹی کلیم کے لیے واپس آتے ہیں', 'لگی مشین کی سروس وزٹ ہوتی ہے', 'مرمت ہمارے پاس واپس آتی ہے'],
      ['اور مرمت بھی۔', 'ہماری ٹیم سے۔', 'فروخت کے بعد۔']],
  }), comboPool({
    en: [['No after-sales service', 'Service after sale is not ours', 'We give no warranty service'],
      ['from our side.', 'at all.', 'here.']],
    'ur-Latn': [['Bechne ke baad service nahi hoti', 'After-sales hamari taraf se nahi', 'Warranty service nahi dete'],
      ['hamari taraf se.', 'bilkul.', 'hum.']],
    ur: [['بیچنے کے بعد سروس نہیں ہوتی', 'فروخت کے بعد سروس ہماری طرف سے نہیں', 'وارنٹی سروس نہیں دیتے'],
      ['ہماری طرف سے۔', 'بالکل۔', 'ہم۔']],
  }));

  // Stock / buying cues (required profile fields, inferred when unstated).
  if (latent.holds_stock && gate('stock', 0.7)) {
    sentences.push(pick(rng, comboPool({
      en: [['Stock is kept with us', 'We hold inventory ourselves', 'Goods stock stays here'],
        ['and counted regularly.', 'in the godown.', 'all year.']],
      'ur-Latn': [['Stock hamare paas rehta hai', 'Maal ka stock hum rakhte hain', 'Stock yahin rakha hota hai'],
        ['aur ginti hoti rehti hai.', 'godam mein.', 'saara saal.']],
      ur: [['اسٹاک ہمارے پاس رہتا ہے', 'مال کا اسٹاک ہم رکھتے ہیں', 'اسٹاک یہیں رکھا ہوتا ہے'],
        ['اور گنتی ہوتی رہتی ہے۔', 'گودام میں۔', 'سارا سال۔']],
    })[lang]));
  } else if (!latent.holds_stock && gate('stock', 0.7)) {
    sentences.push(pick(rng, comboPool({
      en: [['We do not keep stock', 'No stock is held here', 'Stock is not kept by us'],
        ['work starts against orders.', 'orders drive everything.', 'at all.']],
      'ur-Latn': [['Stock nahi rakhte', 'Stock hamare paas nahi hota', 'Maal stock nahi rakhte hum'],
        ['order milne par kaam shuru hota hai.', 'order par hi sab hai.', 'bilkul.']],
      ur: [['اسٹاک نہیں رکھتے', 'اسٹاک ہمارے پاس نہیں ہوتا', 'مال اسٹاک نہیں رکھتے ہم'],
        ['آرڈر ملنے پر کام شروع ہوتا ہے۔', 'آرڈر پر ہی سب ہے۔', 'بالکل۔']],
    })[lang]));
  }
  if (purchasingDeferral && inc('buying')) {
    sentences.push(pick(rng, comboPool({
      en: [['I buy daily for cash from the bazaar myself', 'Daily buying is cash from the market', 'I purchase myself every morning'],
        ['there are no supplier accounts.', 'no supplier credit at all.', 'from the bazaar.']],
      'ur-Latn': [['Roz bazaar se naqad khareed main khud karta hoon', 'Roz ki khareed naqad bazaar se hai', 'Subah khareed main khud karta hoon'],
        ['supplier account koi nahi.', 'supplier ka udhaar nahi.', 'bazaar se.']],
      ur: [['روز بازار سے نقد خرید میں خود کرتا ہوں', 'روز کی خرید نقد بازار سے ہے', 'صبح خرید میں خود کرتا ہوں'],
        ['سپلائر اکاؤنٹ کوئی نہیں۔', 'سپلائر کا ادھار نہیں۔', 'بازار سے۔']],
    })[lang]));
  } else if (latent.buys_from_suppliers && gate('buying', 0.65)) {
    sentences.push(pick(rng, comboPool({
      en: [['We buy from suppliers', 'Purchasing is from market suppliers', 'Suppliers deliver to us'],
        ['every week.', 'regularly.', 'all year round.']],
      'ur-Latn': [['Suppliers se khareedte hain', 'Maal bazaar ke suppliers se ata hai', 'Supplier maal de jate hain'],
        ['har haftay.', 'baqaida.', 'saara saal.']],
      ur: [['سپلائرز سے خریدتے ہیں', 'مال بازار کے سپلائرز سے آتا ہے', 'سپلائر مال دے جاتے ہیں'],
        ['ہر ہفتے۔', 'باقاعدہ۔', 'سارا سال۔']],
    })[lang]));
  }

  // --- rules mentioned: approval / credit terms / UoM / lots / tax ----------
  const approvalMentioned = !!gen.approvalThreshold && latent.buys_from_suppliers
    && !purchasingDeferred && gate('approval', 0.8);
  if (approvalMentioned) {
    const rule = (latent.special_rules ?? []).find((r) =>
      /approval|manzuri|منظوری|approve/i.test(r));
    if (rule) { sentences.push(rule); specialRules.push(rule); }
  }
  const termsMentioned = creditState !== 'unknown' && !!latent.credit_sales
    && !!gen.creditTermsDays && gate('terms', 0.75);
  if (termsMentioned) {
    const d = gen.creditTermsDays!;
    const rule = pick(rng, comboPool({
      en: [[`Credit terms are ${d} days`, `Buyers pay within ${d} days`, `Udhaar runs ${d} days`],
        ['for regular buyers.', 'usually.', 'in this market.']],
      'ur-Latn': [[`Udhaar ${d} din ke liye diya jata hai`, `${d} din mein payment mil jati hai`, `Khata ${d} din ka chalta hai`],
        ['purane gahakon ko.', 'aam tor par.', 'is bazaar mein.']],
      ur: [[`ادھار ${d} دن کے لیے دیا جاتا ہے`, `${d} دن میں ادائیگی مل جاتی ہے`, `کھاتا ${d} دن کا چلتا ہے`],
        ['پرانے گاہکوں کو۔', 'عام طور پر۔', 'اس بازار میں۔']],
    })[lang]);
    sentences.push(rule); specialRules.push(rule);
  }
  const uomsMentioned = latent.holds_stock && gen.uoms.length && gate('uom', 0.7)
    ? gen.uoms.slice(0, style === 'detailed' ? 2 : 1) : [];
  for (const u of uomsMentioned) {
    const rule = pick(rng, {
      en: [`Goods come in ${u.name}s of ${u.factor} ${u.base}.`, `Packing is ${u.name} x${u.factor}.`],
      'ur-Latn': [`Maal ${u.name} mein ata hai, ek ${u.name} ${u.factor} ${u.base} ka hota hai.`],
      ur: [`مال ${u.name} میں آتا ہے، ایک ${u.name} ${u.factor} ${u.base} کا ہوتا ہے۔`],
    }[lang]);
    sentences.push(rule); specialRules.push(rule);
  }
  const lotMentioned = latent.holds_stock
    && ['pharmacy', 'food processing', 'textile mill', 'garment'].includes(category)
    && gate('lot', 0.55);
  if (lotMentioned) {
    // Expiry-by-batch wording only for shelf-expiry trades (pharmacy /
    // food); textile and garment lots are traceability, not expiry.
    const expiryLot = ['pharmacy', 'food processing'].includes(category);
    const rule = pick(rng, {
      en: ['Every batch must be traceable to its supplier.', 'Track lots and batches for all stock.',
        'Batch numbers go on every carton we receive.',
        ...(expiryLot ? ['Expiry by batch is checked weekly.'] : [])],
      'ur-Latn': ['Har batch ka supplier trace hona chahiye.',
        ...(expiryLot ? ['Batch expiry tareekh check karni parti hai.'] : []),
        'Har carton par batch number likha jata hai.', 'Lot ka hisaab alag rakha jata hai.'],
      ur: ['ہر بیچ کا سپلائر ٹریس ہونا چاہیے۔',
        ...(expiryLot ? ['بیچ کی ایکسپائری تاریخ چیک کرنی پڑتی ہے۔'] : []),
        'ہر کارٹن پر بیچ نمبر لکھا جاتا ہے۔', 'لاٹ کا حساب الگ رکھا جاتا ہے۔'],
    }[lang]);
    sentences.push(rule); specialRules.push(rule);
  }
  const taxMentioned = !!latent.tax?.sales_tax_registered && gate('tax', 0.35);
  if (taxMentioned) {
    sentences.push(pick(rng, comboPool(gulf ? {
      en: [['We are VAT registered', 'VAT registration is done', 'Our VAT number is active'], ['here.', 'for this business.', 'already.']],
      'ur-Latn': [['Yahan VAT registered hain', 'VAT registration ho chuki hai', 'VAT number active hai hamara'], ['hum.', 'is karobar ka.', 'pehle se.']],
      ur: [['یہاں VAT رجسٹرڈ ہیں', 'VAT رجسٹریشن ہو چکی ہے', 'VAT نمبر فعال ہے ہمارا'], ['ہم۔', 'اس کاروبار کا۔', 'پہلے سے۔']],
    } : {
      en: [['We are sales tax registered', 'Sales tax registration is done', 'Our sales tax number is active'], ['already.', 'for this business.', 'here.']],
      'ur-Latn': [['Sales tax registered hain', 'Sales tax registration ho chuki hai', 'Sales tax number active hai'], ['hum.', 'is karobar ki.', 'hamara.']],
      ur: [['سیلز ٹیکس رجسٹرڈ ہیں', 'سیلز ٹیکس رجسٹریشن ہو چکی ہے', 'سیلز ٹیکس نمبر فعال ہے'], ['ہم۔', 'اس کاروبار کی۔', 'ہمارا۔']],
    })[lang]));
  }
  const fbrMentioned = !gulf && !!latent.tax?.fbr_pos && posState !== 'unknown'
    && !!latent.pos_needed && gate('fbr', 0.6);
  if (fbrMentioned) {
    sentences.push(pick(rng, comboPool({
      en: [['Our counter is FBR POS registered', 'The till is on FBR POS', 'FBR POS registration is done'], ['already.', 'for the counter.', 'here.']],
      'ur-Latn': [['Counter FBR POS par registered hai', 'Till FBR POS par hai', 'FBR POS registration ho chuki hai'], ['hamara.', 'counter ki.', 'pehle se.']],
      ur: [['کاؤنٹر FBR POS پر رجسٹرڈ ہے', 'ٹل FBR POS پر ہے', 'FBR POS رجسٹریشن ہو چکی ہے'], ['ہمارا۔', 'کاؤنٹر کی۔', 'پہلے سے۔']],
    })[lang]));
  }

  if (painSentence && inc('pain')) { sentences.push(painSentence); painPoints.push(painSentence); }
  if (style === 'terse' && gate('closing', 0.75)) {
    sentences.push(pick(rng, comboPool({
      en: [['Hisaab kitab is getting difficult', 'I need a proper system for the business', 'Accounts are all in registers right now', 'I want to computerise the hisaab'],
        ['please set it up.', 'for daily work.', 'that is the main problem.', 'from now on.']],
      'ur-Latn': [['Hisaab kitab ka bohat masla hai', 'System chahiye karobar ke liye', 'Registeron mein hisaab mushkil ho gaya hai', 'Computer par hisaab rakhna hai ab'],
        ['bas yehi masla hai.', 'roz ke kaam ke liye.', 'aap setup bana dein.', 'ab se.']],
      ur: [['حساب کتاب کا بہت مسئلہ ہے', 'نظام چاہیے کاروبار کے لیے', 'رجسٹروں میں حساب مشکل ہو گیا ہے', 'کمپیوٹر پر حساب رکھنا ہے اب'],
        ['بس یہی مسئلہ ہے۔', 'روز کے کام کے لیے۔', 'آپ سیٹ اپ بنا دیں۔', 'اب سے۔']],
    })[lang]));
  } else if (gate('closing', 0.75)) {
    sentences.push(pick(rng, comboPool({
      en: [['I want one system for all of this', 'Please set this up properly', 'This is what I need the system to handle', 'Registers have to go now'],
        ['instead of registers.', 'for us.', 'from day one.', 'without loose copies.']],
      'ur-Latn': [['Mujhe yeh sab ek system mein chahiye', 'Yeh setup sahi tarah bana dein', 'System ko yeh sab sambhalna chahiye', 'Registeron se jaan chhootni chahiye'],
        ['registeron se jaan chhootay.', 'hamare liye.', 'pehle din se.', 'copyon ke baghair.']],
      ur: [['مجھے یہ سب ایک نظام میں چاہیے', 'یہ سیٹ اپ صحیح طرح بنا دیں', 'نظام کو یہ سب سنبھالنا چاہیے', 'رجسٹروں سے جان چھوٹنی چاہیے'],
        ['رجسٹروں سے جان چھوٹے۔', 'ہمارے لیے۔', 'پہلے دن سے۔', 'کاپیوں کے بغیر۔']],
    })[lang]));
  }

  const description = sentences.join(' ');

  // --- extracted profile: stated/inferred only, unknowns omitted ----------
  const flagValue = (s: FlagState, key: string): boolean | undefined => {
    if (s === 'explicit_true') { confidence[key] = 0.95; return true; }
    if (s === 'cue_true') { confidence[key] = 0.8; return true; }
    if (s === 'explicit_false') { confidence[key] = 0.95; return false; }
    if (s === 'inferred_false') { confidence[key] = 0.75; return false; }
    if (s === 'inferred_true') { confidence[key] = 0.7; return true; }
    unknown.push(key);
    return undefined;
  };
  const credit = flagValue(creditState, 'credit_sales');
  const pos = flagValue(posState, 'pos_needed');
  const payroll = payrollDeferral ? false : flagValue(payrollState, 'payroll_needed');
  if (payrollDeferral) confidence.payroll_needed = 0.8;
  const manufactures = outsourced ? false : flagValue(mfgState, 'manufactures');
  if (outsourced) confidence.manufactures = 0.9;
  const projects = flagValue(projState, 'projects');
  const afterSales = flagValue(svcState, 'after_sales_service');
  confidence.buys_from_suppliers = inc('buying') ? 0.85 : 0.7;
  confidence.holds_stock = inc('stock') ? 0.85 : 0.7;

  const fiscal = gulf ? 1 : 7;
  assumptions.push(
    `fiscal_year_start_month=${fiscal} default for ${city.country} (not stated)`,
    `currency=${city.currency} from city ${city.name}`,
  );
  if (!mentionName) assumptions.push('business name not given; business_name omitted');

  const profile: any = {
    ...(mentionName ? { business_name: latent.business_name } : {}),
    business_type: latent.business_type,
    industry: seedName.slice(0, 60),
    country: city.country,
    city: city.name,
    language: lang,
    currency: city.currency,
    locations: mentionedLocs.map((l) => ({ name: l.name, kind: l.kind })),
    ...(staffMentioned ? { staff_count: staff } : {}),
    sells: latent.sells,
    ...(mentionedChannels.length ? { sales_channels: [...new Set(mentionedChannels)] } : {}),
    buys_from_suppliers: latent.buys_from_suppliers,
    holds_stock: latent.holds_stock,
    ...(manufactures !== undefined ? { manufactures } : {}),
    ...(credit !== undefined ? { credit_sales: credit } : {}),
    ...(pos !== undefined ? { pos_needed: pos } : {}),
    ...(payroll !== undefined ? { payroll_needed: payroll } : {}),
    ...(projects !== undefined ? { projects } : {}),
    ...(afterSales !== undefined ? { after_sales_service: afterSales } : {}),
    ...(taxMentioned || fbrMentioned
      ? { tax: { ...(taxMentioned ? { sales_tax_registered: true } : {}),
          ...(fbrMentioned ? { fbr_pos: true } : {}) } }
      : {}),
    ...(painPoints.length ? { pain_points: painPoints } : {}),
    ...(specialRules.length ? { special_rules: [...new Set(specialRules)].slice(0, 10) } : {}),
    confidence,
  };

  // --- plan ------------------------------------------------------------------
  const slots: Slots = {
    name: displayName, city: city.name, cityUr: city.ur, seed: seedName,
    staff, terms: termsMentioned ? gen.creditTermsDays : undefined,
    locs: mentionedLocs.map((l) => l.name).join(lang === 'ur' ? ' اور ' : ' and '),
    currency: city.currency,
    threshold: approvalMentioned ? gen.approvalThreshold : undefined,
  };
  const reason = (key: string) => {
    let pool = key === 'finance' ? FINANCE_REASONS[lang] : MODULE_REASONS[key][lang];
    // Slot-dependent skeletons only when the slot was actually stated.
    if (!slots.terms) pool = pool.filter((t) => !t.includes('{terms}'));
    if (!slots.threshold) pool = pool.filter((t) => !t.includes('{threshold}'));
    if (!staffMentioned) pool = pool.filter((t) => !t.includes('{staff}'));
    return fill(pick(rng, pool), slots).slice(0, 200);
  };

  const modules: { key: string; reason: string; settings: Record<string, any> }[] = [];
  const add = (key: string, settings: Record<string, any> = {}) =>
    modules.push({ key, reason: reason(key), settings });

  add('finance', {
    chart_template: chartTemplateFor(category, city.country),
    currency: city.currency,
    fiscal_year_start_month: fiscal,
    ...(taxMentioned ? { sales_tax_registered: true } : {}),
  });
  const wantsInventory = latent.holds_stock || manufactures === true || pos === true
    || (latent.buys_from_suppliers && !purchasingDeferred);
  if (wantsInventory) {
    add('inventory', {
      track_lots: lotMentioned || category === 'pharmacy',
      allow_negative: false,
      ...(uomsMentioned.length ? { uoms: uomsMentioned } : {}),
      locations: mentionedLocs.map((l) => l.name),
    });
  }
  if (latent.buys_from_suppliers && !purchasingDeferred) {
    add('purchasing', approvalMentioned && gen.approvalThreshold
      ? { approval_threshold: gen.approvalThreshold, approval_role: 'owner',
          approval_currency: city.currency }
      : {});
  }
  add('sales', {
    ...(credit !== undefined ? { credit_control: credit } : {}),
    ...(termsMentioned && gen.creditTermsDays
      ? { credit_terms_days: gen.creditTermsDays } : {}),
    ...(mentionedChannels.length ? { sales_channels: [...new Set(mentionedChannels)] } : {}),
  });
  if (pos === true) {
    const storeLocs = mentionedLocs.filter((l) => l.kind === 'store').map((l) => l.name);
    add('pos', {
      ...(storeLocs.length ? { locations: storeLocs } : {}),
      ...(fbrMentioned ? { fbr_pos: true } : {}),
    });
  }
  if (manufactures === true && !manufacturingDeferral) {
    add('manufacturing', {
      track_lots: true,
      ...(uomsMentioned.length ? { uoms: uomsMentioned } : {}),
    });
  }
  // People is a preview module in packages/modules; it is planned anyway
  // when payroll is asked for (same precedent as manufacturing/projects/
  // service, also preview) — documented decision, FIX-C-builder.md.
  if (payroll === true) {
    add('people', { payroll: true, ...(staffMentioned ? { staff_count: staff } : {}) });
  }
  if (projects === true) add('projects', {});
  if (afterSales === true && !serviceDeferral) add('service', { warranty_tracking: true });

  // Questions: unknown walk-in always asks (never a silent guess); then
  // credit, payroll (when staff is material), stock. Max 3.
  const questions: string[] = [];
  if (posState === 'unknown') questions.push(pick(rng, QUESTIONS.walk_in[lang]));
  if (creditState === 'unknown') questions.push(pick(rng, QUESTIONS.credit[lang]));
  if (payrollState === 'unknown' && !payrollDeferral && staff >= 8) {
    questions.push(pick(rng, QUESTIONS.payroll[lang]));
  }
  if (questions.length < 3 && !latent.holds_stock && !wantsInventory
    && category === 'services agency' && chance(rng, 0.3)) {
    questions.push(pick(rng, QUESTIONS.stock[lang]));
  }

  const notesParts: string[] = [];
  if (payrollDeferral) {
    notesParts.push(pick(rng, {
      en: ['People module deferred: family helpers and drawer salaries do not need payroll yet.'],
      'ur-Latn': ['People module abhi nahi: ghar ke banday aur drawer ki tankhwah ke liye payroll ki zaroorat nahi.'],
      ur: ['پیپل ماڈیول ابھی نہیں: گھر کے بندے اور دراز کی تنخواہ کے لیے پے رول کی ضرورت نہیں۔'],
    }[lang]));
  }
  if (purchasingNoStockDeferral) {
    notesParts.push(pick(rng, {
      en: ['Purchasing left out: this business holds no stock, so supplier payables sit in finance until volume justifies it.'],
      'ur-Latn': ['Purchasing abhi nahi: stock rakha hi nahi jata, supplier ka dena finance mein rahega jab tak kaam barh na jaye.'],
      ur: ['پرچیزنگ ابھی نہیں: اسٹاک رکھا ہی نہیں جاتا، سپلائر کا دینا فنانس میں رہے گا جب تک کام بڑھ نہ جائے۔'],
    }[lang]));
  }
  if (purchasingDeferral) {
    notesParts.push(pick(rng, {
      en: ['Purchasing left out for now: daily cash bazaar buying with no supplier accounts needs no purchase orders yet.'],
      'ur-Latn': ['Purchasing abhi nahi: roz naqad bazaar khareed aur supplier account na honay par purchase order ki zaroorat nahi.'],
      ur: ['پرچیزنگ ابھی نہیں: روز نقد بازار خرید اور سپلائر اکاؤنٹ نہ ہونے پر پرچیز آرڈر کی ضرورت نہیں۔'],
    }[lang]));
  }
  if (manufacturingDeferral) {
    notesParts.push(pick(rng, {
      en: ['Manufacturing module deferred: workshop job-work to customer order is tracked through job advances until batch production starts.'],
      'ur-Latn': ['Manufacturing module abhi nahi: workshop ka order wala kaam job advance se track hoga jab tak batch production shuru na ho.'],
      ur: ['مینوفیکچرنگ ماڈیول ابھی نہیں: ورکشاپ کا آرڈر والا کام جاب ایڈوانس سے ٹریک ہوگا جب تک بیچ پیداوار شروع نہ ہو۔'],
    }[lang]));
  }
  if (serviceDeferral) {
    notesParts.push(pick(rng, {
      en: ['Service module deferred: warranty is handled by the brand/company, this business only logs the claim.'],
      'ur-Latn': ['Service module abhi nahi: warranty brand/company sambhalti hai, yeh karobar sirf claim likhta hai.'],
      ur: ['سروس ماڈیول ابھی نہیں: وارنٹی برانڈ/کمپنی سنبھالتی ہے، یہ کاروبار صرف کلیم لکھتا ہے۔'],
    }[lang]));
  }
  const plan: any = {
    modules,
    questions: questions.slice(0, 3),
    ...(notesParts.length ? { notes: notesParts.join(' ').slice(0, 400) } : {}),
  };

  // An owner who never gave a name gets no placeholder descriptor:
  // business_name is omitted (schema allows absent name, stream F).
  if (!BusinessProfileSchema.safeParse(profile).success) return null;
  if (!ModulePlanSchema.safeParse(plan).success) return null;
  return { description, profile, plan, assumptions, judgement, unknown, style };
}
