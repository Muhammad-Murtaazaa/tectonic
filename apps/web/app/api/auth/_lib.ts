import {NextResponse} from 'next/server';
import {cookies} from 'next/headers';
import {getStore,AppError} from '@tectonic/core';

export const COOKIE='tectonic_session';
const cookieOpts={httpOnly:true,sameSite:'lax' as const,path:'/',maxAge:30*24*3600,
  secure:process.env.NODE_ENV==='production'};

export async function authRoute(fn:(store:any,body:any)=>any,opts:{setCookie?:boolean;clearCookie?:boolean}={}){
  try{
    const store=getStore();
    const result=await store.withLock(()=>fn(store,undefined));
    return finish(result,opts);
  }catch(e){return fail(e)}
}
export async function authRouteBody(req:Request,fn:(store:any,body:any)=>any,opts:{setCookie?:boolean;clearCookie?:boolean}={}){
  try{
    if(Number(req.headers.get('content-length')||0)>65536)
      return NextResponse.json({ok:false,error:{code:'VALIDATION',message:'Request too large'}},{status:413});
    const body=await req.json().catch(()=>({}));
    const store=getStore();
    const result=await store.withLock(()=>fn(store,body));
    return finish(result,opts);
  }catch(e){return fail(e)}
}
async function finish(result:any,opts:{setCookie?:boolean;clearCookie?:boolean}){
  const {token,...data}=result||{};
  const res=NextResponse.json({ok:true,data});
  if(opts.setCookie&&token)res.cookies.set(COOKIE,token,cookieOpts);
  if(opts.clearCookie)res.cookies.set(COOKIE,'',{...cookieOpts,maxAge:0});
  return res;
}
function fail(e:any){
  if(e instanceof AppError)
    return NextResponse.json({ok:false,error:{code:e.code,message:e.message,fields:e.fields}},
      {status:e.code==='UNAUTHENTICATED'?401:e.code==='FORBIDDEN'?403:e.code==='NOT_FOUND'?404:e.code==='CONFLICT'||e.code==='LIMIT_REACHED'?409:400});
  console.error(e);
  // Never echo internal error text (paths, store details) to the client.
  return NextResponse.json({ok:false,error:{code:'VALIDATION',message:'Something went wrong. Try again.'}},{status:400});
}
export async function sessionToken(){const jar=await cookies();return jar.get(COOKIE)?.value||null}
export const dynamic='force-dynamic';
