'use client';
import {useEffect,useState} from 'react';
import {act} from '../../../../lib/api';
import {page,card,input,muted,btn,btnPrimary,th,td,Head,State,Notice,Field,useLoad,Badge,fmtDate} from '../company/shared';

export default function AuditPage(){
  const [filters,setFilters]=useState({actor:'',module:'',from:'',to:'',search:''});
  const [applied,setApplied]=useState(filters);
  const {data,error,loading,reload}=useLoad('settings.audit',applied);
  const [err,setErr]=useState('');const [msg,setMsg]=useState('');const [exporting,setExporting]=useState(false);
  // Keep filter choices from the widest result seen so selects don't shrink.
  const [actors,setActors]=useState<any[]>([]);const [modules,setModules]=useState<string[]>([]);
  useEffect(()=>{if(data){if(data.actors.length>=actors.length)setActors(data.actors);
    if(data.modules.length>=modules.length)setModules(data.modules)}},[data]); // eslint-disable-line
  if((loading&&!data)||error)return <State loading={loading&&!data} error={error} reload={reload} title="Audit log"/>;
  async function exportCsv(){
    setErr('');setMsg('');setExporting(true);
    try{
      const d=await act('settings.exportAudit',applied);
      const url=URL.createObjectURL(new Blob([d.csv],{type:'text/csv'}));
      const a=document.createElement('a');a.href=url;a.download=d.filename;a.click();
      URL.revokeObjectURL(url);setMsg(`Exported ${d.rows} rows to ${d.filename}.${d.truncated?' The export was capped at 50,000 rows; narrow the date range for the rest.':''}`);
    }catch(e:any){setErr(e.message)}finally{setExporting(false)}
  }
  const set=(k:string)=>(e:any)=>setFilters({...filters,[k]:e.target.value});
  return <div style={page}>
    <Head title="Audit log" sub="Every change, by people and by the agent · kept 7 years">
      <button type="button" style={btn} disabled={exporting} aria-busy={exporting} onClick={exportCsv}>{exporting?'Exporting…':'Export CSV'}</button>
    </Head>
    <Notice msg={msg}/><Notice msg={err} tone="danger"/>
    <section style={card}>
      <form aria-label="Filter audit entries" onSubmit={e=>{e.preventDefault();setApplied(filters)}}
        style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(160px,1fr))',gap:14,alignItems:'end',marginBottom:16}}>
        <Field label="Actor"><select style={input} value={filters.actor} onChange={set('actor')}>
          <option value="">Everyone</option>
          {actors.map((a:any)=><option key={a.id} value={a.id}>{a.name||a.id}</option>)}
          <option value="agent">Agent</option><option value="system">System</option></select></Field>
        <Field label="Module"><select style={input} value={filters.module} onChange={set('module')}>
          <option value="">All modules</option>{modules.map(m=><option key={m} value={m}>{m}</option>)}</select></Field>
        <Field label="From"><input style={input} type="date" value={filters.from} onChange={set('from')}/></Field>
        <Field label="To"><input style={input} type="date" value={filters.to} onChange={set('to')}/></Field>
        <Field label="Search"><input style={input} type="search" autoComplete="off" value={filters.search} onChange={set('search')} placeholder="User, record, action…"/></Field>
        <div style={{display:'flex',gap:8}}>
          <button type="submit" style={btnPrimary}>Apply filters</button>
          <button type="button" style={btn} onClick={()=>{const f={actor:'',module:'',from:'',to:'',search:''};setFilters(f);setApplied(f)}}>Clear</button>
        </div>
      </form>
      <p style={muted} role="status" aria-live="polite">{loading?'Loading…':`${data.total} ${data.total===1?'entry':'entries'}${data.total>data.rows.length?` · showing latest ${data.rows.length}`:''}`}</p>
      <div style={{overflowX:'auto'}} tabIndex={0} role="region" aria-label="Audit entries table"><table style={{width:'100%',borderCollapse:'collapse',minWidth:760}}>
        <thead><tr>{['When','Who','Action','Record','Approved by'].map(h=><th key={h} scope="col" style={th}>{h}</th>)}</tr></thead>
        <tbody>{data.rows.map((r:any)=><tr key={r.id}>
          <td style={{...td,whiteSpace:'nowrap'}} className="mono">{fmtDate(r.at)}</td>
          <td style={td}><b>{r.actorName||r.actorType}</b>{' '}
            <Badge text={r.actorType} tone={r.actorType==='agent'?'lime':r.actorType==='system'?'warning':'neutral'}/></td>
          <td style={td} className="mono">{r.action}</td>
          <td style={td}>{r.entity} <span className="mono" style={muted}>{String(r.entityId||'').slice(0,18)}</span></td>
          <td style={td}>{r.approvedBy||'—'}</td></tr>)}
        {data.rows.length===0&&<tr><td style={{...td,textAlign:'center',color:'var(--ink-muted)',padding:'28px 16px'}} colSpan={5}>No entries match these filters. Clear them to see everything.</td></tr>}
        </tbody></table></div>
    </section>
  </div>;
}
