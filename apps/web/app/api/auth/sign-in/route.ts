import {authRouteBody} from '../_lib';
import {signIn} from '@tectonic/core/services/auth';
export const dynamic='force-dynamic';
export async function POST(req:Request){return authRouteBody(req,(s,b)=>signIn(s,b),{setCookie:true})}
