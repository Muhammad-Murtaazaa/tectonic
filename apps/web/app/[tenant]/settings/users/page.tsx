'use client';
import {useState} from 'react';
import {act} from '../../../../lib/api';
import {page,card,input,muted,btn,btnOn,btnPrimary,btnDanger,th,td,srOnly,Head,State,Notice,Field,useLoad,Badge,fmtDate} from '../company/shared';

export default function UsersPage(){
  const {data,error,loading,reload,setData}=useLoad('settings.users');
  const [q,setQ]=useState('');const [filter,setFilter]=useState('all');
  const [invite,setInvite]=useState({name:'',email:'',roleKey:'viewer'});
  const [msg,setMsg]=useState('');const [err,setErr]=useState('');
  if(loading||error)return <State loading={loading} error={error} reload={reload} title="Users and roles"/>;
  async function run(fn:()=>Promise<any>,ok:string){
    setErr('');setMsg('');
    try{const r=await fn();setMsg(typeof r?.note==='string'?`${ok} ${r.note}`:ok);await reload()}
    catch(e:any){setErr(e.message)}
  }
  const users=data.users.filter((u:any)=>(filter==='all'||u.status===filter)&&
    `${u.name} ${u.email}`.toLowerCase().includes(q.toLowerCase()));
  return <div style={page}>
    <Head title="Users and roles" sub={`${data.counts.active} active · ${data.counts.invited} invited${data.usage?.limit?` · plan allows ${data.usage.limit} users`:''}`}/>
    <Notice msg={msg}/><Notice msg={err} tone="danger"/>
    {!data.canEdit&&<Notice msg="You can view the team. Ask the owner if someone needs inviting or changing." tone="warning"/>}
    <fieldset disabled={!data.canEdit} aria-label="Invite people" style={{border:'none',margin:0,padding:0,minWidth:0}}>
    <section style={card}><h2 style={{marginTop:0,fontSize:16}}>Invite people</h2>
      <form onSubmit={e=>{e.preventDefault();run(async()=>{const r=await act('auth.invite',invite);setInvite({name:'',email:'',roleKey:'viewer'});return r},'Invite recorded.')}}
        style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))',gap:14,alignItems:'end'}}>
        <Field label="Name"><input style={input} required autoComplete="off" value={invite.name} onChange={e=>setInvite({...invite,name:e.target.value})} placeholder="Bilal Ahmed"/></Field>
        <Field label="Email"><input style={input} type="email" required autoComplete="off" spellCheck={false} value={invite.email} onChange={e=>setInvite({...invite,email:e.target.value})} placeholder="bilal@company.pk"/></Field>
        <Field label="Role"><select style={input} value={invite.roleKey} onChange={e=>setInvite({...invite,roleKey:e.target.value})}>
          {data.roles.filter((r:any)=>data.canManageOwners||r.key!=='owner').map((r:any)=><option key={r.key} value={r.key}>{r.name}</option>)}</select></Field>
        <button type="submit" style={btnPrimary}>Invite user</button>
      </form>
      <p style={{...muted,marginBottom:0}}>Invited users accept by signing in with an email code.</p>
    </section>
    </fieldset>
    <section style={card}>
      <div style={{display:'flex',gap:10,flexWrap:'wrap',marginBottom:14}}>
        <div role="group" aria-label="Filter users by status" style={{display:'flex',gap:10,flexWrap:'wrap'}}>
        {[['all',`All ${data.users.length}`],['active',`Active ${data.counts.active}`],['invited',`Invited ${data.counts.invited}`]].map(([k,t])=>
          <button type="button" key={k} aria-pressed={filter===k} style={filter===k?btnOn:btn} onClick={()=>setFilter(k)}>{t}</button>)}
        </div>
        <input style={{...input,maxWidth:280,marginInlineStart:'auto'}} type="search" autoComplete="off" value={q} onChange={e=>setQ(e.target.value)} placeholder="Name or email…" aria-label="Search users"/>
      </div>
      <p role="status" style={srOnly}>{users.length} {users.length===1?'user':'users'} shown</p>
      <div style={{overflowX:'auto'}} tabIndex={0} role="region" aria-label="Users table"><table style={{width:'100%',borderCollapse:'collapse',minWidth:760}}>
        <thead><tr>{['User','Role','Locations','Sign-in','Last active','Status'].map(h=><th key={h} scope="col" style={th}>{h}</th>)}
          <th scope="col" style={th}><span style={srOnly}>Actions</span></th></tr></thead>
        <tbody>{users.map((u:any)=><tr key={u.membershipId}>
          <td style={td}><b>{u.name}</b>{u.isSelf&&<span style={muted}> (you)</span>}<div style={muted}>{u.email}</div></td>
          <td style={td}><select style={{...input,width:150}} value={u.roleKey} aria-label={`Role for ${u.name}`}
            disabled={!data.canEdit||(u.roleKey==='owner'&&!data.canManageOwners)}
            onChange={e=>run(()=>act('settings.updateMembership',{membershipId:u.membershipId,roleKey:e.target.value}),`${u.name} is now ${e.target.value}.`)}>
            {data.roles.filter((r:any)=>data.canManageOwners||r.key!=='owner'||u.roleKey==='owner').map((r:any)=><option key={r.key} value={r.key}>{r.name}</option>)}</select></td>
          <td style={td}>{u.locations.length?u.locations.join(', '):'All'}</td>
          <td style={td}>{u.signIn}</td>
          <td style={td}>{fmtDate(u.lastActiveAt)}</td>
          <td style={td}><Badge text={u.status} tone={u.status==='active'?'positive':'warning'}/></td>
          <td style={{...td,textAlign:'right'}}>{data.canEdit&&!u.isSelf&&!(u.roleKey==='owner'&&!data.canManageOwners)&&
            <button type="button" style={btnDanger} aria-label={`Remove ${u.name}`} onClick={()=>{if(window.confirm(`Remove ${u.name}? Their sessions will be revoked immediately.`))
              run(()=>act('settings.removeUser',{membershipId:u.membershipId}),`${u.name} removed and sessions revoked.`)}}>Remove</button>}</td>
        </tr>)}
        {users.length===0&&<tr><td style={{...td,textAlign:'center',color:'var(--ink-muted)',padding:'28px 16px'}} colSpan={7}>No users match. Invite someone above.</td></tr>}
        </tbody></table></div>
    </section>
  </div>;
}
