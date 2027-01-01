
import {NextResponse} from 'next/server';
import {AppError, getStore} from '@tectonic/core';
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

import {agentChat, agentApproveAction, agentDismissAction} from '@tectonic/core/services/agent.actions';
export async function POST(req:Request){
  const body=await req.json().catch(()=>({}));
  return run((store,ctx,b)=> b.approveActionCardId ? agentApproveAction(store,ctx,{actionCardId:b.approveActionCardId,edits:b.edits})
    : b.dismissActionCardId ? agentDismissAction(store,ctx,{actionCardId:b.dismissActionCardId})
    : agentChat(store,ctx,b), body);
}
