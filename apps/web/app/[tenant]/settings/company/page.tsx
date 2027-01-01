'use client';
import {useEffect,useState} from 'react';
import {act} from '../../../../lib/api';
import {page,card,input,label,muted,btnPrimary,grid2,Head,State,Notice,Field,useLoad,Badge} from './shared';

export default function CompanyPage(){
  const {data,error,loading,reload}=useLoad('settings.company');
  const [form,setForm]=useState<any>({});const [msg,setMsg]=useState('');const [err,setErr]=useState('');const [busy,setBusy]=useState(false);
  useEffect(()=>{if(data)setForm(data.company)},[data]);
  if(loading||error)return <State loading={loading} error={error} reload={reload} title="Company"/>;
  const set=(k:string)=>(e:any)=>setForm({...form,[k]:e.target.value});
  async function save(){
    setBusy(true);setErr('');setMsg('');
    try{await act('settings.updateCompany',form);setMsg('Company profile saved.');reload()}
    catch(e:any){setErr(e.message)}finally{setBusy(false)}
  }
  const sel=(k:string,opts:string[])=><select style={input} value={form[k]||opts[0]} onChange={set(k)}>
    {opts.map(o=><option key={o} value={o}>{o}</option>)}</select>;
  return <div style={page}>
    <Head title="Company" sub="Legal details, tax registration and locations">
      <button style={{...btnPrimary,opacity:busy||!data.canEdit?0.4:1}} disabled={busy||!data.canEdit} onClick={save}>{busy?'Saving…':'Save changes'}</button>
    </Head>
    <Notice msg={msg}/><Notice msg={err} tone="danger"/>
    {!data.canEdit&&<Notice msg="You can view these settings. Ask the owner if something needs changing." tone="warning"/>}
    <fieldset disabled={!data.canEdit} aria-label="Company settings" style={{border:'none',margin:0,padding:0,minWidth:0}}>
    <section style={card}><h2 style={{marginTop:0,fontSize:16}}>Legal details</h2>
      <div style={grid2}>
        <Field label="Legal name" span><input style={input} autoComplete="organization" value={form.legalName||''} onChange={set('legalName')} placeholder="Indus Textiles (Private) Limited"/></Field>
        <Field label="Trading name"><input style={input} value={form.tradingName||''} onChange={set('tradingName')}/></Field>
        <Field label="SECP registration"><input style={input} className="mono" autoComplete="off" spellCheck={false} value={form.secp||''} onChange={set('secp')}/></Field>
        <Field label="NTN"><input style={input} className="mono" inputMode="numeric" autoComplete="off" spellCheck={false} value={form.ntn||''} onChange={set('ntn')} placeholder="3410922-8"/></Field>
        <Field label="STRN (sales tax)"><input style={input} className="mono" inputMode="numeric" autoComplete="off" spellCheck={false} value={form.strn||''} onChange={set('strn')}/></Field>
        <Field label="Phone"><input style={input} type="tel" autoComplete="tel" value={form.phone||''} onChange={set('phone')}/></Field>
        <Field label="Email"><input style={input} type="email" autoComplete="email" spellCheck={false} value={form.email||''} onChange={set('email')}/></Field>
        <Field label="Website"><input style={input} type="url" inputMode="url" autoComplete="url" spellCheck={false} value={form.website||''} onChange={set('website')} placeholder="https://…"/></Field>
        <Field label="Registered address" span>
          <textarea style={{...input,height:72,padding:11}} autoComplete="street-address" value={form.address||''} onChange={set('address')}/></Field>
      </div></section>
    <section style={card}><h2 style={{marginTop:0,fontSize:16}}>Defaults</h2>
      <div style={grid2}>
        <Field label="Base currency"><input style={{...input,opacity:0.65}} value={`${data.currency} · set when the ledger was created`} disabled/></Field>
        <Field label="Fiscal year">{sel('fiscalYear',['July – June','January – December','April – March'])}</Field>
        <Field label="Time zone">{sel('timezone',['Asia/Karachi','Asia/Dubai','Europe/London','UTC'])}</Field>
        <Field label="Language"><select style={input} value={form.language||'en'} onChange={set('language')}>
          <option value="en">English</option><option value="ur">Urdu</option></select></Field>
        <Field label="Week starts">{sel('weekStart',['Monday','Sunday','Saturday'])}</Field>
        <Field label="Number format">{sel('numberFormat',['1,234,567.89','12,34,567.89'])}</Field>
      </div>
      <p style={{...muted,marginBottom:0}}>Workspace <span className="mono">/{data.slug}</span> · {data.plan} plan · <Badge text={data.status} tone={data.status==='draft'?'warning':'positive'}/></p>
    </section>
    <section style={card}><h2 style={{marginTop:0,fontSize:16}}>Locations</h2>
      {data.locations.length===0?<p style={{...muted,textAlign:'center',padding:'28px 16px',margin:0}}>No locations yet. Locations appear here once they are set up.</p>:
        <ul style={{listStyle:'none',margin:0,padding:0}}>{data.locations.map((l:any,i:number)=><li key={l.id} style={{display:'flex',justifyContent:'space-between',gap:16,padding:'12px 0',borderBottom:i<data.locations.length-1?'1px solid var(--line)':'none'}}>
          <div><b>{l.name}</b>{l.address&&<div style={muted}>{l.address}</div>}</div>
          <span className="mono" style={muted}>{l.code}</span></li>)}</ul>}
    </section>
    </fieldset>
  </div>;
}
