
import {NextResponse} from 'next/server';
import {AppError, audit, can, err, getStore} from '@tectonic/core';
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

import {previewImport} from '@tectonic/agents/import';
// G8: uploading stores the CSV verbatim in `files`, so it needs the same
// gate as running the import (importProducts / agent.importPreview):
// inventory:create. Checked before the body is parsed, and again inside
// run() against the session ctx that actually writes.
const canUpload=(ctx:any)=>can(ctx,'inventory','create')||can(ctx,'inventory.product','create');
export async function POST(req:Request){
  const s=await getSession().catch(()=>null);
  if(!s) return NextResponse.json({ok:false,error:{code:'UNAUTHENTICATED',message:'Sign in first'}},{status:401});
  if(!canUpload(s.ctx)) return NextResponse.json({ok:false,error:{code:'FORBIDDEN',message:"You don't have access to Inventory. Ask the owner for access."}},{status:403});
  const type=req.headers.get('content-type')||'';
  let csv=''; let entity='product'; let name='import.csv';
  if(type.includes('multipart/form-data')){
    const form=await req.formData();
    entity=String(form.get('entity')||'product');
    const file=form.get('file') as File|null;
    if(file){ name=file.name||name; csv=await file.text(); }
    else csv=String(form.get('csv')||'');
  } else {
    const body=await req.json().catch(()=>({}));
    csv=body.csv||body.text||''; entity=body.entity||'product'; name=body.name||name;
  }
  if(csv.length>20*1024*1024) return NextResponse.json({ok:false,error:{code:'VALIDATION',message:'That file is over 20 MB.'}},{status:413});
  name=String(name).slice(0,200); entity=String(entity).slice(0,40);
  return run((store,ctx)=>{
    if(!canUpload(ctx)) throw err('FORBIDDEN',"You don't have access to Inventory. Ask the owner for access.");
    const preview=previewImport(csv,entity);
    const file=store.insert('files',{tenantId:ctx.tenantId,name,kind:'import_csv',entity,size:csv.length,content:csv,createdBy:ctx.userId});
    // G8: audited like every other mutation. Metadata only — never the CSV.
    audit(store,ctx,'import.upload','file',file.id,null,{name,entity,size:csv.length,totalRows:preview.totalRows});
    return {fileId:file.id,entity,headers:preview.headers,mapping:preview.mapping,totalRows:preview.totalRows,preview:preview.preview};
  });
}
