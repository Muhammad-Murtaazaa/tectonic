'use client';
import {cloneElement,isValidElement,useCallback,useEffect,useId,useState} from 'react';
import type {CSSProperties,ReactNode} from 'react';
import {act} from '../../../../lib/api';

export const page:CSSProperties={maxWidth:1080,margin:'0 auto',padding:'var(--space-6) var(--space-6) var(--space-12)'};
export const card:CSSProperties={background:'var(--surface)',border:'1px solid var(--line)',borderRadius:'var(--radius-xl)',padding:'var(--space-5)',marginBottom:'var(--space-4)'};
export const input:CSSProperties={width:'100%',height:'var(--control-md,38px)',padding:'0 11px',borderRadius:'var(--radius-md)',
  border:'1px solid var(--line-strong)',background:'var(--surface-raised)',color:'var(--ink)',fontSize:14,fontFamily:'var(--font-sans)'};
export const label:CSSProperties={display:'block',fontSize:13,fontWeight:600,margin:'0 0 6px',color:'var(--ink)'};
export const muted:CSSProperties={color:'var(--ink-muted)',fontSize:13,lineHeight:'19px'};
export const btn:CSSProperties={height:'var(--control-md)',padding:'0 var(--space-4)',borderRadius:'var(--radius-full)',
  border:'1px solid var(--line-strong)',background:'transparent',color:'var(--ink)',fontWeight:500,fontSize:13,
  display:'inline-flex',alignItems:'center',justifyContent:'center',gap:6,whiteSpace:'nowrap',
  transition:'background-color .15s,border-color .15s,color .15s'};
export const btnOn:CSSProperties={...btn,background:'var(--inverse)',borderColor:'var(--inverse)',color:'var(--on-inverse)',fontWeight:600};
export const btnPrimary:CSSProperties={...btn,border:'1px solid transparent',background:'var(--lime)',color:'var(--on-lime)',fontWeight:600};
export const btnDanger:CSSProperties={...btn,color:'var(--danger-text)',background:'var(--danger-fill)',borderColor:'transparent'};
export const grid2:CSSProperties={display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(240px,1fr))',gap:16};
export const srOnly:CSSProperties={position:'absolute',top:0,insetInlineStart:0,width:1,height:1,padding:0,margin:-1,overflow:'hidden',clip:'rect(0 0 0 0)',whiteSpace:'nowrap',border:0};
export const th:CSSProperties={textAlign:'left',fontSize:13,fontWeight:500,color:'var(--ink)',background:'var(--surface-strong)',padding:'12px 14px',borderBottom:'1px solid var(--line)',whiteSpace:'nowrap'};
export const td:CSSProperties={padding:'12px 14px',borderBottom:'1px solid var(--line)',fontSize:14,lineHeight:'20px',verticalAlign:'middle'};

export function tenantSlug(){return typeof window==='undefined'?'':window.location.pathname.split('/')[1]||''}

export function useLoad<T=any>(action:string,input:any={}){
  const [data,setData]=useState<T|null>(null);const [error,setError]=useState('');const [loading,setLoading]=useState(true);
  const key=JSON.stringify(input);
  const reload=useCallback(async()=>{
    setLoading(true);
    try{setData(await act(action,JSON.parse(key)));setError('')}
    catch(e:any){setError(e.message||'Something went wrong')}
    finally{setLoading(false)}
  },[action,key]);
  useEffect(()=>{reload()},[reload]);
  return {data,setData,error,setError,loading,reload};
}
export const isNoPermission=(e:string)=>/don't have access|not a member|only the owner/i.test(e);

export function Head({title,sub,children}:{title:string;sub:string;children?:ReactNode}){
  return <header style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:16,marginBottom:22,flexWrap:'wrap'}}>
    <div style={{minWidth:0}}><div style={{fontSize:12,fontWeight:600,letterSpacing:'0.08em',textTransform:'uppercase',color:'var(--ink-subtle)'}}>Settings</div>
      <h1 style={{margin:'2px 0 4px',fontSize:28,lineHeight:'34px',fontWeight:500,letterSpacing:'-0.015em'}}>{title}</h1><p style={{...muted,margin:0}}>{sub}</p></div>
    {children&&<div style={{display:'flex',gap:8,flexWrap:'wrap'}}>{children}</div>}
  </header>;
}
export function State({loading,error,reload,title}:{loading:boolean;error:string;reload:()=>void;title:string}){
  if(loading)return <div style={page} aria-busy="true"><Head title={title} sub="Loading…"/>
    <p role="status" style={srOnly}>Loading {title}…</p>
    {[0,1,2].map(i=><div key={i} style={{...card,height:110,opacity:0.55}} aria-hidden="true"/>)}</div>;
  if(error&&isNoPermission(error))return <div style={page}><Head title={title} sub=""/>
    <div style={{...card,textAlign:'center',padding:44}}>
      <h2 style={{margin:'0 0 8px',fontSize:18}}>You don’t have access to Settings</h2>
      <p style={muted}>{error}</p></div></div>;
  if(error)return <div style={page}><Head title={title} sub=""/>
    <div role="alert" style={{...card,background:'var(--danger-fill)',color:'var(--danger-text)'}}>
      <p style={{margin:'0 0 12px'}}>{error}</p>
      <button style={btn} onClick={reload}>Try again</button></div></div>;
  return null;
}
export function Notice({msg,tone='positive'}:{msg:string;tone?:'positive'|'danger'|'warning'}){
  if(!msg)return null;
  const bg=tone==='danger'?'var(--danger-fill)':tone==='warning'?'var(--warning-fill)':'var(--positive-fill)';
  const fg=tone==='danger'?'var(--danger-text)':tone==='warning'?'var(--warning-text)':'var(--positive-text)';
  return <div role={tone==='danger'?'alert':'status'} style={{padding:'12px 16px',borderRadius:'var(--radius-lg)',background:bg,color:fg,fontSize:13,marginBottom:16}}>{msg}</div>;
}
export function Badge({text,tone='neutral'}:{text:string;tone?:string}){
  const map:Record<string,[string,string]>={positive:['var(--positive-fill)','var(--positive-text)'],
    warning:['var(--warning-fill)','var(--warning-text)'],danger:['var(--danger-fill)','var(--danger-text)'],
    lime:['var(--lime-soft)','var(--on-lime)'],neutral:['var(--surface-muted)','var(--ink-muted)']};
  const [bg,fg]=map[tone]||map.neutral;
  return <span style={{display:'inline-block',padding:'2px 9px',whiteSpace:'nowrap',lineHeight:'18px',borderRadius:'var(--radius-full)',background:bg,color:fg,fontSize:12,fontWeight:600}}>{text}</span>;
}
export function Toggle({on,onChange,label:aria,disabled}:{on:boolean;onChange:()=>void;label:string;disabled?:boolean}){
  return <button type="button" role="switch" aria-checked={on} aria-label={aria} disabled={disabled} onClick={onChange}
    style={{width:46,height:26,borderRadius:'var(--radius-full)',border:'1px solid var(--line-strong)',flexShrink:0,
      background:on?'var(--lime)':'var(--surface-strong)',borderColor:on?'var(--lime)':'var(--line-strong)',position:'relative',padding:0,opacity:disabled?0.4:1,transition:'background-color .15s,border-color .15s'}}>
    <span aria-hidden="true" style={{position:'absolute',top:2,insetInlineStart:on?22:2,width:20,height:20,borderRadius:'50%',
      background:on?'var(--on-lime)':'var(--ink-muted)',transition:'inset-inline-start .15s'}}/></button>;
}
export function Field({label:lbl,children,span}:{label:string;children:ReactNode;span?:boolean}){
  const id=useId();
  const control=isValidElement(children)&&typeof children.type==='string'
    &&['input','select','textarea'].includes(children.type)
    ?cloneElement(children as any,{id:(children.props as any).id||id}):children;
  const labelled=control!==children;
  return <div style={span?{gridColumn:'1 / -1'}:undefined}>
    {labelled?<label style={label} htmlFor={(control as any).props.id}>{lbl}</label>
      :<span style={label}>{lbl}</span>}{control}</div>;
}
export const fmtDate=(iso?:string|null)=>iso?new Date(iso).toLocaleString('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'—';
