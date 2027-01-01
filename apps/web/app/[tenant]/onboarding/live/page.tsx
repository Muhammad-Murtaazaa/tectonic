import LiveClient from './LiveClient';
export const dynamic='force-dynamic';
export default async function Page({params}:{params:Promise<{tenant:string}>}){
  const {tenant}=await params;
  let tenantName='';let installed:string[]=[];
  try{
    const {getStore}=await import('@tectonic/core');
    const store:any=getStore();
    const t=(store.data.tenants||[]).find((x:any)=>x.slug===tenant);
    if(t){tenantName=t.name||'';
      installed=Array.isArray(t.installedModules)?t.installedModules.map((m:any)=>typeof m==='string'?m:m.key||m.module).filter(Boolean):[];
      if(!installed.length)installed=(store.data.moduleInstalls||[]).filter((m:any)=>m.tenantId===t.id&&m.status!=='disabled')
        .map((m:any)=>m.key||m.module||m.moduleKey).filter(Boolean);
    }
  }catch{/* client falls back to the onboarding state saved on this device */}
  return <LiveClient tenant={tenant} tenantName={tenantName} installed={installed}/>;
}
