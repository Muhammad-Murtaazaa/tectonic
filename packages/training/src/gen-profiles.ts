// Synthetic BusinessProfile generator shared by the builder and onboarding
// training-data generators (docs/06 §8). Combinatorial names / cities /
// correlated flags so thousands of profiles are near-unique. Deliberately
// disjoint from the frozen eval generator (packages/eval/src/datasets.ts):
// different name prefixes, owner names, pain-point wording, city pool and
// flag correlations, and the pipeline seeds differ, so no eval case is
// reproduced. Every profile passes BusinessProfileSchema by construction.
import { chance, int, pick, shuffle, type Rng } from './prng';
import type { Language } from './types';
import type { BusinessProfile } from '../../schemas/src/index';
import seedData from '../data/seeds/business-types.json';

export const BUSINESS_TYPE_LABELS = [
  'retail', 'pharmacy', 'wholesale', 'textile mill', 'garment',
  'food processing', 'restaurant', 'distribution',
  'construction contractor', 'services agency', 'auto parts', 'furniture',
] as const;
export type BusinessTypeLabel = (typeof BUSINESS_TYPE_LABELS)[number];

export interface CityInfo {
  name: string;
  ur: string;
  country: string;
  currency: string;
  /** The onboarding extractor knows this city by name (agents/onboarding). */
  known: boolean;
  weight: number;
}

const pk = (name: string, ur: string, weight: number, known = true): CityInfo =>
  ({ name, ur, country: 'PK', currency: 'PKR', known, weight });

export const CITIES: CityInfo[] = [
  pk('Karachi', 'کراچی', 10), pk('Lahore', 'لاہور', 10),
  pk('Faisalabad', 'فیصل آباد', 7), pk('Rawalpindi', 'راولپنڈی', 5),
  pk('Islamabad', 'اسلام آباد', 5), pk('Multan', 'ملتان', 5),
  pk('Gujranwala', 'گوجرانوالہ', 4), pk('Peshawar', 'پشاور', 4),
  pk('Hyderabad', 'حیدرآباد', 4), pk('Sialkot', 'سیالکوٹ', 3),
  pk('Quetta', 'کوئٹہ', 3), pk('Bahawalpur', 'بہاولپور', 3),
  pk('Sargodha', 'سرگودھا', 3), pk('Sukkur', 'سکھر', 2),
  pk('Abbottabad', 'ایبٹ آباد', 2), pk('Larkana', 'لاڑکانہ', 2),
  pk('Mardan', 'مردان', 2), pk('Kasur', 'قصور', 2),
  pk('Sheikhupura', 'شیخوپورہ', 2), pk('Jhang', 'جھنگ', 2),
  // Builder-only breadth: the onboarding extractor does not know these by
  // name, so onboarding profiles restrict to `known` cities.
  pk('Gujrat', 'گجرات', 2, false), pk('Jhelum', 'جہلم', 2, false),
  pk('Okara', 'اوکاڑہ', 2, false), pk('Sahiwal', 'ساہیوال', 2, false),
  pk('Rahim Yar Khan', 'رحیم یار خان', 2, false),
  pk('Dera Ghazi Khan', 'ڈیرہ غازی خان', 2, false),
  pk('Mirpur', 'میرپور', 1, false), pk('Muzaffarabad', 'مظفر آباد', 1, false),
  pk('Chiniot', 'چنیوٹ', 1, false), pk('Hafizabad', 'حافظ آباد', 1, false),
  pk('Khanewal', 'خانیوال', 1, false), pk('Vehari', 'وہاڑی', 1, false),
  pk('Attock', 'اٹک', 1, false), pk('Chakwal', 'چکوال', 1, false),
  pk('Khushab', 'خوشاب', 1, false), pk('Kohat', 'کوہاٹ', 1, false),
  pk('Bannu', 'بنوں', 1, false), pk('Mingora', 'منگورہ', 1, false),
  pk('Haripur', 'ہری پور', 1, false), pk('Mansehra', 'مانسہرہ', 1, false),
  pk('Khairpur', 'خیرپور', 1, false), pk('Nawabshah', 'نواب شاہ', 1, false),
  pk('Mirpurkhas', 'میرپورخاص', 1, false), pk('Jacobabad', 'جیکب آباد', 1, false),
  pk('Gilgit', 'گلگت', 1, false),
  { name: 'Dubai', ur: 'دبئی', country: 'AE', currency: 'AED', known: true, weight: 5 },
  { name: 'Sharjah', ur: 'شارجہ', country: 'AE', currency: 'AED', known: true, weight: 3 },
  { name: 'Riyadh', ur: 'ریاض', country: 'SA', currency: 'SAR', known: true, weight: 4 },
];

export const OWNER_NAMES = [
  'Shahid Mehmood', 'Nasreen Akhtar', 'Imran Sheikh', 'Khalid Parvez',
  'Sana Tariq', 'Adnan Qureshi', 'Rabia Aslam', 'Faisal Nadeem',
  'Hina Javed', 'Tariq Aziz', 'Mehwish Rani', 'Arslan Haider',
  'Farah Naz', 'Waqas Anwar', 'Iqra Batool', 'Danish Iqbal',
  'Sadia Kanwal', 'Rizwan Akhtar', 'Amna Shahid', 'Junaid Akram',
  'Nadia Parveen', 'Hamza Sheikh', 'Kiran Aslam', 'Salman Raza',
  'Areeba Khan', 'Usama Bin Tariq', 'Mahnoor Fatima', 'Bilal Hussain',
  'Zoya Ahmed', 'Shayan Malik',
] as const;

export const OWNER_NAMES_UR = [
  'شاہد محمود', 'نسرین اختر', 'عمران شیخ', 'خالد پرویز', 'ثنا طارق',
  'عدنان قریشی', 'رابعہ اسلم', 'فیصل ندیم', 'حنا جاوید', 'طارق عزیز',
  'ارسلان حیدر', 'فرح ناز', 'وقاص انور', 'اقرا بتول', 'دانش اقبال',
  'سعدیہ کنول', 'رضوان اختر', 'آمنہ شاہد', 'جنید اکرم', 'نادیہ پروین',
] as const;

// Name prefixes: family names, regional words and plain brand words. The
// eval generator's prefix pool is intentionally not reused. No city names
// here (a prefix like "Lahore" would confuse city extraction) and no
// extractor type-trigger words.
const NAME_PREFIX = [
  'Ahmed', 'Ali', 'Hassan', 'Hussain', 'Khalid', 'Tariq', 'Imran', 'Shahid',
  'Aslam', 'Akram', 'Iqbal', 'Rafiq', 'Hanif', 'Latif', 'Bashir', 'Nazir',
  'Sadiq', 'Farooq', 'Anwar', 'Ashraf', 'Arshad', 'Naveed', 'Waseem',
  'Saleem', 'Nadeem', 'Javed', 'Rashid', 'Majid', 'Sajid', 'Zahid', 'Abid',
  'Hamid', 'Waheed', 'Rasheed', 'Shafiq', 'Qureshi', 'Sheikh', 'Malik',
  'Chaudhry', 'Butt', 'Arain', 'Gujjar', 'Rajput', 'Mughal', 'Ansari',
  'Al-Falah', 'Al-Karam', 'Al-Habib', 'Al-Safa', 'Al-Marwa', 'Bismillah',
  'Noorani', 'Chand', 'Mehran', 'Ravi', 'Satluj', 'Beas', 'Khyber', 'Bolan',
  'Thar', 'Potohar', 'Hazara', 'Hunza', 'Skardu', 'Makran', 'Evergreen',
  'Golden', 'Silver', 'Diamond', 'Pearl', 'Crystal', 'Crown', 'Falcon',
  'Eagle', 'Green', 'Blue', 'Sun', 'Moon', 'River', 'Hill', 'Valley',
  'Bridge', 'Harbour', 'Garden', 'Rose', 'Jasmine', 'Amber', 'Ruby',
  'Sapphire', 'Topaz', 'Vertex', 'Summit', 'Pioneer', 'Trust', 'Reliance',
  'Progress', 'Unity', 'Harmony', 'Heritage', 'Legacy', 'Frontier',
] as const;
const NAME_MIDDLE = [
  'Raza', 'Ahmed', 'Ali', 'Hussain', 'Mehmood', 'Akhtar', 'Parvez',
  'Sheikh', 'Malik', 'Qureshi', 'Anwar', 'Aslam', 'Javed', 'Nadeem',
  'Haider', 'Aziz', 'Iqbal', 'Tariq', 'Shahid', 'Akram',
] as const;

/**
 * Neighbourhoods that actually belong to each city (FIX-C: areas used to be
 * sampled city-blind, so most area locations named a neighbourhood from a
 * different city). A location's area is always drawn from its own city's
 * list; Gulf cities get Gulf areas. Generic names (Cantt, Civil Lines,
 * Model Town, GT Road) repeat only where they genuinely exist.
 */
export const AREAS_BY_CITY: Record<string, string[]> = {
  Karachi: ['Saddar', 'Clifton', 'DHA', 'Korangi', 'Landhi', 'Nazimabad', 'PECHS', 'SITE', 'Gulshan-e-Iqbal', 'North Karachi', 'Malir'],
  Lahore: ['Gulberg', 'DHA', 'Johar Town', 'Model Town', 'Cantt', 'Shah Alam', 'Hall Road', 'Brandreth Road', 'Ichhra', 'Township', 'Raiwind Road'],
  Faisalabad: ['Peoples Colony', 'Jinnah Colony', 'D Ground', 'Susan Road', 'Millat Road', 'Sargodha Road', 'Khurrianwala'],
  Rawalpindi: ['Saddar', 'Raja Bazaar', 'Satellite Town', 'Bahria Town', 'Chaklala', 'Murree Road'],
  Islamabad: ['F-7', 'F-10', 'G-9', 'I-8', 'Blue Area', 'Bahria Town'],
  Multan: ['Gulgasht', 'Cantt', 'Bosan Road', 'Vehari Road', 'Shah Rukn-e-Alam'],
  Gujranwala: ['Satellite Town', 'GT Road', 'Peoples Colony', 'Model Town', 'Sialkot Road'],
  Peshawar: ['Saddar', 'University Town', 'Hayatabad', 'GT Road', 'Namak Mandi'],
  Hyderabad: ['Latifabad', 'Qasimabad', 'Saddar', 'Hirabad', 'SITE'],
  Sialkot: ['Cantt', 'Paris Road', 'Daska Road', 'Wazirabad Road', 'Model Town'],
  Quetta: ['Jinnah Road', 'Satellite Town', 'Cantt', 'Sariab Road'],
  Bahawalpur: ['Model Town', 'Satellite Town', 'Cantt', 'Hasilpur Road'],
  Sargodha: ['Satellite Town', 'University Road', 'Cantt', 'Khushab Road'],
  Sukkur: ['Military Road', 'Shikarpur Road', 'Queens Road'],
  Abbottabad: ['Cantt', 'Jinnahabad', 'Mansehra Road', 'Supply Bazaar'],
  Larkana: ['Station Road', 'Empire Road', 'Nazar Mohalla'],
  Mardan: ['Cantt', 'Bank Road', 'Charsadda Road'],
  Kasur: ['Railway Road', 'Circular Road', 'Shahbaz Khan Road'],
  Sheikhupura: ['Lahore Road', 'Faisalabad Road', 'Civil Lines'],
  Jhang: ['Satellite Town', 'Gojra Road', 'Civil Lines'],
  Gujrat: ['GT Road', 'Jalalpur Road', 'Model Town', 'Shadiwal Road'],
  Jhelum: ['Cantt', 'Civil Lines', 'GT Road', 'Machine Mohalla'],
  Okara: ['Depalpur Road', 'Civil Lines', 'GT Road'],
  Sahiwal: ['Farid Town', 'High Street', 'Pakpattan Road'],
  'Rahim Yar Khan': ['Model Town', 'Abu Dhabi Road', 'Khanpur Road'],
  'Dera Ghazi Khan': ['Model Town', 'College Road', 'Taunsa Road'],
  Mirpur: ['New Mirpur City', 'Sector C-3', 'Allama Iqbal Road'],
  Muzaffarabad: ['Domel', 'Plate', 'Upper Adda', 'Chella Bandi'],
  Chiniot: ['Faisalabad Road', 'Jhang Road', 'Civil Lines'],
  Hafizabad: ['Gujranwala Road', 'Civil Lines', 'Alipur Road'],
  Khanewal: ['Civil Lines', 'Kabirwala Road', 'Railway Road'],
  Vehari: ['Club Road', 'Multan Road', 'Model Town'],
  Attock: ['Kamra Road', 'Civil Lines', 'Hazro Road'],
  Chakwal: ['Talagang Road', 'Civil Lines', 'Bhaun Road'],
  Khushab: ['Main Bazaar', 'Civil Lines', 'Sargodha Road'],
  Kohat: ['Cantt', 'Pindi Road', 'Hangu Road'],
  Bannu: ['Circular Road', 'Dera Ismail Khan Road', 'Cantt'],
  Mingora: ['Saidu Sharif Road', 'GT Road', 'Makanbagh'],
  Haripur: ['GT Road', 'Khanpur Road', 'Civil Lines'],
  Mansehra: ['Abbottabad Road', 'Shinkiari Road', 'Civil Lines'],
  Khairpur: ['Station Road', 'Civil Lines', 'National Highway'],
  Nawabshah: ['Sakrand Road', 'Civil Lines', 'Sanghar Road'],
  Mirpurkhas: ['Hyderabad Road', 'Civil Lines', 'Umerkot Road'],
  Jacobabad: ['Civil Lines', 'Station Road', 'Quetta Road'],
  Gilgit: ['Jutial', 'Danyore', 'Airport Road', 'Khomer'],
  Dubai: ['Deira', 'Bur Dubai', 'Al Quoz', 'Jebel Ali', 'Al Barsha', 'Ras Al Khor'],
  Sharjah: ['Al Nahda', 'Industrial Area 3', 'Al Qasimia', 'Muweilah', 'Rolla'],
  Riyadh: ['Al Olaya', 'Al Malaz', 'Industrial City 2', 'Al Naseem', 'Al Shifa', 'Al Batha'],
};
export const areasForCity = (city: string): string[] => AREAS_BY_CITY[city] ?? [];

/** Pain points: profile wording plus a script key the onboarding generator
 *  can phrase in all three languages (extractor-recognised where possible). */
export interface PainEntry { key: string; labels: string[]; needs?: string }
export const PAIN_POOL: PainEntry[] = [
  { key: 'stock_wrong', labels: ['stock register never matches the godown', 'monthly stock count always differs', 'shelf quantity and register quantity disagree'], needs: 'stock' },
  { key: 'profit_unknown', labels: ['cannot tell which orders actually made money', 'margin per order is a guess', 'profit is only known at year end'] },
  { key: 'credit_tracking', labels: ['udhaar khata is maintained in a notebook', 'who owes what is checked from memory', 'credit ledger entries get missed'], needs: 'credit' },
  { key: 'late_payment', labels: ['buyers stretch payment beyond agreed days', 'collections take too many phone calls', 'payments arrive weeks after delivery'], needs: 'credit' },
  { key: 'payroll_manual', labels: ['salary sheet is made by hand every month', 'attendance and salary are reconciled manually'], needs: 'payroll' },
  { key: 'billing_slow', labels: ['billing queue builds up at rush hour', 'invoices take too long to prepare'], needs: 'pos' },
  { key: 'accounts_mess', labels: ['cash book and bank never agree', 'month-end closing takes a week', 'expenses are recorded in three places'] },
  { key: 'expiry', labels: ['near-expiry items are found too late', 'batch expiry dates are tracked on paper'], needs: 'stock' },
  { key: 'wastage', labels: ['cutting and production wastage is not measured', 'kitchen wastage eats the margin'], needs: 'stock' },
  { key: 'delivery', labels: ['delivery status is known only by calling the driver', 'van returns are not reconciled daily'] },
  { key: 'site_leakage', labels: ['material issued to site is hard to trace', 'site expenses come in late and incomplete'] },
  { key: 'followup', labels: ['customer follow-ups slip through the cracks', 'quotations are sent late and forgotten'] },
];

interface TypeConfig {
  businessType: BusinessProfile['business_type'];
  industries: string[];
  suffixes: string[];
  sells: ('products' | 'services')[];
  sellsBothP?: number;
  staff: [number, number];
  p: {
    stock: number; buys: number; manufactures: number; pos: number;
    credit: number; projects: number; afterSales: number; tax: number;
  };
  channels: [string, number][]; // [channel, probability]
  primaryKind: 'store' | 'warehouse' | 'factory' | 'office';
  preferredCities?: string[];
  pains: string[]; // PAIN_POOL keys
  uoms: string[]; // UoM names plausible for this type
}

const TYPES: Record<BusinessTypeLabel, TypeConfig> = {
  retail: {
    businessType: 'retail',
    industries: ['general retail', 'grocery and kiryana', 'electronics retail', 'clothing retail', 'hardware retail', 'cosmetics and personal care', 'stationery and books', 'mobile accessories', 'shoes and leather goods', 'home appliances'],
    suffixes: ['General Store', 'Super Store', 'Mart', 'Retail Store', 'Departmental Store', 'Kiryana Store', 'Cash and Carry', 'Electronics', 'Hardware', 'Cloth House', 'Store'],
    sells: ['products'], staff: [2, 25],
    p: { stock: 0.97, buys: 0.98, manufactures: 0, pos: 0.92, credit: 0.35, projects: 0.02, afterSales: 0.25, tax: 0.55 },
    channels: [['online', 0.3], ['wholesale', 0.12]],
    primaryKind: 'store',
    pains: ['stock_wrong', 'billing_slow', 'accounts_mess', 'credit_tracking', 'profit_unknown'],
    uoms: ['carton', 'dozen', 'pack', 'box'],
  },
  pharmacy: {
    businessType: 'pharmacy',
    industries: ['pharmacy', 'retail pharmacy', 'medical and surgical supplies', 'herbal and unani medicines'],
    suffixes: ['Pharmacy', 'Medical Store', 'Chemist', 'Medical Hall', 'Pharma', 'Medicose'],
    sells: ['products'], staff: [3, 30],
    p: { stock: 1, buys: 1, manufactures: 0, pos: 0.95, credit: 0.2, projects: 0.01, afterSales: 0.1, tax: 0.7 },
    channels: [['online', 0.15]],
    primaryKind: 'store',
    pains: ['expiry', 'stock_wrong', 'billing_slow', 'accounts_mess'],
    uoms: ['carton', 'box', 'pack'],
  },
  wholesale: {
    businessType: 'wholesale_trading',
    industries: ['wholesale trading', 'FMCG wholesale', 'grain wholesale', 'cloth wholesale', 'electronics wholesale', 'hardware wholesale', 'cosmetics wholesale', 'paper and packaging wholesale'],
    suffixes: ['Traders', 'Wholesale', 'Trading', 'Enterprises', 'Brothers', 'and Sons', 'Trading Company'],
    sells: ['products'], staff: [5, 60],
    p: { stock: 0.95, buys: 0.98, manufactures: 0, pos: 0.15, credit: 0.85, projects: 0.02, afterSales: 0.05, tax: 0.75 },
    channels: [['wholesale', 0.95], ['distributors', 0.3], ['online', 0.1]],
    primaryKind: 'warehouse',
    pains: ['credit_tracking', 'late_payment', 'stock_wrong', 'profit_unknown', 'accounts_mess'],
    uoms: ['carton', 'sack', 'bundle', 'crate', 'pallet'],
  },
  'textile mill': {
    businessType: 'manufacturing',
    industries: ['textiles', 'cotton spinning', 'weaving', 'textile processing', 'denim manufacturing', 'towel manufacturing'],
    suffixes: ['Textile Mills', 'Textiles', 'Spinning Mills', 'Weaving Mills', 'Fabrics', 'Textile Industries'],
    sells: ['products'], staff: [30, 450],
    p: { stock: 1, buys: 1, manufactures: 0.97, pos: 0.08, credit: 0.8, projects: 0.05, afterSales: 0.05, tax: 0.9 },
    channels: [['wholesale', 0.85], ['distributors', 0.25], ['contracts', 0.2]],
    primaryKind: 'factory',
    preferredCities: ['Faisalabad', 'Lahore', 'Karachi', 'Multan'],
    pains: ['stock_wrong', 'profit_unknown', 'wastage', 'late_payment', 'accounts_mess', 'payroll_manual'],
    uoms: ['bale', 'roll', 'bundle'],
  },
  garment: {
    businessType: 'manufacturing',
    industries: ['garments', 'hosiery', 'knitwear', 'denim garments', 'school uniforms', 'sportswear stitching'],
    suffixes: ['Garments', 'Apparel', 'Hosiery', 'Stitching Unit', 'Clothing', 'Garment Industries'],
    sells: ['products'], staff: [15, 300],
    p: { stock: 0.98, buys: 0.98, manufactures: 0.95, pos: 0.12, credit: 0.75, projects: 0.05, afterSales: 0.08, tax: 0.85 },
    channels: [['wholesale', 0.7], ['online', 0.25], ['contracts', 0.3], ['distributors', 0.15]],
    primaryKind: 'factory',
    preferredCities: ['Faisalabad', 'Lahore', 'Karachi', 'Sialkot'],
    pains: ['wastage', 'profit_unknown', 'late_payment', 'stock_wrong', 'followup'],
    uoms: ['dozen', 'bundle', 'carton', 'roll'],
  },
  'food processing': {
    businessType: 'manufacturing',
    industries: ['food processing', 'flour milling', 'rice processing', 'edible oil', 'snacks and biscuits', 'spices and pulses', 'dairy processing', 'frozen foods'],
    suffixes: ['Foods', 'Food Industries', 'Flour Mills', 'Rice Mills', 'Edible Oils', 'Snacks', 'Food Products'],
    sells: ['products'], staff: [10, 200],
    p: { stock: 0.98, buys: 0.98, manufactures: 0.95, pos: 0.15, credit: 0.7, projects: 0.03, afterSales: 0.05, tax: 0.85 },
    channels: [['wholesale', 0.75], ['distributors', 0.4], ['online', 0.1]],
    primaryKind: 'factory',
    pains: ['expiry', 'wastage', 'profit_unknown', 'stock_wrong', 'late_payment'],
    uoms: ['sack', 'drum', 'carton', 'bag'],
  },
  restaurant: {
    businessType: 'restaurant',
    industries: ['restaurant', 'cafe', 'fast food', 'bakery and cafe', 'desi food', 'BBQ and karahi', 'sweets and bakers'],
    suffixes: ['Restaurant', 'Cafe', 'Dhaba', 'Bakers', 'Kitchen', 'Food Point', 'BBQ', 'Sweets'],
    sells: ['products', 'services'], staff: [6, 80],
    p: { stock: 0.9, buys: 0.95, manufactures: 0, pos: 0.93, credit: 0.15, projects: 0.02, afterSales: 0.02, tax: 0.6 },
    channels: [['online', 0.45]],
    primaryKind: 'store',
    pains: ['wastage', 'billing_slow', 'accounts_mess', 'stock_wrong'],
    uoms: ['crate', 'sack', 'box'],
  },
  distribution: {
    businessType: 'distribution',
    industries: ['distribution', 'FMCG distribution', 'beverage distribution', 'pharmaceutical distribution', 'telecom distribution', 'building materials distribution'],
    suffixes: ['Distributors', 'Distribution', 'Agency House', 'Marketing', 'Beverages', 'Distributors and Company'],
    sells: ['products'], staff: [8, 90],
    p: { stock: 0.97, buys: 0.98, manufactures: 0, pos: 0.1, credit: 0.88, projects: 0.02, afterSales: 0.08, tax: 0.8 },
    channels: [['distributors', 0.9], ['wholesale', 0.6], ['online', 0.05]],
    primaryKind: 'warehouse',
    pains: ['delivery', 'credit_tracking', 'late_payment', 'stock_wrong', 'accounts_mess', 'payroll_manual'],
    uoms: ['carton', 'crate', 'pallet', 'pack'],
  },
  'construction contractor': {
    businessType: 'construction',
    industries: ['construction', 'building construction', 'road and infrastructure', 'electrical contracting', 'plumbing and HVAC contracting', 'interior fit-out'],
    suffixes: ['Builders', 'Construction', 'Contractors', 'Developers', 'Engineering', 'Associates'],
    sells: ['services'], sellsBothP: 0.2, staff: [10, 250],
    p: { stock: 0.75, buys: 0.95, manufactures: 0, pos: 0.02, credit: 0.65, projects: 0.95, afterSales: 0.3, tax: 0.8 },
    channels: [['contracts', 0.95]],
    primaryKind: 'office',
    pains: ['site_leakage', 'profit_unknown', 'late_payment', 'accounts_mess', 'followup', 'payroll_manual'],
    uoms: ['bag', 'bundle', 'drum'],
  },
  'services agency': {
    businessType: 'services',
    industries: ['business services', 'digital marketing', 'software services', 'accounting services', 'salon and grooming', 'clinic and diagnostics', 'repair and maintenance services', 'design studio', 'logistics services'],
    suffixes: ['Services', 'Consultants', 'Solutions', 'Agency', 'Studio', 'Salon', 'Clinic', 'Software'],
    sells: ['services'], staff: [3, 60],
    p: { stock: 0.08, buys: 0.35, manufactures: 0, pos: 0.1, credit: 0.45, projects: 0.45, afterSales: 0.35, tax: 0.65 },
    channels: [['contracts', 0.55], ['online', 0.35]],
    primaryKind: 'office',
    pains: ['followup', 'late_payment', 'accounts_mess', 'billing_slow', 'profit_unknown', 'payroll_manual'],
    uoms: [],
  },
  'auto parts': {
    businessType: 'retail',
    industries: ['auto parts', 'motorcycle parts', 'truck and bus parts', 'tractor parts', 'auto electrical parts'],
    suffixes: ['Auto Parts', 'Spare Parts', 'Motors', 'Auto Zone', 'Parts House'],
    sells: ['products'], staff: [3, 35],
    p: { stock: 0.98, buys: 0.98, manufactures: 0, pos: 0.9, credit: 0.5, projects: 0.02, afterSales: 0.4, tax: 0.6 },
    channels: [['wholesale', 0.35], ['online', 0.15]],
    primaryKind: 'store',
    pains: ['stock_wrong', 'credit_tracking', 'billing_slow', 'followup', 'accounts_mess'],
    uoms: ['box', 'carton', 'pack'],
  },
  furniture: {
    businessType: 'manufacturing',
    industries: ['furniture', 'home furniture', 'office furniture', 'sofa and upholstery', 'wooden doors and cabinets'],
    suffixes: ['Furniture', 'Furnishers', 'Wood Works', 'Interiors', 'Sofa House'],
    sells: ['products'], sellsBothP: 0.15, staff: [4, 70],
    p: { stock: 0.95, buys: 0.95, manufactures: 0.55, pos: 0.55, credit: 0.45, projects: 0.25, afterSales: 0.35, tax: 0.65 },
    channels: [['online', 0.3], ['contracts', 0.2], ['wholesale', 0.15]],
    primaryKind: 'store',
    preferredCities: ['Gujrat', 'Lahore', 'Karachi', 'Chiniot', 'Rawalpindi'],
    pains: ['followup', 'wastage', 'late_payment', 'stock_wrong', 'delivery'],
    uoms: ['bundle', 'roll', 'pack'],
  },
};

// --- Seed business types (data/seeds/business-types.json, 464 entries) ----
// Builder rows sample seeds, not just the 12 onboarding labels. Each seed
// maps to a coarse training category (used for stratified splitting) and to
// the nearest base label whose TypeConfig drives flag probabilities.
// Mapping (documented in data/seeds/README.md):
//   business_type pharmacy/distribution/restaurant/construction/
//     wholesale_trading/services -> pharmacy/distribution/restaurant/
//     construction contractor/wholesale/services agency
//   retail -> auto parts when the name is vehicle-parts trade, else retail
//   manufacturing -> textile mill / garment / food processing / furniture
//     by industry group, else other manufacturing
//   other -> agriculture and livestock (farm/orchard/livestock/fishery),
//     primary production (mining/quarry/extraction), other manufacturing
//     (recycling), garment (home stitching), auto parts (vehicle workshop),
//     else other trade (import/online/franchise/petrol/trading)
export interface SeedBusinessType {
  seed_id: string;
  name: string;
  business_type: BusinessProfile['business_type'];
  industry: string;
  typical_processes: string[];
  typical_modules_hint: string[];
  provenance: string;
  source_note: string;
}
export const SEED_BUSINESS_TYPES = seedData as unknown as SeedBusinessType[];

export type SeedCategory = BusinessTypeLabel
  | 'other manufacturing' | 'agriculture and livestock'
  | 'primary production' | 'other trade';

export function seedCategory(seed: SeedBusinessType): SeedCategory {
  const n = seed.name.toLowerCase();
  const ind = seed.industry.toLowerCase();
  switch (seed.business_type) {
    case 'pharmacy': return 'pharmacy';
    case 'distribution': return 'distribution';
    case 'restaurant': return 'restaurant';
    case 'construction': return 'construction contractor';
    case 'wholesale_trading': return 'wholesale';
    case 'services': return 'services agency';
    case 'retail':
      return /auto|tyre|battery|motorcycle|tractor|spare|vehicle parts/.test(n)
        ? 'auto parts' : 'retail';
    case 'manufacturing':
      if (ind.includes('textile')) return 'textile mill';
      if (ind.includes('apparel') || ind.includes('leather')) return 'garment';
      if (ind.includes('food') || ind.includes('agro')) return 'food processing';
      if (ind.includes('wood')) return 'furniture';
      return 'other manufacturing';
    default: // other
      if (/farm|orchard|livestock|dairy|poultry|fish|shrimp|trout|honey|quail|goat|sheep|nursery|mushroom|olive|apple/.test(n)) {
        return 'agriculture and livestock';
      }
      if (/mining|quarry|extraction|gemstone|silica|salt/.test(n)) return 'primary production';
      if (n.includes('recycling')) return 'other manufacturing';
      if (n.includes('stitching')) return 'garment';
      if (n.includes('workshop')) return 'auto parts';
      return 'other trade';
  }
}

/** Base TypeConfig label for a seed category (onboarding labels only). */
const CATEGORY_BASE_LABEL: Record<SeedCategory, BusinessTypeLabel> = {
  retail: 'retail', pharmacy: 'pharmacy', wholesale: 'wholesale',
  'textile mill': 'textile mill', garment: 'garment',
  'food processing': 'food processing', restaurant: 'restaurant',
  distribution: 'distribution', 'construction contractor': 'construction contractor',
  'services agency': 'services agency', 'auto parts': 'auto parts',
  furniture: 'furniture', 'other manufacturing': 'garment',
  'agriculture and livestock': 'food processing',
  'primary production': 'construction contractor', 'other trade': 'wholesale',
};

/** Categories that plausibly operate in the Gulf (expat SME trades). */
export const GULF_CATEGORIES: ReadonlySet<string> = new Set([
  'retail', 'pharmacy', 'wholesale', 'restaurant', 'distribution',
  'construction contractor', 'services agency', 'auto parts', 'other trade',
  'furniture', 'garment',
]);

/**
 * Plausibility rules (v2 stream C): climate/location-type constraints the
 * sampler used to ignore (trout farm in hot Sukkur/Karachi, mushroom farm
 * addressed in Raja Bazaar). Seed trades with a real geography are
 * restricted to plausible cities; farms/mines/factories/warehouses are
 * never addressed inside a dense bazaar area.
 */
export interface SeedCityRule { match: RegExp; cities: string[]; why: string }
export const SEED_CITY_RULES: SeedCityRule[] = [
  { match: /trout/i, cities: ['Gilgit', 'Abbottabad', 'Mansehra', 'Mingora', 'Muzaffarabad'], why: 'trout need cold northern water' },
  { match: /apple orchard/i, cities: ['Quetta', 'Gilgit', 'Mingora', 'Abbottabad', 'Mansehra', 'Muzaffarabad'], why: 'apples need chill hours' },
  { match: /shrimp/i, cities: ['Karachi', 'Hyderabad'], why: 'shrimp farming is coastal Sindh' },
  { match: /fishing boat|fish meal/i, cities: ['Karachi'], why: 'sea fishing / fish meal is coastal' },
  { match: /date palm/i, cities: ['Sukkur', 'Khairpur', 'Multan', 'Bahawalpur', 'Rahim Yar Khan', 'Dera Ghazi Khan'], why: 'date belt is Sindh/south Punjab' },
  { match: /mango orchard/i, cities: ['Multan', 'Rahim Yar Khan', 'Hyderabad', 'Mirpurkhas', 'Bahawalpur', 'Khanewal'], why: 'mango belt' },
  { match: /olive/i, cities: ['Attock', 'Chakwal', 'Islamabad', 'Rawalpindi', 'Peshawar', 'Mardan'], why: 'olive is Potohar/KP' },
  { match: /salt mining|rock salt/i, cities: ['Jhelum', 'Chakwal', 'Khushab'], why: 'rock salt range' },
  { match: /coal mining/i, cities: ['Quetta', 'Sukkur', 'Jacobabad', 'Khairpur'], why: 'coal fields Balochistan/Sindh' },
  { match: /marble quarry/i, cities: ['Mardan', 'Peshawar', 'Mingora', 'Abbottabad', 'Mansehra', 'Haripur'], why: 'KP marble belt' },
  { match: /gemstone/i, cities: ['Gilgit', 'Mingora', 'Peshawar', 'Muzaffarabad'], why: 'gemstone north/KP' },
  { match: /silica sand/i, cities: ['Hyderabad', 'Sukkur', 'Khairpur'], why: 'silica sand Sindh' },
  { match: /sugarcane farm/i, cities: ['Faisalabad', 'Rahim Yar Khan', 'Multan', 'Hyderabad', 'Mirpurkhas', 'Nawabshah', 'Sargodha', 'Jhang'], why: 'sugarcane belt' },
  { match: /wheat and cotton farm/i, cities: ['Multan', 'Bahawalpur', 'Rahim Yar Khan', 'Hyderabad', 'Sukkur', 'Khanewal', 'Vehari'], why: 'cotton belt' },
];
export const seedCityRule = (seedName: string): SeedCityRule | undefined =>
  SEED_CITY_RULES.find((r) => r.match.test(seedName));

/** Dense bazaar/market areas: a shop belongs here, a farm/mine/plant not. */
export const BAZAAR_AREAS: ReadonlySet<string> = new Set([
  'Raja Bazaar', 'Shah Alam', 'Hall Road', 'Brandreth Road', 'Namak Mandi',
  'Supply Bazaar', 'Main Bazaar', 'Ichhra', 'Saddar',
]);
export function areaAllowedFor(category: string, kind: string, area: string): boolean {
  if (!BAZAAR_AREAS.has(area)) return true;
  if (category === 'agriculture and livestock' || category === 'primary production') return false;
  return kind === 'store' || kind === 'office';
}

/**
 * Pain-point plausibility (v2 stream C): problem phrases must match the
 * business and its size — no "expired stock on the shelf" for a 3-person
 * sheep farm, no handmade salary sheet for a 3-person team, no billing
 * queue without a counter.
 */
export interface PainRule { categories?: string[]; minStaff?: number }
export const PAIN_RULES: Record<string, PainRule> = {
  expiry: { categories: ['pharmacy', 'retail', 'food processing', 'restaurant', 'distribution', 'wholesale', 'other trade'] },
  wastage: { categories: ['textile mill', 'garment', 'food processing', 'restaurant', 'furniture', 'other manufacturing'] },
  site_leakage: { categories: ['construction contractor', 'primary production'] },
  delivery: { categories: ['distribution', 'wholesale', 'food processing', 'other trade', 'furniture', 'retail'] },
  billing_slow: { categories: ['retail', 'pharmacy', 'restaurant', 'auto parts', 'services agency', 'furniture', 'other trade'] },
  payroll_manual: { minStaff: 6 },
  stock_wrong: { categories: ['retail', 'pharmacy', 'wholesale', 'textile mill', 'garment', 'food processing', 'restaurant', 'distribution', 'auto parts', 'furniture', 'other manufacturing', 'other trade', 'construction contractor'] },
};
export function painAllowedFor(key: string, category: string, staff: number): boolean {
  const rule = PAIN_RULES[key];
  if (!rule) return true;
  if (rule.categories && !rule.categories.includes(category)) return false;
  if (rule.minStaff && staff < rule.minStaff) return false;
  return true;
}

function cfgForSeed(seed: SeedBusinessType): { cfg: TypeConfig; label: BusinessTypeLabel; category: SeedCategory } {
  const category = seedCategory(seed);
  const label = CATEGORY_BASE_LABEL[category];
  const base = TYPES[label];
  const hint = new Set(seed.typical_modules_hint);
  const cfg: TypeConfig = {
    ...base,
    businessType: seed.business_type,
    industries: [seed.name.slice(0, 60)],
    sells: seed.business_type === 'services' ? ['services']
      : seed.business_type === 'restaurant' ? ['products', 'services']
      : category === 'construction contractor' ? ['services'] : ['products'],
    sellsBothP: category === 'construction contractor' ? 0.2 : base.sellsBothP,
    primaryKind: seed.business_type === 'manufacturing' ? 'factory'
      : seed.business_type === 'services' || seed.business_type === 'construction' ? 'office'
      : seed.business_type === 'wholesale_trading' || seed.business_type === 'distribution' ? 'warehouse'
      : base.primaryKind,
    p: {
      ...base.p,
      stock: hint.has('inventory') ? Math.max(base.p.stock, 0.9) : Math.min(base.p.stock, 0.25),
      buys: hint.has('purchasing') ? Math.max(base.p.buys, 0.9) : Math.min(base.p.buys, 0.35),
      manufactures: hint.has('manufacturing')
        ? (seed.business_type === 'manufacturing' ? 0.92 : 0.15)
        : Math.min(base.p.manufactures, 0.05),
      pos: hint.has('pos') ? Math.max(base.p.pos, 0.8) : Math.min(base.p.pos, 0.2),
      projects: hint.has('projects') ? Math.max(base.p.projects, 0.65) : Math.min(base.p.projects, 0.1),
      afterSales: hint.has('service') ? Math.max(base.p.afterSales, 0.45) : base.p.afterSales,
    },
  };
  if (category === 'agriculture and livestock') {
    cfg.staff = [3, 60];
    cfg.p.pos = Math.min(cfg.p.pos, 0.08);
    cfg.primaryKind = 'warehouse';
    // Farm problems are accounts/credit/profit, not shelf expiry or
    // cutting wastage (base label food processing carried those).
    cfg.pains = ['accounts_mess', 'profit_unknown', 'late_payment', 'credit_tracking', 'payroll_manual'];
  }
  if (category === 'primary production') {
    cfg.staff = [10, 150];
    cfg.p.pos = 0.02;
    cfg.pains = ['accounts_mess', 'profit_unknown', 'late_payment', 'site_leakage', 'payroll_manual'];
  }
  return { cfg, label, category };
}

export interface UomFact { name: string; base: string; factor: number }

export interface GeneratedProfile {
  profile: BusinessProfile;
  label: BusinessTypeLabel;
  /** Coarse training category (seed category, or the label when no seed). */
  category: string;
  seed?: SeedBusinessType;
  city: CityInfo;
  painKeys: string[];
  creditTermsDays?: number;
  approvalThreshold?: number;
  uoms: UomFact[];
}

export interface ProfileOptions {
  language: Language;
  label?: BusinessTypeLabel;
  /** Onboarding: restrict to cities the extractor knows by name. */
  knownCityOnly?: boolean;
  /** Onboarding: keep every location in the home city (city-slot safety). */
  sameCityLocations?: boolean;
  /** Builder: drop each optional flag with this probability (inference
   *  variety: builder questions / dependency closure then do real work). */
  omitOptionalP?: number;
  /** Builder only: allow a small manufactures=true share outside
   *  manufacturing types. Onboarding must not (the extractor's
   *  manufacture keywords also flip business_type). */
  allowManufacturesOutside?: boolean;
  /** Builder: generate for this seed business type (464-seed sampling). */
  seed?: SeedBusinessType;
  /** Builder: false keeps the business in Pakistan (e.g. agriculture). */
  gulfAllowed?: boolean;
}

const fmt = (n: number) => n.toLocaleString('en-US');

function pickCity(rng: Rng, cfg: TypeConfig, knownOnly: boolean, gulfAllowed = true): CityInfo {
  const gulf = gulfAllowed && chance(rng, 0.08);
  let pool = CITIES.filter((c) => (gulf ? c.country !== 'PK' : c.country === 'PK')
    && (!knownOnly || c.known));
  if (!pool.length) pool = CITIES.filter((c) => c.known);
  const weighted = pool.map((c) => ({
    c,
    w: c.weight * (cfg.preferredCities?.includes(c.name) ? 3 : 1),
  }));
  const total = weighted.reduce((s, x) => s + x.w, 0);
  let r = rng() * total;
  for (const x of weighted) { r -= x.w; if (r <= 0) return x.c; }
  return weighted[weighted.length - 1].c;
}

/**
 * Trade-aware name suffixes (v2 stream C). The suffix used to come from the
 * coarse base label, so a fridge-assembly seed (base: garment) was named
 * "Bashir Apparel" and a meat shop "Khyber and Sadiq Electronics" — the
 * name contradicted the trade in most trade-word names. Now the suffix is
 * chosen from the actual trade text (seed name, or the label industry):
 * a trade word is emitted only when the trade itself matches it, and
 * otherwise a trade-neutral suffix is used, which cannot contradict
 * anything. Ordered specific-first; first match wins.
 *
 * v3 stream A: substring traps closed (fabricator/attar/bhatta/parlour/
 * canteen), wholesale/distribution beats product words (a fabric trader
 * is "Traders", not "Textile Mills"), retail cloth is not a mill, and
 * generic fallbacks claim only Store/Services — never General Store,
 * Agency or Studio for an arbitrary shop or agency.
 */
const TRADE_SUFFIX_RULES: [RegExp, string[]][] = [
  // --- Substring traps and hyper-specific trades first. A bare substring
  // match used to name UPVC window fabricators "Textile Mills" (fabric in
  // fabricator), perfume (attar) shops and brick kilns (bhatta) "Flour
  // Mills" (atta), ice-cream parlours "Beauty Parlour", and hospital
  // canteens "Diagnostics". Word boundaries + specific rules prevent that.
  [/signboard|flex fabrication/i, ['Signs', 'Printers', 'Fabricators']],
  [/upvc/i, ['UPVC', 'Windows']],
  [/aluminium windows|aluminium doors/i, ['Aluminium', 'Windows']],
  [/steel doors|steel windows/i, ['Steel', 'Doors', 'Windows']],
  [/iron gate|grill fabricator/i, ['Fabricators', 'Steel', 'Engineering']],
  [/fabricator|fabrication/i, ['Fabricators', 'Engineering', 'Works']],
  [/perfume|attar/i, ['Perfumes', 'Attar', 'Fragrances']],
  [/bricks kiln|brick kiln|bhatta/i, ['Bricks', 'Brick Kiln']],
  [/ice cream/i, ['Ice Cream']],
  [/mithai|sweet shop|sweets/i, ['Sweets', 'Mithai']],
  [/internet cafe/i, ['Internet', 'Computers']],
  [/tent and catering|dj and sound/i, ['Rentals', 'Events', 'Services']],
  [/crane rental|forklift rental|equipment rental/i, ['Rentals', 'Services']],
  [/canteen|catering/i, ['Catering', 'Kitchen', 'Foods']],
  [/seed cleaning|cotton seed/i, ['Seeds', 'Agro']],
  [/household cleaning products/i, ['Distributors', 'Distribution']],
  [/security agency|security services|security guard/i, ['Security', 'Security Services']],
  [/cctv/i, ['CCTV', 'Security', 'Electronics']],
  [/textile machinery|machinery parts/i, ['Machinery', 'Parts', 'Engineering']],
  [/dyes|textile chemicals/i, ['Dyes', 'Chemicals']],
  [/lubricating oil/i, ['Lubricants', 'Oils', 'Chemicals']],
  [/pesticide/i, ['Pesticides', 'Chemicals', 'Agro']],
  [/pet food|pet supplies/i, ['Pets', 'Pet Food', 'Store']],
  [/medical equipment|surgical supplies|mobility aids|wheelchair/i,
    ['Medical', 'Surgical', 'Healthcare']],
  [/surgical instruments/i, ['Surgical Instruments', 'Instruments']],
  [/pharmaceutical manufacturing|pharma manufacturing/i,
    ['Pharma', 'Pharmaceuticals', 'Laboratories']],
  [/herbal medicines manufacturing/i, ['Herbal', 'Pharma', 'Laboratories']],
  [/cng\/lpg conversion|conversion workshop/i, ['Motors', 'Auto Workshop', 'Workshop']],
  [/lpg distributor|lpg dealer/i, ['Gas', 'Distributors']],
  [/cng station/i, ['CNG', 'Filling Station']],
  [/petrol pump|filling station/i, ['Filling Station', 'Petrol Pump']],
  [/egg\b/i, ['Egg Centre', 'Eggs', 'Poultry']],
  // --- Wholesale / distribution / trading: the trader suffix is the
  // correct name whatever the goods (fabric, electronics, furniture,
  // coal, scrap), so this beats every product-specific rule below.
  [/distribution|distributors?\b|agency house/i, ['Distributors', 'Distribution']],
  [/commission agent|commission agency|indenting/i, ['Commission Agents', 'Traders', 'Trading']],
  [/wholesale|wholesaler|trading|traders?\b|dealer|import\b/i,
    ['Traders', 'Trading', 'Enterprises', 'Trading Company']],
  // --- Health: clinics are not pharmacies, diagnostics is not a GP.
  [/dental/i, ['Dental Clinic', 'Clinic']],
  [/eye clinic/i, ['Eye Clinic', 'Clinic']],
  [/physiotherapy/i, ['Physiotherapy', 'Clinic']],
  [/veterinary/i, ['Veterinary Clinic', 'Clinic']],
  [/diagnostic|mri|ct scan/i, ['Diagnostics', 'Laboratory']],
  [/blood bank/i, ['Blood Bank', 'Laboratory']],
  [/pharmacy|medical store|chemist|herbal|unani|homeopathic|medicine shop|medicines\b/i,
    ['Pharmacy', 'Medical Store', 'Chemist', 'Medical Hall', 'Medicose']],
  [/hospital/i, ['Hospital', 'Medical Centre']],
  [/clinic/i, ['Clinic', 'Medical Centre']],
  [/ambulance/i, ['Ambulance', 'Services']],
  [/vaccination|rehabilitation|old age/i, ['Care', 'Centre', 'Healthcare']],
  // --- Food service and food making.
  [/meat shop|butcher|beef|mutton/i, ['Meat Shop', 'Meat House']],
  [/chicken broast|broast/i, ['Broast', 'Food Point']],
  [/shawarma/i, ['Shawarma', 'Fast Food', 'Food Point']],
  [/pizza/i, ['Pizza', 'Fast Food', 'Food Point']],
  [/biryani|pulao/i, ['Biryani', 'Restaurant', 'Food Point']],
  [/bbq|karahi/i, ['BBQ', 'Restaurant', 'Food Point']],
  [/dhaba|truck hotel/i, ['Dhaba', 'Restaurant']],
  [/samosa|pakora|nashta|breakfast/i, ['Food Point', 'Snacks', 'Restaurant']],
  [/paan/i, ['Paan', 'Refreshments', 'Store']],
  [/cloud kitchen/i, ['Kitchen', 'Foods', 'Restaurant']],
  [/bakery|bakers|bread manufacturing/i, ['Bakers', 'Bakery']],
  [/coffee shop|\bcafe\b/i, ['Cafe', 'Coffee']],
  [/restaurant|desi food|fast food|franchise outlet \(food\)/i,
    ['Restaurant', 'Kitchen', 'Food Point']],
  [/poultry feed|feed mill/i, ['Feeds', 'Feed Mills']],
  [/flour and grain/i, ['Grain', 'Flour', 'Store']],
  [/flour mill|flour milling|atta chakki|semolina|maida/i, ['Flour Mills', 'Foods']],
  [/rice mill|rice processing/i, ['Rice Mills', 'Foods']],
  [/edible oil|ghee|cooking oil|oil expeller/i, ['Edible Oils', 'Oil Mills', 'Foods']],
  [/spices|masala/i, ['Spices', 'Foods']],
  [/biscuit|snacks|chips|noodles|pasta|frozen food|pickle|chutney|dates processing|dry fruit packing|coffee roasting|\bgur\b|jaggery|salt processing|food processing|dairy processing|preserved food/i,
    ['Foods', 'Food Industries', 'Food Products']],
  [/dry fruits|nuts retail/i, ['Dry Fruits', 'Store']],
  [/fruit and vegetable/i, ['Fresh Foods', 'Store']],
  [/fruit grading/i, ['Agro', 'Farms', 'Packing']],
  [/ice factory/i, ['Ice Factory']],
  [/mineral water/i, ['Mineral Water', 'Water']],
  // --- Agriculture, livestock, fishing.
  [/trout|inland fish|shrimp/i, ['Fisheries', 'Fish Farm']],
  [/fish meal|fish oil/i, ['Fish Meal', 'Fisheries']],
  [/fish processing|fishing boat/i, ['Fisheries', 'Seafood']],
  [/fish retail/i, ['Fish', 'Seafood', 'Store']],
  [/dairy farm/i, ['Dairy Farm', 'Dairy']],
  [/milk collection|milk chilling/i, ['Dairy', 'Milk']],
  [/poultry|quail/i, ['Poultry Farms', 'Poultry']],
  [/honey|apiary/i, ['Honey', 'Apiary']],
  [/nursery plants/i, ['Nursery', 'Plants']],
  [/mushroom/i, ['Mushroom Farm', 'Farms']],
  [/orchard|mango|olive|apple|date palm/i, ['Orchards', 'Farms', 'Agro Farms']],
  [/goat|sheep|livestock/i, ['Livestock', 'Farms', 'Agro Farms']],
  [/cut flower/i, ['Flowers', 'Farms']],
  [/florist|flower shop/i, ['Florist', 'Flowers']],
  [/\bfarm\b|farming|vegetable farm|wheat|cotton farm|sugarcane|onion|fodder|high tunnel/i,
    ['Farms', 'Agro Farms', 'Farm']],
  [/fertiliser|fertilizer|seed depot|agriculture inputs/i, ['Agro', 'Seeds', 'Fertilizers']],
  [/tractor hire|thresher|spray service/i, ['Agro', 'Services']],
  // --- Textiles and garments: retail cloth is not a mill, stitching is
  // not weaving, ginning is not weaving either.
  [/carpet|rug weaving|durree|flooring and carpets/i, ['Carpets', 'Rugs']],
  [/socks|hosiery/i, ['Hosiery', 'Socks']],
  [/towel/i, ['Towels', 'Textiles']],
  [/cotton ginning/i, ['Ginning', 'Cotton', 'Textiles']],
  [/canvas tarpaulin/i, ['Canvas', 'Tarpaulin', 'Textiles']],
  [/bedding|home textiles/i, ['Textiles', 'Bedding', 'Store']],
  [/curtain|upholstery fabric/i, ['Fabrics', 'Curtains', 'Upholstery']],
  [/fabric screen printing/i, ['Printers', 'Textiles', 'Fabrics']],
  [/spinning/i, ['Spinning Mills', 'Textiles']],
  [/weaving|power-loom/i, ['Weaving Mills', 'Textiles', 'Fabrics']],
  [/denim fabric|denim manufacturing/i, ['Textiles', 'Fabrics', 'Denim']],
  [/textile|fabric\b|yarn|loom/i, ['Textiles', 'Textile Mills', 'Fabrics']],
  [/tailor/i, ['Tailors', 'Clothing', 'Boutique']],
  [/school uniforms retail|uniforms retail/i, ['Uniforms', 'Clothing', 'Store']],
  [/sports uniforms|sports kits/i, ['Sports', 'Uniforms', 'Clothing']],
  [/clothing retail|garments outlet|cloth retail|clothing retail store/i,
    ['Clothing', 'Apparel', 'Garments', 'Store']],
  [/garment|apparel|clothing|knitwear|uniform|sportswear|stitching|boutique|fashion outlet|jeans|undergarments|shalwar kameez|workwear/i,
    ['Garments', 'Apparel', 'Clothing', 'Garment Industries']],
  [/leather tannery/i, ['Leather', 'Tannery']],
  [/bags and wallets|belts|leather accessories/i, ['Leather', 'Leather Goods']],
  [/leather|footwear|shoes|chappal|sandal/i, ['Leather', 'Footwear', 'Shoes']],
  // --- Vehicles and repair.
  [/used car|car showroom/i, ['Motors', 'Cars', 'Auto']],
  [/rent-a-car/i, ['Rent a Car', 'Motors']],
  [/car accessories/i, ['Auto Accessories', 'Auto Parts', 'Store']],
  [/bicycle/i, ['Bicycles', 'Cycles', 'Store']],
  [/tyre puncture|tyre alignment|tyres retreading|tyre retreading/i,
    ['Tyres', 'Auto Workshop', 'Workshop']],
  [/auto parts|spare parts|motorcycle parts|truck and bus parts|tractor parts|auto electrical/i,
    ['Auto Parts', 'Spare Parts', 'Parts House']],
  [/motorcycle repair|car repair|diesel engine|heavy truck repair|rickshaw repair|vehicle workshop|car ac repair/i,
    ['Motors', 'Auto Workshop', 'Workshop']],
  [/tractor trolley/i, ['Tractors', 'Engineering', 'Works']],
  [/mobile phone repair|mobile repair/i, ['Mobile', 'Cellular', 'Workshop']],
  [/easypaisa|jazzcash/i, ['Mobile', 'Payments', 'Services']],
  [/payment services agent|pos \/ payment/i, ['Payments', 'Services']],
  [/mobile accessories|mobile franchise|telecom retail/i, ['Mobile', 'Electronics']],
  [/school van/i, ['Logistics', 'Transport']],
  [/driving school|driving training|driving institute/i, ['Driving School', 'Driving Institute']],
  [/sports academy/i, ['Sports Academy', 'Academy']],
  [/dance and music academy/i, ['Academy', 'Music']],
  [/beautician training/i, ['Beauty Institute', 'Academy', 'Institute']],
  [/montessori|kindergarten|preschool/i, ['Montessori', 'School', 'Kindergarten']],
  [/private school|special education school/i, ['School', 'Academy']],
  [/school|academy|coaching|teaching|education|institute|tuition|tutoring/i,
    ['Academy', 'Institute', 'School']],
  [/computer typing|composing/i, ['Computers', 'Typing', 'Services']],
  [/computer networking/i, ['Computers', 'Networking', 'Solutions']],
  [/computer|laptop/i, ['Computers', 'Electronics']],
  [/internet service provider/i, ['Internet', 'Telecom', 'Solutions']],
  [/solar installation|solar system/i, ['Solar', 'Engineering', 'Services']],
  [/home automation/i, ['Automation', 'Electronics', 'Solutions']],
  [/led bulb|led bulbs|lights assembling/i, ['LED', 'Lights', 'Electronics']],
  [/switches and sockets/i, ['Electricals', 'Electronics']],
  [/ceiling fans|fans manufacturing/i, ['Fans', 'Electronics', 'Electricals']],
  [/chargers|power banks/i, ['Electronics', 'Mobile Accessories']],
  [/electronic toys/i, ['Toys', 'Electronics']],
  [/batteries manufacturing|battery shop/i, ['Batteries', 'Electronics']],
  [/refrigerator|air conditioner|fridge|washing machine|home appliances|electronics|electrical|appliance/i,
    ['Electronics', 'Electricals', 'Appliances']],
  [/water heaters|geyser/i, ['Appliances', 'Electronics', 'Heaters']],
  [/generators|generator/i, ['Generators', 'Electronics', 'Engineering']],
  [/transformer/i, ['Transformers', 'Electricals', 'Engineering']],
  [/pumps/i, ['Pumps', 'Engineering', 'Works']],
  [/water purifier/i, ['Water', 'Purifiers', 'Store']],
  [/sewing machines/i, ['Sewing Machines', 'Machines', 'Store']],
  [/musical instruments/i, ['Music', 'Instruments', 'Store']],
  // --- Furniture, wood, interiors.
  [/sofa|upholstery/i, ['Sofa House', 'Furniture', 'Upholstery']],
  [/kitchen cabinets/i, ['Cabinets', 'Interiors', 'Furniture']],
  [/wooden doors/i, ['Wood Works', 'Doors', 'Cabinets', 'Furniture']],
  [/plastic furniture/i, ['Furniture', 'Furnishers', 'Plastic']],
  [/foam and mattress|mattress/i, ['Foam', 'Mattress', 'Furniture']],
  [/foam sheets/i, ['Foam', 'Packing', 'Plastics']],
  [/saw mill|timber/i, ['Timber', 'Wood', 'Saw Mills']],
  [/wooden packing crates/i, ['Wood', 'Packing', 'Crates']],
  [/pencil/i, ['Pencils', 'Stationery']],
  [/furniture repair/i, ['Furniture', 'Workshop', 'Services']],
  [/furniture|furnishers|wood works|wooden furniture|charpai|cane and bamboo/i,
    ['Furniture', 'Furnishers', 'Wood Works']],
  [/interior/i, ['Interiors', 'Contractors']],
  [/carpenter/i, ['Wood Works', 'Contractors', 'Services']],
  [/woodwork|joinery/i, ['Wood Works', 'Interiors', 'Contractors']],
  // --- Construction and building materials.
  [/real estate developer|housing scheme/i, ['Developers', 'Builders', 'Construction']],
  [/architectural design|architectural consultancy/i, ['Studio', 'Designs', 'Consultants', 'Architects']],
  [/structural engineering/i, ['Consultants', 'Engineering']],
  [/surveying|land measurement/i, ['Surveyors', 'Consultants', 'Services']],
  [/road construction|road and infrastructure/i, ['Construction', 'Contractors']],
  [/general building|commercial building/i, ['Builders', 'Construction', 'Contractors']],
  [/building construction|^construction$/i,
    ['Builders', 'Construction', 'Contractors', 'Developers']],
  [/electrical contractor|electrical contracting/i, ['Electricals', 'Contractors', 'Engineering']],
  [/hvac/i, ['HVAC', 'Engineering', 'Contractors']],
  [/plumbing supplies/i, ['Sanitary', 'Hardware', 'Plumbing']],
  [/plumber|plumbing/i, ['Plumbing', 'Contractors', 'Services']],
  [/painting team|house painting/i, ['Paints', 'Contractors']],
  [/mason|plastering/i, ['Contractors', 'Associates']],
  [/sewerage|drainage|water supply pipeline|earthwork|excavation|piling|false ceiling|waterproofing|fire fighting|demolition|scaffolding|labour contractor|manpower supply/i,
    ['Contractors', 'Engineering', 'Associates']],
  [/precast concrete/i, ['Concrete', 'Building Materials']],
  [/tiles and pavers|ceramic tiles|roof tiles/i, ['Tiles', 'Building Materials']],
  [/sanitary ware/i, ['Sanitary', 'Tiles']],
  [/building materials/i, ['Building Materials', 'Hardware']],
  [/cement and steel/i, ['Cement', 'Steel', 'Building Materials']],
  [/hardware/i, ['Hardware', 'Tools']],
  [/paint manufacturing/i, ['Paints', 'Chemicals']],
  [/paint shop|paints/i, ['Paints', 'Hardware']],
  // --- Metal, plastic, stone, chemicals, paper.
  [/steel re-rolling|galvanised sheet|steel\b/i, ['Steel', 'Metals', 'Engineering']],
  [/foundry|cast iron/i, ['Foundry', 'Metals', 'Works']],
  [/aluminium utensils/i, ['Aluminium', 'Metals', 'Utensils']],
  [/cutlery|hand tools|wire nails|barbed wire|chain-link|gas cylinder|weighbridge/i,
    ['Engineering', 'Works', 'Metals']],
  [/lathe|machining/i, ['Works', 'Workshop', 'Engineering']],
  [/recycling|scrap collection/i, ['Recycling', 'Scrap']],
  [/plastic/i, ['Plastics', 'Plastic']],
  [/rubber/i, ['Rubber', 'Tyres']],
  [/granite/i, ['Granite', 'Stone']],
  [/marble|onyx/i, ['Marble', 'Stone']],
  [/gemstone|lapidary/i, ['Gems', 'Gemstones']],
  [/coal mining/i, ['Mining', 'Minerals', 'Coal']],
  [/salt mining|rock salt/i, ['Salt', 'Minerals', 'Mining']],
  [/silica sand/i, ['Silica', 'Minerals', 'Stone']],
  [/sand and gravel/i, ['Sand', 'Gravel', 'Minerals', 'Stone']],
  [/mining|quarry/i, ['Minerals', 'Mining', 'Stone']],
  [/glass/i, ['Glass']],
  [/soap|detergent|cleaners unit/i, ['Soap', 'Detergents', 'Chemicals']],
  [/shampoo|cosmetics|personal care/i, ['Cosmetics', 'Beauty']],
  [/adhesives|glue/i, ['Adhesives', 'Chemicals']],
  [/candles/i, ['Candles', 'Consumer Goods']],
  [/match and fireworks|fireworks/i, ['Fireworks', 'Chemicals']],
  [/chemical/i, ['Chemicals']],
  [/cement/i, ['Cement']],
  [/printing press|newspaper printing/i, ['Printers', 'Press']],
  [/photo printing/i, ['Photo Lab', 'Printers', 'Studio']],
  [/photocopy/i, ['Printers', 'Photocopy', 'Services']],
  [/printing|printers/i, ['Printers', 'Printing']],
  [/notebooks|registers manufacturing/i, ['Stationery', 'Paper', 'Notebooks']],
  [/stationery|books/i, ['Stationery', 'Books']],
  [/corrugated|paper bags|disposable plates|thermocol|packaging|paper\b/i,
    ['Packaging', 'Paper', 'Boxes']],
  [/machinery/i, ['Machinery', 'Engineering']],
  // --- Retail shops with a specific trade: never "General Store".
  [/toys|gifts/i, ['Toys', 'Gifts', 'Store']],
  [/jewellery|jewelry|gold shop/i, ['Jewellers', 'Jewellery', 'Gold']],
  [/watch retail|watch shop/i, ['Watches', 'Store']],
  [/sports goods/i, ['Sports', 'Store']],
  [/kitchenware|crockery/i, ['Kitchenware', 'Crockery', 'Store']],
  [/departmental store/i, ['Departmental Store', 'Super Store', 'Mart']],
  [/supermarket|cash and carry/i, ['Super Store', 'Mart', 'Cash and Carry']],
  [/grocery|kiryana|general retail|general store|cigarette|pan shop/i,
    ['General Store', 'Super Store', 'Mart', 'Kiryana Store', 'Cash and Carry']],
  // --- Personal, professional and other services.
  [/salon|grooming|beauty parlour|mehndi/i, ['Salon', 'Beauty Parlour']],
  [/spa|massage/i, ['Spa', 'Wellness']],
  [/dry cleaners|laundry/i, ['Laundry', 'Dry Cleaners']],
  [/photography studio/i, ['Studio', 'Photography']],
  [/design studio|graphic/i, ['Studio', 'Designs']],
  [/fitness|gym/i, ['Fitness', 'Gym', 'Studio']],
  [/coworking/i, ['Coworking', 'Workspace']],
  [/gaming zone/i, ['Gaming', 'Games']],
  [/snooker/i, ['Snooker Club', 'Club']],
  [/swimming pool/i, ['Swimming Pool', 'Pool']],
  [/banquet|marriage hall|community hall/i, ['Banquet', 'Hall']],
  [/hostel/i, ['Hostel', 'Residences']],
  [/service apartments/i, ['Apartments', 'Residences']],
  [/motel/i, ['Motel', 'Inn', 'Hotel']],
  [/hotel/i, ['Hotel', 'Inn']],
  [/day care/i, ['Day Care', 'School']],
  [/pest control/i, ['Pest Control', 'Services']],
  [/car wash|car detailing/i, ['Car Wash', 'Auto', 'Services']],
  [/house shifting|movers/i, ['Movers', 'Logistics']],
  [/decoration|event planning|events/i, ['Events', 'Decor', 'Catering']],
  [/cleaning services|septic tank cleaning|cleaning company/i,
    ['Cleaning Services', 'Services']],
  [/repair and maintenance|repair service|repair shop|repair centre|repair center|workshop/i,
    ['Works', 'Workshop', 'Services']],
  [/software|web development|it software/i, ['Software', 'Solutions']],
  [/bpo|call center|call centre/i, ['BPO', 'Call Centre', 'Solutions']],
  [/data entry|translation/i, ['Services', 'Solutions']],
  [/hr recruitment|recruitment agency/i, ['Recruitment', 'HR', 'Consultants']],
  [/customs clearing|clearing agency/i, ['Clearing', 'Logistics', 'Agency']],
  [/facility management/i, ['Facility Management', 'Services']],
  [/social media marketing|digital marketing|direct marketing|real estate marketing|advertising|marketing agency|marketing service/i,
    ['Marketing', 'Media']],
  [/accounting|law firm|legal consultancy|consultancy|consultants|visa/i,
    ['Consultants', 'Associates']],
  [/tour operator|travel agency|tours/i, ['Travels', 'Tours']],
  [/courier/i, ['Courier', 'Logistics']],
  [/warehousing|storage service/i, ['Warehousing', 'Logistics', 'Storage']],
  [/refrigerated transport|oil tanker|goods transport|trucking|cargo|logistics|bus service|van \/ wagon|ride-hailing|school van|water bowser|water tanker|dumper|earth-moving fleet|loading and unloading/i,
    ['Logistics', 'Transport']],
  [/online store|e-commerce|social media selling/i, ['Online Store', 'Store']],
  // --- Generic fallbacks: a plain Store/Services claim only. Specific
  // trades above already matched; "General Store", "Agency" and "Studio"
  // are trade claims and must not be handed to arbitrary shops/agencies.
  [/retail|shop|store|outlet/i, ['Store']],
  [/services|agency|studio/i, ['Services', 'Solutions']],
];
/** Suffixes that make no trade claim, so they can never contradict one. */
export const NEUTRAL_SUFFIXES = [
  'Enterprises', 'and Company', 'Brothers', 'and Sons', 'Group',
] as const;

export function tradeSuffixesFor(tradeText: string): string[] | null {
  for (const [re, suffixes] of TRADE_SUFFIX_RULES) {
    if (re.test(tradeText)) return suffixes;
  }
  return null;
}

function businessName(rng: Rng, cfg: TypeConfig, tradeText?: string): string {
  const suffix = tradeText
    ? pick(rng, tradeSuffixesFor(tradeText) ?? [...NEUTRAL_SUFFIXES])
    : pick(rng, cfg.suffixes);
  const roll = rng();
  if (roll < 0.45) return `${pick(rng, NAME_PREFIX)} ${suffix}`;
  if (roll < 0.75) return `${pick(rng, NAME_PREFIX)} ${pick(rng, NAME_MIDDLE)} ${suffix}`;
  if (roll < 0.9) return `${pick(rng, NAME_PREFIX)} and ${pick(rng, NAME_PREFIX)} ${suffix}`;
  const long = `${pick(rng, NAME_PREFIX)} ${pick(rng, NAME_MIDDLE)} and ${pick(rng, NAME_MIDDLE)} ${suffix}`;
  // Onboarding name capture rejects names over six words.
  return long.split(' ').length <= 6 ? long : `${pick(rng, NAME_PREFIX)} ${suffix}`;
}

const UOM_DEFS: Record<string, { base: string; factors: number[]; templates: string[] }> = {
  bale: { base: 'kg', factors: [150, 160, 170, 180, 190, 200], templates: ['Cotton is bought in bales of {f} kg.', 'Raw cotton arrives in bales of {f} kg.', 'Ek gaanth {f} kilo ki hoti hai, kapas gaanthon mein aati hai.'] },
  carton: { base: 'pcs', factors: [12, 18, 24, 36, 48, 60], templates: ['Goods arrive in cartons of {f} pcs.', 'Packing is in cartons of {f} pcs.', 'Carton x{f} packing chalti hai.'] },
  dozen: { base: 'pcs', factors: [12], templates: ['Items are packed in dozens of 12 pcs.', 'Sale is by the dozen of 12 pcs.'] },
  sack: { base: 'kg', factors: [25, 40, 50], templates: ['Flour is bought in sacks of {f} kg.', 'Grain comes in sacks of {f} kg.'] },
  drum: { base: 'l', factors: [180, 200, 210], templates: ['Oil is stored in drums of {f} l.', 'Chemical drums of {f} l are used.'] },
  roll: { base: 'm', factors: [25, 30, 50, 100], templates: ['Fabric comes in rolls of {f} m.', 'Material is bought in rolls of {f} m.'] },
  bundle: { base: 'pcs', factors: [5, 10, 20, 25], templates: ['Pieces are tied in bundles of {f} pcs.', 'Packing is in bundles of {f} pcs.'] },
  box: { base: 'pcs', factors: [10, 20, 50, 100], templates: ['Small parts come in boxes of {f} pcs.'] },
  crate: { base: 'pcs', factors: [12, 24, 30], templates: ['Bottles move in crates of {f} pcs.'] },
  pack: { base: 'pcs', factors: [6, 10, 12], templates: ['Retail packs of {f} pcs are standard.'] },
  bag: { base: 'kg', factors: [25, 40, 50], templates: ['Cement and powder come in bags of {f} kg.', 'Material is bought in bags of {f} kg.'] },
  pallet: { base: 'pcs', factors: [40, 60, 80, 100], templates: ['Bulk stock moves on pallets of {f} pcs.'] },
};

const OTHER_RULES = [
  'Prices include sales tax.',
  'Delivery charges are billed separately.',
  'Advance payment is taken for custom orders.',
  'Warranty claims need the original invoice.',
  'Stock is counted at every month end.',
  'The owner signs all cheques.',
  'Goods once sold are exchanged within seven days.',
  'Minimum order quantity applies on wholesale rates.',
  'Damaged goods are claimed from the supplier within a week.',
  'Branch stock is transferred only against a challan.',
];
/** Rules that presuppose credit sales exist — only when credit is on. */
const CREDIT_RULES = [
  'No credit for new customers in the first month.',
  'Cash discount is given for payment within a week.',
];
/** Rules that presuppose cash-only selling — only when credit is off. */
const CASH_ONLY_RULES = [
  'All sales are cash; no credit is given to anyone.',
  'Payment is taken before goods leave the premises.',
];

/**
 * Approval threshold in the business's own currency (FIX-C: Gulf AED/SAR
 * businesses used to get PKR/lakh limits). PKR keeps lakh phrasing in
 * Roman Urdu; Gulf amounts are plain AED/SAR figures at local scale.
 */
function approvalRule(
  rng: Rng, staff: number, currency: string, language: Language,
): { text: string; value: number } {
  const gulf = currency !== 'PKR';
  const tiers = gulf
    ? (staff >= 100 ? [100_000, 250_000, 500_000]
      : staff >= 30 ? [50_000, 100_000, 200_000]
      : [10_000, 25_000, 50_000, 75_000])
    : (staff >= 100 ? [500_000, 1_000_000, 2_500_000, 5_000_000]
      : staff >= 30 ? [250_000, 500_000, 1_000_000, 2_000_000]
      : [50_000, 100_000, 150_000, 250_000, 500_000]);
  const value = pick(rng, tiers);
  const lakhText = String(value / 100_000);
  const templates: Record<Language, string[]> = gulf ? {
    en: [
      `Purchases above ${currency} ${fmt(value)} need my approval.`,
      `I approve every purchase over ${currency} ${fmt(value)} myself.`,
      `Any order above ${currency} ${fmt(value)} must come to me first.`,
    ],
    'ur-Latn': [
      `${currency} ${fmt(value)} se upar ki khareed par meri manzuri zaroori hai.`,
      `Khareed ${currency} ${fmt(value)} se zyada ho to pehle mujh se poochna parta hai.`,
    ],
    ur: [
      `${fmt(value)} ${currency} سے اوپر کی خریداری میری منظوری سے ہوتی ہے۔`,
      `خریداری ${fmt(value)} ${currency} سے زیادہ ہو تو پہلے مجھ سے پوچھنا پڑتا ہے۔`,
    ],
  } : {
    en: [
      `POs above PKR ${fmt(value)} need owner approval.`,
      `Purchases over ${lakhText} lakh need my approval.`,
      `Approval is needed for purchases above PKR ${fmt(value)}.`,
      `Any purchase over ${lakhText} lakh must be approved by the owner.`,
    ],
    'ur-Latn': [
      `${lakhText} lakh se upar ki khareed par meri manzuri zaroori hai.`,
      `Khareed ${lakhText} lakh se zyada ho to pehle manzuri li jati hai.`,
      `PKR ${fmt(value)} se upar ka order main khud approve karta hoon.`,
    ],
    ur: [
      `${lakhText} لاکھ سے اوپر کی خریداری میری منظوری سے ہوتی ہے۔`,
      `خریداری ${fmt(value)} روپے سے زیادہ ہو تو پہلے مجھ سے پوچھنا پڑتا ہے۔`,
    ],
  };
  return { text: pick(rng, templates[language]), value };
}

export function generateProfile(rng: Rng, opts: ProfileOptions): GeneratedProfile {
  const seeded = opts.seed ? cfgForSeed(opts.seed) : null;
  const label = seeded?.label ?? opts.label ?? pick(rng, BUSINESS_TYPE_LABELS);
  const cfg = seeded?.cfg ?? TYPES[label];
  const category = seeded?.category ?? label;
  let city = pickCity(rng, cfg, !!opts.knownCityOnly, opts.gulfAllowed ?? true);
  // Climate/geography-restricted trades only occur in plausible cities.
  const cityRule = opts.seed ? seedCityRule(opts.seed.name) : undefined;
  if (cityRule && !cityRule.cities.includes(city.name)) {
    const pool = CITIES.filter((c) => cityRule.cities.includes(c.name)
      && (!opts.knownCityOnly || c.known));
    if (pool.length) city = pick(rng, pool);
  }
  const gulf = city.country !== 'PK';
  const [lo, hi] = cfg.staff;
  const staff = Math.max(lo, Math.round(lo + (hi - lo) * Math.pow(rng(), 1.6)));

  const manufactures = chance(rng, cfg.p.manufactures)
    || (!!opts.allowManufacturesOutside && cfg.businessType !== 'manufacturing'
      && chance(rng, 0.04));
  const holdsStock = chance(rng, cfg.p.stock) || manufactures;
  const buys = chance(rng, cfg.p.buys) || manufactures;
  // Salon / clinic style services do take walk-ins at a counter.
  const industry = pick(rng, cfg.industries);
  const posBoost = /salon|clinic/.test(industry) ? 0.75 : 0;
  const pos = chance(rng, Math.min(0.97, cfg.p.pos + posBoost));
  const credit = chance(rng, cfg.p.credit);
  const projects = chance(rng, cfg.p.projects);
  const afterSales = chance(rng, cfg.p.afterSales);
  const payrollP = staff >= 8 ? 0.9 : staff >= 4 ? 0.65 : 0.3;
  const payroll = chance(rng, payrollP);

  const sells = [...cfg.sells];
  if (cfg.sellsBothP && chance(rng, cfg.sellsBothP) && !sells.includes('products')) {
    sells.unshift('products');
  }
  const channels = new Set<string>();
  if (pos) channels.add('walk_in');
  for (const [ch, p] of cfg.channels) if (chance(rng, p)) channels.add(ch);
  if (!channels.size) channels.add(cfg.sells.includes('services') ? 'contracts' : 'online');

  // Locations: primary place plus correlated extras (warehouse for stock,
  // store for a counter, factory for manufacturing, office for services).
  type Loc = { name: string; kind: 'store' | 'warehouse' | 'factory' | 'office' };
  const locations: Loc[] = [];
  const kindLabel: Record<Loc['kind'], string[]> = {
    store: ['shop', 'store', 'outlet'],
    warehouse: ['warehouse', 'godown'],
    factory: ['factory', 'plant'],
    office: ['office', 'head office'],
  };
  const addLoc = (kind: Loc['kind'], inCity: CityInfo) => {
    // Area always belongs to the location's own city; a location outside
    // the home city is prefixed with its city so it can never be read as
    // a neighbourhood of the home city.
    const areas = areasForCity(inCity.name)
      .filter((a) => areaAllowedFor(category, kind, a));
    const area = areas.length && chance(rng, 0.55) ? pick(rng, areas) : null;
    const base = area && kind !== 'factory'
      ? `${area} ${pick(rng, kindLabel[kind])}`
      : `${inCity.name} ${pick(rng, kindLabel[kind])}`;
    const name = inCity.name !== city.name && !base.startsWith(inCity.name)
      ? `${inCity.name} ${base}` : base;
    if (!locations.some((l) => l.name === name)) locations.push({ name, kind });
  };
  addLoc(cfg.primaryKind, city);
  let secondCity = opts.sameCityLocations || cityRule || chance(rng, 0.75)
    ? city
    : pickCity(rng, cfg, !!opts.knownCityOnly, opts.gulfAllowed ?? true);
  if (secondCity.country !== city.country) secondCity = city;
  if (manufactures && cfg.primaryKind !== 'factory' && chance(rng, 0.8)) addLoc('factory', city);
  if (pos && cfg.primaryKind !== 'store' && chance(rng, 0.85)) addLoc('store', city);
  if (holdsStock && cfg.primaryKind !== 'warehouse' && chance(rng, staff >= 20 ? 0.65 : 0.35)) {
    addLoc('warehouse', secondCity);
  }
  if (staff >= 40 && chance(rng, 0.4)) addLoc(cfg.primaryKind, secondCity);
  if (locations.length > 4) locations.length = 4;

  // Pain points consistent with the flags they presuppose.
  const painKeys = shuffle(rng, cfg.pains.filter((k) => {
    if (!painAllowedFor(k, category, staff)) return false;
    const needs = PAIN_POOL.find((p) => p.key === k)?.needs;
    if (needs === 'stock') return holdsStock;
    if (needs === 'credit') return credit;
    if (needs === 'payroll') return payroll;
    if (needs === 'pos') return pos;
    return true;
  })).slice(0, int(rng, 1, 3));
  if (!painKeys.length) painKeys.push('accounts_mess');
  const painPoints = painKeys.map((k) => {
    // "Kitchen wastage" only where there is a kitchen.
    const labels = PAIN_POOL.find((p) => p.key === k)!.labels
      .filter((l) => category === 'restaurant' || !/kitchen/i.test(l));
    return pick(rng, labels);
  });

  // Special rules: approval threshold, pack-size UoMs, credit terms,
  // lot tracking, plus plain operating rules. Amounts appear only in
  // approval rules (the builder parses any PKR amount as a threshold).
  const rules: string[] = [];
  let approvalThreshold: number | undefined;
  if (buys && chance(rng, 0.55)) {
    const a = approvalRule(rng, staff, city.currency, opts.language);
    approvalThreshold = a.value;
    rules.push(a.text);
  }
  const uoms: UomFact[] = [];
  if (holdsStock && cfg.uoms.length && chance(rng, 0.6)) {
    for (const name of shuffle(rng, [...cfg.uoms]).slice(0, chance(rng, 0.3) ? 2 : 1)) {
      const def = UOM_DEFS[name];
      const factor = pick(rng, def.factors);
      uoms.push({ name, base: def.base, factor });
      rules.push(pick(rng, def.templates).replace('{f}', String(factor)));
    }
  }
  let creditTermsDays: number | undefined;
  if (credit && chance(rng, 0.65)) {
    creditTermsDays = pick(rng, [7, 10, 14, 15, 21, 30, 30, 45, 60, 90]);
    rules.push(pick(rng, {
      en: [
        `Credit sales on ${creditTermsDays}-day terms.`,
        `Credit terms of ${creditTermsDays} days for regular buyers.`,
      ],
      'ur-Latn': [
        `Udhaar ${creditTermsDays} din ke liye diya jata hai.`,
        `Purane gahakon ko ${creditTermsDays} din ka udhaar milta hai.`,
      ],
      ur: [
        `ادھار ${creditTermsDays} دن کے لیے دیا جاتا ہے۔`,
        `پرانے گاہکوں کو ${creditTermsDays} دن کا ادھار ملتا ہے۔`,
      ],
    }[opts.language]));
  }
  const lotTypes: BusinessTypeLabel[] = ['pharmacy', 'food processing', 'textile mill', 'garment'];
  if (holdsStock && lotTypes.includes(label) && chance(rng, 0.6)) {
    rules.push(pick(rng, [
      'Track lots and batches for all stock.',
      'Every batch must be traceable to its supplier.',
      // Expiry wording only where goods actually expire on a shelf.
      ...(['pharmacy', 'food processing'].includes(label)
        ? ['Batch expiry dates are checked weekly.'] : []),
    ]));
  }
  // Credit-flavoured rules only when they agree with the credit flag
  // (FIX-C: no-credit profiles used to carry credit rules and vice versa).
  const otherPool = [...OTHER_RULES, ...(credit ? CREDIT_RULES : CASH_ONLY_RULES)];
  if (chance(rng, 0.45)) rules.push(pick(rng, otherPool));
  if (chance(rng, 0.2)) rules.push(pick(rng, otherPool));

  const fiscal = gulf
    ? pick(rng, [1, 1, 1, 4, 7])
    : pick(rng, [7, 7, 7, 7, 1, 1, 4, 10]);
  const taxRegistered = chance(rng, cfg.p.tax + (staff >= 30 ? 0.15 : 0));

  const profile: BusinessProfile = {
    business_name: businessName(rng, cfg, industry),
    business_type: cfg.businessType,
    industry,
    country: city.country,
    city: city.name,
    language: opts.language,
    currency: city.currency,
    fiscal_year_start_month: fiscal,
    locations,
    staff_count: staff,
    sells,
    sales_channels: [...channels] as BusinessProfile['sales_channels'],
    buys_from_suppliers: buys,
    holds_stock: holdsStock,
    manufactures,
    credit_sales: credit,
    pos_needed: pos,
    payroll_needed: payroll,
    projects,
    after_sales_service: afterSales,
    pain_points: painPoints,
    ...(rules.length ? { special_rules: [...new Set(rules)].slice(0, 10) } : {}),
    ...(!gulf || chance(rng, 0.3)
      ? {
          tax: {
            sales_tax_registered: taxRegistered,
            ...(pos && !gulf && taxRegistered && chance(rng, 0.5) ? { fbr_pos: true } : {}),
          },
        }
      : {}),
    ...(payroll
      ? {
          confidence: {
            // Payroll asked for is explicit: the plan includes the people
            // module (preview module, planned anyway — see FIX-C report).
            // Weak-signal deferral is a builder judgement case, not a
            // confidence coin-flip.
            payroll_needed: Math.round((0.9 + rng() * 0.09) * 100) / 100,
            ...(chance(rng, 0.4) ? { credit_sales: 0.9 } : {}),
            ...(chance(rng, 0.3) ? { pos_needed: 0.9 } : {}),
          },
        }
      : {}),
  };

  if (opts.omitOptionalP) {
    const p = opts.omitOptionalP;
    const drop = (key: keyof BusinessProfile, prob = p) => {
      if (chance(rng, prob)) delete (profile as any)[key];
    };
    drop('credit_sales'); drop('pos_needed'); drop('manufactures');
    drop('projects'); drop('after_sales_service'); drop('payroll_needed');
    drop('industry', 0.08); drop('tax', 0.15); drop('pain_points', 0.12);
    if (profile.payroll_needed === undefined && profile.confidence) {
      delete profile.confidence.payroll_needed;
      if (!Object.keys(profile.confidence).length) delete profile.confidence;
    }
    // An omitted flag must not be contradicted by a surviving rule:
    // credit terms / credit rules imply credit_sales, FBR POS implies a
    // counter. Strip the implying detail when the flag is unknown.
    if (profile.credit_sales === undefined && profile.special_rules) {
      profile.special_rules = profile.special_rules.filter((r) =>
        !/credit|udhaar|ادھار|cash discount/i.test(r));
      if (!profile.special_rules.length) delete profile.special_rules;
    }
    if (profile.pos_needed === undefined && profile.tax?.fbr_pos) {
      delete profile.tax.fbr_pos;
    }
  }

  return {
    profile, label, category, seed: opts.seed, city, painKeys,
    creditTermsDays, approvalThreshold, uoms,
  };
}
