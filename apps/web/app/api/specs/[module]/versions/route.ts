
import {NextResponse} from 'next/server';
import {AppError, can, err, getStore} from '@tectonic/core';
import {getSession} from '../../../../../lib/session';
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

import {agentPublishChange} from '@tectonic/core/services/agent.actions';
// G8: same gate as GET /api/specs/[module] — version history (authors,
// approvers, diffs) needs view access to that module, or settings:edit.
// POST below already delegates to the permission-checked publish path.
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
  return run((store,ctx)=>{
    const module=requireSpecRead(ctx,raw);
    const versions=(store.data.moduleSpecs||[])
      .filter((r:any)=>r.tenantId===ctx.tenantId&&(r.module===module||r.key===module||r.moduleKey===module||r.spec?.key===module))
      .sort((a:any,b:any)=>(b.version??b.spec?.version??0)-(a.version??a.spec?.version??0))
      .map((r:any)=>({version:r.version??r.spec?.version,author:r.createdBy||null,approver:r.approvedBy||null,diff_plain:r.diff_plain||r.patch?.diff_plain||[],createdAt:r.createdAt,restoredFrom:r.restoredFrom||null}));
    return {module,versions};
  });
}
export async function POST(req:Request,{params}:{params:Promise<{module:string}>}){
  const {module}=await params; const body=await req.json().catch(()=>({}));
  return run((store,ctx,b)=>agentPublishChange(store,ctx,{...b,module}), body);
}
