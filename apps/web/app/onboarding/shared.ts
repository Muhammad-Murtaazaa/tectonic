export const STEPS = ['welcome','business-type','questions','modules','describe','follow-up','building','branding'] as const;
export type Step = typeof STEPS[number];
export const STEP_META: Record<Step,{label:string;pct:number}> = {
  welcome:{label:'Welcome',pct:4},
  'business-type':{label:'Step 1 of 5 · Your business',pct:18},
  questions:{label:'Step 2 of 5 · A few questions',pct:34},
  modules:{label:'Step 3 of 5 · Modules',pct:52},
  describe:{label:'Step 4 of 5 · Tell the agent',pct:66},
  'follow-up':{label:'Step 4 of 5 · Tell the agent',pct:72},
  building:{label:'Building…',pct:84},
  branding:{label:'Step 5 of 5 · Your brand',pct:92},
};
export type ModuleKey='finance'|'sales'|'inventory'|'purchasing'|'pos'|'people'|'manufacturing'|'projects'|'service';
export const MODULES:{key:ModuleKey;name:string;sub:string;deps:ModuleKey[]}[]=[
  {key:'finance',name:'Finance',sub:'Ledger, banks, tax and period close',deps:[]},
  {key:'sales',name:'Sales & CRM',sub:'Customers, quotes, orders and invoices',deps:['finance']},
  {key:'inventory',name:'Inventory',sub:'Products, warehouses, stock and reorder',deps:[]},
  {key:'purchasing',name:'Purchasing',sub:'Suppliers, requisitions, orders and bills',deps:['inventory','finance']},
  {key:'pos',name:'Point of sale',sub:'Shop register, shifts, receipts and day end',deps:['inventory','finance','sales']},
  {key:'manufacturing',name:'Manufacturing',sub:'BOMs, work orders, planning and quality',deps:['inventory','purchasing','finance']},
  {key:'people',name:'People',sub:'Employees, attendance, leave and payroll',deps:['finance']},
  {key:'projects',name:'Projects',sub:'Projects, tasks, timesheets and billing',deps:['finance']},
  {key:'service',name:'Service desk',sub:'Tickets, field visits, assets and SLAs',deps:['sales']},
];
export const moduleName=(k:string)=>MODULES.find(m=>m.key===k)?.name||k;
export const depsOf=(k:string):ModuleKey[]=>MODULES.find(m=>m.key===k)?.deps||[];
/** Transitive dependency closure (excluding the key itself). */
export function closure(keys:string[]):ModuleKey[]{
  const out=new Set<ModuleKey>();const visit=(k:string)=>{for(const d of depsOf(k)){if(!out.has(d)){out.add(d);visit(d);}}};
  keys.forEach(visit);return [...out];
}
/** Modules in `selected` that (transitively) need `key`. */
export function dependentsOf(key:string,selected:string[]):string[]{
  return selected.filter(k=>k!==key&&closure([k]).includes(key as ModuleKey));
}
export type Profile=Record<string,any>;
export interface PlanModule{key:string;reason:string;settings?:Record<string,any>}
export interface Plan{modules:PlanModule[];questions:string[];notes?:string}
export interface ChatMsg{role:'user'|'agent';text:string;steps?:string[];tone?:'question'|'refuse'|'error'}
export interface OnbState{
  profile:Profile; plan:Plan|null; planFor:string; selected:string[];
  chat:ChatMsg[]; missingSlots:string[]; describeDone:boolean; conversationId:string;
  followUp:Record<string,string>;
  branding:{name:string;logoName:string;logoDataUrl:string;palette:string};
  tenantSlug:string; buildResult:any; builtFor:string;
}
export const defaultProfile=():Profile=>({
  business_name:'',business_type:'',industry:'',country:'PK',city:'',language:'en',currency:'PKR',
  fiscal_year_start_month:7,locations:[{name:'Main location',kind:'store'}],staff_count:undefined,
  sells:[],sales_channels:[],buys_from_suppliers:undefined,holds_stock:undefined,manufactures:undefined,
  credit_sales:undefined,pos_needed:undefined,payroll_needed:undefined,projects:undefined,after_sales_service:undefined,
  tax:{sales_tax_registered:false,fbr_pos:false},pain_points:[],special_rules:[],
});
export const defaultState=():OnbState=>({
  profile:defaultProfile(),plan:null,planFor:'',selected:['finance'],chat:[],missingSlots:[],conversationId:'',
  describeDone:false,followUp:{},branding:{name:'',logoName:'',logoDataUrl:'',palette:'lime'},
  tenantSlug:'',buildResult:null,builtFor:'',
});
export const LS_KEY='tectonic-onboarding-v1';
export function loadState():OnbState{
  try{const raw=localStorage.getItem(LS_KEY);if(!raw)return defaultState();
    const p=JSON.parse(raw);const d=defaultState();
    return {...d,...p,profile:{...defaultProfile(),...(p.profile||{})},branding:{...d.branding,...(p.branding||{})}};
  }catch{return defaultState();}
}
export function saveState(s:OnbState){try{localStorage.setItem(LS_KEY,JSON.stringify(s));}catch{/* logo may exceed quota */try{localStorage.setItem(LS_KEY,JSON.stringify({...s,branding:{...s.branding,logoDataUrl:''}}));}catch{}}}
export const profileHash=(p:Profile,extra='')=>{try{return JSON.stringify(p)+extra;}catch{return extra;}};
/** Strip undefined/empty so the server sees a clean BusinessProfile. */
export function cleanProfile(p:Profile):Profile{
  const out:Profile={};
  for(const [k,v] of Object.entries(p)){
    if(v===undefined||v===null||v==='')continue;
    if(Array.isArray(v)&&v.length===0&&k!=='locations')continue;
    out[k]=v;
  }
  // Drop blank / placeholder locations; the server defaults a real one
  // from the city instead of installing a bogus "Main location" store.
  if(Array.isArray(out.locations)){
    const seen=new Set<string>();
    out.locations=out.locations.filter((l:any)=>{
      const name=String(l?.name||'').trim();
      if(!name||/^main location$/i.test(name))return false;
      const key=`${name.toLowerCase()}|${l.kind}`;
      if(seen.has(key))return false;
      seen.add(key);return true;
    });
    if(!out.locations.length)delete out.locations;
  }
  if(!out.sells?.length)out.sells=['products'];
  // business_name is optional end to end (schema + Zod agree): a nameless
  // profile stays nameless — never invent a placeholder like "My business".
  // The branding step may still collect a document name later.
  if(typeof out.business_name==='string'){
    const name=out.business_name.trim();
    if(name)out.business_name=name;else delete out.business_name;
  }
  if(!out.business_type)out.business_type='other';
  return out;
}
/** Step 1 gate: business type only. The name is optional (see cleanProfile). */
export const businessTypeStepValid=(p:Profile):boolean=>!!p.business_type;
export function normalizePlan(data:any):Plan|null{
  const raw=Array.isArray(data)?{modules:data}:(data?.plan||data?.modulePlan||data);
  if(!raw||!Array.isArray(raw.modules))return null;
  const known=new Set(MODULES.map(m=>m.key));
  const modules=raw.modules.filter((m:any)=>m&&(known.has(m.key)||known.has(m.module)))
    .map((m:any)=>({key:m.key||m.module,reason:String(m.reason||m.why||'Recommended from your answers.'),settings:m.settings}));
  if(!modules.length)return null;
  if(!modules.some((m:PlanModule)=>m.key==='finance'))modules.unshift({key:'finance',reason:'Every sale and purchase needs to post to your books.'});
  // dependency closure with reasons, mirroring core.plan.normalize
  for(const dep of closure(modules.map((m:PlanModule)=>m.key))){
    if(!modules.some((m:PlanModule)=>m.key===dep)){
      const needer=modules.find((m:PlanModule)=>depsOf(m.key).includes(dep));
      modules.push({key:dep,reason:`Needed by ${needer?moduleName(needer.key):'your other modules'}.`});
    }
  }
  return {modules,questions:Array.isArray(raw.questions)?raw.questions.map(String).slice(0,3):[],notes:raw.notes?String(raw.notes):undefined};
}
/** Local heuristic used only if onboard.plan is unreachable, so the flow never dead-ends. */
export function fallbackPlan(p:Profile):Plan{
  const m:PlanModule[]=[{key:'finance',reason:'Every sale and purchase needs to post to your books.'}];
  const add=(key:ModuleKey,reason:string)=>{if(!m.some(x=>x.key===key))m.push({key,reason});};
  if(p.holds_stock||p.business_type==='retail'||p.business_type==='pharmacy'||p.manufactures)add('inventory','You hold stock, so quantities and values need tracking.');
  if(p.buys_from_suppliers)add('purchasing','You buy from suppliers and need orders, receipts and bills.');
  if(p.credit_sales||(p.sales_channels||[]).includes('wholesale'))add('sales','You sell to customers who need quotes, invoices and balances.');
  if(p.pos_needed||(p.sales_channels||[]).includes('walk_in'))add('pos','You sell walk-in, so the shop needs a register and day end.');
  if(p.manufactures)add('manufacturing','You make what you sell, so work orders and costs matter.');
  if(p.payroll_needed||(p.staff_count||0)>=10)add('people','Your team needs attendance and payroll.');
  if(p.projects)add('projects','You run projects and need tasks, time and billing.');
  if(p.after_sales_service)add('service','You look after customers after the sale.');
  if(m.length===1)add('sales','Customers, invoices and payments from day one.');
  return normalizePlan({modules:m,questions:[]})!;
}
export function mergeProfile(base:Profile,update:any):Profile{
  if(!update||typeof update!=='object')return base;
  const out={...base};
  for(const [k,v] of Object.entries(update)){
    if(v&&typeof v==='object'&&!Array.isArray(v)&&base[k]&&typeof base[k]==='object'&&!Array.isArray(base[k]))out[k]={...base[k],...v};
    else out[k]=v;
  }
  return out;
}
export function extractSlug(data:any):string{
  if(!data||typeof data!=='object')return '';
  return String(data.tenantSlug||data.slug||data.tenant?.slug||data.workspace?.slug||data.tenant_slug||'');
}
export const SLOT_LABELS:Record<string,string>={
  business_name:'business name',business_type:'business type',industry:'industry',city:'city',locations:'locations',
  staff_count:'staff count',sells:'what you sell',sales_channels:'how you sell',buys_from_suppliers:'buying from suppliers',
  holds_stock:'holding stock',manufactures:'making what you sell',credit_sales:'selling on credit',pos_needed:'walk-in sales',
  payroll_needed:'payroll',projects:'projects',after_sales_service:'after-sales service',currency:'currency',
  fiscal_year_start_month:'fiscal year start',tax:'tax registration',pain_points:'pain points',special_rules:'special rules',
};
