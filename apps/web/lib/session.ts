import {cookies} from 'next/headers';
import {getStore,ROLE_PERMISSIONS,type Ctx} from '@tectonic/core';
import {seedIfEmpty} from '@tectonic/core/seed';
import {findSession} from '@tectonic/core/services/auth';
export function ensureSeeded(){const s=getStore();if(s.data.tenants.length===0){seedIfEmpty(s);s.save()}return s}
export async function getSession(){
  const jar=await cookies();const token=jar.get('tectonic_session')?.value;if(!token)return null;
  // Sessions are stored as token hashes; findSession hashes the presented
  // cookie, enforces expiry, and upgrades any legacy plaintext record.
  const store=ensureSeeded();const s=findSession(store,token);if(!s)return null;
  const user=store.data.users.find((u:any)=>u.id===s.userId);if(!user)return null;
  const membership=store.data.memberships.find((m:any)=>m.userId===user.id&&m.tenantId===s.tenantId&&m.status==='active');
  const tenant=store.data.tenants.find((t:any)=>t.id===s.tenantId);if(!tenant||!membership)return null;
  const role=store.data.roles.find((r:any)=>r.id===membership.roleId);
  const roleKey=role?.key||membership.roleKey||'viewer';
  const ctx:Ctx={tenantId:tenant.id,userId:user.id,userName:user.name,roleKey,permissions:role?.permissions||ROLE_PERMISSIONS[roleKey]||{},locationIds:membership.locationIds||[],actorType:'user'};
  return {store,user,tenant,membership,role,ctx};
}
export async function requireSession(tenantSlug?:string){
  const s=await getSession();if(!s)return null;
  if(tenantSlug&&s.tenant.slug!==tenantSlug)return null;
  return s;
}
