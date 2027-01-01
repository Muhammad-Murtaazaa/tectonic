import {authRouteBody} from '../_lib';
import {requestOtp} from '@tectonic/core/services/auth';
export const dynamic='force-dynamic';
// devCode is included by the service only when NODE_ENV is not production.
export async function POST(req:Request){return authRouteBody(req,(s,b)=>requestOtp(s,b))}
