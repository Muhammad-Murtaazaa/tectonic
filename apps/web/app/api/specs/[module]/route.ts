
import {NextResponse} from 'next/server';
import {AppError, can, err, getStore} from '@tectonic/core';
import {getSession} from '../../../../lib/session';
export const dynamic='force-dynamic';
async function run(fn:(store:any,ctx:any,body:any)=>any, body:any={}){
  try{
    const s=await getSession();
    if(!s) return NextResponse.json({ok:false,error:{code:'UNAUTHENTICATED',message:'Sign in first'}},{status:401});
    const store=s.store||getStore();
    const data=await store.withLock(()=>fn(store,s.ctx,body));
    return NextResponse.json({ok:true,data});
  }catch(e:any){
    if(e instanceof AppError) return NextResponse.json({ok:false,error:{code:e.code,message:e.message,fields:e.fields}},{status:e.code==='FORBIDDEN'?403:e.code==='NOT_FOUND'?404:e.code==='CONFLICT'?409:400});
    console.error(e); return NextResponse.json({ok:false,error:{code:'VALIDATION',message:e?.message||'Something went wrong'}},{status:400});
  }
}

import {currentSpec} from '@tectonic/core/services/agent.actions';
// G8: spec reads were session-only. A spec is module configuration
// (entities, workflows, permissions), so reading one needs view access to
// that module, or settings:edit (the same bar as changing a spec, for
// admins configuring a module they do not operate). Unknown modules 404
// instead of returning a fabricated fallback spec.
const SPEC_MODULES=['finance','sales','inventory','purchasing','pos','people','manufacturing','projects','service'];
function requireSpecRead(ctx:any,moduleRaw:string){
  const module=String(moduleRaw||'').toLowerCase();
  if(!SPEC_MODULES.includes(module)) throw err('NOT_FOUND','That module was not found.');
  if(!can(ctx,module,'view')&&!can(ctx,'settings','edit'))
    throw err('FORBIDDEN',`You don't have access to ${module}. Ask the owner for access.`);
  return module;
}
export async function GET(_req:Request,{params}:{params:Promise<{module:string}>}){
  const {module:raw}=await params;
  return run((store,ctx)=>{ const module=requireSpecRead(ctx,raw); const spec=currentSpec(store,ctx.tenantId,module); return {module,spec,version:spec.version}; });
}
