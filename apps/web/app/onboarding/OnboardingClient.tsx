'use client';
import './onboarding.css';
import {useCallback,useEffect,useId,useMemo,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {ArrowLeft,ArrowRight,BadgeCheck,Boxes,Check,Circle,Clock,Factory,Globe,Handshake,HardHat,Headset,LoaderCircle,Lock,Package,Pill,Plus,RefreshCw,Send,ShoppingCart,Sparkles,SquareKanban,Store,Trash2,TriangleAlert,Truck,Upload,Users,UtensilsCrossed,Wallet,Wrench} from 'lucide-react';
import {act} from '../../lib/api';
import {Blobby,type BlobbyHandle} from '@tectonic/ui';
import {MODULES,STEP_META,STEPS,SLOT_LABELS,businessTypeStepValid,cleanProfile,closure,dependentsOf,depsOf,extractSlug,fallbackPlan,loadState,mergeProfile,moduleName,normalizePlan,profileHash,saveState,type ModuleKey,type OnbState,type Step} from './shared';

const MODULE_ICONS:Record<string,any>={finance:Wallet,sales:Handshake,inventory:Boxes,purchasing:Truck,pos:ShoppingCart,manufacturing:Factory,people:Users,projects:SquareKanban,service:Headset};
const BIZ_TYPES=[
 {key:'manufacturing',t:'Manufacturing',s:'You make what you sell',icon:Factory},
 {key:'retail',t:'Retail shop',s:'One or more stores, walk-in customers',icon:Store},
 {key:'pharmacy',t:'Pharmacy',s:'Medicines, batches and expiry dates',icon:Pill},
 {key:'wholesale_trading',t:'Wholesale / trading',s:'Buying and selling in bulk, on credit',icon:Package},
 {key:'distribution',t:'Distribution',s:'Routes, vans and retailer orders',icon:Truck},
 {key:'restaurant',t:'Restaurant / café',s:'Menu, tables, kitchen and delivery',icon:UtensilsCrossed},
 {key:'services',t:'Services',s:'Jobs, visits and billing for work done',icon:Wrench},
 {key:'construction',t:'Construction',s:'Sites, projects and materials',icon:HardHat},
 {key:'other',t:'Something else',s:'Describe it and I will work it out',icon:Sparkles},
];
const PALETTES=[{key:'lime',n:'Tectonic lime',v:'var(--lime)'},{key:'blue',n:'Indigo',v:'var(--chart-2)'},{key:'rose',n:'Rose',v:'var(--chart-3)'},{key:'amber',n:'Thread gold',v:'var(--chart-4)'},{key:'violet',n:'Violet',v:'var(--chart-5)'},{key:'ink',n:'Ink',v:'var(--inverse)'}];
const prevStep=(s:Step)=>STEPS[Math.max(0,STEPS.indexOf(s)-1)];
const nextStep=(s:Step)=>STEPS[Math.min(STEPS.length-1,STEPS.indexOf(s)+1)];

export default function OnboardingClient({step}:{step:Step}){
  const router=useRouter();
  const [st,setSt]=useState<OnbState|null>(null);
  const [notice,setNotice]=useState('');
  useEffect(()=>{setSt(loadState());},[]);
  useEffect(()=>{if(st)saveState(st);},[st]);
  const update=useCallback((fn:(s:OnbState)=>OnbState)=>setSt(s=>s?fn(s):s),[]);
  const setProfile=useCallback((patch:Record<string,any>)=>update(s=>({...s,profile:{...s.profile,...patch}})),[update]);
  const go=(s:Step)=>router.push(`/onboarding/${s}`);
  const mainRef=useRef<HTMLElement>(null);
  const loaded=!!st;
  useEffect(()=>{if(loaded)mainRef.current?.querySelector<HTMLElement>('h1')?.focus();},[step,loaded]);
  if(!st)return <div className="ob"><main className="ob-main" aria-busy="true"><p className="ob-muted" role="status">Loading your setup…</p></main></div>;
  const meta=STEP_META[step];
  return <div className="ob">
    <header className="ob-top">
      <span className="ob-brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="ob-logo ob-logo-dark" src="/brand/logo-dark.svg" alt="" width={34} height={34}/>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="ob-logo ob-logo-light" src="/brand/logo-light.svg" alt="" width={34} height={34}/>
        <span>Tectonic</span>
      </span>
      <span className="ob-step">{meta.label}</span>
      <span className="ob-progress" role="progressbar" aria-valuenow={meta.pct} aria-valuemin={0} aria-valuemax={100}
        aria-label="Setup progress" aria-valuetext={`${meta.label}, ${meta.pct}%`}>
        <span className="ob-progress-track"><span className="ob-progress-fill" style={{width:`${meta.pct}%`}}/></span>
      </span>
      <button type="button" className="ob-save" onClick={()=>{saveState(st);setNotice('Saved on this device. Come back any time and pick up where you left off.');}}>Save and finish later</button>
    </header>
    <main className="ob-main" ref={mainRef}>
      {notice&&<div className="ob-alert agent" role="status">{notice}</div>}
      {step==='welcome'&&<Welcome go={go}/>}
      {step==='business-type'&&<BusinessType st={st} setProfile={setProfile} go={go}/>}
      {step==='questions'&&<Questions st={st} setProfile={setProfile} go={go}/>}
      {step==='modules'&&<Modules st={st} update={update} go={go}/>}
      {step==='describe'&&<Describe st={st} update={update} go={go}/>}
      {step==='follow-up'&&<FollowUp st={st} update={update} go={go}/>}
      {step==='building'&&<Building st={st} update={update} go={go}/>}
      {step==='branding'&&<Branding st={st} update={update}/>}
    </main>
  </div>;
}
function Actions({back,next,nextLabel,disabled,onNext,skipLabel,onSkip}:{back?:()=>void;next?:()=>void;nextLabel?:string;disabled?:boolean;onNext?:()=>void;skipLabel?:string;onSkip?:()=>void}){
  return <div className="ob-actions">
    <div>{back&&<button type="button" className="ob-btn" onClick={back}><ArrowLeft className="ob-arrow" size={16} aria-hidden="true"/>Back</button>}
    {skipLabel&&<button type="button" className="ob-btn" onClick={onSkip}>{skipLabel}</button>}</div>
    {nextLabel&&<button type="button" className="ob-btn primary" disabled={disabled} onClick={onNext||next}>{nextLabel}<ArrowRight className="ob-arrow" size={16} aria-hidden="true"/></button>}
  </div>;
}
function Welcome({go}:{go:(s:Step)=>void}){
  return <div className="ob-welcome">
    <div className="ob-hero-center">
    <Blobby className="ob-blobby" size={96} mood="idle" autoTricks sleepAfterMs={null} label="Blobby, your setup helper"/>
    <div className="ob-eyebrow">Welcome to Tectonic</div>
    <h1 tabIndex={-1} className="ob-h1 big">Make your business digital in an afternoon</h1>
    <p className="ob-sub">Tell me what you do. I set up accounting, stock, sales, people and anything else you need, in your language and your currency. You can change everything later.</p>
    </div>
    <div className="ob-grid">
      {[{icon:Clock,t:'About 20 minutes',s:'Answer a few questions; I do the setup'},{icon:Globe,t:'English and اردو',s:'Roman Urdu works too — talk the way you talk'},{icon:BadgeCheck,t:'FBR and ZATCA ready',s:'Tax invoices from day one'}].map(c=>
        <div className="ob-card" key={c.t}><div className="ob-icon" aria-hidden="true"><c.icon size={20}/></div><h2 lang={c.t.includes('اردو')?'ur':undefined} dir="auto">{c.t}</h2><p>{c.s}</p></div>)}
    </div>
    <Actions nextLabel="Start setup" onNext={()=>go('business-type')}/>
  </div>;
}
function BusinessType({st,setProfile,go}:{st:OnbState;setProfile:(p:any)=>void;go:(s:Step)=>void}){
  const p=st.profile;const [tried,setTried]=useState(false);
  // business_name is optional: only the type gates this step. A name can
  // still be added here or later at the branding step.
  const valid=businessTypeStepValid(p);
  return <>
    <div className="ob-eyebrow">Step 1 of 5</div>
    <h1 tabIndex={-1} className="ob-h1">What does your business do?</h1>
    <p className="ob-sub">Pick the closest one. Your business name is optional here — you can add it now or at the branding step. You can describe the details in your own words later.</p>
    <div className="ob-row2">
      <div className="ob-field"><label htmlFor="bn">Business name (optional)</label>
        <input id="bn" className="ob-input" autoComplete="organization" value={p.business_name||''} placeholder="e.g. Rehman Textile Mills" onChange={e=>setProfile({business_name:e.target.value})}/></div>
      <div className="ob-field"><label htmlFor="city">City</label>
        <input id="city" className="ob-input" autoComplete="address-level2" value={p.city||''} placeholder="e.g. Faisalabad" onChange={e=>setProfile({city:e.target.value})}/></div>
    </div>
    <div className="ob-field"><label htmlFor="ind">Industry, in your words (optional)</label>
      <input id="ind" className="ob-input" value={p.industry||''} placeholder="e.g. textile mill, pharmacy, restaurant chain…" onChange={e=>setProfile({industry:e.target.value})}/></div>
    <div className="ob-grid" role="group" aria-label="Business type" aria-describedby={tried&&!p.business_type?'biz-err':undefined}>
      {BIZ_TYPES.map(b=><button type="button" key={b.key} aria-pressed={p.business_type===b.key} className={`ob-card${p.business_type===b.key?' sel':''}`}
        onClick={()=>setProfile({business_type:b.key,manufactures:b.key==='manufacturing'?true:p.manufactures,pos_needed:['retail','pharmacy','restaurant'].includes(b.key)?true:p.pos_needed,holds_stock:['retail','pharmacy','wholesale_trading','distribution','manufacturing'].includes(b.key)?true:p.holds_stock})}>
        <div className="ob-icon" aria-hidden="true"><b.icon size={20}/></div><h2>{b.t}{p.business_type===b.key&&<span className="ob-tag">Selected</span>}</h2><p>{b.s}</p></button>)}
    </div>
    {tried&&!p.business_type&&<div className="ob-err" id="biz-err" role="alert">Pick the closest business type to continue.</div>}
    <Actions back={()=>go('welcome')} nextLabel="Continue" onNext={()=>{setTried(true);if(valid)go('questions');}}/>
  </>;
}
function Choice({q,opts,value,onPick,multi}:{q:string;opts:{l:string;v:any;rec?:boolean}[];value:any;onPick:(v:any)=>void;multi?:boolean}){
  const sel=(v:any)=>multi?Array.isArray(value)&&value.includes(v):value===v;
  const qid=useId();
  return <div className="ob-q"><h2 id={qid}>{q}</h2><div className="ob-opts" role="group" aria-labelledby={qid}>
    {opts.map(o=><button type="button" key={String(o.v)} aria-pressed={sel(o.v)} className={`ob-chip${sel(o.v)?' sel':''}`}
      onClick={()=>onPick(multi?(sel(o.v)?(value||[]).filter((x:any)=>x!==o.v):[...(value||[]),o.v]):o.v)}>
      {sel(o.v)&&<Check size={14} aria-hidden="true"/>}{o.l}{o.rec&&<span className="ob-rec">Recommended</span>}</button>)}
  </div></div>;
}
function Questions({st,setProfile,go}:{st:OnbState;setProfile:(p:any)=>void;go:(s:Step)=>void}){
  const p=st.profile;const yn=[{l:'Yes',v:true},{l:'No',v:false}];
  const locs:any[]=p.locations?.length?p.locations:[{name:'Main location',kind:'store'}];
  const setLoc=(i:number,patch:any)=>setProfile({locations:locs.map((l,j)=>j===i?{...l,...patch}:l)});
  return <>
    <div className="ob-eyebrow">Step 2 of 5</div>
    <h1 tabIndex={-1} className="ob-h1">A few quick questions</h1>
    <p className="ob-sub">So I switch on the right things. Skip any you are not sure about.</p>
    <Choice q="How many people work for you?" value={p.staff_count} onPick={v=>setProfile({staff_count:v,payroll_needed:v>=10?true:p.payroll_needed})}
      opts={[{l:'1–10',v:5},{l:'11–50',v:30},{l:'51–250',v:100},{l:'250+',v:300}]}/>
    <Choice q="What do you sell?" multi value={p.sells} onPick={v=>setProfile({sells:v})}
      opts={[{l:'Products',v:'products'},{l:'Services',v:'services'}]}/>
    <Choice q="Where do you sell?" multi value={p.sales_channels} onPick={v=>setProfile({sales_channels:v,pos_needed:v.includes('walk_in')?true:p.pos_needed,credit_sales:v.includes('wholesale')?true:p.credit_sales})}
      opts={[{l:'Walk-in customers',v:'walk_in'},{l:'Wholesale buyers',v:'wholesale'},{l:'Online',v:'online'},{l:'Distributors',v:'distributors'},{l:'Contracts',v:'contracts'}]}/>
    <div className="ob-row2">
      <Choice q="Do you hold stock?" value={p.holds_stock} onPick={v=>setProfile({holds_stock:v})} opts={yn}/>
      <Choice q="Do you buy from suppliers?" value={p.buys_from_suppliers} onPick={v=>setProfile({buys_from_suppliers:v})} opts={yn}/>
      <Choice q="Do you make what you sell?" value={p.manufactures} onPick={v=>setProfile({manufactures:v})} opts={yn}/>
      <Choice q="Do customers buy on credit?" value={p.credit_sales} onPick={v=>setProfile({credit_sales:v})} opts={yn}/>
      <Choice q="Do you need a shop register (POS)?" value={p.pos_needed} onPick={v=>setProfile({pos_needed:v})} opts={yn}/>
      <Choice q="Do you run payroll?" value={p.payroll_needed} onPick={v=>setProfile({payroll_needed:v})} opts={yn}/>
      <Choice q="Do you run projects or site work?" value={p.projects} onPick={v=>setProfile({projects:v})} opts={yn}/>
      <Choice q="Do you service customers after the sale?" value={p.after_sales_service} onPick={v=>setProfile({after_sales_service:v})} opts={yn}/>
    </div>
    <div className="ob-q"><h2>Your locations</h2>
      {locs.map((l,i)=><div className="ob-loc" key={i}>
        <input className="ob-input" autoComplete="off" aria-label={`Location ${i+1} name`} value={l.name} onChange={e=>setLoc(i,{name:e.target.value})}/>
        <select className="ob-select" aria-label={`Location ${i+1} kind`} value={l.kind} onChange={e=>setLoc(i,{kind:e.target.value})}>
          <option value="store">Store</option><option value="warehouse">Warehouse</option><option value="factory">Factory</option><option value="office">Office</option>
        </select>
        {locs.length>1&&<button type="button" className="ob-btn" aria-label={`Remove location ${i+1}${l.name?`: ${l.name}`:''}`} onClick={()=>setProfile({locations:locs.filter((_,j)=>j!==i)})}><Trash2 size={16}/></button>}
      </div>)}
      <button type="button" className="ob-chip" onClick={()=>setProfile({locations:[...locs,{name:'',kind:'warehouse'}]})}><Plus size={14} aria-hidden="true"/>Add location</button>
    </div>
    <div className="ob-row2">
      <div className="ob-field"><label htmlFor="cur">Currency</label>
        <select id="cur" className="ob-select" value={p.currency||'PKR'} onChange={e=>setProfile({currency:e.target.value,country:e.target.value==='AED'?'AE':e.target.value==='SAR'?'SA':'PK'})}>
          <option>PKR</option><option>AED</option><option>SAR</option><option>USD</option><option>EUR</option></select></div>
      <div className="ob-field"><label htmlFor="fy">Fiscal year starts in</label>
        <select id="fy" className="ob-select" value={p.fiscal_year_start_month||7} onChange={e=>setProfile({fiscal_year_start_month:Number(e.target.value)})}>
          {['January','February','March','April','May','June','July','August','September','October','November','December'].map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select></div>
    </div>
    <Choice q="Are you registered for sales tax?" value={p.tax?.sales_tax_registered} onPick={v=>setProfile({tax:{...(p.tax||{}),sales_tax_registered:v}})} opts={yn}/>
    <Actions back={()=>go(prevStep('questions'))} nextLabel="Continue" onNext={()=>go('modules')}/>
  </>;
}
function Modules({st,update,go}:{st:OnbState;update:(f:(s:OnbState)=>OnbState)=>void;go:(s:Step)=>void}){
  const [loading,setLoading]=useState(false);const [err,setErr]=useState('');const [warn,setWarn]=useState('');
  const hash=profileHash(cleanProfile(st.profile));
  const fetchPlan=useCallback(async(force=false)=>{
    if(!force&&st.plan&&st.planFor===hash)return;
    setLoading(true);setErr('');
    try{
      const data=await act('onboard.plan',{profile:cleanProfile(st.profile)});
      const plan=normalizePlan(data);
      if(!plan)throw new Error('I could not read the module plan that came back.');
      update(s=>({...s,plan,planFor:hash,selected:[...new Set(['finance',...plan.modules.map(m=>m.key),...closure(plan.modules.map(m=>m.key))])]}));
    }catch(e:any){
      const plan=fallbackPlan(st.profile);
      setErr(`${e?.message||'The builder agent did not answer.'} I worked out a starting set from your answers instead — check it below.`);
      update(s=>({...s,plan,planFor:hash,selected:[...new Set(['finance',...plan.modules.map(m=>m.key),...closure(plan.modules.map(m=>m.key))])]}));
    }finally{setLoading(false);}
  },[hash,st.plan,st.planFor,st.profile,update]);
  useEffect(()=>{fetchPlan();},[fetchPlan]);
  const reasons=useMemo(()=>Object.fromEntries((st.plan?.modules||[]).map(m=>[m.key,m.reason])),[st.plan]);
  const toggle=(key:ModuleKey,on:boolean)=>{
    setWarn('');
    if(key==='finance'){setWarn('Finance stays on — every other module posts to your books.');return;}
    if(on){
      const need=closure([key]).filter(d=>!st.selected.includes(d));
      update(s=>({...s,selected:[...new Set([...s.selected,key,...need])]}));
      if(need.length)setWarn(`${moduleName(key)} also needs ${need.map(moduleName).join(', ')}, so I switched ${need.length===1?'it':'them'} on too.`);
    }else{
      const deps=dependentsOf(key,st.selected);
      update(s=>({...s,selected:s.selected.filter(k=>k!==key&&!deps.includes(k))}));
      if(deps.length)setWarn(`Switching off ${moduleName(key)} also switches off ${deps.map(moduleName).join(', ')}, which depend${deps.length===1?'s':''} on it.`);
    }
  };
  return <>
    <div className="ob-eyebrow">Step 3 of 5</div>
    <h1 tabIndex={-1} className="ob-h1">Here is what I recommend{st.profile.business_name?` for ${st.profile.business_name}`:''}</h1>
    <p className="ob-sub">Based on your answers. Everything is switched on for a 14-day trial; keep what you use.</p>
    {loading&&<div className="ob-alert agent" role="status"><LoaderCircle className="ob-spin" size={16}/> I am choosing modules for your business…</div>}
    {err&&<div className="ob-alert warning" role="alert"><b>Heads up</b>{err} <button type="button" className="ob-chip" onClick={()=>fetchPlan(true)}><RefreshCw size={14} aria-hidden="true"/>Try the agent again</button></div>}
    {warn&&<div className="ob-alert warning" role="status"><TriangleAlert size={16} aria-hidden="true"/> {warn}</div>}
    {st.plan?.notes&&<div className="ob-alert agent">{st.plan.notes}</div>}
    <div className="ob-modules">
    {MODULES.map(m=>{const on=st.selected.includes(m.key);const Icon=MODULE_ICONS[m.key];const needBy=dependentsOf(m.key,st.selected);
      return <div key={m.key} className={`ob-toggle-row${on?'':' off'}`}>
        <div className="ob-icon" aria-hidden="true"><Icon size={20}/></div>
        <div className="ob-toggle-text"><h2>{m.name}
          {m.key==='finance'&&<span className="ob-tag neutral"><Lock size={11}/> Essential</span>}
          {reasons[m.key]&&<span className="ob-tag">Recommended</span>}</h2>
          <p>{reasons[m.key]||m.sub}</p>
          {depsOf(m.key).length>0&&<p>Needs {depsOf(m.key).map(moduleName).join(', ')}.</p>}
          {on&&needBy.length>0&&<p>{needBy.map(moduleName).join(', ')} depend{needBy.length===1?'s':''} on this.</p>}
        </div>
        <button type="button" className="ob-switch" role="switch" aria-checked={on} aria-label={m.name} disabled={m.key==='finance'} onClick={()=>toggle(m.key,!on)}/>
      </div>;})}
    </div>
    {!!st.plan?.questions.length&&<div className="ob-alert agent"><b>I still want to check {st.plan.questions.length} thing{st.plan.questions.length===1?'':'s'}</b>
      <ul>{st.plan.questions.map(q=><li key={q}>{q}</li>)}</ul>I will ask after you describe how you work.</div>}
    <Actions back={()=>go('questions')} nextLabel={`Continue with ${st.selected.length} module${st.selected.length===1?'':'s'}`} disabled={loading||!st.selected.length} onNext={()=>go('describe')}/>
  </>;
}
function Describe({st,update,go}:{st:OnbState;update:(f:(s:OnbState)=>OnbState)=>void;go:(s:Step)=>void}){
  const [draft,setDraft]=useState('');const [busy,setBusy]=useState(false);const [lastFailed,setLastFailed]=useState('');
  const endRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;endRef.current?.scrollIntoView({behavior:reduce?'auto':'smooth',block:'nearest'});},[st.chat.length,busy]);
  const send=async(text:string)=>{
    const message=text.trim();if(!message||busy)return;
    setBusy(true);setDraft('');setLastFailed('');
    update(s=>({...s,chat:[...s.chat,{role:'user',text:message}]}));
    try{
      const data:any=await act('onboard.turn',{message,profile:cleanProfile(st.profile),conversationId:st.conversationId||undefined,pendingSlot:st.missingSlots[0],turn:st.chat.filter(m=>m.role==='user').length+1});
      const reply=String(data?.reply||data?.message||data?.text||'Got it. Tell me more, or press “That’s it, build it”.');
      const upd=data?.profile_update||data?.profileUpdate||data?.profile;
      const missing:string[]=Array.isArray(data?.missing_slots)?data.missing_slots:(Array.isArray(data?.missingSlots)?data.missingSlots:st.missingSlots);
      update(s=>({...s,profile:upd?mergeProfile(s.profile,upd):s.profile,missingSlots:missing,describeDone:!!data?.done||s.describeDone,conversationId:data?.conversationId||s.conversationId,
        chat:[...s.chat,{role:'agent',text:reply,steps:Array.isArray(data?.steps)?data.steps.map(String):undefined,tone:data?.kind==='question'?'question':data?.kind==='refuse'?'refuse':undefined}]}));
    }catch(e:any){
      setLastFailed(message);
      update(s=>({...s,chat:[...s.chat,{role:'agent',tone:'error',text:`I could not reach the setup agent (${e?.message||'request failed'}). Your words are saved — try sending again.`}]}));
    }finally{setBusy(false);}
  };
  const facts=Object.entries(st.profile).filter(([k,v])=>v!==undefined&&v!==''&&!(Array.isArray(v)&&!v.length)&&!['tax','confidence'].includes(k));
  return <>
    <div className="ob-eyebrow">Step 4 of 5</div>
    <h1 tabIndex={-1} className="ob-h1">Tell me how you work</h1>
    <p className="ob-sub">Type in English, Urdu or Roman Urdu — whichever is easiest. I set up your products, warehouses, approval rules and reports from what you say.</p>
    <div className="ob-chat" aria-live="polite">
      {!st.chat.length&&<div className="ob-msg agent" dir="auto"><div className="ob-who"><Sparkles size={12} aria-hidden="true"/>Tectonic agent</div>
        Assalam-o-alaikum. What do you sell, where do you buy from, and what is the one thing that wastes your time every week?</div>}
      {st.chat.map((m,i)=><div key={i} className={`ob-msg ${m.role}${m.tone?` ${m.tone}`:''}`} dir="auto" lang={/[\u0600-\u06FF]/.test(m.text)?'ur':undefined}>
        {m.role==='agent'&&<div className="ob-who"><Sparkles size={12} aria-hidden="true"/>Tectonic agent{m.tone==='question'?' · one question':m.tone==='refuse'?' · cannot do that':''}</div>}
        {m.text}{!!m.steps?.length&&<ul>{m.steps.map(s=><li key={s}>{s}</li>)}</ul>}</div>)}
      {busy&&<div className="ob-msg agent"><LoaderCircle className="ob-spin" size={16}/> I am reading that…</div>}
      <div ref={endRef}/>
    </div>
    {lastFailed&&<button type="button" className="ob-chip" onClick={()=>send(lastFailed)}><RefreshCw size={14} aria-hidden="true"/>Send that again</button>}
    <div className="ob-sug">
      {['We buy on credit and sell on credit','Purchases over 5 lakh need my approval','Hum teen dukaanon se bechte hain','ہم ادھار پر خریدتے اور بیچتے ہیں','Our year ends in June'].map(s=>
        <button type="button" key={s} className="ob-chip" dir="auto" lang={/[\u0600-\u06FF]/.test(s)?'ur':undefined} disabled={busy} onClick={()=>send(s)}>{s}</button>)}
    </div>
    <div className="ob-composer">
      <textarea className="ob-textarea" dir="auto" rows={2} value={draft} placeholder="Keep talking… English, اردو or Roman Urdu"
        aria-label="Describe your business" aria-describedby="ob-composer-hint" onChange={e=>setDraft(e.target.value)}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send(draft);}}}/>
      <button type="button" className="ob-btn primary" disabled={busy||!draft.trim()} onClick={()=>send(draft)}><Send size={16} aria-hidden="true"/>Send</button>
    </div>
    <p className="ob-muted" id="ob-composer-hint">Enter sends · Shift+Enter for a new line</p>
    {!!facts.length&&<div className="ob-panel" style={{marginTop:'var(--space-4)'}}>
      <h2 style={{marginTop:0}}>Here is what I have so far</h2>
      {facts.slice(0,10).map(([k,v])=><div className="ob-kv" key={k}><span>{SLOT_LABELS[k]||k}</span><span dir="auto">{Array.isArray(v)?v.map((x:any)=>typeof x==='object'?x.name||JSON.stringify(x):String(x)).join(', '):typeof v==='boolean'?(v?'Yes':'No'):String(v)}</span></div>)}
      {!!st.missingSlots.length&&<p className="ob-muted">Still to learn: {st.missingSlots.map(s=>SLOT_LABELS[s]||s).join(', ')}.</p>}
      {st.describeDone&&<p className="ob-muted">I have enough to build. You can keep talking, or build now.</p>}
    </div>}
    <Actions back={()=>go('modules')} nextLabel="That’s it, build it" onNext={()=>go('follow-up')}/>
  </>;
}
function FollowUp({st,update,go}:{st:OnbState;update:(f:(s:OnbState)=>OnbState)=>void;go:(s:Step)=>void}){
  const questions=useMemo(()=>{
    const qs=[...(st.plan?.questions||[])];
    for(const slot of st.missingSlots){if(qs.length>=3)break;qs.push(`Tell me about your ${SLOT_LABELS[slot]||slot}.`);}
    if(!qs.length){
      if(st.profile.holds_stock)qs.push('How do you value your stock — average cost, or first in, first out?');
      if(st.profile.holds_stock)qs.push('Do you track stock by batch or lot?');
      qs.push('Anything special I should respect — approval limits, units, or rules of thumb?');
    }
    return [...new Set(qs)].slice(0,3);
  },[st.plan,st.missingSlots,st.profile.holds_stock]);
  const finish=(skip:boolean)=>{
    if(!skip)update(s=>{const notes=questions.map(q=>s.followUp[q]).filter(Boolean);
      return {...s,profile:{...s.profile,special_rules:[...new Set([...(s.profile.special_rules||[]),...notes])]}};});
    go('building');
  };
  return <>
    <div className="ob-eyebrow">Step 4 of 5</div>
    <h1 tabIndex={-1} className="ob-h1">{questions.length} thing{questions.length===1?'':'s'} to check before I build</h1>
    <p className="ob-sub">Answer these and I get the details right the first time. Skip and I use sensible defaults.</p>
    {questions.map((q,i)=><div className="ob-field" key={q}><label htmlFor={`fu-${i}`} dir="auto">{q}</label>
      <input id={`fu-${i}`} className="ob-input" dir="auto" autoComplete="off" value={st.followUp[q]||''} placeholder="Your answer (optional)"
        onChange={e=>update(s=>({...s,followUp:{...s.followUp,[q]:e.target.value}}))}/></div>)}
    <div className="ob-alert agent"><b>Why I am asking</b>Getting valuation, tracking and approval rules right now saves fixing reports later. You can change every one of these in Settings.</div>
    <Actions back={()=>go('describe')} skipLabel="Skip, use the defaults" onSkip={()=>finish(true)} nextLabel="Build my system" onNext={()=>finish(false)}/>
  </>;
}
function Building({st,update,go}:{st:OnbState;update:(f:(s:OnbState)=>OnbState)=>void;go:(s:Step)=>void}){
  const modules=st.selected.length?st.selected:['finance'];
  const steps=useMemo(()=>['Create your workspace and owner account','Set up your chart of accounts and fiscal year',
    ...modules.map(m=>`Switch on ${moduleName(m)}`), 'Add starter reports and approval rules','Check everything balances'],[modules.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const [doneCount,setDoneCount]=useState(0);const [err,setErr]=useState('');const [finished,setFinished]=useState(false);
  const blobby=useRef<BlobbyHandle>(null);
  useEffect(()=>{if(finished)blobby.current?.trick('dance');},[finished]);
  const started=useRef(false);
  const hash=profileHash(cleanProfile(st.profile),modules.join(','));
  const run=useCallback(async()=>{
    setErr('');setFinished(false);setDoneCount(0);
    const tick=setInterval(()=>setDoneCount(c=>Math.min(c+1,steps.length-1)),700);
    try{
      const planModules=modules.map(k=>st.plan?.modules.find(m=>m.key===k)||{key:k,reason:''});
      const data:any=await act('onboard.applyPlan',{profile:cleanProfile(st.profile),modules:planModules,conversationId:st.conversationId||undefined});
      clearInterval(tick);setDoneCount(steps.length);setFinished(true);
      const slug=extractSlug(data);
      update(s=>({...s,buildResult:data,tenantSlug:slug||s.tenantSlug,builtFor:hash,
        branding:{...s.branding,name:s.branding.name||s.profile.business_name||''}}));
      setTimeout(()=>go('branding'),1100);
    }catch(e:any){clearInterval(tick);setErr(e?.message||'Building failed. Nothing was charged; try again.');}
  },[hash,modules.join(','),steps.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{if(started.current)return;started.current=true;
    if(st.builtFor===hash&&st.buildResult){setDoneCount(steps.length);setFinished(true);return;}
    // Opened directly (bookmark, refresh in a new tab) with nothing to build yet: start at the beginning instead of failing.
    if(!st.profile?.business_type){go('business-type');return;}
    run();},[]); // eslint-disable-line react-hooks/exhaustive-deps
  const pct=Math.round((doneCount/steps.length)*100);
  return <>
    <div className="ob-hero-center">
    <Blobby ref={blobby} className="ob-blobby" size={96} mood={err?'sad':finished?'success':'working'} sleepAfterMs={null} label="Blobby building your system"/>
    <div className="ob-eyebrow">Building{finished?' · done':'…'}</div>
    <h1 tabIndex={-1} className="ob-h1">Setting up {st.profile.business_name||'your business'}</h1>
    <p className="ob-sub">{finished?'Your system is built. One last step: make it look like yours.':'I am switching on '+modules.length+' modules. Keep this page open for a moment.'}</p>
    </div>
    <div className="ob-bar" role="progressbar" aria-label="Building progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-valuetext={`${doneCount} of ${steps.length} steps done, ${pct}%`}><div style={{width:`${pct}%`}}/></div>
    <div className="ob-panel"><ul className="ob-steps">
      {steps.map((s,i)=><li key={s} className={i<doneCount?'done':'todo'} aria-current={i===doneCount&&!err&&!finished?'step':undefined}>
        {i<doneCount?<Check size={18} color="var(--lime-text)" aria-hidden="true"/>:i===doneCount&&!err?<LoaderCircle className="ob-spin" size={18} aria-hidden="true"/>:<Circle size={18} aria-hidden="true"/>}
        <span>{s}{i===doneCount&&!err&&!finished?'…':''}<span className="ob-sr">{i<doneCount?' — done':i===doneCount&&!err&&!finished?' — in progress':' — waiting'}</span></span></li>)}
    </ul></div>
    {err&&<div className="ob-alert danger" role="alert"><b>I hit a problem</b>{err}</div>}
    <Actions back={()=>go('follow-up')} nextLabel={err?'Try building again':finished?'Continue to branding':undefined}
      onNext={err?run:()=>go('branding')}/>
  </>;
}
function Branding({st,update}:{st:OnbState;update:(f:(s:OnbState)=>OnbState)=>void}){
  const router=useRouter();const b=st.branding;
  const [slug,setSlug]=useState(st.tenantSlug||'');
  const setB=(patch:any)=>update(s=>({...s,branding:{...s.branding,...patch}}));
  const onLogo=(f:File|undefined)=>{
    if(!f)return;
    if(f.size>400_000){setB({logoName:f.name,logoDataUrl:''});return;}
    const r=new FileReader();r.onload=()=>setB({logoName:f.name,logoDataUrl:String(r.result||'')});r.readAsDataURL(f);
  };
  const finish=async()=>{const target=(slug||st.tenantSlug).trim();if(!target)return;
    // Persist the document name on the workspace when signed in as its
    // owner; palette/logo stay on this device until Settings branding.
    try{const name=(b.name||st.profile.business_name||'').trim();
      if(name)await act('settings.updateBranding',{displayName:name});}catch{/* guest or not owner yet */}
    router.push(`/${target}/onboarding/live`);}
  const palette=PALETTES.find(p=>p.key===b.palette)||PALETTES[0];
  return <>
    <div className="ob-eyebrow">Step 5 of 5</div>
    <h1 tabIndex={-1} className="ob-h1">Make it look like yours</h1>
    <p className="ob-sub">Your name, logo and colours go on invoices, receipts and messages to customers.</p>
    <div className="ob-row2">
      <div>
        <div className="ob-field"><label htmlFor="bname">Business name on documents</label>
          <input id="bname" className="ob-input" autoComplete="organization" value={b.name||st.profile.business_name||''} onChange={e=>setB({name:e.target.value})}/></div>
        <div className="ob-field"><label htmlFor="logo">Upload your logo</label>
          <input id="logo" className="ob-input" type="file" aria-describedby={b.logoName?'logo-note':undefined} accept="image/*,.svg" onChange={e=>onLogo(e.target.files?.[0])}/>
          {b.logoName&&<p className="ob-muted" id="logo-note"><Upload size={13} aria-hidden="true"/> {b.logoName}{b.logoDataUrl?'':' (kept by name only — file was large)'}</p>}</div>
        <div className="ob-field"><span className="ob-label" id="palette-label">Brand colour</span>
          <div className="ob-swatches" role="group" aria-labelledby="palette-label">{PALETTES.map(p=><button type="button" key={p.key} className={`ob-swatch${b.palette===p.key?' sel':''}`}
            aria-pressed={b.palette===p.key} onClick={()=>setB({palette:p.key})}><i aria-hidden="true" style={{background:p.v}}/>{p.n}</button>)}</div></div>
        {!st.tenantSlug&&<div className="ob-field"><label htmlFor="slug">Workspace address</label>
          <input id="slug" className="ob-input" autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby="slug-note" value={slug} placeholder="e.g. rehman" onChange={e=>setSlug(e.target.value.replace(/[^a-z0-9-]/gi,'').toLowerCase())}/>
          <p className="ob-muted" id="slug-note">I did not get your workspace address back from the build step. Enter it, or sign in and open your workspace.</p></div>}
      </div>
      <div className="ob-panel" aria-label="Receipt preview">
        <div style={{height:6,borderRadius:'var(--radius-full)',background:palette.v,marginBottom:'var(--space-4)'}}/>
        {b.logoDataUrl&&/* eslint-disable-next-line @next/next/no-img-element */<img src={b.logoDataUrl} alt="" style={{height:40,objectFit:'contain',marginBottom:'var(--space-3)'}}/>}
        <h2 style={{margin:'0 0 var(--space-3)'}}>Preview · WhatsApp receipt</h2>
        <div className="ob-kv"><span>From</span><span>{b.name||st.profile.business_name||'Your business'}{st.profile.city?` · ${st.profile.city}`:''}</span></div>
        <div className="ob-kv"><span>Receipt</span><span className="mono">R-2026-0001</span></div>
        <div className="ob-kv"><span>Total</span><span>{st.profile.currency||'PKR'} 2,900</span></div>
        <div className="ob-kv"><span>Footer</span><span>Shukriya! Exchange within 7 days.</span></div>
      </div>
    </div>
    <Actions skipLabel="Skip for now" onSkip={finish} nextLabel="Finish" disabled={!(slug||st.tenantSlug).trim()} onNext={finish}/>
    {!(slug||st.tenantSlug).trim()&&<p className="ob-muted">No workspace address yet — <a href="/sign-in" style={{color:'var(--lime-text)'}}>sign in</a> to open your system.</p>}
  </>;
}
