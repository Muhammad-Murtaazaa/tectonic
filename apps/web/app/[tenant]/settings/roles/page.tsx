'use client';
import {useEffect,useState} from 'react';
import {act} from '../../../../lib/api';
import {page,card,input,muted,btn,btnOn,btnPrimary,th,td,Head,State,Notice,Field,useLoad,Badge} from '../company/shared';

const AREA_LABEL:Record<string,string>={finance:'Finance',sales:'Sales & CRM',inventory:'Inventory',purchasing:'Purchasing',
  pos:'Point of sale',reports:'Reports',settings:'Settings',people:'People',manufacturing:'Manufacturing',projects:'Projects',service:'Service desk'};

export default function RolesPage(){
  const {data,error,loading,reload,setData}=useLoad('settings.roles');
  const [selected,setSelected]=useState('');const [perms,setPerms]=useState<any>({});
  const [newRole,setNewRole]=useState({name:'',basedOn:'viewer'});
  const [msg,setMsg]=useState('');const [err,setErr]=useState('');const [busy,setBusy]=useState(false);
  const role=data?.roles.find((r:any)=>r.key===selected)||data?.roles.find((r:any)=>r.key!=='owner')||data?.roles[0];
  useEffect(()=>{if(role&&role.key!==selected){setSelected(role.key)}},[data]); // eslint-disable-line
  useEffect(()=>{if(role)setPerms(JSON.parse(JSON.stringify(role.permissions||{})))},[selected,data]); // eslint-disable-line
  if(loading||error)return <State loading={loading} error={error} reload={reload} title="Role permissions"/>;
  const isOwner=role?.key==='owner';
  const has=(area:string,a:string)=>isOwner||(perms[area]||[]).includes('*')||(perms[area]||[]).includes(a);
  function toggle(area:string,a:string){
    const cur=new Set<string>(perms[area]||[]);
    if(cur.has('*')){['view','create','edit','approve','delete'].forEach(x=>cur.add(x));cur.delete('*')}
    cur.has(a)?cur.delete(a):cur.add(a);
    setPerms({...perms,[area]:[...cur]});
  }
  async function save(){
    setBusy(true);setErr('');setMsg('');
    try{setData(await act('settings.upsertRole',{key:role.key,permissions:perms}));setMsg(`Saved what a ${role.name} can do.`)}
    catch(e:any){setErr(e.message)}finally{setBusy(false)}
  }
  async function create(){
    setErr('');setMsg('');
    try{const d=await act('settings.upsertRole',newRole);setData(d);setNewRole({name:'',basedOn:'viewer'});
      setMsg(`Role ${newRole.name} created. Pick it above to set its permissions.`)}
    catch(e:any){setErr(e.message)}
  }
  return <div style={page}>
    <Head title="Role permissions" sub="What each role can view, create, edit, approve and delete">
      <button style={{...btnPrimary,opacity:busy||isOwner||!data.canEdit?0.4:1}} disabled={busy||isOwner||!data.canEdit} onClick={save}>{busy?'Saving…':'Save role'}</button>
    </Head>
    <Notice msg={msg}/><Notice msg={err} tone="danger"/>
    {!data.canEdit&&<Notice msg="You can view role permissions. Ask the owner if something needs changing." tone="warning"/>}
    <div role="group" aria-label="Choose a role" style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:16}}>
      {data.roles.map((r:any)=><button type="button" key={r.key} aria-pressed={role?.key===r.key}
        aria-label={`${r.name}, ${r.members} ${r.members===1?'person':'people'}`} onClick={()=>setSelected(r.key)}
        style={role?.key===r.key?btnOn:btn}>
        {r.name} <span aria-hidden="true" style={muted}>· {r.members}</span></button>)}
    </div>
    <section style={card}>
      <h2 style={{margin:'0 0 4px',fontSize:16}}>What a {role?.name} can do</h2>
      <p style={{...muted,marginTop:0}}>{role?.members} people have this role.{isOwner?' The Owner always has full access.':' Approval limits apply on top of these.'}</p>
      <div style={{overflowX:'auto'}} tabIndex={0} role="region" aria-label={`Permissions for ${role?.name}`}>
        <table style={{width:'100%',borderCollapse:'collapse',minWidth:640}}>
        <thead><tr><th scope="col" style={{...th,position:'sticky',insetInlineStart:0,zIndex:2}}>Area</th>{data.actions.map((a:string)=>
          <th scope="col" key={a} style={{...th,textAlign:'center'}}>{a[0].toUpperCase()+a.slice(1)}</th>)}</tr></thead>
        <tbody>{data.areas.map((area:string)=><tr key={area}>
          <th scope="row" style={{...td,textAlign:'left',fontWeight:400,position:'sticky',insetInlineStart:0,zIndex:1,background:'var(--surface)',minWidth:190}}><b>{AREA_LABEL[area]||area}</b> <span className="mono" style={muted}>{area}</span><div style={muted}>{data.actions.filter((a:string)=>has(area,a)).length} of {data.actions.length} allowed</div></th>
          {data.actions.map((a:string)=><td key={a} style={{...td,textAlign:'center',background:has(area,a)?'var(--surface-raised)':'transparent'}}>
            <input type="checkbox" style={{width:20,height:20,accentColor:'var(--lime)',cursor:isOwner||!data.canEdit?'not-allowed':'pointer',verticalAlign:'middle'}} checked={has(area,a)}
              disabled={isOwner||!data.canEdit} onChange={()=>toggle(area,a)} aria-label={`${role?.name} can ${a} ${AREA_LABEL[area]||area}`}/>
          </td>)}
        </tr>)}</tbody></table></div>
    </section>
    <fieldset disabled={!data.canEdit} aria-label="Create a role" style={{border:'none',margin:0,padding:0,minWidth:0}}>
    <section style={card}><h2 style={{marginTop:0,fontSize:16}}>Create a role</h2>
      <form onSubmit={e=>{e.preventDefault();if(newRole.name.trim())create()}}
        style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))',gap:14,alignItems:'end'}}>
        <Field label="Role name"><input style={input} required autoComplete="off" value={newRole.name} onChange={e=>setNewRole({...newRole,name:e.target.value})} placeholder="Buyer"/></Field>
        <Field label="Based on"><select style={input} value={newRole.basedOn} onChange={e=>setNewRole({...newRole,basedOn:e.target.value})}>
          {data.roles.filter((r:any)=>r.key!=='owner').map((r:any)=><option key={r.key} value={r.key}>{r.name}</option>)}</select></Field>
        <button type="submit" style={btn} disabled={!newRole.name.trim()}>Create role</button>
      </form>
      <p style={{...muted,marginBottom:0}}>System roles can be edited too; <Badge text="Owner" tone="lime"/> stays full-access.</p>
    </section>
    </fieldset>
  </div>;
}
