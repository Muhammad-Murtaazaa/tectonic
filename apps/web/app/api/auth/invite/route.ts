import {NextResponse} from 'next/server';
import {authRouteBody} from '../_lib';
import {getSession} from '../../../../lib/session';
import {inviteUser} from '@tectonic/core/services/auth';
import {checkPlanLimit} from '@tectonic/core/services/settings.actions';
export const dynamic='force-dynamic';
export async function POST(req:Request){
  const s=await getSession();
  if(!s)return NextResponse.json({ok:false,error:{code:'UNAUTHENTICATED',message:'Sign in first'}},{status:401});
  return authRouteBody(req,(store,b)=>inviteUser(store,s.ctx,b,checkPlanLimit));
}
