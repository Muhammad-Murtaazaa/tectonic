import {redirect} from 'next/navigation';
export default async function Page({params}:{params:Promise<{tenant:string;key:string}>}){
  const {tenant,key}=await params;
  redirect(`/${tenant}/settings/modules/${key}/builder`);
}
