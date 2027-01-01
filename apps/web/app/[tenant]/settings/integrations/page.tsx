'use client';
import {useState} from 'react';
import {act} from '../../../../lib/api';
import {page,card,muted,btn,btnOn,Head,State,Notice,useLoad,Badge,fmtDate} from '../company/shared';

export default function IntegrationsPage(){
  const {data,error,loading,reload,setData}=useLoad('settings.integrations');
  const [tab,setTab]=useState('All');const [msg,setMsg]=useState('');const [err,setErr]=useState('');const [busy,setBusy]=useState('');
  if(loading||error)return <State loading={loading} error={error} reload={reload} title="Integrations"/>;
  const groups=['All','Connected',...new Set<string>(data.integrations.map((i:any)=>i.group))];
  const shown=data.integrations.filter((i:any)=>tab==='All'||(tab==='Connected'?i.connected:i.group===tab));
  async function toggle(i:any){
    setBusy(i.key);setErr('');setMsg('');
    try{setData(await act('settings.connectIntegration',{key:i.key,connected:!i.connected}));
      setMsg(i.connected?`${i.name} disconnected.`:`${i.name} connected.`)}
    catch(e:any){setErr(e.message)}finally{setBusy('')}
  }
  return <div style={page}>
    <Head title="Integrations" sub="Connect banks, tax, payments and the apps you already use"/>
    <Notice msg={msg}/><Notice msg={err} tone="danger"/>
    <div role="group" aria-label="Filter integrations" style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:16}}>
      {groups.map(g=><button type="button" key={g} aria-pressed={tab===g} style={tab===g?btnOn:btn} onClick={()=>setTab(g)}>{g}</button>)}
    </div>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(270px,1fr))',gap:16}}>
      {shown.map((i:any)=><section key={i.key} style={{...card,marginBottom:0,display:'flex',flexDirection:'column',gap:8}}>
        <div style={{display:'flex',justifyContent:'space-between',gap:10,alignItems:'flex-start'}}>
          <h2 style={{fontSize:14,margin:0}}>{i.name}</h2><Badge text={i.connected?'Connected':i.group} tone={i.connected?'positive':'neutral'}/></div>
        <p style={{...muted,margin:0,flex:1}}>{i.desc}</p>
        {i.connected&&i.connectedAt&&<div style={muted}>Since {fmtDate(i.connectedAt)}</div>}
        <button type="button" style={btn} disabled={busy===i.key||!data.canEdit}
          aria-label={`${i.connected?'Disconnect':'Connect'} ${i.name}`} aria-busy={busy===i.key} onClick={()=>toggle(i)}>
          {busy===i.key?'Working…':i.connected?'Disconnect':'Connect'}</button>
      </section>)}
      {shown.length===0&&<p style={{...muted,textAlign:'center',padding:'28px 16px',gridColumn:'1 / -1'}} role="status">Nothing here yet. Choose All above to see what you can connect.</p>}
    </div>
    <p style={{...muted,marginTop:18}}>Connecting here records the link for your workspace; provider sign-in (bank, FBR, WhatsApp) is completed with that provider.</p>
  </div>;
}
