'use client';
import '../../../onboarding/onboarding.css';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {ArrowRight,Boxes,Building2,Check,FileText,Handshake,Headset,Package,ScanLine,Search,ShoppingCart,Sparkles,SquareKanban,Truck,Users,Wallet} from 'lucide-react';
import {MODULES,loadState,moduleName} from '../../../onboarding/shared';
import {Blobby} from '@tectonic/ui';
const ICONS:Record<string,any>={finance:Wallet,sales:Handshake,inventory:Boxes,purchasing:Truck,pos:ShoppingCart,manufacturing:Building2,people:Users,projects:SquareKanban,service:Headset};
const HREF:Record<string,string>={finance:'finance',sales:'sales',inventory:'inventory',purchasing:'purchasing',pos:'pos/register',manufacturing:'manufacturing',people:'people',projects:'projects',service:'service'};
export default function LiveClient({tenant,tenantName,installed}:{tenant:string;tenantName:string;installed:string[]}){
  const [local,setLocal]=useState<any>(null);const [done,setDone]=useState<string[]>([]);
  useEffect(()=>{setLocal(loadState());
    try{setDone(JSON.parse(localStorage.getItem(`tectonic-first-tasks-${tenant}`)||'[]'));}catch{}},[tenant]);
  // Local onboarding state only describes THIS workspace; a stale state
  // from another business must not rename or re-module this tenant.
  const mine=local&&local.tenantSlug===tenant?local:null;
  const modules=[...new Set([...(installed||[]),...((installed?.length?[]:mine?.selected)||[])])].filter(k=>MODULES.some(m=>m.key===k));
  const name=tenantName||mine?.branding?.name||mine?.profile?.business_name||tenant;
  const has=(k:string)=>modules.includes(k);
  const tasks=[
    ...(has('finance')?[{key:'banks',icon:Building2,t:'Connect your banks',s:'Statements reconcile themselves',href:`/${tenant}/finance`}]:[]),
    {key:'team',icon:Users,t:'Invite your team',s:'Managers, cashiers and storekeepers',href:`/${tenant}/settings/users`},
    ...(has('finance')?[{key:'opening',icon:FileText,t:'Enter opening balances',s:'Or import your trial balance',href:`/${tenant}/finance`}]:[]),
    ...(has('inventory')?[{key:'products',icon:Package,t:'Add your first products',s:'Or import a price list from Excel',href:`/${tenant}/inventory/products`}]:[]),
    ...(has('sales')?[{key:'invoice',icon:ScanLine,t:'Make your first invoice',s:'See how it posts to your books',href:`/${tenant}/sales/invoices`}]:[]),
    ...(has('pos')?[{key:'register',icon:ShoppingCart,t:'Open your first register shift',s:'Your shop register is ready for walk-in sales',href:`/${tenant}/pos/register`}]:[]),
  ];
  const toggle=(k:string)=>{const next=done.includes(k)?done.filter(x=>x!==k):[...done,k];setDone(next);
    try{localStorage.setItem(`tectonic-first-tasks-${tenant}`,JSON.stringify(next));}catch{}};
  const pct=tasks.length?Math.round(done.length/tasks.length*100):0;
  return <div className="ob" style={{minHeight:'auto'}}><div className="ob-main" style={{paddingTop:'var(--space-4)'}}>
    <Blobby className="ob-blobby" size={88} mood="success" autoTricks label="Blobby celebrating your new system"/>
    <div className="ob-eyebrow">Your system is live</div>
    <h1 tabIndex={-1} className="ob-h1">{name} is live on Tectonic</h1>
    <p className="ob-sub">I set up {modules.length} module{modules.length===1?'':'s'}{mine?.profile?.locations?.length?` across ${mine.profile.locations.length} location${mine.profile.locations.length===1?'':'s'}`:''}. Here are the next things that make the biggest difference.</p>
    <div className="ob-panel" style={{marginBottom:'var(--space-6)'}}>
      <h2 style={{marginTop:0}}>Getting started · {done.length} of {tasks.length} done</h2>
      <div className="ob-bar" role="progressbar" aria-label="Getting started progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-valuetext={`${done.length} of ${tasks.length} tasks done, ${pct}%`}><div style={{width:`${pct}%`}}/></div>
      {tasks.map(t=><div key={t.key} className="ob-kv" style={{alignItems:'center'}}>
        <span className="ob-task-text">
          <button type="button" className="ob-chip" aria-pressed={done.includes(t.key)} aria-label={`Mark “${t.t}” ${done.includes(t.key)?'not done':'done'}`} onClick={()=>toggle(t.key)}>
            {done.includes(t.key)?<><Check size={14} aria-hidden="true"/>Done</>:'Mark done'}</button>
          <span className="ob-task-copy"><b style={{display:'block'}}>{t.t}</b><span className="ob-muted">{t.s}</span></span>
        </span>
        <Link className="ob-btn" href={t.href} aria-label={`Open ${t.t}`}>Open<ArrowRight className="ob-arrow" size={15} aria-hidden="true"/></Link>
      </div>)}
    </div>
    <h2>Your modules</h2>
    {modules.length?<div className="ob-grid">{modules.map(k=>{const Icon=ICONS[k]||Sparkles;const m=MODULES.find(x=>x.key===k);
      return <Link key={k} href={`/${tenant}/${HREF[k]||k}`} className="ob-card">
        <div className="ob-icon" aria-hidden="true"><Icon size={20}/></div><h3>{moduleName(k)}</h3><p>{m?.sub}</p>
        <p style={{marginTop:'var(--space-2)',color:'var(--lime-text)',fontWeight:600}}>Open {moduleName(k)}</p></Link>;})}</div>
    :<div className="ob-alert warning"><b>No modules found for {tenant} yet</b>Finish setup, or sign in with the owner account that built this workspace. <Link href="/onboarding/welcome" style={{color:'var(--lime-text)'}}>Start setup</Link></div>}
    <div className="ob-panel" style={{marginTop:'var(--space-6)'}}>
      <h2 style={{marginTop:0}}>Take a 2-minute tour</h2>
      <div className="ob-kv"><span><Search size={14} aria-hidden="true"/> Find anything</span><span className="mono">⌘K</span></div>
      <div className="ob-kv"><span><Sparkles size={14} aria-hidden="true"/> Ask me anything about your business</span><span className="mono">⌘J</span></div>
      <div className="ob-kv"><span>Change a module in plain words</span>
        <Link href={`/${tenant}/settings/modules/${modules[0]||'inventory'}/builder`} style={{color:'var(--lime-text)',fontWeight:600}}>Open the module builder</Link></div>
    </div>
    <div className="ob-actions"><Link className="ob-btn" href={`/${tenant}/settings/modules`}>Manage modules</Link>
      <Link className="ob-btn primary" href={`/${tenant}`}>Go to your workspace<ArrowRight className="ob-arrow" size={16} aria-hidden="true"/></Link></div>
  </div></div>;
}
