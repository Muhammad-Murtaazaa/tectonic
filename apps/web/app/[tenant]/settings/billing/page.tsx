'use client';
import {useState} from 'react';
import {act} from '../../../../lib/api';
import {page,card,muted,btn,th,td,Head,State,Notice,useLoad,Badge} from '../company/shared';

const LABEL:Record<string,string>={users:'Users',modules:'Modules',agentActions:'Agent actions this month',locations:'Locations'};

export default function BillingPage(){
  const {data,error,loading,reload,setData}=useLoad('settings.billing');
  const [msg,setMsg]=useState('');const [err,setErr]=useState('');const [busy,setBusy]=useState('');
  if(loading||error)return <State loading={loading} error={error} reload={reload} title="Billing and plan"/>;
  const current=data.plans.find((p:any)=>p.key===data.plan)||data.plans[0];
  async function change(plan:any){
    if(!window.confirm(`Change to the ${plan.name} plan (${plan.priceLabel})? Limits update immediately.`))return;
    setBusy(plan.key);setErr('');setMsg('');
    try{setData(await act('settings.changePlan',{plan:plan.key}));setMsg(`You are now on the ${plan.name} plan.`)}
    catch(e:any){setErr(e.message)}finally{setBusy('')}
  }
  return <div style={page}>
    <Head title="Billing and plan" sub={data.note}/>
    <Notice msg={msg}/><Notice msg={err} tone="danger"/>
    {!data.canChangePlan&&<Notice msg="Only the owner can change the plan." tone="warning"/>}
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(300px,1fr))',gap:18}}>
      <section style={card} aria-labelledby="billing-your-plan"><h2 id="billing-your-plan" style={{...muted,fontWeight:600,fontSize:13,margin:0}}>Your plan</h2>
        <div style={{fontSize:28,lineHeight:'34px',fontWeight:500,letterSpacing:'-0.015em',margin:'6px 0 2px'}}>{current.name}</div>
        <div style={muted}>{current.priceLabel}{data.status==='draft'?' · workspace still in setup':''}</div>
        <div style={{marginTop:14}}><Badge text="Manual invoice" tone="neutral"/></div>
      </section>
      <section style={card}><h2 style={{marginTop:0,fontSize:16}}>This month’s use</h2>
        {data.usage.map((u:any)=><div key={u.resource} style={{marginBottom:14}}>
          <div style={{display:'flex',justifyContent:'space-between',fontSize:13,marginBottom:5}}>
            <b>{LABEL[u.resource]||u.resource}</b>
            <span style={muted}>{u.used.toLocaleString()}{u.limit===null?' · unlimited':` of ${u.limit.toLocaleString()}`}</span></div>
          <div role="progressbar" aria-label={`${LABEL[u.resource]||u.resource} used`} aria-valuemin={0}
            aria-valuemax={u.limit===null?undefined:u.limit} aria-valuenow={u.limit===null?undefined:u.used}
            aria-valuetext={u.limit===null?`${u.used.toLocaleString()} used, unlimited`:`${u.used.toLocaleString()} of ${u.limit.toLocaleString()} used`}
            style={{height:9,borderRadius:'var(--radius-full)',background:'var(--surface-strong)',overflow:'hidden'}}>
            <div style={{height:'100%',width:`${u.limit===null?4:u.pct}%`,borderRadius:'var(--radius-full)',
              background:u.pct>=100?'var(--danger-text)':u.pct>=80?'var(--warning-text)':'var(--lime)'}}/></div>
          {u.limit!==null&&u.pct>=80&&<div style={{...muted,color:'var(--warning-text)',marginTop:4}}>
            {u.remaining===0?'Limit reached. Upgrade to add more.':`Only ${u.remaining} left on this plan.`}</div>}
        </div>)}
      </section>
    </div>
    <section style={card}><h2 style={{marginTop:0,fontSize:16}}>Plans</h2>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',gap:16}}>
        {data.plans.map((p:any)=><div key={p.key} aria-current={p.key===data.plan?'true':undefined} style={{border:`1px solid ${p.key===data.plan?'var(--lime)':'var(--line)'}`,
          borderRadius:'var(--radius-lg)',padding:18,background:p.key===data.plan?'var(--lime-tint)':'var(--surface-raised)'}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
            <b style={{fontSize:16}}>{p.name}</b>{p.key===data.plan&&<Badge text="Current" tone="lime"/>}</div>
          <div className="tt-num" style={{fontSize:20,lineHeight:'26px',fontWeight:500,margin:'8px 0'}}>{p.priceLabel}</div>
          <ul style={{...muted,margin:'0 0 16px',paddingInlineStart:18}}>
            <li>{p.limits.modules===null?'All modules':`${p.limits.modules} module${p.limits.modules===1?'':'s'}`}</li>
            <li>{p.limits.users===null?'Unlimited users':`${p.limits.users} users`}</li>
            <li>{p.limits.agentActions===null?'Custom agent actions':`${p.limits.agentActions.toLocaleString()} agent actions / month`}</li>
            <li>{p.limits.locations===null?'Multi-site locations':`${p.limits.locations} location${p.limits.locations===1?'':'s'}`}</li>
          </ul>
          <button style={{...btn,width:'100%',opacity:p.key===data.plan||busy===p.key||!data.canChangePlan?0.4:1}} disabled={p.key===data.plan||busy===p.key||!data.canChangePlan}
            onClick={()=>change(p)}>{p.key===data.plan?'Current plan':busy===p.key?'Changing…':`Change to ${p.name}`}</button>
        </div>)}
      </div>
      <p style={{...muted,marginBottom:0}}>Downgrades are blocked while your usage is above the smaller plan’s limits, so nothing breaks silently.</p>
    </section>
    <section style={card}><h2 style={{marginTop:0,fontSize:16}}>Invoices</h2>
      {data.invoices.length===0?<p style={{...muted,textAlign:'center',padding:'28px 16px',margin:0}}>No invoices yet. Paid plans are invoiced manually in this version.</p>:
      <div style={{overflowX:'auto'}} tabIndex={0} role="region" aria-label="Invoices table"><table style={{width:'100%',borderCollapse:'collapse',minWidth:560}}>
        <thead><tr>{['Invoice','Period','Amount','Status'].map(h=><th key={h} scope="col" style={th}>{h}</th>)}</tr></thead>
        <tbody>{data.invoices.map((inv:any,i:number)=><tr key={i}>
          <td style={td} className="mono">{inv.number}</td><td style={td}>{inv.period}</td>
          <td style={td}>{inv.amountLabel}</td>
          <td style={td}><Badge text={inv.status||'Issued'} tone={inv.status==='Paid'?'positive':'warning'}/></td></tr>)}</tbody>
      </table></div>}
    </section>
  </div>;
}
