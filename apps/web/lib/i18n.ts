// Tectonic localisation (stream 24: Urdu RTL + a11y).
//
// docs/05 §7 names next-intl message files (en.json / ur.json). CONTRACTS.md
// forbids new dependencies, so this module keeps the same nested message
// shape in TypeScript instead: `messages.en` / `messages.ur` can be lifted
// into en.json / ur.json unchanged if next-intl is adopted later.
//
// Scope: shell, nav, onboarding and common actions. Module screens keep
// their own copy until they migrate key by key; add new keys here in both
// locales (the `ur: Messages` annotation makes a missing key a type error).
//
// Locale persistence: localStorage `tectonic-locale` ('en' | 'ur'), read
// pre-paint by apps/web/app/layout.tsx which sets <html lang/dir>. Urdu is
// RTL; numbers and document IDs stay LTR in markup via <bdi> (docs/05 §7).

export type Locale = 'en' | 'ur';

export const LOCALES: readonly Locale[] = ['en', 'ur'];
export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_STORAGE_KEY = 'tectonic-locale';

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'ur';
}

export function dirForLocale(locale: Locale): 'ltr' | 'rtl' {
  return locale === 'ur' ? 'rtl' : 'ltr';
}

/** Stored locale on the client; DEFAULT_LOCALE during SSR / when unset. */
export function getStoredLocale(): Locale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE;
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

/**
 * Persist a locale and reflect it on <html lang/dir> immediately.
 * Callers that render copy server-side should reload after this so the
 * whole tree re-renders in the new locale (LocaleToggle does).
 */
export function applyLocale(locale: Locale): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Private mode / storage disabled: still switch this page view.
  }
  document.documentElement.lang = locale;
  document.documentElement.dir = dirForLocale(locale);
}

const en = {
  shell: {
    skipToContent: 'Skip to main content',
    search: 'Search',
    searchPlaceholder: 'Search records and screens, or ask the agent',
    askAgent: 'Ask the agent',
    agent: 'Tectonic Agent',
    openAgent: 'Open the agent',
    closeAgent: 'Close the agent',
    notifications: 'Notifications',
    noNotifications: 'No new notifications',
    theme: 'Theme',
    lightTheme: 'Light theme',
    darkTheme: 'Dark theme',
    language: 'Language',
    english: 'English',
    urdu: 'Urdu',
    workspace: 'Workspace',
    switchWorkspace: 'Switch workspace',
    userMenu: 'Account menu',
    profile: 'Profile',
    signOut: 'Sign out',
    signIn: 'Sign in',
    collapseSidebar: 'Collapse sidebar',
    expandSidebar: 'Expand sidebar',
    breadcrumb: 'Breadcrumb',
    mainNavigation: 'Main navigation',
    loading: 'Loading',
    errorTitle: 'Something went wrong',
    errorBody: 'This page did not load. Try again, and tell us if it keeps happening.',
    retry: 'Try again',
    noAccess: "You don't have access to {module}. Ask {name} for access.",
    emptyTitle: 'Nothing here yet',
  },
  nav: {
    home: 'Home',
    salesAndCrm: 'Sales & CRM',
    pointOfSale: 'Point of sale',
    inventory: 'Inventory',
    purchasing: 'Purchasing',
    manufacturing: 'Manufacturing',
    finance: 'Finance',
    people: 'People',
    projects: 'Projects',
    serviceDesk: 'Service desk',
    reports: 'Reports',
    settings: 'Settings',
    crm: 'CRM',
    sales: 'Sales',
    subscriptions: 'Subscriptions',
    logistics: 'Logistics',
    supplierPortal: 'Supplier portal',
    production: 'Production',
    billOfMaterials: 'Bill of materials',
    quality: 'Quality',
    maintenance: 'Maintenance',
    accounting: 'Accounting',
    invoicing: 'Invoicing',
    expenses: 'Expenses',
    budgets: 'Budgets',
    employees: 'Employees',
    payroll: 'Payroll',
    attendance: 'Attendance',
    recruiting: 'Recruiting',
    helpdesk: 'Helpdesk',
    assets: 'Assets',
    documents: 'Documents',
  },
  onboarding: {
    welcomeTitle: 'Welcome to Tectonic',
    welcomeBody: 'Describe how your business works. I will assemble the modules, tables and screens it needs.',
    businessTypeTitle: 'What kind of business is it?',
    questionsTitle: 'Quick questions',
    modulesTitle: 'Recommended modules',
    modulesBody: 'I picked these from your answers. Turn any of them off before I build.',
    describeTitle: 'Describe your business',
    describeHint: 'Write in your own words. English, Urdu or Roman Urdu, whichever is easiest.',
    describePlaceholder: 'We rent out 40 forklifts and service them every 90 days',
    followUpTitle: 'A few more questions',
    buildingTitle: 'Building your system',
    brandingTitle: 'Branding',
    liveTitle: 'Your system is live',
    liveBody: 'Your modules are ready. Open your workspace to start working.',
    stepOf: 'Step {step} of {total}',
    getStarted: 'Get started',
    continue: 'Continue',
    back: 'Back',
    skip: 'Skip this step',
    buildMySystem: 'Build my system',
    openWorkspace: 'Open your workspace',
  },
  common: {
    save: 'Save',
    saving: 'Saving',
    saved: 'Saved',
    cancel: 'Cancel',
    delete: 'Delete',
    edit: 'Edit',
    create: 'Create',
    add: 'Add',
    new: 'New',
    search: 'Search',
    filter: 'Filter',
    clearFilters: 'Clear filters',
    close: 'Close',
    confirm: 'Confirm',
    approve: 'Approve',
    reject: 'Reject',
    print: 'Print',
    export: 'Export',
    import: 'Import',
    download: 'Download',
    upload: 'Upload',
    view: 'View',
    viewAll: 'View all',
    open: 'Open',
    yes: 'Yes',
    no: 'No',
    required: 'Required',
    optional: 'Optional',
    total: 'Total',
    subtotal: 'Subtotal',
    tax: 'Tax',
    discount: 'Discount',
    amount: 'Amount',
    date: 'Date',
    status: 'Status',
    name: 'Name',
    phone: 'Phone',
    email: 'Email',
    address: 'Address',
    notes: 'Notes',
    actions: 'Actions',
    noResults: 'No results found',
    tryAgain: 'Try again',
    somethingWrong: 'Something went wrong',
  },
};

export type Messages = typeof en;

// Urdu (proper Urdu script). Sentence case has no Urdu equivalent; keep the
// same plain, verb-first register as the English copy. Product and module
// names that Pakistani businesses use in English (POS, CRM, invoice terms)
// stay transliterated rather than forced into unfamiliar literal terms.
const ur: Messages = {
  shell: {
    skipToContent: 'اصل مواد پر جائیں',
    search: 'تلاش کریں',
    searchPlaceholder: 'ریکارڈ یا اسکرین تلاش کریں، یا ایجنٹ سے پوچھیں',
    askAgent: 'ایجنٹ سے پوچھیں',
    agent: 'ٹیکٹونک ایجنٹ',
    openAgent: 'ایجنٹ کھولیں',
    closeAgent: 'ایجنٹ بند کریں',
    notifications: 'اطلاعات',
    noNotifications: 'کوئی نئی اطلاع نہیں',
    theme: 'تھیم',
    lightTheme: 'روشن تھیم',
    darkTheme: 'گہرا تھیم',
    language: 'زبان',
    english: 'انگریزی',
    urdu: 'اردو',
    workspace: 'ورک اسپیس',
    switchWorkspace: 'ورک اسپیس بدلیں',
    userMenu: 'اکاؤنٹ مینو',
    profile: 'پروفائل',
    signOut: 'سائن آؤٹ کریں',
    signIn: 'سائن ان کریں',
    collapseSidebar: 'سائڈ بار سمیٹیں',
    expandSidebar: 'سائڈ بار پھیلائیں',
    breadcrumb: 'موجودہ صفحے کا راستہ',
    mainNavigation: 'مرکزی نیویگیشن',
    loading: 'لوڈ ہو رہا ہے',
    errorTitle: 'کچھ غلط ہو گیا',
    errorBody: 'یہ صفحہ لوڈ نہیں ہوا۔ دوبارہ کوشش کریں، اور اگر مسئلہ برقرار رہے تو ہمیں بتائیں۔',
    retry: 'دوبارہ کوشش کریں',
    noAccess: 'آپ کو {module} تک رسائی نہیں ہے۔ {name} سے رسائی مانگیں۔',
    emptyTitle: 'یہاں ابھی کچھ نہیں ہے',
  },
  nav: {
    home: 'ہوم',
    salesAndCrm: 'فروخت اور گاہک',
    pointOfSale: 'پوائنٹ آف سیل',
    inventory: 'اسٹاک',
    purchasing: 'خریداری',
    manufacturing: 'مینوفیکچرنگ',
    finance: 'مالیات',
    people: 'عملہ',
    projects: 'منصوبے',
    serviceDesk: 'سروس ڈیسک',
    reports: 'رپورٹس',
    settings: 'ترتیبات',
    crm: 'گاہک تعلقات',
    sales: 'فروخت',
    subscriptions: 'سبسکرپشنز',
    logistics: 'ترسیل',
    supplierPortal: 'سپلائر پورٹل',
    production: 'پیداوار',
    billOfMaterials: 'اجزاء کی فہرست',
    quality: 'معیار',
    maintenance: 'دیکھ بھال',
    accounting: 'اکاؤنٹنگ',
    invoicing: 'انوائسنگ',
    expenses: 'اخراجات',
    budgets: 'بجٹ',
    employees: 'ملازمین',
    payroll: 'تنخواہیں',
    attendance: 'حاضری',
    recruiting: 'بھرتی',
    helpdesk: 'ہیلپ ڈیسک',
    assets: 'اثاثے',
    documents: 'دستاویزات',
  },
  onboarding: {
    welcomeTitle: 'ٹیکٹونک میں خوش آمدید',
    welcomeBody: 'بتائیں کہ آپ کا کاروبار کیسے چلتا ہے۔ میں اس کے لیے درکار ماڈیولز، ٹیبلز اور اسکرینز بنا دوں گا۔',
    businessTypeTitle: 'آپ کا کاروبار کس قسم کا ہے؟',
    questionsTitle: 'چند مختصر سوالات',
    modulesTitle: 'تجویز کردہ ماڈیولز',
    modulesBody: 'یہ ماڈیولز میں نے آپ کے جوابات کی بنیاد پر منتخب کیے ہیں۔ بنانے سے پہلے جو چاہیں بند کر دیں۔',
    describeTitle: 'اپنے کاروبار کی وضاحت کریں',
    describeHint: 'اپنے الفاظ میں لکھیں۔ انگریزی، اردو یا رومن اردو، جو آسان لگے۔',
    describePlaceholder: 'ہم 40 فورک لفٹ کرائے پر دیتے ہیں اور ہر 90 دن بعد ان کی سروس کرتے ہیں',
    followUpTitle: 'چند مزید سوالات',
    buildingTitle: 'آپ کا سسٹم بنایا جا رہا ہے',
    brandingTitle: 'برانڈنگ',
    liveTitle: 'آپ کا سسٹم لائیو ہے',
    liveBody: 'آپ کے ماڈیولز تیار ہیں۔ کام شروع کرنے کے لیے اپنی ورک اسپیس کھولیں۔',
    stepOf: 'مرحلہ {step} از {total}',
    getStarted: 'شروع کریں',
    continue: 'آگے بڑھیں',
    back: 'واپس',
    skip: 'یہ مرحلہ چھوڑ دیں',
    buildMySystem: 'میرا سسٹم بنائیں',
    openWorkspace: 'اپنی ورک اسپیس کھولیں',
  },
  common: {
    save: 'محفوظ کریں',
    saving: 'محفوظ ہو رہا ہے',
    saved: 'محفوظ ہو گیا',
    cancel: 'منسوخ کریں',
    delete: 'حذف کریں',
    edit: 'تبدیل کریں',
    create: 'بنائیں',
    add: 'شامل کریں',
    new: 'نیا',
    search: 'تلاش کریں',
    filter: 'فلٹر',
    clearFilters: 'فلٹر صاف کریں',
    close: 'بند کریں',
    confirm: 'تصدیق کریں',
    approve: 'منظور کریں',
    reject: 'مسترد کریں',
    print: 'پرنٹ کریں',
    export: 'برآمد کریں',
    import: 'درآمد کریں',
    download: 'ڈاؤن لوڈ کریں',
    upload: 'اپ لوڈ کریں',
    view: 'دیکھیں',
    viewAll: 'سب دیکھیں',
    open: 'کھولیں',
    yes: 'ہاں',
    no: 'نہیں',
    required: 'ضروری ہے',
    optional: 'اختیاری',
    total: 'کل',
    subtotal: 'ذیلی کل',
    tax: 'ٹیکس',
    discount: 'رعایت',
    amount: 'رقم',
    date: 'تاریخ',
    status: 'حالت',
    name: 'نام',
    phone: 'فون',
    email: 'ای میل',
    address: 'پتہ',
    notes: 'نوٹس',
    actions: 'اقدامات',
    noResults: 'کوئی نتیجہ نہیں ملا',
    tryAgain: 'دوبارہ کوشش کریں',
    somethingWrong: 'کچھ غلط ہو گیا',
  },
};

export const messages: Record<Locale, Messages> = { en, ur };

type DotPaths<T> = {
  [K in keyof T & string]: T[K] extends string ? K : `${K}.${DotPaths<T[K]>}`;
}[keyof T & string];

/** Every valid message key, e.g. 'shell.search' | 'nav.finance' | 'common.save'. */
export type MessageKey = DotPaths<Messages>;

function lookup(locale: Locale, key: string): string | undefined {
  let node: unknown = messages[locale];
  for (const part of key.split('.')) {
    if (node === null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/**
 * Translate a message key for a locale, interpolating {name} placeholders.
 * Falls back to English, then to the key itself, so a missing string is
 * visible in the UI rather than blank. Unknown placeholders are left as-is.
 *
 *   t('ur', 'onboarding.stepOf', { step: 2, total: 8 }) // 'مرحلہ 2 از 8'
 */
export function t(
  locale: Locale,
  key: MessageKey,
  vars?: Record<string, string | number>,
): string {
  const template = lookup(locale, key) ?? lookup(DEFAULT_LOCALE, key) ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}
