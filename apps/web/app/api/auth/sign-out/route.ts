import {authRoute,sessionToken} from '../_lib';
import {signOut} from '@tectonic/core/services/auth';
export const dynamic='force-dynamic';
export async function POST(){
  const token=await sessionToken();
  return authRoute((s)=>signOut(s,token),{clearCookie:true});
}
