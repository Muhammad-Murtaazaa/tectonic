'use client';
import './builder.css';
import {useMemo,useRef,useState} from 'react';
import Link from 'next/link';
import {ArrowLeft,Check,Circle,History,LoaderCircle,RefreshCw,RotateCcw,Send,ShieldCheck,Sparkles,X} from 'lucide-react';
import {act} from '../../../../../../lib/api';

type Msg={role:'user'|'agent';text:string;tone?:'question'|'refuse'|'error'};
type CheckRow={key:string;label:string;status:'pass'|'fail'|'unknown';detail?:string};
interface Pending{changeRequestId:string;diff:string[];summary:string;checks:CheckRow[];spec:any;risk?:string}
const NAMES:Record<string,string>={finance:'Finance',sales:'Sales & CRM',inventory:'Inventory',purchasing:'Purchasing',pos:'Point of sale',manufacturing:'Manufacturing',people:'People',projects:'Projects',service:'Service desk'};
const CHECK_DEFS=[{key:'schema',label:'Schema check',aliases:['schema','schemaCheck','l1']},
 {key:'rules',label:'Rule guard',aliases:['rules','ruleGuard','rule_guard','guard','l2']},
 {key:'dryRun',label:'Dry run on your data',aliases:['dryRun','dry_run','dryrun','l3']}];
function normalizeChecks(raw:any):CheckRow[]{
  const get=(aliases:string[])=>{
    if(Array.isArray(raw))return raw.find((c:any)=>aliases.includes(String(c?.key||c?.name||c?.check||'')));
    if(raw&&typeof raw==='object')for(const a of aliases)if(a in raw)return raw[a];
    return undefined;
  };
  return CHECK_DEFS.map(d=>{
    const v=get(d.aliases);
    if(v===undefined||v===null)return {...d,status:'unknown' as const,detail:'Not reported by the server for this proposal.'};
    if(typeof v==='boolean')return {...d,status:v?'pass' as const:'fail' as const};
    const s=String(v.status||v.result||(v.ok===true?'pass':v.ok===false?'fail':'')).toLowerCase();
    const errs=Array.isArray(v.errors)?v.errors.map((e:any)=>e?.message||String(e)).join('; '):'';
    return {...d,status:(['pass','passed','ok','success'].includes(s)?'pass':['fail','failed','error'].includes(s)?'fail':'unknown') as CheckRow['status'],
      detail:String(v.detail||v.message||errs||'')||undefined};
  });
}
function sampleValue(f:any):string{
  const t=String(f.type||'text').toLowerCase();
  if(t==='money')return 'PKR 1,000';if(t==='qty'||t==='number'||t==='int'||t==='decimal')return '10';
  if(t==='bool'||t==='boolean'||t==='switch')return 'Yes';if(t==='date')return '2026-12-25';
  if(t==='ref'||t==='reference'||t==='select'||t==='enum')return f.ref?`Sample ${f.ref}`:'Sample choice';
  if(t==='phone')return '0300 0000000';if(t==='email')return 'name@example.com';
  return `Sample ${String(f.label||f.key||'value').toLowerCase()}`;
}
export default function BuilderClient({tenant,moduleKey,initialSpec,initialVersions,tenantFound}:
 {tenant:string;moduleKey:string;initialSpec:any;initialVersions:any[];tenantFound:boolean}){
  const name=initialSpec?.name||NAMES[moduleKey]||moduleKey;
  const [spec,setSpec]=useState<any>(initialSpec||null);
  const [versions,setVersions]=useState<any[]>(initialVersions||[]);
  const [tab,setTab]=useState<'preview'|'fields'|'rules'|'permissions'|'versions'>('preview');
  const [chat,setChat]=useState<Msg[]>([{role:'agent',text:`Tell me what ${name} should do differently, in English, Urdu or Roman Urdu. I will draft the change, check it against your data, and show you exactly what will change before anything is published.`}]);
  const [draft,setDraft]=useState('');const [busy,setBusy]=useState(false);
  const [pending,setPending]=useState<Pending|null>(null);
  const [notice,setNotice]=useState('');const [err,setErr]=useState('');
  const [lastFailed,setLastFailed]=useState('');
  const [confirmRestore,setConfirmRestore]=useState<number|null>(null);
  const [restoring,setRestoring]=useState<number|null>(null);
  const [publishing,setPublishing]=useState(false);
  const endRef=useRef<HTMLDivElement>(null);
  const tabRefs=useRef<Record<string,HTMLButtonElement|null>>({});
  const TABS=['preview','fields','rules','permissions','versions'] as const;
  const onTabKey=(e:any,t:string)=>{
    const i=TABS.indexOf(t as any);let n:number|null=null;
    if(e.key==='ArrowRight')n=(i+1)%TABS.length;
    else if(e.key==='ArrowLeft')n=(i-1+TABS.length)%TABS.length;
    else if(e.key==='Home')n=0;else if(e.key==='End')n=TABS.length-1;
    if(n!==null){e.preventDefault();setTab(TABS[n]);tabRefs.current[TABS[n]]?.focus();}
  };
  const shownSpec=pending?.spec||spec;
  const entities:any[]=Array.isArray(shownSpec?.entities)?shownSpec.entities:[];
  const customFields=useMemo(()=>entities.flatMap((e:any)=>(e.fields||[]).filter((f:any)=>f.custom).map((f:any)=>({entity:e.label||e.plural||e.key,...f}))),[shownSpec]); // eslint-disable-line react-hooks/exhaustive-deps
  const push=(m:Msg)=>{setChat(c=>[...c,m]);setTimeout(()=>endRef.current?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'nearest'}),50);};

  const send=async(text:string)=>{
    const request=text.trim();if(!request||busy)return;
    setBusy(true);setDraft('');setErr('');setNotice('');setLastFailed('');
    push({role:'user',text:request});
    try{
      const data:any=await act('agent.change',{module:moduleKey,request});
      const kind=String(data?.kind||data?.response?.kind||(data?.patch||data?.diff_plain||data?.diffPlain?'patch':''));
      if(kind==='question'){
        push({role:'agent',tone:'question',text:String(data.question||data.response?.question||'Can you tell me a bit more about that?')});
      }else if(kind==='refuse'||kind==='refusal'){
        const alt=data.alternative||data.safeAlternative||data.response?.alternative;
        push({role:'agent',tone:'refuse',text:`I cannot do that one. ${String(data.reason||data.response?.reason||'It would break a safety rule.')}${alt?`\nSafe alternative: ${alt}`:''}`});
      }else{
        const patch=data?.patch||data?.response?.patch||data;
        const diff:string[]=(patch?.diff_plain||patch?.diffPlain||data?.diff_plain||data?.diffPlain||[]).map(String);
        const summary=String(patch?.summary||data?.summary||'Draft change ready for your review.');
        const changeRequestId=String(data?.changeRequestId||data?.change_request_id||data?.id||patch?.changeRequestId||'');
        const newSpec=data?.spec||data?.newSpec||data?.previewSpec||patch?.spec||null;
        setPending({changeRequestId,diff:diff.length?diff:[summary],summary,
          checks:normalizeChecks(data?.checks||patch?.checks),spec:newSpec,risk:patch?.risk||data?.risk});
        setTab('preview');
        push({role:'agent',text:`I drafted that change and ran it through the safety checks. Review the diff and preview on the right — nothing is live until you publish.`});
        if(!changeRequestId)setErr('The server drafted a change but did not return a change request id, so Publish is disabled. Ask again, or check the change requests list.');
      }
    }catch(e:any){
      setLastFailed(request);
      push({role:'agent',tone:'error',text:`I could not draft that change (${e?.message||'request failed'}). Your request is saved below — try again.`});
    }finally{setBusy(false);}
  };
  const publish=async()=>{
    if(!pending?.changeRequestId||publishing)return;
    setPublishing(true);setErr('');setNotice('');
    try{
      const data:any=await act('agent.publishChange',{changeRequestId:pending.changeRequestId});
      const version=data?.version??data?.newVersion??data?.spec?.version;
      if(data?.spec)setSpec(data.spec);else if(pending.spec)setSpec({...pending.spec,version:version??pending.spec.version});
      if(version!==undefined)setVersions(v=>[{version,summary:pending.summary,createdAt:new Date().toISOString(),current:true},
        ...v.map(x=>({...x,current:false}))]);
      push({role:'agent',text:`Published${version!==undefined?` as version ${version}`:''}. ${name} now works the new way; your existing records were kept.`});
      setNotice(`Published${version!==undefined?` version ${version}`:''}.`);setPending(null);
    }catch(e:any){setErr(`Publish failed: ${e?.message||'request failed'}. The draft is still here — nothing went live.`);}
    finally{setPublishing(false);}
  };
  const restore=async(version:number)=>{
    setRestoring(version);setErr('');setNotice('');
    try{
      const data:any=await act('agent.restoreSpec',{module:moduleKey,version});
      const newVersion=data?.version??data?.newVersion??data?.spec?.version;
      if(data?.spec)setSpec(data.spec);
      setVersions(v=>[...(newVersion!==undefined?[{version:newVersion,summary:`Restored from version ${version}`,createdAt:new Date().toISOString(),current:true}]:[]),
        ...v.map(x=>({...x,current:false}))]);
      setNotice(`Restored version ${version}${newVersion!==undefined?` as new version ${newVersion}`:''}. History was kept, and data in custom fields stays.`);
      setPending(null);setConfirmRestore(null);
    }catch(e:any){setErr(`Restore failed: ${e?.message||'request failed'}.`);}
    finally{setRestoring(null);}
  };
  return <div className="mb">
    <div className="mb-head">
      <Link className="mb-btn" href={`/${encodeURIComponent(tenant)}/settings/modules`}><ArrowLeft aria-hidden="true" focusable="false" size={15}/>Modules</Link>
      <div><h1>Build {name}</h1>
        <p>Describe what you need · I draft it, check it, and you publish{spec?.version!==undefined?` · current version ${spec.version}`:''}</p></div>
      <div style={{marginInlineStart:'auto',display:'flex',gap:'var(--space-2)'}}>
        <button type="button" className="mb-btn" onClick={()=>{setTab('versions');tabRefs.current.versions?.focus();}}><History aria-hidden="true" focusable="false" size={15}/>Version history</button>
        <button className="mb-btn primary" disabled={!pending?.changeRequestId||publishing||pending.checks.some(c=>c.status==='fail')} onClick={publish}>
          {publishing?<LoaderCircle aria-hidden="true" focusable="false" className="mb-spin" size={15}/>:<Check aria-hidden="true" focusable="false" size={15}/>}Publish change</button>
      </div>
    </div>
    {!tenantFound&&<div className="mb-alert warning" role="alert"><b>Workspace not found on this server</b>I could not load “{tenant}”, so the current spec below may be empty. Sign in as the owner, or check the workspace address.</div>}
    {notice&&<div className="mb-alert agent" role="status">{notice}</div>}
    {err&&<div className="mb-alert danger" role="alert">{err}</div>}
    <div className="mb-cols">
      <section className="mb-panel" aria-label="Change chat">
        <h2>Ask for a change</h2>
        <div className="mb-chat" role="log" aria-label="Conversation with the Tectonic agent" aria-live="polite" tabIndex={0}>
          {chat.map((m,i)=><div key={i} className={`mb-msg ${m.role}${m.tone?` ${m.tone}`:''}`} dir="auto">
            {m.role==='agent'&&<div className="mb-who"><Sparkles aria-hidden="true" focusable="false" size={12}/>Tectonic agent{m.tone==='question'?' · one question':m.tone==='refuse'?' · cannot do that':''}</div>}{m.text}</div>)}
          {busy&&<div className="mb-msg agent"><LoaderCircle aria-hidden="true" focusable="false" className="mb-spin" size={15}/> I am drafting and checking that…</div>}
          <div ref={endRef}/>
        </div>
        {lastFailed&&<button className="mb-chip" onClick={()=>send(lastFailed)}><RefreshCw aria-hidden="true" focusable="false" size={13}/>Send that again</button>}
        <div className="mb-sug" role="group" aria-label="Suggested changes">
          {[`Add a custom field to ${name}`,`Make a field required in ${name}`,'Add a report for this module','ہم اس میں ایک نیا فیلڈ چاہتے ہیں'].map(s=>
            <button key={s} className="mb-chip" dir="auto" disabled={busy} onClick={()=>send(s)}>{s}</button>)}
        </div>
        <div className="mb-composer">
          <textarea className="mb-textarea" dir="auto" rows={2} value={draft} aria-label="Describe the change" aria-describedby="mb-composer-hint"
            placeholder="Ask for changes… English, اردو or Roman Urdu" onChange={e=>setDraft(e.target.value)}
            onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send(draft);}}}/>
          <button className="mb-btn primary" disabled={busy||!draft.trim()} onClick={()=>send(draft)}><Send aria-hidden="true" focusable="false" size={15}/>Draft change</button>
        </div>
        <p className="mb-muted" id="mb-composer-hint">Press Enter to send, Shift+Enter for a new line. Only admins can publish. I never delete posted records or widen permissions.</p>
        {pending&&<div style={{marginTop:'var(--space-4)'}}>
          <h2>What will change</h2>
          <p className="mb-muted">{pending.summary}{pending.risk?` · risk: ${pending.risk}`:''}</p>
          <ul className="mb-diff">{pending.diff.map((d,i)=><li key={i} dir="auto">{d}</li>)}</ul>
          <h2 style={{marginTop:'var(--space-4)'}}><ShieldCheck aria-hidden="true" focusable="false" size={16}/> Safety checks</h2>
          {pending.checks.map(c=><div className="mb-check" key={c.key}>
            {c.status==='pass'?<Check aria-hidden="true" focusable="false" size={17} color="var(--lime-text)"/>:c.status==='fail'?<X aria-hidden="true" focusable="false" size={17} color="var(--danger-text)"/>:<Circle aria-hidden="true" focusable="false" size={17} color="var(--ink-subtle)"/>}
            <span><b>{c.label}</b> — {c.status==='pass'?'passed':c.status==='fail'?'failed':'not reported'}
            {c.detail&&<span className="mb-muted" style={{display:'block'}}>{c.detail}</span>}</span></div>)}
          <div style={{display:'flex',gap:'var(--space-2)',marginTop:'var(--space-4)',flexWrap:'wrap'}}>
            <button className="mb-btn primary" disabled={!pending.changeRequestId||publishing||pending.checks.some(c=>c.status==='fail')} onClick={publish}>
              {publishing?<LoaderCircle aria-hidden="true" focusable="false" className="mb-spin" size={15}/>:<Check aria-hidden="true" focusable="false" size={15}/>}Publish change</button>
            <button className="mb-btn" onClick={()=>{setPending(null);setNotice('Draft discarded. Nothing was published.');}}>Discard draft</button>
          </div>
          {pending.checks.some(c=>c.status==='fail')&&<p className="mb-muted">A check failed, so this draft cannot be published. Ask me for a safer version.</p>}
        </div>}
      </section>
      <section className="mb-panel" aria-label="Module preview">
        <div className="mb-tabs" role="tablist" aria-label="Module detail">
          {TABS.map(t=>
            <button type="button" key={t} role="tab" id={`mb-tab-${t}`} aria-controls={`mb-panel-${t}`}
              ref={el=>{tabRefs.current[t]=el;}} tabIndex={tab===t?0:-1}
              aria-selected={tab===t} className={`mb-tab${tab===t?' sel':''}`}
              onClick={()=>setTab(t)} onKeyDown={e=>onTabKey(e,t)}>
              {t==='versions'?`Versions (${versions.length})`:t[0].toUpperCase()+t.slice(1)}</button>)}
        </div>
        <div role="tabpanel" id={`mb-panel-${tab}`} aria-labelledby={`mb-tab-${tab}`} tabIndex={0}>
        {pending?.spec&&<p className="mb-muted">Previewing the drafted change — not live yet.</p>}
        {tab==='preview'&&(entities.length?entities.map((e:any)=><div key={e.key||e.label} style={{marginBottom:'var(--space-5)'}}>
            <h2>{e.plural||e.label||e.key} <span className="mb-muted">preview with sample data</span></h2>
            <div style={{overflowX:'auto'}} tabIndex={0} role="region" aria-label={`${e.plural||e.label||e.key} preview table`}><table className="mb-table"><thead><tr>
              {(e.fields||[]).slice(0,6).map((f:any)=><th scope="col" key={f.key}>{f.label||f.key}{f.custom?' *':''}</th>)}</tr></thead>
              <tbody>{[0,1].map(r=><tr key={r}>{(e.fields||[]).slice(0,6).map((f:any)=>
                <td key={f.key} className={f.mono?'mono':''}>{r===0?sampleValue(f):sampleValue(f).replace('Sample','Another').replace('10','25')}</td>)}</tr>)}</tbody>
            </table></div></div>)
          :<div className="mb-alert warning"><b>No spec loaded for {name}</b>Ask for a change on the left and I will draft one, or check that this module is installed for {tenant}.</div>)}
        {tab==='preview'&&!!customFields.length&&<p className="mb-muted">* Custom field, added for your business: {customFields.map((f:any)=>`${f.label||f.key} (${f.entity})`).join(', ')}.</p>}
        {tab==='fields'&&(entities.length?entities.map((e:any)=><div key={e.key||e.label} style={{marginBottom:'var(--space-5)'}}>
            <h2>{e.plural||e.label||e.key}</h2>
            <div style={{overflowX:'auto'}} tabIndex={0} role="region" aria-label={`${e.plural||e.label||e.key} fields table`}>
            <table className="mb-table"><thead><tr><th scope="col">Field</th><th scope="col">Key</th><th scope="col">Type</th><th scope="col">Required</th><th scope="col">Kind</th></tr></thead>
            <tbody>{(e.fields||[]).map((f:any)=><tr key={f.key}>
              <td><b>{f.label||f.key}</b></td><td className="mono">{f.key}</td><td>{f.type}{f.ref?` → ${f.ref}`:''}</td>
              <td>{f.required?'Required':'Optional'}</td>
              <td>{f.custom?<span className="mb-tag">Custom</span>:f.system?<span className="mb-tag neutral">System</span>:<span className="mb-tag neutral">Standard</span>}</td>
            </tr>)}</tbody></table></div></div>)
          :<p className="mb-muted">No fields to show yet.</p>)}
        {tab==='rules'&&<Rules spec={shownSpec}/>}
        {tab==='permissions'&&<Permissions spec={shownSpec}/>}
        {tab==='versions'&&(versions.length?versions.map((v:any,i:number)=><div className="mb-ver" key={`${v.version}-${i}`}>
            <span className="mono"><b>v{v.version}</b></span>
            <span style={{flex:1}}>{v.summary||v.note||'Module spec'}{v.current||i===0&&spec?.version===v.version?<span className="mb-tag" style={{marginInlineStart:8}}>Current</span>:null}
              {(v.createdAt||v.approvedAt)&&<span className="mb-muted" style={{display:'block'}}>{String(v.createdAt||v.approvedAt).slice(0,10)}{v.approvedBy?` · approved by ${v.approvedBy}`:''}</span>}</span>
            {confirmRestore===v.version
              ?<><span className="mb-muted">Restore v{v.version} as a new version?</span>
                <button type="button" className="mb-btn primary" disabled={restoring===v.version} aria-busy={restoring===v.version}
                  aria-label={`Confirm restore of version ${v.version}`} onClick={()=>restore(v.version)}>
                  {restoring===v.version?<LoaderCircle aria-hidden="true" focusable="false" className="mb-spin" size={14}/>:<RotateCcw aria-hidden="true" focusable="false" size={14}/>}Confirm restore</button>
                <button type="button" className="mb-btn" aria-label={`Cancel restoring version ${v.version}`} onClick={()=>setConfirmRestore(null)}>Cancel</button></>
              :(v.current||spec?.version===v.version)
              ?<span className="mb-muted">Live now</span>
              :<button type="button" className="mb-btn" aria-label={`Restore version ${v.version}`} onClick={()=>setConfirmRestore(v.version)}><RotateCcw aria-hidden="true" focusable="false" size={14}/>Restore</button>}
          </div>)
          :<div className="mb-alert warning"><b>No version history loaded</b>Published changes will appear here, and any version can be restored without deleting history.</div>)}
        </div>
      </section>
    </div>
  </div>;
}
function Rules({spec}:{spec:any}){
  const rules=[...(spec?.rules||[]),...(spec?.workflows||[]),...(spec?.automations||[])];
  const reports=spec?.reports||[];
  if(!rules.length&&!reports.length)return <p className="mb-muted">No rules or reports in this spec yet. Ask me to add one, for example “flag bills over the rate card”.</p>;
  return <>{!!rules.length&&<><h2>Rules</h2><ul className="mb-diff">{rules.map((r:any,i:number)=>
    <li key={i}>{typeof r==='string'?r:r.label||r.name||r.description||JSON.stringify(r)}</li>)}</ul></>}
    {!!reports.length&&<><h2 style={{marginTop:'var(--space-4)'}}>Reports</h2><ul className="mb-diff">{reports.map((r:any,i:number)=>
    <li key={i}>{typeof r==='string'?r:r.label||r.name||r.key||JSON.stringify(r)}</li>)}</ul></>}</>;
}
function Permissions({spec}:{spec:any}){
  const perms=spec?.permissions;
  if(!perms)return <p className="mb-muted">Permissions follow your role settings. I cannot widen anyone’s access through the builder — that stays with the owner in Settings.</p>;
  const rows=Array.isArray(perms)?perms.map((p:any)=>[p.role||p.key||'Role',p.actions||p.access||'view'])
    :Object.entries(perms).map(([k,v]:any)=>[k,Array.isArray(v)?v.join(', '):typeof v==='object'?Object.keys(v).join(', '):String(v)]);
  return <div style={{overflowX:'auto'}} tabIndex={0} role="region" aria-label="Module permissions table">
    <table className="mb-table"><thead><tr><th scope="col">Role</th><th scope="col">Access</th></tr></thead>
    <tbody>{rows.map(([a,b]:any,i:number)=><tr key={i}><th scope="row" style={{textAlign:'start'}}><b>{String(a)}</b></th><td>{String(b)}</td></tr>)}</tbody></table></div>;
}
