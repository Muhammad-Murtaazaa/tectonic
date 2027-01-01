import {authRouteBody} from '../_lib';
import {signUp} from '@tectonic/core/services/auth';
export const dynamic='force-dynamic';
export async function POST(req:Request){return authRouteBody(req,(s,b)=>signUp(s,b),{setCookie:true})}
