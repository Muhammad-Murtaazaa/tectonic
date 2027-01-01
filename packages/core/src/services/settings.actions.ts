import type {Store} from '../store';
import type {Ctx} from '../types';
import {err} from '../errors';
import {audit} from '../audit';
import {can,requireCan,ROLE_LABELS} from '../permissions';
import {signIn,signUp,requestOtp,verifyOtp,inviteUser,changeRole,removeUser,revokeSessions,ensureRoles,roleFor,permissionsWithin,deleteSessionByToken} from './auth';

// ---- Plans (docs/01 §11; limits enforced server-side) ----
export const PLANS:Record<string,any>={
  starter:{key:'starter',name:'Starter',priceMinor:0,priceLabel:'Free',limits:{modules:1,users:2,agentActions:100,locations:1}},
  growth:{key:'growth',name:'Growth',priceMinor:499900,priceLabel:'PKR 4,999 / month',limits:{modules:5,users:5,agentActions:1000,locations:2}},
  business:{key:'business',name:'Business',priceMinor:1299900,priceLabel:'PKR 12,999 / month',limits:{modules:null,users:15,agentActions:5000,locations:5}},
  enterprise:{key:'enterprise',name:'Enterprise',priceMinor:3500000,priceLabel:'From PKR 35,000 / month',limits:{modules:null,users:null,agentActions:null,locations:null}},
};
export const MODULE_CATALOG=[
  {key:'finance',name:'Finance',desc:'Ledger, banking, tax',deps:[] as string[]},
  {key:'sales',name:'Sales & CRM',desc:'Pipeline, quotes, invoices',deps:['finance']},
  {key:'inventory',name:'Inventory',desc:'Products, warehouses, stock',deps:[] as string[]},
  {key:'purchasing',name:'Purchasing',desc:'RFQs, purchase orders, 3-way match',deps:['inventory','finance']},
  {key:'pos',name:'Point of sale',desc:'Registers, shifts, day-end',deps:['sales','inventory']},
  {key:'reports',name:'Reports',desc:'Always on',deps:[] as string[],alwaysOn:true},
  {key:'people',name:'People',desc:'Attendance, leave, payroll',deps:['finance']},
  {key:'manufacturing',name:'Manufacturing',desc:'Work orders, BOMs, quality',deps:['inventory']},
  {key:'projects',name:'Projects',desc:'Jobs, milestones, costing',deps:['finance']},
  {key:'service',name:'Service desk',desc:'Claims and support',deps:['sales']},
];
export const INTEGRATION_CATALOG=[
  {key:'meezan',name:'Meezan Bank',desc:'Statements every hour, salary file',group:'Banking'},
  {key:'hbl',name:'HBL',desc:'Statements, card settlements',group:'Banking'},
  {key:'fbr',name:'FBR · POS and e-invoicing',desc:'Every sale reported live',group:'Tax'},
  {key:'whatsapp',name:'WhatsApp Business',desc:'Receipts and customer messages',group:'Messaging'},
  {key:'google',name:'Google Workspace',desc:'Email, calendar, sign-in',group:'Productivity'},
  {key:'zkteco',name:'ZKTeco biometric',desc:'Gate attendance machines',group:'People'},
  {key:'raast',name:'Raast',desc:'Instant bank payments',group:'Banking'},
  {key:'jazzcash',name:'JazzCash · Easypaisa',desc:'Wallet payments at outlets',group:'Payments'},
  {key:'courier',name:'TCS · Leopards',desc:'Courier bookings and tracking',group:'Logistics'},
  {key:'shopify',name:'Shopify',desc:'Online store orders and stock',group:'Commerce'},
  {key:'stripe',name:'Stripe',desc:'Card payments from export buyers',group:'Payments'},
  {key:'webhooks',name:'Webhooks and API',desc:'Send events to your own systems',group:'Developer'},
];
const PERMISSION_AREAS=['finance','sales','inventory','purchasing','pos','reports','settings','people','manufacturing','projects','service'];
const PERMISSION_ACTIONS=['view','create','edit','approve','delete'];

const tenantOf=(store:Store,ctx:Ctx)=>store.must('tenants',ctx.tenantId,ctx.tenantId,'Workspace');
function limitFor(store:Store,tenant:any,resource:string):number|null{
  const override=store.data.planLimits.find((p:any)=>p.tenantId===tenant.id&&(p.resource===resource||p.key===resource));
  if(override&&override.limit!==undefined)return override.limit;
  const plan=PLANS[tenant.plan||'starter']||PLANS.starter;
  return plan.limits[resource]??null;
}
export function usageOf(store:Store,tenant:any,resource:string):number{
  if(resource==='users')return store.data.memberships.filter((m:any)=>m.tenantId===tenant.id&&['active','invited'].includes(m.status)).length;
  if(resource==='modules')return (tenant.installedModules||[]).filter((k:string)=>k!=='reports').length;
  if(resource==='locations')return store.data.locations.filter((l:any)=>l.tenantId===tenant.id).length;
  if(resource==='agentActions'){
    const period=new Date().toISOString().slice(0,7);
    const counter=store.data.usageCounters.find((u:any)=>u.tenantId===tenant.id&&u.period===period&&(u.key==='agentActions'||u.resource==='agentActions'));
    if(counter)return counter.count??counter.used??0;
    return store.data.aiCalls.filter((a:any)=>a.tenantId===tenant.id&&String(a.createdAt||'').startsWith(period)).length;
  }
  return 0;
}
// Throws LIMIT_REACHED when adding one more would exceed the plan. Other
// services should call this before creating users/modules/locations or
// running an agent action.
export function checkPlanLimit(store:Store,tenantId:string,resource:string,adding=1){
  const tenant=store.data.tenants.find((t:any)=>t.id===tenantId);
  if(!tenant)throw err('NOT_FOUND','Workspace not found');
  const limit=limitFor(store,tenant,resource),used=usageOf(store,tenant,resource);
  const plan=PLANS[tenant.plan||'starter']||PLANS.starter;
  if(limit!==null&&used+adding>limit)
    throw err('LIMIT_REACHED',`Your ${plan.name} plan allows ${limit} ${resource}. You are using ${used}. Upgrade the plan in Settings → Billing to add more.`);
  return {resource,used,limit,plan:plan.key,remaining:limit===null?null:Math.max(0,limit-used)};
}
export function planUsage(store:Store,tenant:any){
  return ['users','modules','agentActions','locations'].map(resource=>{
    const limit=limitFor(store,tenant,resource),used=usageOf(store,tenant,resource);
    return {resource,used,limit,remaining:limit===null?null:Math.max(0,limit-used),
      pct:limit?Math.min(100,Math.round(used/limit*100)):0};
  });
}
const gate=(ctx:Ctx)=>requireCan(ctx,'settings','view');
const gateEdit=(ctx:Ctx)=>requireCan(ctx,'settings','edit');
// String fields only: an object/array value must not be stored and later
// rendered (crash) or exported. Length-capped against audit/UI bloat.
const clean=(o:any,keys:string[])=>{const out:any={};for(const k of keys){if(o?.[k]===undefined)continue;
  if(typeof o[k]!=='string')throw err('VALIDATION',`${k} must be text`,{[k]:'Enter text'});
  out[k]=o[k].trim().slice(0,500)}return out};
const canEdit=(ctx:Ctx)=>can(ctx,'settings','edit');

// ---- Company ----
function companyQuery(store:Store,ctx:Ctx){
  gate(ctx);const t=tenantOf(store,ctx);
  return {canEdit:canEdit(ctx),name:t.name,slug:t.slug,currency:t.currency||'PKR',plan:t.plan,status:t.status,
    company:{legalName:'',tradingName:t.name,secp:'',ntn:'',strn:'',address:'',phone:'',email:'',website:'',
      fiscalYear:'July – June',timezone:'Asia/Karachi',language:'en',weekStart:'Monday',numberFormat:'1,234,567.89',
      ...(t.settings?.company||{})},
    locations:store.data.locations.filter((l:any)=>l.tenantId===t.id)
      .map((l:any)=>({id:l.id,name:l.name,code:l.code||'',address:l.address||'',isActive:l.isActive!==false}))};
}
function updateCompany(store:Store,ctx:Ctx,input:any){
  gateEdit(ctx);const t=tenantOf(store,ctx);
  const before={name:t.name,company:t.settings?.company||{}};
  const patch=clean(input,['legalName','tradingName','secp','ntn','strn','address','phone','email','website','fiscalYear','timezone','language','weekStart','numberFormat']);
  if(patch.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patch.email))
    throw err('VALIDATION','Enter a valid email address',{email:'Enter a valid email address'});
  // Website is rendered as a link on documents/portal: http(s) only, never
  // javascript:/data: URLs.
  if(patch.website&&!/^https?:\/\/[^\s]+$/.test(patch.website))
    throw err('VALIDATION','Website must start with https://',{website:'Use an https:// address'});
  t.settings={...(t.settings||{}),company:{...(t.settings?.company||{}),...patch}};
  if(patch.tradingName)t.name=patch.tradingName;
  if(input?.businessType!==undefined){if(typeof input.businessType!=='string')throw err('VALIDATION','businessType must be text');t.businessType=input.businessType.trim().slice(0,120)}
  t.updatedAt=new Date().toISOString();
  audit(store,ctx,'settings.updateCompany','tenant',t.id,before,{name:t.name,company:t.settings.company});
  return companyQuery(store,ctx);
}

// ---- Users ----
function usersQuery(store:Store,ctx:Ctx){
  gate(ctx);ensureRoles(store,ctx.tenantId);
  const locs=Object.fromEntries(store.data.locations.filter((l:any)=>l.tenantId===ctx.tenantId).map((l:any)=>[l.id,l.name]));
  const users=store.data.memberships.filter((m:any)=>m.tenantId===ctx.tenantId&&m.status!=='removed').map((m:any)=>{
    const u=store.data.users.find((x:any)=>x.id===m.userId)||{};
    const sessions=store.data.sessions.filter((s:any)=>s.tenantId===ctx.tenantId&&s.userId===m.userId&&new Date(s.expiresAt).getTime()>Date.now());
    return {membershipId:m.id,userId:m.userId,name:u.name||u.email||'Unknown',email:u.email||'',
      roleKey:m.roleKey,roleLabel:ROLE_LABELS[m.roleKey]||m.roleKey,status:m.status,
      locations:(m.locationIds||[]).map((id:string)=>locs[id]).filter(Boolean),
      signIn:u.passwordHash?'Password':'Email code',lastActiveAt:u.lastActiveAt||null,activeSessions:sessions.length,
      isSelf:m.userId===ctx.userId};
  }).sort((a:any,b:any)=>a.name.localeCompare(b.name));
  const roles=store.data.roles.filter((r:any)=>r.tenantId===ctx.tenantId).map((r:any)=>({key:r.key,name:r.name}));
  return {canEdit:canEdit(ctx),canManageOwners:ctx.roleKey==='owner',users,roles,counts:{active:users.filter((u:any)=>u.status==='active').length,
    invited:users.filter((u:any)=>u.status==='invited').length},usage:planUsage(store,tenantOf(store,ctx)).find(u=>u.resource==='users')};
}

// ---- Roles / permissions matrix ----
function rolesQuery(store:Store,ctx:Ctx){
  gate(ctx);const roles=ensureRoles(store,ctx.tenantId);
  return {canEdit:canEdit(ctx),canManageOwners:ctx.roleKey==='owner',areas:PERMISSION_AREAS,actions:PERMISSION_ACTIONS,roles:roles.map((r:any)=>({
    id:r.id,key:r.key,name:r.name,isSystem:!!r.isSystem,permissions:r.permissions||{},
    members:store.data.memberships.filter((m:any)=>m.tenantId===ctx.tenantId&&m.roleKey===r.key&&m.status!=='removed').length}))};
}
function upsertRole(store:Store,ctx:Ctx,input:any){
  gateEdit(ctx);
  const key=String(input?.key||'').trim().toLowerCase().replace(/[^a-z0-9-]+/g,'-');
  const existing=key?store.data.roles.find((r:any)=>r.tenantId===ctx.tenantId&&r.key===key):null;
  if(existing){
    if(existing.key==='owner')throw err('FORBIDDEN','The Owner role always has full access and cannot be edited.');
    // A non-owner may not edit a role that already outranks them (e.g. a
    // manager stripping the accountant's finance access), nor grant any
    // permission they do not themselves hold.
    if(!permissionsWithin(ctx,existing.permissions))
      throw err('FORBIDDEN',`The ${existing.name} role has access you do not have, so you cannot edit it. Ask the owner for access.`);
    const before={permissions:existing.permissions,name:existing.name};
    if(input?.name)existing.name=String(input.name).trim().slice(0,80);
    if(input?.permissions){
      const perms:any={};
      for(const [area,acts] of Object.entries<any>(input.permissions)){
        if(!PERMISSION_AREAS.includes(area)&&!area.includes('.'))continue;
        const list=(Array.isArray(acts)?acts:[]).filter(a=>PERMISSION_ACTIONS.includes(a)||a==='*');
        if(list.length)perms[area]=list;
      }
      if(!permissionsWithin(ctx,perms))
        throw err('FORBIDDEN','You cannot grant access you do not have. Ask the owner for access.');
      existing.permissions=perms;
    }
    existing.updatedAt=new Date().toISOString();
    audit(store,ctx,'settings.upsertRole','role',existing.id,before,{permissions:existing.permissions,name:existing.name});
    return rolesQuery(store,ctx);
  }
  const name=String(input?.name||'').trim().slice(0,80);
  if(!name)throw err('VALIDATION','Give the role a name',{name:'Give the role a name'});
  const newKey=(key||name.toLowerCase().replace(/[^a-z0-9]+/g,'-')).replace(/^-+|-+$/g,'');
  if(!newKey)throw err('VALIDATION','Give the role a name with letters or numbers',{name:'Give the role a name'});
  if(store.data.roles.some((r:any)=>r.tenantId===ctx.tenantId&&r.key===newKey))throw err('CONFLICT',`A role called ${name} already exists.`);
  ensureRoles(store,ctx.tenantId);
  const base=input?.basedOn?store.data.roles.find((r:any)=>r.tenantId===ctx.tenantId&&r.key===input.basedOn):null;
  if(input?.basedOn&&!base)throw err('VALIDATION',`Unknown role ${input.basedOn}`,{basedOn:'Pick a role'});
  if(base&&!permissionsWithin(ctx,base.permissions))
    throw err('FORBIDDEN',`The ${base.name} role has access you do not have, so you cannot copy it. Ask the owner for access.`);
  const role=store.insert('roles',{tenantId:ctx.tenantId,key:newKey,name,isSystem:false,
    permissions:JSON.parse(JSON.stringify(base?.permissions||{settings:['view']}))});
  audit(store,ctx,'settings.createRole','role',role.id,null,{key:newKey,name,basedOn:input?.basedOn||null});
  return rolesQuery(store,ctx);
}

// ---- Branding ----
const DEFAULT_BRANDING={displayName:'',logoUrl:'',markUrl:'',invoiceFooter:'Thank you for your business.',font:'Instrument Sans',paper:'A4',
  palette:[{name:'Primary',hex:'#1F3A5F'},{name:'Accent',hex:'#C8A24A'},{name:'Background',hex:'#F4F1EA'},{name:'Text',hex:'#1A1A1A'}]};
function brandingQuery(store:Store,ctx:Ctx){
  gate(ctx);const t=tenantOf(store,ctx);
  return {canEdit:canEdit(ctx),tenantName:t.name,branding:{...DEFAULT_BRANDING,displayName:t.name,...(t.settings?.branding||{})}};
}
function updateBranding(store:Store,ctx:Ctx,input:any){
  gateEdit(ctx);const t=tenantOf(store,ctx);
  const before=t.settings?.branding||{};
  const patch=clean(input,['displayName','logoUrl','markUrl','invoiceFooter','font','paper']);
  // https or a same-site path only: no http (mixed content/tracking), no
  // protocol-relative //host, no javascript:/data:.
  for(const k of ['logoUrl','markUrl'])if(patch[k]&&!/^(https:\/\/[^\s]+|\/(?![/\\])[^\s]*)$/.test(patch[k]))
    throw err('VALIDATION','Logo must be an https URL or a path starting with /',{ [k]:'Use an https URL' });
  if(patch.font&&!['Instrument Sans','Inter','Noto Nastaliq Urdu'].includes(patch.font))
    throw err('VALIDATION','Pick a font',{font:'Pick a font'});
  if(patch.paper&&!['A4','A5','Letter','80mm receipt'].includes(patch.paper))
    throw err('VALIDATION','Pick a paper size',{paper:'Pick a paper size'});
  if(input?.palette!==undefined){
    if(!Array.isArray(input.palette))throw err('VALIDATION','Palette must be a list of colours');
    patch.palette=input.palette.slice(0,8).map((p:any)=>{
      const hex=String(p?.hex||'').trim();
      if(!/^#[0-9a-fA-F]{6}$/.test(hex))throw err('VALIDATION',`"${hex}" is not a colour like #1F3A5F`,{palette:'Use #RRGGBB colours'});
      return {name:String(p?.name||'Colour').slice(0,40),hex:hex.toUpperCase()};
    });
  }
  t.settings={...(t.settings||{}),branding:{...DEFAULT_BRANDING,...before,...patch}};
  t.updatedAt=new Date().toISOString();
  audit(store,ctx,'settings.updateBranding','tenant',t.id,before,t.settings.branding);
  return brandingQuery(store,ctx);
}

// ---- Modules ----
function modulesQuery(store:Store,ctx:Ctx){
  gate(ctx);const t=tenantOf(store,ctx);
  const installed=new Set<string>([...(t.installedModules||[]),'reports']);
  const installs=store.data.moduleInstalls.filter((m:any)=>m.tenantId===t.id);
  const specs=store.data.moduleSpecs.filter((s:any)=>!s.tenantId||s.tenantId===t.id);
  return {canEdit:canEdit(ctx),plan:t.plan,usage:planUsage(store,t).find(u=>u.resource==='modules'),
    modules:MODULE_CATALOG.map(m=>{
      const inst=installs.find((i:any)=>(i.moduleKey||i.key)===m.key);
      const versions=specs.filter((s:any)=>(s.moduleKey||s.key)===m.key)
        .map((s:any)=>({version:s.version||'1.0.0',createdAt:s.createdAt,note:s.note||s.summary||''}));
      if(inst?.version&&!versions.some(v=>v.version===inst.version))versions.unshift({version:inst.version,createdAt:inst.installedAt||inst.createdAt,note:'Installed'});
      if(!versions.length)versions.push({version:'1.0.0',createdAt:inst?.createdAt||null,note:'Built-in module'});
      return {...m,installed:installed.has(m.key),version:inst?.version||versions[0].version,versions,
        dependents:MODULE_CATALOG.filter(x=>x.deps.includes(m.key)&&installed.has(x.key)).map(x=>x.key)};
    })};
}
function toggleModule(store:Store,ctx:Ctx,input:any){
  gateEdit(ctx);const t=tenantOf(store,ctx);
  const key=String(input?.key||input?.moduleKey||'');
  const mod=MODULE_CATALOG.find(m=>m.key===key);
  if(!mod)throw err('NOT_FOUND',`Module ${key} not found`);
  if(mod.alwaysOn)throw err('CONFLICT','Reports is always on.');
  const installed=new Set<string>(t.installedModules||[]);
  const turningOn=input?.installed!==undefined?!!input.installed:!installed.has(key);
  const warnings:string[]=[];
  if(turningOn&&(!installed.has(key)||mod.deps.some(d=>!installed.has(d)&&d!=='reports'))){
    const missing=mod.deps.filter(d=>!installed.has(d)&&d!=='reports');
    if(missing.length&&!input?.confirm)
      throw err('CONFLICT',`${mod.name} needs ${missing.map(d=>MODULE_CATALOG.find(m=>m.key===d)?.name||d).join(' and ')}. Turn those on too?`);
    checkPlanLimit(store,t.id,'modules',(installed.has(key)?0:1)+missing.length);
    for(const d of missing){installed.add(d);warnings.push(`${MODULE_CATALOG.find(m=>m.key===d)?.name||d} was turned on because ${mod.name} needs it.`)}
    installed.add(key);
  }else if(!turningOn&&installed.has(key)){
    const dependents=MODULE_CATALOG.filter(x=>x.deps.includes(key)&&installed.has(x.key));
    if(dependents.length&&!input?.confirm)
      throw err('CONFLICT',`${dependents.map(d=>d.name).join(' and ')} ${dependents.length===1?'depends':'depend'} on ${mod.name} and will stop working. Turn ${mod.name} off anyway?`);
    installed.delete(key);
    for(const d of dependents)warnings.push(`${d.name} depends on ${mod.name}; it stays installed but may not work until ${mod.name} is back on.`);
  }
  const before=[...(t.installedModules||[])];
  t.installedModules=[...installed];t.updatedAt=new Date().toISOString();
  for(const k of new Set([...before,...installed])){
    let inst=store.data.moduleInstalls.find((i:any)=>i.tenantId===t.id&&(i.moduleKey||i.key)===k);
    const status=installed.has(k)?'installed':'disabled';
    if(!inst)inst=store.insert('moduleInstalls',{tenantId:t.id,moduleKey:k,key:k,status,version:'1.0.0',installedAt:new Date().toISOString()});
    else{inst.status=status;inst.updatedAt=new Date().toISOString();if(status==='installed')inst.installedAt=new Date().toISOString()}
  }
  audit(store,ctx,'settings.toggleModule','module',key,{installedModules:before},{installedModules:t.installedModules});
  return {...modulesQuery(store,ctx),warnings};
}

// ---- Integrations ----
function integrationsQuery(store:Store,ctx:Ctx){
  gate(ctx);const t=tenantOf(store,ctx);
  const saved=t.settings?.integrations||{};
  return {canEdit:canEdit(ctx),integrations:INTEGRATION_CATALOG.map(i=>({...i,connected:!!saved[i.key]?.connected,
    connectedAt:saved[i.key]?.connectedAt||null}))};
}
function connectIntegration(store:Store,ctx:Ctx,input:any){
  gateEdit(ctx);const t=tenantOf(store,ctx);
  const key=String(input?.key||'');
  if(!INTEGRATION_CATALOG.some(i=>i.key===key))throw err('NOT_FOUND',`Integration ${key} not found`);
  const saved={...(t.settings?.integrations||{})};
  const connected=input?.connected!==undefined?!!input.connected:!saved[key]?.connected;
  const wasConnected=!!saved[key]?.connected;
  saved[key]={connected,connectedAt:connected?(saved[key]?.connectedAt||new Date().toISOString()):null,by:ctx.userId};
  t.settings={...(t.settings||{}),integrations:saved};t.updatedAt=new Date().toISOString();
  audit(store,ctx,'settings.connectIntegration','integration',key,{connected:wasConnected},{connected});
  return integrationsQuery(store,ctx);
}

// ---- Audit ----
function auditRows(store:Store,ctx:Ctx,input:any){
  if(!can(ctx,'settings','view')&&!can(ctx,'audit','view'))requireCan(ctx,'settings','view');
  let rows=store.data.auditLog.filter((a:any)=>a.tenantId===ctx.tenantId);
  const moduleOf=(a:any)=>String(a.action||a.entity||'').split('.')[0];
  if(input?.actor)rows=rows.filter((a:any)=>a.actorId===input.actor||a.actorName===input.actor||a.actorType===input.actor);
  if(input?.module)rows=rows.filter((a:any)=>moduleOf(a)===input.module||a.entity===input.module);
  for(const k of ['from','to'])if(input?.[k]&&!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?Z?)?)?$/.test(String(input[k])))
    throw err('VALIDATION',`Enter a valid ${k} date`,{[k]:'Use YYYY-MM-DD'});
  if(input?.from)rows=rows.filter((a:any)=>String(a.at||a.createdAt)>=input.from);
  if(input?.to){const to=String(input.to).includes('T')?String(input.to):input.to+'T23:59:59.999Z';
    rows=rows.filter((a:any)=>String(a.at||a.createdAt)<=to)}
  if(input?.search){const q=String(input.search).toLowerCase();
    rows=rows.filter((a:any)=>JSON.stringify([a.actorName,a.action,a.entity,a.entityId]).toLowerCase().includes(q))}
  return rows.sort((a:any,b:any)=>String(b.at||b.createdAt).localeCompare(String(a.at||a.createdAt)));
}
function auditQuery(store:Store,ctx:Ctx,input:any){
  const all=store.data.auditLog.filter((a:any)=>a.tenantId===ctx.tenantId);
  const rows=auditRows(store,ctx,input||{});
  const limit=Math.max(1,Math.min(Number(input?.limit)||200,500));
  return {total:rows.length,
    actors:[...new Map(all.map((a:any)=>[a.actorId,{id:a.actorId,name:a.actorName||a.actorType}])).values()],
    modules:[...new Set(all.map((a:any)=>String(a.action||a.entity||'').split('.')[0]).filter(Boolean))].sort(),
    rows:rows.slice(0,limit).map((a:any)=>({id:a.id,at:a.at||a.createdAt,actorName:a.actorName||a.actorType,
      actorType:a.actorType,action:a.action,entity:a.entity,entityId:a.entityId,approvedBy:a.approvedBy||null}))};
}
function exportAudit(store:Store,ctx:Ctx,input:any){
  const all=auditRows(store,ctx,input||{});
  const rows=all.slice(0,50000);
  // Neutralise spreadsheet formula injection: a cell starting = + - @ (or
  // tab/CR) is prefixed with ' so Excel/Sheets treat it as text. Actor names
  // are user-controlled (sign-up name), so this is reachable.
  const esc=(v:any)=>{let s=String(v??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;
    return `"${s.replace(/"/g,'""')}"`};
  const csv=['When,Who,Actor type,Action,Record type,Record id,Approved by',
    ...rows.map((a:any)=>[a.at||a.createdAt,a.actorName||'',a.actorType,a.action,a.entity,a.entityId,a.approvedBy||''].map(esc).join(','))].join('\n');
  audit(store,ctx,'settings.exportAudit','auditLog',ctx.tenantId,null,{rows:rows.length,truncated:all.length>rows.length});
  return {filename:`audit-log-${new Date().toISOString().slice(0,10)}.csv`,csv,rows:rows.length,truncated:all.length>rows.length};
}

// ---- Billing ----
function billingQuery(store:Store,ctx:Ctx){
  gate(ctx);const t=tenantOf(store,ctx);
  return {canChangePlan:ctx.roleKey==='owner'||can(ctx,'settings','approve'),plan:t.plan||'starter',status:t.status,usage:planUsage(store,t),
    plans:Object.values(PLANS),invoices:t.settings?.billingInvoices||[],
    note:'Payment is by manual invoice in this version. Changing plan here updates limits immediately.'};
}
function changePlan(store:Store,ctx:Ctx,input:any){
  if(ctx.roleKey!=='owner'&&!can(ctx,'settings','approve'))
    throw err('FORBIDDEN','Only the owner can change the plan. Ask the owner for access.');
  const t=tenantOf(store,ctx);const plan=PLANS[String(input?.plan||'')];
  if(!plan)throw err('VALIDATION','Pick a plan',{plan:'Pick a plan'});
  const exceed=planUsage(store,t).filter(u=>plan.limits[u.resource]!==null&&u.used>plan.limits[u.resource]);
  if(exceed.length)throw err('LIMIT_REACHED',
    `You are using more than the ${plan.name} plan allows (${exceed.map(u=>`${u.resource}: ${u.used} of ${plan.limits[u.resource]}`).join(', ')}). Reduce usage first, then downgrade.`);
  const before={plan:t.plan};t.plan=plan.key;t.updatedAt=new Date().toISOString();
  audit(store,ctx,'settings.changePlan','tenant',t.id,before,{plan:plan.key});
  return billingQuery(store,ctx);
}

// Session tokens only ever leave via the httpOnly cookie set by /api/auth/*,
// never in an action response body.
const stripToken=(store:Store,r:any)=>{const {token,...rest}=r||{};
  if(token)deleteSessionByToken(store,token); // cookie route is the only session issuer
  return rest};
export const actions:Record<string,(store:Store,ctx:Ctx,input:any)=>any>={
  'auth.signIn':(s,_c,i)=>stripToken(s,signIn(s,i)),
  'auth.signUp':(s,_c,i)=>stripToken(s,signUp(s,i)),
  'auth.requestOtp':(s,_c,i)=>requestOtp(s,i),
  'auth.verifyOtp':(s,_c,i)=>stripToken(s,verifyOtp(s,i)),
  'auth.signOut':(s,c)=>({signedOut:true,sessionsRevoked:revokeSessions(s,c.tenantId,c.userId)}),
  'auth.invite':(s,c,i)=>inviteUser(s,c,i,checkPlanLimit),
  'auth.removeUser':(s,c,i)=>removeUser(s,c,i),
  'auth.changeRole':(s,c,i)=>changeRole(s,c,i),
  'settings.company':(s,c)=>companyQuery(s,c),
  'settings.updateCompany':updateCompany,
  'settings.users':(s,c)=>usersQuery(s,c),
  'settings.inviteUser':(s,c,i)=>inviteUser(s,c,i,checkPlanLimit),
  'settings.updateMembership':(s,c,i)=>changeRole(s,c,i),
  'settings.removeUser':(s,c,i)=>removeUser(s,c,i),
  'settings.roles':(s,c)=>rolesQuery(s,c),
  'settings.upsertRole':upsertRole,
  'settings.updateRolePermissions':upsertRole,
  'settings.branding':(s,c)=>brandingQuery(s,c),
  'settings.updateBranding':updateBranding,
  'settings.modules':(s,c)=>modulesQuery(s,c),
  'settings.toggleModule':toggleModule,
  'settings.integrations':(s,c)=>integrationsQuery(s,c),
  'settings.connectIntegration':connectIntegration,
  'settings.audit':auditQuery,
  'settings.exportAudit':exportAudit,
  'settings.billing':(s,c)=>billingQuery(s,c),
  'settings.changePlan':changePlan,
};
export {roleFor};
