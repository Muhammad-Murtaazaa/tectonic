// Builder agent (docs/06 §3, docs/04 §2): BusinessProfile -> ModulePlan.
// Deterministic rules first (reasons use the owner's own details), then
// core plan.normalize when available, local dependency closure otherwise.
// Ollama via @tectonic/model-gateway is optional (env-gated) and can only
// reword reasons / suggest modules; deterministic settings always win.
import type { DraftProfile } from './onboarding';

export type ModuleKey = 'finance' | 'sales' | 'inventory' | 'purchasing' | 'pos'
  | 'people' | 'manufacturing' | 'projects' | 'service';
export interface PlannedModule { key: ModuleKey; reason: string; settings: Record<string, any> }
export interface ModulePlan { modules: PlannedModule[]; questions: string[]; notes?: string }

export const MODULE_KEYS: ModuleKey[] = [
  'finance', 'sales', 'inventory', 'purchasing', 'pos',
  'people', 'manufacturing', 'projects', 'service',
];
/** Dependency closure (docs/04 §2; mirrors packages/core/src/plan.ts). */
export const MODULE_DEPENDENCIES: Record<ModuleKey, ModuleKey[]> = {
  finance: [], sales: ['finance'], inventory: [],
  purchasing: ['inventory', 'finance'], pos: ['inventory', 'finance', 'sales'],
  people: ['finance'], manufacturing: ['inventory', 'purchasing', 'finance'],
  projects: ['finance'], service: ['sales'],
};
const ORDER: ModuleKey[] = ['finance', 'inventory', 'purchasing', 'sales', 'pos', 'manufacturing', 'people', 'projects', 'service'];

const fmtNum = (n: number) => n.toLocaleString('en-US');
const rulesText = (p: DraftProfile) => (p.special_rules ?? []).join(' | ');

/** Approval threshold: explicit field, else parsed from special_rules. */
export function approvalThreshold(p: DraftProfile): number | undefined {
  if (typeof p.approval_threshold === 'number' && p.approval_threshold >= 1000) {
    return p.approval_threshold;
  }
  const text = rulesText(p);
  // "Purchases over 5 lakh need my approval" / "2 crore se upar manzuri"
  const scaled = text.match(/([0-9]+(?:\.[0-9]+)?)\s*(lakh|lac|crore|hazaar|hazar)\b/i);
  if (scaled && /(approve|approval|manzuri|above|over|upar|zyada)/i.test(text)) {
    const mult = { lakh: 100_000, lac: 100_000, crore: 10_000_000, hazaar: 1_000, hazar: 1_000 }[
      scaled[2].toLowerCase()] ?? 1;
    const value = Math.round(parseFloat(scaled[1]) * mult);
    if (value >= 1000) return value;
  }
  const m = text.match(/(?:above|over|upar)\s+(?:pkr\s*)?([0-9][0-9,]*)/i)
    ?? text.match(/pkr\s*([0-9][0-9,]*)/i);
  const value = m ? parseInt(m[1].replace(/,/g, ''), 10) : undefined;
  // A bare small number ("over 5") is not a PKR threshold.
  return value !== undefined && value >= 1000 ? value : undefined;
}

export interface UomSetting { name: string; base: string; factor: number }
const UOM_NAMES: Record<string, string> = {
  bale: 'bale', bales: 'bale', gaanth: 'bale', gaanthon: 'bale',
  carton: 'carton', cartons: 'carton', dozen: 'dozen', dozens: 'dozen',
  sack: 'sack', sacks: 'sack', box: 'box', boxes: 'box',
  crate: 'crate', crates: 'crate', pack: 'pack', packs: 'pack',
  bundle: 'bundle', bundles: 'bundle', roll: 'roll', rolls: 'roll',
  drum: 'drum', drums: 'drum', bag: 'bag', bags: 'bag',
  pallet: 'pallet', pallets: 'pallet',
};
const UOM_BASES: Record<string, string> = {
  kg: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg',
  pcs: 'pcs', pc: 'pcs', pieces: 'pcs', piece: 'pcs', units: 'pcs', unit: 'pcs',
  l: 'l', litre: 'l', litres: 'l', liter: 'l', liters: 'l',
  m: 'm', metre: 'm', metres: 'm', meter: 'm', meters: 'm',
};

/**
 * Every pack-size UoM stated on the profile: explicit `uoms`, the bale
 * fields, and special_rules like "cartons of 24 pcs", "dozens of 12 pcs",
 * "sacks of 50 kg", "carton x24", "one sack is 50 kg".
 */
export function profileUoms(p: DraftProfile): UomSetting[] {
  const out = new Map<string, UomSetting>();
  const add = (name: string, base: string, factor: number) => {
    const key = UOM_NAMES[name.toLowerCase()] ?? name.toLowerCase();
    if (key && factor > 0 && !out.has(key)) out.set(key, { name: key, base, factor });
  };
  if (Array.isArray(p.uoms)) {
    for (const u of p.uoms) {
      if (u?.name && u?.factor) add(String(u.name), String(u.base ?? 'pcs'), Number(u.factor));
    }
  }
  if (p.bale_kg) add('bale', 'kg', Number(p.bale_kg));
  if (p.bale_uom?.factor) add('bale', 'kg', Number(p.bale_uom.factor));
  const text = rulesText(p);
  const names = Object.keys(UOM_NAMES).join('|');
  const bases = Object.keys(UOM_BASES).join('|');
  const patterns = [
    new RegExp(`\\b(${names})\\b[^0-9]{0,16}?([0-9]+(?:\\.[0-9]+)?)\\s*(${bases})\\b`, 'gi'),
    new RegExp(`\\b(${names})\\s*(?:x|×|=)\\s*([0-9]+(?:\\.[0-9]+)?)\\b`, 'gi'),
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const base = m[3] ? UOM_BASES[m[3].toLowerCase()] : undefined;
      add(m[1], base ?? (UOM_NAMES[m[1].toLowerCase()] === 'bale' ? 'kg' : 'pcs'),
        parseFloat(m[2]));
    }
  }
  const gaanth = text.match(/gaanth[^0-9]*([0-9]+)\s*(?:kilo|kg)/i);
  if (gaanth) add('bale', 'kg', parseFloat(gaanth[1]));
  return [...out.values()];
}

/** Bale UoM: explicit field, else "bales of 170 kg" in special_rules. */
export function baleUom(p: DraftProfile): { name: 'bale'; base: 'kg'; factor: number } | undefined {
  const bale = profileUoms(p).find((u) => u.name === 'bale');
  return bale ? { name: 'bale', base: 'kg', factor: bale.factor } : undefined;
}
export function creditTermsDays(p: DraftProfile): number | undefined {
  if (typeof p.credit_terms_days === 'number') return p.credit_terms_days;
  const m = rulesText(p).match(/credit sales on\s+([0-9]+)-day/i)
    ?? rulesText(p).match(/credit terms?\s*(?:of\s*)?([0-9]+)\s*days?/i)
    ?? rulesText(p).match(/udhaar[^0-9]{0,12}([0-9]+)\s*din/i);
  return m ? parseInt(m[1], 10) : undefined;
}

function chartTemplate(p: DraftProfile): string {
  switch (p.business_type) {
    case 'manufacturing': return 'pk_sme_manufacturing';
    // @tectonic/modules ships exactly these three templates.
    case 'retail': case 'pharmacy': case 'restaurant': return 'pk_sme_retail';
    case 'wholesale_trading': case 'distribution':
    case 'services': case 'construction': default: return 'pk_sme_trading';
  }
}

/** Local normalize: drop unknown keys, dedupe, dependency closure (BFS). */
export function normalizePlanLocal(input: any): ModulePlan {
  const raw: any[] = Array.isArray(input) ? input : Array.isArray(input?.modules) ? input.modules : [];
  const byKey = new Map<ModuleKey, PlannedModule>();
  for (const m of raw) {
    const key = (typeof m === 'string' ? m : m?.key) as ModuleKey;
    if (!MODULE_KEYS.includes(key) || byKey.has(key)) continue;
    byKey.set(key, {
      key,
      reason: (typeof m?.reason === 'string' && m.reason.trim() ? m.reason.trim() : `You need ${key}.`).slice(0, 200),
      settings: (m?.settings && typeof m.settings === 'object' && !Array.isArray(m.settings)) ? m.settings : {},
    });
  }
  const queue = [...byKey.keys()];
  for (let i = 0; i < queue.length; i++) {
    for (const dep of MODULE_DEPENDENCIES[queue[i]]) {
      if (byKey.has(dep)) continue;
      byKey.set(dep, { key: dep, reason: `Needed by ${queue[i]}`, settings: {} });
      queue.push(dep);
    }
  }
  const modules = ORDER.filter((k) => byKey.has(k)).map((k) => byKey.get(k)!);
  const questions = (Array.isArray(input?.questions) ? input.questions : [])
    .filter((q: any) => typeof q === 'string' && q.trim()).slice(0, 3);
  const notes = typeof input?.notes === 'string' ? input.notes.slice(0, 400) : undefined;
  return { modules, questions, ...(notes ? { notes } : {}) };
}

/** Deterministic profile -> plan. Always available, no model needed. */
export function buildPlan(profile: DraftProfile = {}): ModulePlan {
  const p = profile;
  const name = p.business_name ?? 'your business';
  const city = p.city;
  const locations = p.locations ?? [];
  const storeLocs = locations.filter((l) => l.kind === 'store').map((l) => l.name);
  const channels = p.sales_channels ?? [];
  const threshold = approvalThreshold(p);
  const bale = baleUom(p);
  const uoms = profileUoms(p);
  const terms = creditTermsDays(p);
  const modules: PlannedModule[] = [];
  const add = (key: ModuleKey, reason: string, settings: Record<string, any> = {}) =>
    modules.push({ key, reason: reason.slice(0, 200), settings });

  add('finance',
    `Every sale and purchase at ${name} needs to post to your books${city ? ` in ${city}` : ''}.`,
    {
      chart_template: chartTemplate(p),
      currency: p.currency ?? 'PKR',
      fiscal_year_start_month: p.fiscal_year_start_month ?? 7,
      ...(p.tax?.sales_tax_registered ? { sales_tax_registered: true } : {}),
    });

  // An explicit "we do not hold stock" vetoes the business-type inference
  // (dependency closure may still add inventory for pos/purchasing).
  const wantsInventory = p.holds_stock || p.manufactures || p.pos_needed
    || (p.holds_stock !== false
      && ['retail', 'pharmacy', 'wholesale_trading', 'distribution', 'manufacturing'].includes(p.business_type ?? ''));
  if (wantsInventory) {
    const trackLots = !!(p.manufactures || bale
      || ['textiles', 'garments', 'pharmacy', 'food'].includes(p.industry ?? '')
      || /lot|batch/i.test(rulesText(p)));
    add('inventory',
      bale
        ? `You hold stock in bales of ${bale.factor} kg${locations.length > 1 ? ` across ${locations.length} places` : ''}, so lots and units must be exact.`
        : `You hold stock${locations.length ? ` at ${locations.map((l) => l.name).join(' and ')}` : ''} and need counts you can trust.`,
      {
        track_lots: trackLots,
        allow_negative: false,
        ...(uoms.length ? { uoms } : {}),
        ...(locations.length ? { locations: locations.map((l) => l.name) } : {}),
      });
  }

  if (p.buys_from_suppliers || p.manufactures) {
    add('purchasing',
      threshold
        ? `You buy from suppliers and want your own approval above PKR ${fmtNum(threshold)}.`
        : `You buy from suppliers${p.industry === 'textiles' ? ' — cotton in, yarn and fabric out' : ''} and need orders and bills in one place.`,
      {
        ...(threshold ? { approval_threshold: threshold, approval_role: 'owner' } : {}),
        ...(bale ? { uoms: [bale] } : {}),
      });
  }

  if ((p.sells ?? []).length || p.credit_sales || channels.length) {
    add('sales',
      p.credit_sales
        ? `You sell on credit${terms ? ` on ${terms}-day terms` : ''}${channels.includes('wholesale') ? ' to wholesale buyers' : ''}, so balances must never be a guess.`
        : `You sell ${(p.sells ?? ['products']).join(' and ')}${city ? ` in ${city}` : ''} and need invoices and payments tracked.`,
      {
        credit_control: !!p.credit_sales,
        ...(terms ? { credit_terms_days: terms } : {}),
        ...(channels.length ? { sales_channels: channels } : {}),
      });
  }

  // An explicit "no shop counter" vetoes walk-in channel / store-location
  // inference: the owner said no till, whatever the location list says.
  if (p.pos_needed !== false && (p.pos_needed || channels.includes('walk_in') || storeLocs.length)) {
    add('pos',
      storeLocs.length
        ? `Your ${storeLocs.join(' and ')} sells walk-in, so the counter needs a fast register.`
        : 'Walk-in customers buy at the counter, so you need a fast register and day end.',
      {
        ...(storeLocs.length ? { locations: storeLocs } : {}),
        ...(p.tax?.fbr_pos ? { fbr_pos: true } : {}),
      });
  }

  if (p.manufactures) {
    add('manufacturing',
      p.industry === 'textiles'
        ? 'You turn cotton into yarn and fabric, so work orders must follow each lot.'
        : `You make what you sell${city ? ` in ${city}` : ''}, so production needs work orders and costs.`,
      { track_lots: true, ...(bale ? { uoms: [bale] } : {}) });
  }

  // People: only when payroll was explicitly asked for (high confidence or an
  // explicit flag). Inferred payroll becomes a note, per docs/04 example —
  // the Rehman plan is finance/inventory/purchasing/sales/pos/manufacturing
  // with people suggested, not forced.
  const peopleExplicit = p.people_needed === true || p.include_people === true
    || (p.payroll_needed === true && (p.confidence?.payroll_needed ?? 0) >= 0.9);
  if (peopleExplicit) {
    add('people',
      `You have ${p.staff_count ?? 'a team of'} staff and asked for salaries to be handled here.`,
      { payroll: true, ...(p.staff_count ? { staff_count: p.staff_count } : {}) });
  }
  if (p.projects) {
    add('projects', `You run project work${city ? ` around ${city}` : ''} and need tasks, time and billing per project.`, {});
  }
  if (p.after_sales_service) {
    add('service', 'You look after customers after the sale, so visits and warranties need tracking.', {});
  }

  const questions: string[] = [];
  if (p.holds_stock === undefined && !wantsInventory) questions.push('Do you keep stock or raw material with you?');
  if (p.credit_sales === undefined && (p.sells ?? []).length) questions.push('Do you sell on credit, or is it all cash?');
  if (p.pos_needed === undefined && !storeLocs.length && !channels.includes('walk_in')) {
    questions.push('Do walk-in customers buy from a shop counter?');
  }

  const notes = !peopleExplicit && p.payroll_needed
    ? `People can be added later for ${p.staff_count ? `${p.staff_count} staff ` : ''}payroll.`
    : (p.pain_points ?? []).length
      ? `Set up to fix first: ${(p.pain_points ?? []).join('; ')}.`.slice(0, 400)
      : undefined;

  return normalizePlanLocal({ modules, questions: questions.slice(0, 3), notes });
}
export const planFromProfile = buildPlan;
export const builderPlan = buildPlan;

// ------------------------------------------------- optional core / model
async function coreNormalize(plan: ModulePlan): Promise<ModulePlan | null> {
  for (const spec of ['@tectonic/core/plan', '@tectonic/core']) {
    try {
      const mod: any = await import(/* @vite-ignore */ /* webpackIgnore: true */ spec);
      const fn = mod?.plan?.normalize ?? mod?.normalizePlan ?? mod?.normalize;
      if (typeof fn !== 'function') continue;
      const out = fn(plan);
      if (out && Array.isArray(out.modules) && out.modules.length) {
        // Keep the plan schema-clean (core may add dropped/warnings).
        return normalizePlanLocal({
          modules: out.modules, questions: out.questions ?? plan.questions,
          notes: out.notes ?? plan.notes,
        });
      }
    } catch { /* fall through to local closure */ }
  }
  return null;
}

const modelEnvSet = () => typeof process !== 'undefined' && !!(
  process.env.OLLAMA_URL || process.env.MODEL_BUILDER || process.env.OLLAMA_HOST || process.env.OLLAMA_BASE_URL
  || process.env.TECTONIC_OLLAMA_HOST);

/**
 * Async plan: deterministic plan, optionally reworded/extended by Ollama when
 * configured, then core plan.normalize if available (local closure fallback).
 */
export async function buildPlanAsync(profile: DraftProfile = {}): Promise<ModulePlan> {
  let plan = buildPlan(profile);
  if (modelEnvSet()) {
    try {
      const spec = '@tectonic/model-gateway';
      const gw: any = await import(/* @vite-ignore */ /* webpackIgnore: true */ spec);
      const fn = gw.callJson ?? gw.chatJson ?? gw.completeJson ?? gw.generateJson ?? gw.default?.callJson;
      if (typeof fn === 'function') {
        const out = await Promise.race([
          fn({
            model: 'builder', agent: 'builder', temperature: 0.1, timeoutMs: 8000, retries: 0,
            messages: [{
              role: 'user',
              content: `Choose ERP modules for this business profile. Catalogue: ${MODULE_KEYS.join(', ')}. `
                + `Always include finance. One plain sentence per module using their details. `
                + `Output JSON {"modules":[{"key":"finance","reason":"..."}]}. Profile: ${JSON.stringify(profile)}`,
            }],
          }),
          new Promise((resolve) => setTimeout(() => resolve(null), 8000)),
        ]);
        const suggested = normalizePlanLocal(out?.data ?? out ?? {});
        if (suggested.modules.length) {
          // Model may add modules/reasons; deterministic settings always win,
          // and deterministic modules are never dropped by the model.
          const merged = new Map(plan.modules.map((m) => [m.key, m]));
          for (const m of suggested.modules) {
            const det = merged.get(m.key);
            merged.set(m.key, det
              ? { ...det, reason: m.reason.length >= 5 ? m.reason : det.reason }
              : m);
          }
          plan = normalizePlanLocal({ modules: [...merged.values()], questions: plan.questions, notes: plan.notes });
        }
      }
    } catch { /* deterministic plan stands */ }
  }
  return (await coreNormalize(plan)) ?? plan;
}
export const planAsync = buildPlanAsync;
