'use client';
import {useEffect,useState} from 'react';
import {act} from '../../../../lib/api';
import {page,card,input,muted,btn,btnOn,btnPrimary,grid2,Head,State,Notice,Field,useLoad} from '../company/shared';

// Preset brand palettes are customer-facing document colours (data, not UI tokens).
const PRESETS=[
  {name:'Indus',palette:[{name:'Primary',hex:'#1F3A5F'},{name:'Accent',hex:'#C8A24A'},{name:'Background',hex:'#F4F1EA'},{name:'Text',hex:'#1A1A1A'}]},
  {name:'Indigo',palette:[{name:'Primary',hex:'#2E4A9E'},{name:'Accent',hex:'#7FB069'},{name:'Background',hex:'#EEF2FB'},{name:'Text',hex:'#141A2E'}]},
  {name:'Maroon',palette:[{name:'Primary',hex:'#6B1F2A'},{name:'Accent',hex:'#D9A441'},{name:'Background',hex:'#FAF3EC'},{name:'Text',hex:'#241416'}]},
  {name:'Teal',palette:[{name:'Primary',hex:'#0E5A5A'},{name:'Accent',hex:'#E8B54D'},{name:'Background',hex:'#EDF6F4'},{name:'Text',hex:'#10201E'}]},
];

export default function BrandingPage(){
  const {data,error,loading,reload}=useLoad('settings.branding');
  const [form,setForm]=useState<any>(null);const [msg,setMsg]=useState('');const [err,setErr]=useState('');const [busy,setBusy]=useState(false);
  useEffect(()=>{if(data)setForm(data.branding)},[data]);
  if(loading||error||!form)return <State loading={loading||!form} error={error} reload={reload} title="Branding"/>;
  const set=(k:string)=>(e:any)=>setForm({...form,[k]:e.target.value});
  const pal=(name:string)=>form.palette.find((p:any)=>p.name===name)?.hex||'#888888';
  async function save(){
    setBusy(true);setErr('');setMsg('');
    try{await act('settings.updateBranding',form);setMsg('Branding saved. New invoices and receipts will use it.')}
    catch(e:any){setErr(e.message)}finally{setBusy(false)}
  }
  return <div style={page}>
    <Head title="Branding" sub="Your logo and colours on invoices, receipts, the customer portal and emails">
      <button style={btn} disabled={!data.canEdit} onClick={()=>data&&setForm(data.branding)}>Reset</button>
      <button style={{...btnPrimary,opacity:busy||!data.canEdit?0.4:1}} disabled={busy||!data.canEdit} onClick={save}>{busy?'Saving…':'Save'}</button>
    </Head>
    <Notice msg={msg}/><Notice msg={err} tone="danger"/>
    {!data.canEdit&&<Notice msg="You can view these settings. Ask the owner if something needs changing." tone="warning"/>}
    <fieldset disabled={!data.canEdit} aria-label="Branding settings" style={{border:'none',margin:0,padding:0,minWidth:0}}>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(320px,1fr))',gap:18,alignItems:'start'}}>
      <div>
        <section style={card}><h2 style={{marginTop:0,fontSize:16}}>Logo</h2>
          <div style={{display:'grid',gap:14}}>
            <Field label="Display name"><input style={input} autoComplete="organization" value={form.displayName||''} onChange={set('displayName')}/></Field>
            <Field label="Logo URL (SVG or PNG)"><input style={input} type="url" inputMode="url" autoComplete="off" spellCheck={false} value={form.logoUrl||''} onChange={set('logoUrl')} placeholder="https://…/logo.svg"/></Field>
            <Field label="Small mark URL (receipts, favicon)"><input style={input} type="url" inputMode="url" autoComplete="off" spellCheck={false} value={form.markUrl||''} onChange={set('markUrl')} placeholder="https://…/mark.png"/></Field>
            {form.logoUrl&&<img src={form.logoUrl} alt="Your logo" style={{maxHeight:64,maxWidth:220,objectFit:'contain'}}/>}
          </div></section>
        <section style={card}><h2 style={{marginTop:0,fontSize:16}}>Colours</h2>
          <div role="group" aria-label="Colour presets" style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:16}}>
            {PRESETS.map(p=><button type="button" key={p.name} style={JSON.stringify(form.palette)===JSON.stringify(p.palette)?btnOn:btn}
              aria-pressed={JSON.stringify(form.palette)===JSON.stringify(p.palette)}
              aria-label={`Use the ${p.name} colour preset`} onClick={()=>setForm({...form,palette:p.palette})}>
              <span aria-hidden="true" style={{display:'inline-flex',gap:3,marginInlineEnd:7,verticalAlign:'middle'}}>
                {p.palette.map(c=><span key={c.name} style={{width:12,height:12,borderRadius:3,background:c.hex,border:'1px solid var(--line)'}}/>)}</span>{p.name}</button>)}
          </div>
          <div style={grid2}>{form.palette.map((c:any,i:number)=>
            <Field key={c.name} label={c.name}>
              <div style={{display:'flex',gap:8}}>
                <input type="color" aria-label={`${c.name} colour`} value={c.hex}
                  onChange={e=>{const palette=[...form.palette];palette[i]={...c,hex:e.target.value.toUpperCase()};setForm({...form,palette})}}
                  style={{width:44,height:'var(--control-md)',padding:2,border:'1px solid var(--line-strong)',borderRadius:'var(--radius-md)',background:'var(--surface-raised)',flexShrink:0}}/>
                <input style={{...input,fontFamily:'var(--font-mono)'}} value={c.hex} aria-label={`${c.name} colour hex value`}
                  autoComplete="off" spellCheck={false}
                  onChange={e=>{const palette=[...form.palette];palette[i]={...c,hex:e.target.value};setForm({...form,palette})}}/>
              </div></Field>)}
          </div></section>
        <section style={card}><h2 style={{marginTop:0,fontSize:16}}>Documents</h2>
          <div style={{display:'grid',gap:14}}>
            <Field label="Invoice footer"><textarea style={{...input,height:64,padding:11}} value={form.invoiceFooter||''} onChange={set('invoiceFooter')}/></Field>
            <div style={grid2}>
              <Field label="Font"><select style={input} value={form.font} onChange={set('font')}>
                {['Instrument Sans','Inter','Noto Nastaliq Urdu'].map(f=><option key={f}>{f}</option>)}</select></Field>
              <Field label="Paper"><select style={input} value={form.paper} onChange={set('paper')}>
                {['A4','A5','Letter','80mm receipt'].map(f=><option key={f}>{f}</option>)}</select></Field>
            </div></div></section>
      </div>
      <section aria-label="Invoice preview" style={{...card,background:pal('Background'),color:pal('Text')}}>
        <div style={{fontSize:12,fontWeight:700,letterSpacing:1,textTransform:'uppercase',color:pal('Primary')}}>Preview · tax invoice</div>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',margin:'14px 0'}}>
          {form.logoUrl?<img src={form.logoUrl} alt="" style={{maxHeight:44,maxWidth:160,objectFit:'contain'}}/>
            :<b style={{fontSize:20,color:pal('Primary')}}>{form.displayName||data.tenantName}</b>}
          <span className="mono tt-num">INV-2026-0001</span></div>
        <div style={{height:4,borderRadius:2,background:pal('Accent'),marginBottom:16}}/>
        {[['From',form.displayName||data.tenantName],['To','Your customer'],['Items','PKR 100,000'],['Sales tax 18%','PKR 18,000']].map(([k,v])=>
          <div key={k} style={{display:'flex',justifyContent:'space-between',padding:'7px 0',borderBottom:`1px solid ${pal('Primary')}33`}}>
            <span>{k}</span><b>{v}</b></div>)}
        <div style={{display:'flex',justifyContent:'space-between',padding:'12px 0',fontSize:17}}>
          <span>Total</span><b style={{color:pal('Primary')}}>PKR 118,000</b></div>
        <p style={{fontSize:13,marginBottom:0}}>{form.invoiceFooter}</p>
      </section>
    </div>
    </fieldset>
    <p style={muted}>Customers see these colours on the portal and in WhatsApp receipts. The app itself keeps the Tectonic look so it stays readable.</p>
  </div>;
}
