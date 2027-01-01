import {authRouteBody} from '../_lib';
import {verifyOtp} from '@tectonic/core/services/auth';
export const dynamic='force-dynamic';
export async function POST(req:Request){return authRouteBody(req,(s,b)=>verifyOtp(s,b),{setCookie:true})}
