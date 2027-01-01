'use client';
import {useState} from 'react';
import {act} from '../../../../lib/api';
import {page,card,muted,btn,btnPrimary,Head,State,Notice,Toggle,useLoad,Badge,tenantSlug,fmtDate} from '../company/shared';

export default function ModulesPage(){
  const {data,error,loading,reload,setData}=useLoad('settings.modules');
  const [msg,setMsg]=useState('');const [err,setErr]=useState('');const [busy,setBusy]=useState('');
  if(loading||error)return <State loading={loading} error={error} reload={reload} title="Modules"/>;
  const nameOf=(k:string)=>data.modules.find((m:any)=>m.key===k)?.name||k;
  async function toggle(m:any){
    setErr('');setMsg('');setBusy(m.key);
    try{
      const d=await act('settings.toggleModule',{key:m.key,installed:!m.installed});
      setData(d);setMsg([`${m.name} turned ${m.installed?'off':'on'}.`,...(d.warnings||[])].join(' '));
    }catch(e:any){
      // Dependency / dependent warnings come back as a conflict to confirm.
      if(/needs|depend|stop working/.test(e.message)&&window.confirm(e.message)){
        try{const d=await act('settings.toggleModule',{key:m.key,installed:!m.installed,confirm:true});
          setData(d);setMsg([`${m.name} turned ${m.installed?'off':'on'}.`,...(d.warnings||[])].join(' '));}
        catch(e2:any){setErr(e2.message)}
      }else setErr(e.message);
    }finally{setBusy('')}
  }
  return <div style={page}>
    <Head title="Modules" sub={`Turn parts of Tectonic on or off · ${data.plan} plan${data.usage?.limit?` includes ${data.usage.limit} modules (${data.usage.used} on)`:''}`}>
      <a href={`/${tenantSlug()}/settings/modules/finance/builder`} style={btnPrimary}>Build a module</a>
    </Head>
    <Notice msg={msg}/><Notice msg={err} tone="danger"/>
    <section style={card} aria-label="Modules">
      {data.modules.length===0&&<p style={{...muted,textAlign:'center',padding:'28px 16px',margin:0}} role="status">No modules yet. Build one to get started.</p>}
      {data.modules.map((m:any,i:number)=><div key={m.key}
        style={{display:'flex',gap:16,alignItems:'flex-start',flexWrap:'wrap',padding:'16px 0',borderBottom:i<data.modules.length-1?'1px solid var(--line)':'none'}}>
        <div style={{flex:1,minWidth:0}}>
          <div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}>
            <h2 style={{fontSize:14,margin:0}}>{m.name}</h2><Badge text={`v${m.version}`}/>
            {m.alwaysOn&&<Badge text="Always on" tone="lime"/>}
            {m.installed&&!m.alwaysOn&&<Badge text="On" tone="positive"/>}
          </div>
          <div style={muted}>{m.desc}</div>
          {m.deps.length>0&&<div style={muted}>Needs {m.deps.map(nameOf).join(', ')}</div>}
          {m.dependents.length>0&&<div style={{...muted,color:'var(--warning-text)'}}>
            {m.dependents.map(nameOf).join(', ')} depend{m.dependents.length===1?'s':''} on this</div>}
          <details style={{marginTop:6}}>
            <summary style={{...muted,cursor:'pointer',fontWeight:600}}>Version history ({m.versions.length})</summary>
            {m.versions.map((v:any,j:number)=><div key={j} style={{...muted,padding:'4px 0 0 14px'}}>
              <span className="mono">v{v.version}</span>{v.createdAt?` · ${fmtDate(v.createdAt)}`:''}{v.note?` · ${v.note}`:''}</div>)}
          </details>
        </div>
        <a href={`/${tenantSlug()}/settings/modules/${m.key}/builder`} aria-label={`Open builder for ${m.name}`} style={{...btn,flexShrink:0}}>Open builder</a>
        <Toggle on={m.installed} disabled={!data.canEdit||busy===m.key||m.alwaysOn} label={m.name}
          onChange={()=>{if(!m.alwaysOn&&busy!==m.key)toggle(m)}}/>
      </div>)}
    </section>
    <p style={muted}>Turning a module off keeps its data. Turning it back on restores everything as it was.</p>
  </div>;
}
