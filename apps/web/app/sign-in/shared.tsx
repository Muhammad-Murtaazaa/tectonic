'use client';
import type {CSSProperties,ReactNode} from 'react';
import Link from 'next/link';
import {Blobby} from '@tectonic/ui';

export const card:CSSProperties={background:'var(--surface)',border:'1px solid var(--line)',borderRadius:'var(--radius-xl)',
  padding:28,width:'100%',maxWidth:420,boxShadow:'var(--shadow-float)'};
export const input:CSSProperties={width:'100%',height:'var(--control-lg,44px)',padding:'0 12px',borderRadius:'var(--radius-md)',
  border:'1px solid var(--line-strong)',background:'var(--surface-raised)',color:'var(--ink)',fontSize:14};
export const label:CSSProperties={display:'block',fontSize:13,fontWeight:600,margin:'14px 0 6px',color:'var(--ink)'};
export const primary:CSSProperties={width:'100%',height:'var(--control-lg,44px)',marginTop:20,border:'none',
  borderRadius:'var(--radius-md)',background:'var(--lime)',color:'var(--on-lime)',fontWeight:700,fontSize:14};
export const ghost:CSSProperties={background:'none',border:'none',color:'var(--link)',fontWeight:600,padding:0,fontSize:13};
export const muted:CSSProperties={color:'var(--ink-muted)',fontSize:13,lineHeight:'19px'};

export function AuthShell({title,sub,children,footer}:{title:string;sub:string;children:ReactNode;footer?:ReactNode}){
  return <main style={{minHeight:'100vh',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',
    padding:24,background:'var(--canvas)'}}>
    <Link href="/" aria-label="Tectonic home" style={{display:'inline-flex',alignItems:'center',gap:10,fontWeight:700,fontSize:20,letterSpacing:-0.4,marginBottom:20}}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/app-icon.svg" alt="" width={32} height={32} style={{borderRadius:8,display:'block'}}/>Tectonic
    </Link>
    <section style={card} aria-labelledby="auth-title">
      <div style={{display:'flex',alignItems:'center',gap:14}}>
        <Blobby size={56} mood="happy" decorative sleepAfterMs={null}/>
        <div style={{minWidth:0}}>
          <h1 id="auth-title" style={{margin:'0 0 4px',fontSize:22}}>{title}</h1>
          <p style={{...muted,margin:0}}>{sub}</p>
        </div>
      </div>
      {children}
      {footer&&<div style={{...muted,marginTop:18,textAlign:'center'}}>{footer}</div>}
    </section>
  </main>;
}
export function ErrorBox({msg,id='auth-error'}:{msg:string;id?:string}){
  if(!msg)return null;
  return <div id={id} role="alert" style={{marginTop:16,padding:'10px 12px',borderRadius:'var(--radius-md)',
    background:'var(--danger-fill)',color:'var(--danger-text)',fontSize:13}}>{msg}</div>;
}
export function goAfterAuth(data:any){
  const next=new URLSearchParams(window.location.search).get('next');
  // Same-site paths only: '//evil.example' and '/\evil.example' also start
  // with '/' but browsers treat them as protocol-relative external URLs.
  if(next&&/^\/(?![/\\])/.test(next)){window.location.href=next;return}
  window.location.href=data?.tenantStatus==='draft'?'/onboarding/welcome':`/${data?.tenantSlug||''}`;
}
