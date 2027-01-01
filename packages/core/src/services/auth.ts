import crypto from 'node:crypto';
import type {Store} from '../store';
import {uid} from '../store';
import type {Ctx} from '../types';
import {err} from '../errors';
import {audit} from '../audit';
import {can,requireCan,ROLE_PERMISSIONS,ROLE_LABELS} from '../permissions';

// New password/OTP hashes are salted scrypt ("scrypt:<salt>:<hex>"). Legacy
// sha256 forms (plain hex from seed data, "sha256:<hex>", "<salt>:<hex>") still
// verify and are transparently upgraded on sign-in; unsalted sha256 alone is
// trivially brute-forced if the store leaks.
export function hashPassword(pw:string):string{
  const salt=crypto.randomBytes(16).toString('hex');
  return `scrypt:${salt}:${crypto.scryptSync(String(pw),salt,32).toString('hex')}`;
}
export function verifyPassword(pw:string,stored?:string|null):boolean{
  if(!stored||!pw)return false;
  let expected=stored,actual:string;
  if(stored.startsWith('scrypt:')){
    const [,salt,hex]=stored.split(':');if(!salt||!hex)return false;
    expected=hex;actual=crypto.scryptSync(String(pw),salt,32).toString('hex');
  }else if(stored.startsWith('sha256:')){
    expected=stored.slice(7);actual=crypto.createHash('sha256').update(String(pw)).digest('hex');
  }else if(stored.includes(':')){
    const [salt,hex]=stored.split(':');expected=hex;
    actual=crypto.createHash('sha256').update(salt+pw).digest('hex');
  }else actual=crypto.createHash('sha256').update(String(pw)).digest('hex');
  const a=Buffer.from(actual),b=Buffer.from(expected);
  return a.length===b.length&&crypto.timingSafeEqual(a,b);
}
// Session tokens are 256-bit random values, so a fast unsalted hash is the
// right at-rest protection (unlike passwords/OTPs, they cannot be brute
// forced, and lookup happens on every request). Only the hash is stored; a
// leaked store file yields nothing presentable as a cookie. The plaintext
// token leaves the server exactly once, in the httpOnly cookie.
export function hashSessionToken(token:string):string{
  return 'sha256:'+crypto.createHash('sha256').update(String(token)).digest('hex');
}
function timingEq(a:string,b:string):boolean{
  const x=Buffer.from(a),y=Buffer.from(b);
  return x.length===y.length&&crypto.timingSafeEqual(x,y);
}
// Pre-hash records carry a plaintext `token`. Hashing the stored value in
// place keeps those cookies valid (the presented token hashes to the same
// digest) while removing the plaintext from the store, so no reseed or
// forced sign-out is needed. Returns true when anything changed.
function migrateLegacySessions(store:Store):boolean{
  let changed=false;
  for(const s of store.data.sessions as any[]){
    if(typeof s.token==='string'){
      if(s.token&&!s.tokenHash)s.tokenHash=hashSessionToken(s.token);
      delete s.token;changed=true;
    }
  }
  return changed;
}
// Resolve a presented cookie token to its live session record, or null.
// Expiry is enforced here (missing/invalid expiresAt fails closed).
export function findSession(store:Store,token?:string|null):any|null{
  if(!token)return null;
  // Persist a legacy migration immediately: getSession is a read path that
  // never saves, and the point is getting plaintext off disk.
  if(migrateLegacySessions(store))store.save();
  const hash=hashSessionToken(token);
  const s=(store.data.sessions as any[]).find(x=>typeof x.tokenHash==='string'&&timingEq(x.tokenHash,hash));
  if(!s||!(new Date(s.expiresAt).getTime()>Date.now()))return null;
  return s;
}
// Remove the session for a presented token (sign-out), expired or not.
// Returns the removed record, or null. Caller persists (withLock save).
export function deleteSessionByToken(store:Store,token?:string|null):any|null{
  if(!token)return null;
  migrateLegacySessions(store);
  const hash=hashSessionToken(token);
  const i=(store.data.sessions as any[]).findIndex(x=>typeof x.tokenHash==='string'&&timingEq(x.tokenHash,hash));
  if(i<0)return null;
  return store.data.sessions.splice(i,1)[0];
}
// True when every granted permission is one the actor already holds. A
// non-owner must never mint access beyond their own (invite/change-role/
// role-edit all route through this), or settings:edit becomes full takeover
// via an invited Owner/accountant alt account.
export function permissionsWithin(ctx:Ctx,perms:Record<string,string[]>|undefined):boolean{
  if(ctx.roleKey==='owner'||ctx.actorType==='system')return true;
  for(const [area,acts] of Object.entries(perms||{})){
    if(area==='*')return false;
    for(const a of acts||[]){
      if(a==='*'){if(!['view','create','edit','approve','delete'].every(x=>can(ctx,area,x)))return false}
      else if(!can(ctx,area,a))return false;
    }
  }
  return true;
}
function assertCanAssignRole(store:Store,ctx:Ctx,roleKey:string){
  if(roleKey==='owner'&&ctx.roleKey!=='owner'&&ctx.actorType!=='system')
    throw err('FORBIDDEN','Only the owner can make someone an owner. Ask the owner for access.');
  const role=store.data.roles.find((r:any)=>r.tenantId===ctx.tenantId&&r.key===roleKey);
  const perms=role?.permissions||ROLE_PERMISSIONS[roleKey];
  if(!permissionsWithin(ctx,perms))
    throw err('FORBIDDEN',`The ${ROLE_LABELS[roleKey]||roleKey} role has access you do not have, so you cannot assign it. Ask the owner for access.`);
}
const normEmail=(e:any)=>String(e||'').trim().toLowerCase();
function validEmail(e:string){if(e.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))throw err('VALIDATION','Enter a valid email address',{email:'Enter a valid email address'})}
export const slugify=(s:string)=>s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40)||'workspace';
// Slugs that would shadow app routes (a tenant called "API" must not take /api).
const RESERVED_SLUGS=new Set(['api','sign-in','sign-up','verify','onboarding','waitlist','dev','settings','admin','health']);
function uniqueSlug(store:Store,base:string){let slug=base,n=2;while(RESERVED_SLUGS.has(slug)||store.data.tenants.some((t:any)=>t.slug===slug))slug=`${base}-${n++}`;return slug}

export function ensureRoles(store:Store,tenantId:string){
  // Fill in any missing system roles (a tenant with only some roles seeded
  // must still offer the full matrix), never touch existing/custom roles.
  for(const key of Object.keys(ROLE_PERMISSIONS))
    if(!store.data.roles.some((r:any)=>r.tenantId===tenantId&&r.key===key))
      store.insert('roles',{tenantId,key,name:ROLE_LABELS[key]||key,isSystem:true,
        permissions:JSON.parse(JSON.stringify(ROLE_PERMISSIONS[key]))});
  return store.data.roles.filter((r:any)=>r.tenantId===tenantId);
}
export function roleFor(store:Store,tenantId:string,roleKey:string){
  ensureRoles(store,tenantId);
  let role=store.data.roles.find((r:any)=>r.tenantId===tenantId&&r.key===roleKey);
  if(!role)role=store.insert('roles',{tenantId,key:roleKey,name:ROLE_LABELS[roleKey]||roleKey,isSystem:false,permissions:JSON.parse(JSON.stringify(ROLE_PERMISSIONS[roleKey]||{settings:['view']}))});
  return role;
}
function ctxFor(store:Store,user:any,tenant:any,membership:any):Ctx{
  const role=store.data.roles.find((r:any)=>r.id===membership?.roleId);
  const roleKey=role?.key||membership?.roleKey||'viewer';
  return {tenantId:tenant.id,userId:user.id,userName:user.name,roleKey,permissions:role?.permissions||ROLE_PERMISSIONS[roleKey]||{},locationIds:membership?.locationIds||[],actorType:'user'};
}
export function createSession(store:Store,user:any,tenant:any,membership:any){
  const token=crypto.randomBytes(32).toString('hex');
  const expiresAt=new Date(Date.now()+30*24*3600*1000).toISOString();
  // Prune expired sessions and cap live ones per user+tenant so repeated
  // sign-ins cannot accumulate unbounded valid tokens.
  const now=Date.now();
  migrateLegacySessions(store);
  store.data.sessions=store.data.sessions.filter((s:any)=>new Date(s.expiresAt).getTime()>now);
  const mine=store.data.sessions.filter((s:any)=>s.tenantId===tenant.id&&s.userId===user.id)
    .sort((a:any,b:any)=>String(a.createdAt).localeCompare(String(b.createdAt)));
  for(const old of mine.slice(0,Math.max(0,mine.length-9)))
    store.data.sessions.splice(store.data.sessions.indexOf(old),1);
  store.insert('sessions',{tenantId:tenant.id,userId:user.id,tokenHash:hashSessionToken(token),expiresAt});
  user.lastActiveAt=new Date().toISOString();
  const ctx=ctxFor(store,user,tenant,membership);
  audit(store,ctx,'auth.signIn','session',user.id,null,{email:user.email,tenantSlug:tenant.slug});
  return {token,expiresAt,tenantSlug:tenant.slug,tenantStatus:tenant.status||'active',roleKey:ctx.roleKey,
    user:{id:user.id,name:user.name,email:user.email}};
}
function pickMembership(store:Store,userId:string,tenantSlug?:string){
  const ms=store.data.memberships.filter((m:any)=>m.userId===userId&&['active','invited'].includes(m.status));
  const ranked=ms.sort((a:any,b:any)=>(a.status==='active'?0:1)-(b.status==='active'?0:1));
  for(const m of ranked){
    const tenant=store.data.tenants.find((t:any)=>t.id===m.tenantId);
    if(tenant&&(!tenantSlug||tenant.slug===tenantSlug))return {membership:m,tenant};
  }
  return null;
}
function activate(membership:any){if(membership.status==='invited'){membership.status='active';membership.joinedAt=new Date().toISOString()}}

// In-process failed-sign-in throttle (per email). Resets on restart; a
// durable/shared limiter belongs with the production auth store.
const signInFails=new Map<string,number[]>();
const DUMMY_HASH=hashPassword('not-a-real-password');
export function signIn(store:Store,input:any){
  const email=normEmail(input?.email),password=String(input?.password||'');
  validEmail(email);if(!password)throw err('VALIDATION','Enter your password',{password:'Enter your password'});
  const recent=(signInFails.get(email)||[]).filter(t=>Date.now()-t<15*60*1000);
  if(recent.length>=10)throw err('UNAUTHENTICATED','Too many sign-in attempts. Wait 15 minutes, or sign in with an email code.');
  const user=store.data.users.find((u:any)=>normEmail(u.email)===email);
  // Verify against a dummy hash for unknown/passwordless accounts so response
  // timing does not reveal whether the email is registered.
  if(!verifyPassword(password,user?.passwordHash||DUMMY_HASH)||!user){
    signInFails.set(email,[...recent,Date.now()]);
    throw err('UNAUTHENTICATED','Email or password is incorrect. Check both and try again, or sign in with an email code.');
  }
  signInFails.delete(email);
  if(!String(user.passwordHash).startsWith('scrypt:'))user.passwordHash=hashPassword(password);
  const found=pickMembership(store,user.id,input?.tenantSlug);
  if(!found)throw err('FORBIDDEN','This account is not a member of any workspace yet. Ask the owner to invite you.');
  activate(found.membership);
  return createSession(store,user,found.tenant,found.membership);
}

export function requestOtp(store:Store,input:any){
  const email=normEmail(input?.email);validEmail(email);
  // Each request invalidates the previous code, so unthrottled requests are
  // both inbox spam and a way to keep killing a victim's valid code.
  const hourAgo=Date.now()-3600*1000;
  const recent=store.data.otps.filter((o:any)=>normEmail(o.email)===email&&new Date(o.createdAt).getTime()>hourAgo);
  if(recent.length>=5)throw err('VALIDATION','Too many codes requested for this email. Wait an hour, then try again.');
  const user=store.data.users.find((u:any)=>normEmail(u.email)===email);
  const code=String(crypto.randomInt(0,1000000)).padStart(6,'0');
  const expiresAt=new Date(Date.now()+10*60*1000).toISOString();
  // Invalidate earlier codes for this email.
  for(const o of store.data.otps)if(normEmail(o.email)===email&&!o.usedAt)o.usedAt=new Date().toISOString();
  const otp=store.insert('otps',{tenantId:user?.tenantId||'',email,codeHash:hashPassword(code),expiresAt,attempts:0,usedAt:null});
  // G7: the OTP insert is a mutation, so it is audited like sign-in/out.
  // Pre-auth there is no session ctx; the actor is the account the code was
  // issued for (blank for an unknown email, tenant '' so the row is visible
  // to no workspace). Never the code or its hash — email + expiry only,
  // matching the sign-in audit shape.
  audit(store,{tenantId:user?.tenantId||'',userId:user?.id||'',userName:user?.name||'',roleKey:'',permissions:{},locationIds:[],actorType:'user'},
    'auth.requestOtp','otp',otp.id,null,{email,expiresAt,sent:true});
  const out:any={email,expiresAt,sent:true};
  if(process.env.NODE_ENV!=='production')out.devCode=code;
  return out;
}

export function verifyOtp(store:Store,input:any){
  const email=normEmail(input?.email),code=String(input?.code||'').trim();
  validEmail(email);if(!/^\d{6}$/.test(code))throw err('VALIDATION','Enter the 6-digit code from your email',{code:'Enter the 6-digit code'});
  const otp=[...store.data.otps].reverse().find((o:any)=>normEmail(o.email)===email&&!o.usedAt);
  if(!otp||new Date(otp.expiresAt)<new Date())throw err('UNAUTHENTICATED','That code has expired. Request a new one.');
  otp.attempts=(otp.attempts||0)+1;
  // Persist the attempt count before throwing: callers run under withLock,
  // which skips its save when the handler throws, so without this the count
  // (and the burn below) lived only in memory and a restart reset the
  // 5-attempt cap. save() is a no-op on the in-memory test store.
  if(otp.attempts>5){otp.usedAt=new Date().toISOString();store.save();throw err('UNAUTHENTICATED','Too many attempts. Request a new code.')}
  if(!verifyPassword(code,otp.codeHash)){store.save();throw err('UNAUTHENTICATED','That code is incorrect. Check it and try again.');}
  otp.usedAt=new Date().toISOString();
  let user=store.data.users.find((u:any)=>normEmail(u.email)===email);
  if(!user){
    const draft=createDraftTenant(store,{name:input?.name||email.split('@')[0],email,businessName:input?.businessName});
    return createSession(store,draft.user,draft.tenant,draft.membership);
  }
  const found=pickMembership(store,user.id,input?.tenantSlug);
  if(!found){
    const draft=createDraftTenant(store,{name:user.name,email,businessName:input?.businessName,existingUser:user});
    return createSession(store,user,draft.tenant,draft.membership);
  }
  activate(found.membership);
  return createSession(store,user,found.tenant,found.membership);
}

function createDraftTenant(store:Store,opts:{name:string;email:string;businessName?:string;password?:string;locale?:string;existingUser?:any}){
  const tenantId=uid();
  const businessName=String(opts.businessName||'').trim().slice(0,160);
  opts={...opts,name:String(opts.name||'').trim().slice(0,120)||opts.email.split('@')[0]};
  const tenant=store.insert('tenants',{id:tenantId,tenantId,
    name:businessName||`${opts.name}'s workspace`,
    slug:uniqueSlug(store,slugify(businessName||opts.name||opts.email.split('@')[0])),
    businessType:'',currency:'PKR',plan:'starter',status:'draft',
    settings:{company:{legalName:businessName,tradingName:businessName,timezone:'Asia/Karachi',language:'en',fiscalYear:'July – June',weekStart:'Monday',numberFormat:'1,234,567.89'}},
    installedModules:[]});
  ensureRoles(store,tenant.id);
  const user=opts.existingUser||store.insert('users',{tenantId:tenant.id,email:opts.email,name:opts.name,
    locale:opts.locale||'en',passwordHash:opts.password?hashPassword(opts.password):null,status:'active'});
  if(opts.existingUser&&opts.password&&!user.passwordHash)user.passwordHash=hashPassword(opts.password);
  const loc=store.insert('locations',{tenantId:tenant.id,name:'Main location',code:'MAIN',isActive:true});
  const role=roleFor(store,tenant.id,'owner');
  const membership=store.insert('memberships',{tenantId:tenant.id,userId:user.id,roleId:role.id,roleKey:'owner',status:'active',locationIds:[loc.id]});
  const ctx=ctxFor(store,user,tenant,membership);
  audit(store,ctx,'auth.signUp','tenant',tenant.id,null,{slug:tenant.slug,status:'draft'});
  return {user,tenant,membership};
}

export function signUp(store:Store,input:any){
  const email=normEmail(input?.email),name=String(input?.name||'').trim(),password=String(input?.password||'');
  validEmail(email);
  if(!name)throw err('VALIDATION','Enter your name',{name:'Enter your name'});
  if(password.length<8)throw err('VALIDATION','Use a password of at least 8 characters',{password:'At least 8 characters'});
  const existing=store.data.users.find((u:any)=>normEmail(u.email)===email);
  // Sign-up proves nothing about owning the email. Claiming an existing
  // account here (e.g. an invited stub with no password yet) would let anyone
  // set its password and then sign in to the inviting workspace. Existing
  // accounts accept invites / sign in via the email-code flow instead.
  if(existing)throw err('CONFLICT','An account with this email already exists. Sign in, or use an email code if you were invited.');
  const draft=createDraftTenant(store,{name,email,businessName:input?.businessName||input?.companyName,password,locale:input?.locale});
  return createSession(store,draft.user,draft.tenant,draft.membership);
}

export function signOut(store:Store,token?:string|null){
  if(!token)return {signedOut:true};
  // Server-side invalidation: the record is deleted, so the cookie is dead
  // even if copied elsewhere. Unknown/expired tokens are a no-op success.
  const s=deleteSessionByToken(store,token);
  if(s){
    const user=store.data.users.find((u:any)=>u.id===s.userId);
    audit(store,{tenantId:s.tenantId,userId:s.userId,userName:user?.name||'',roleKey:'',permissions:{},locationIds:[],actorType:'user'},
      'auth.signOut','session',s.userId,null,{});
  }
  return {signedOut:true};
}
export function revokeSessions(store:Store,tenantId:string,userId:string){
  const before=store.data.sessions.length;
  store.data.sessions=store.data.sessions.filter((s:any)=>!(s.tenantId===tenantId&&s.userId===userId));
  return before-store.data.sessions.length;
}

// Invite / membership management. Plan-limit enforcement is injected by
// settings.actions to avoid a circular import; direct callers may omit it.
export function inviteUser(store:Store,ctx:Ctx,input:any,checkLimit?:(store:Store,tenantId:string,resource:string)=>any){
  requireCan(ctx,'settings','edit');
  const email=normEmail(input?.email);validEmail(email);
  const roleKey=String(input?.roleKey||'viewer');
  ensureRoles(store,ctx.tenantId);
  if(!store.data.roles.some((r:any)=>r.tenantId===ctx.tenantId&&r.key===roleKey))
    throw err('VALIDATION',`Unknown role ${roleKey}`,{roleKey:'Pick a role'});
  assertCanAssignRole(store,ctx,roleKey);
  const locationIds=Array.isArray(input?.locationIds)?input.locationIds.map(String):[];
  for(const id of locationIds)
    if(!store.data.locations.some((l:any)=>l.id===id&&l.tenantId===ctx.tenantId))
      throw err('VALIDATION','That location is not in this workspace',{locationIds:'Pick a location in this workspace'});
  let user=store.data.users.find((u:any)=>normEmail(u.email)===email);
  const existing=user&&store.data.memberships.find((m:any)=>m.tenantId===ctx.tenantId&&m.userId===user.id&&m.status!=='removed');
  if(existing)throw err('CONFLICT',`${email} is already a member of this workspace.`);
  if(checkLimit)checkLimit(store,ctx.tenantId,'users');
  if(!user)user=store.insert('users',{tenantId:ctx.tenantId,email,name:String(input?.name||'').trim().slice(0,120)||email.split('@')[0],
    locale:'en',passwordHash:null,status:'invited'});
  const role=roleFor(store,ctx.tenantId,roleKey);
  // Re-inviting a removed member reactivates their row instead of stacking
  // duplicate memberships for the same user+tenant.
  let membership=user&&store.data.memberships.find((m:any)=>m.tenantId===ctx.tenantId&&m.userId===user.id&&m.status==='removed');
  if(membership)Object.assign(membership,{roleId:role.id,roleKey,status:'invited',locationIds,
    invitedBy:ctx.userId,invitedAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
  else membership=store.insert('memberships',{tenantId:ctx.tenantId,userId:user.id,roleId:role.id,roleKey,
    status:'invited',locationIds,invitedBy:ctx.userId,invitedAt:new Date().toISOString()});
  audit(store,ctx,'auth.invite','membership',membership.id,null,{email,roleKey,status:'invited'});
  return {user:{id:user.id,name:user.name,email:user.email,status:user.status},
    membership:{id:membership.id,roleKey,status:membership.status},
    note:'Invite recorded. Email delivery is not wired yet; the user can sign in with an email code to accept.'};
}

export function changeRole(store:Store,ctx:Ctx,input:any){
  requireCan(ctx,'settings','edit');
  const membership=store.must('memberships',String(input?.membershipId||''),ctx.tenantId,'Member');
  const roleKey=String(input?.roleKey||'');
  ensureRoles(store,ctx.tenantId);
  if(!store.data.roles.some((r:any)=>r.tenantId===ctx.tenantId&&r.key===roleKey))
    throw err('VALIDATION',`Unknown role ${roleKey}`,{roleKey:'Pick a role'});
  if(membership.status==='removed')throw err('CONFLICT','That member was removed. Invite them again to bring them back.');
  if(membership.roleKey==='owner'&&roleKey!=='owner'&&ctx.roleKey!=='owner'&&ctx.actorType!=='system')
    throw err('FORBIDDEN','Only the owner can change an owner’s role. Ask the owner for access.');
  assertCanAssignRole(store,ctx,roleKey);
  const role=roleFor(store,ctx.tenantId,roleKey);
  if(membership.roleKey==='owner'&&roleKey!=='owner'){
    const owners=store.data.memberships.filter((m:any)=>m.tenantId===ctx.tenantId&&m.roleKey==='owner'&&m.status==='active');
    if(owners.length<=1)throw err('CONFLICT','This workspace needs at least one owner. Make someone else owner first.');
  }
  const before={roleKey:membership.roleKey};
  membership.roleKey=roleKey;membership.roleId=role.id;membership.updatedAt=new Date().toISOString();
  audit(store,ctx,'settings.updateMembership','membership',membership.id,before,{roleKey});
  return {membershipId:membership.id,roleKey};
}

export function removeUser(store:Store,ctx:Ctx,input:any){
  requireCan(ctx,'settings','edit');
  const membership=store.must('memberships',String(input?.membershipId||''),ctx.tenantId,'Member');
  if(membership.status==='removed')throw err('CONFLICT','That member was already removed.');
  if(membership.userId===ctx.userId)throw err('CONFLICT','You cannot remove yourself. Ask another owner to do it.');
  if(membership.roleKey==='owner'&&ctx.roleKey!=='owner'&&ctx.actorType!=='system')
    throw err('FORBIDDEN','Only the owner can remove an owner. Ask the owner for access.');
  if(membership.roleKey==='owner'){
    const owners=store.data.memberships.filter((m:any)=>m.tenantId===ctx.tenantId&&m.roleKey==='owner'&&m.status==='active');
    if(owners.length<=1)throw err('CONFLICT','This workspace needs at least one owner.');
  }
  const before={status:membership.status,roleKey:membership.roleKey};
  membership.status='removed';membership.updatedAt=new Date().toISOString();
  const revoked=revokeSessions(store,ctx.tenantId,membership.userId);
  audit(store,ctx,'settings.removeUser','membership',membership.id,before,{status:'removed',sessionsRevoked:revoked});
  return {membershipId:membership.id,status:'removed',sessionsRevoked:revoked};
}
