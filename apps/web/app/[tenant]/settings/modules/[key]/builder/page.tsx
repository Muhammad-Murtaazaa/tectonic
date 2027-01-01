import BuilderClient from './BuilderClient';
export const dynamic='force-dynamic';
export default async function Page({params}:{params:Promise<{tenant:string;key:string}>}){
  const {tenant,key}=await params;
  let spec:any=null;let versions:any[]=[];let tenantFound=false;
  try{
    const {requireSession}=await import('../../../../../../lib/session');
    const session=await requireSession(tenant);
    if(!session) return <BuilderClient tenant={tenant} moduleKey={key} initialSpec={null} initialVersions={[]} tenantFound={false}/>;
    const store:any=session.store;
    const t=session.tenant;
    tenantFound=!!t;
    if(t){
      const rows=(store.data.moduleSpecs||[])
        .filter((r:any)=>r.tenantId===t.id&&(r.key===key||r.module===key||r.moduleKey===key||r.spec?.key===key))
        .sort((a:any,b:any)=>((b.version??b.spec?.version??0)-(a.version??a.spec?.version??0)));
      if(rows.length){
        const top=rows[0];
        spec=top.spec?{...top.spec,version:top.version??top.spec.version}:top;
        versions=rows.map((r:any,i:number)=>({
          version:r.version??r.spec?.version??(rows.length-i),
          summary:r.summary||r.spec?.summary||r.changeSummary||'Module spec',
          createdAt:r.createdAt,approvedBy:r.approvedBy||r.approved_by,current:i===0,
        }));
      }
    }
  }catch{/* client renders its empty state */}
  // Specs are plain JSON in the store; strip anything non-serializable defensively.
  const safe=(v:any)=>{try{return v?JSON.parse(JSON.stringify(v)):v;}catch{return null;}};
  return <BuilderClient tenant={tenant} moduleKey={key} initialSpec={safe(spec)} initialVersions={safe(versions)||[]} tenantFound={tenantFound}/>;
}
