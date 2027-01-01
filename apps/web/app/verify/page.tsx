'use client';
import {useEffect,useState} from 'react';
import {postJson} from '../../lib/api';
import {AuthShell,ErrorBox,input,label,primary,ghost,muted,goAfterAuth} from '../sign-in/shared';

export default function VerifyPage(){
  const [email,setEmail]=useState('');const [code,setCode]=useState('');
  const [devCode,setDevCode]=useState('');const [msg,setMsg]=useState('');
  const [err,setErr]=useState('');const [busy,setBusy]=useState(false);
  useEffect(()=>{setEmail(new URLSearchParams(window.location.search).get('email')||'')},[]);
  async function verify(e?:any){
    e?.preventDefault();if(busy)return;
    setErr('');setBusy(true);
    try{goAfterAuth(await postJson('/api/auth/verify',{email:email.trim(),code}))}
    catch(e:any){setErr(e.message||'Something went wrong');setBusy(false)}
  }
  async function resend(){
    if(busy||!email.trim())return;
    setErr('');setMsg('');setBusy(true);
    try{const d:any=await postJson('/api/auth/otp',{email:email.trim()});setDevCode(d.devCode||'');setMsg(`I sent a new code to ${email.trim()}.`)}
    catch(e:any){setErr(e.message||'Something went wrong')}
    finally{setBusy(false)}
  }
  const errProps=err?{'aria-invalid':true,'aria-describedby':'auth-error'}:{};
  return <AuthShell title="Check your email" sub="Enter the 6-digit code I sent you. It expires in 10 minutes."
    footer={<>Wrong account? <a href="/sign-in" style={{color:'var(--link)',fontWeight:600}}>Back to sign in</a></>}>
    <form onSubmit={verify} aria-busy={busy}>
    <label style={label} htmlFor="email">Email</label>
    <input id="email" style={input} type="email" autoComplete="email" required spellCheck={false} autoCapitalize="none" value={email} {...errProps} onChange={e=>setEmail(e.target.value)} placeholder="you@company.pk"/>
    <label style={label} htmlFor="code">6-digit code</label>
    <input id="code" style={{...input,letterSpacing:6,fontFamily:'var(--font-mono)',textAlign:'center'}} inputMode="numeric"
      autoComplete="one-time-code" required pattern="[0-9]{6}" maxLength={6} value={code} {...errProps}
      onChange={e=>setCode(e.target.value.replace(/\D/g,''))} placeholder="000000"/>
    {devCode&&<p role="status" style={{...muted,marginTop:8}}>Dev code: <b className="mono">{devCode}</b></p>}
    {msg&&<p role="status" style={{...muted,marginTop:8,color:'var(--positive-text)'}}>{msg}</p>}
    <ErrorBox msg={err}/>
    <button type="submit" style={{...primary,opacity:busy?0.6:1}} disabled={busy||code.length!==6||!email}>{busy?'Checking…':'Verify and continue'}</button>
    <p style={{...muted,textAlign:'center',marginTop:14}}>No code yet? <button type="button" style={ghost} disabled={busy||!email.trim()} onClick={resend}>Send a new code</button></p>
    </form>
  </AuthShell>;
}
