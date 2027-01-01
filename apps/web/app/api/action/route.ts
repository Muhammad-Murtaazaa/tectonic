import {NextResponse} from 'next/server';
import {AppError} from '@tectonic/core';
import {getSession} from '../../../lib/session';
import {ACTIONS} from '@tectonic/core/actions';
export const dynamic='force-dynamic';
export async function POST(req:Request){
  try{
    const {action,input}=await req.json();
    const fn=(ACTIONS as any)[action];
    if(!fn)return NextResponse.json({ok:false,error:{code:'NOT_FOUND',message:`Unknown action ${action}`}},{status:404});
    const pub=['auth.signIn','auth.signUp','auth.requestOtp','auth.verifyOtp','waitlist.join','onboard.turn','onboard.plan','onboard.applyPlan'];
    const s=await getSession();
    if(!s&&!pub.includes(action))return NextResponse.json({ok:false,error:{code:'UNAUTHENTICATED',message:'Sign in first'}},{status:401});
    const {ensureSeeded}=await import('../../../lib/session');
    const store=s?.store||ensureSeeded();
    const ctx=s?.ctx||{tenantId:'',userId:'guest',roleKey:'viewer',permissions:{},locationIds:[],actorType:'user' as const};
    const data=await store.withLock(()=>fn(store,ctx,input||{}));
    return NextResponse.json({ok:true,data});
  }catch(e:any){
    if(e instanceof AppError)return NextResponse.json({ok:false,error:{code:e.code,message:e.message,fields:e.fields}},{status:e.code==='FORBIDDEN'?403:e.code==='NOT_FOUND'?404:400});
    console.error(e);return NextResponse.json({ok:false,error:{code:'VALIDATION',message:e?.message||'Something went wrong'}},{status:400});
  }
}
