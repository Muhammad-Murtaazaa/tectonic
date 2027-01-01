'use client';
import {useState} from 'react';
import {postJson} from '../../lib/api';
import {AuthShell,ErrorBox,input,label,primary,muted,goAfterAuth} from '../sign-in/shared';

export default function SignUpPage(){
  const [name,setName]=useState('');const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');const [businessName,setBusinessName]=useState('');
  const [err,setErr]=useState('');const [busy,setBusy]=useState(false);
  async function submit(e?:any){
    e?.preventDefault();if(busy)return;
    setErr('');setBusy(true);
    try{goAfterAuth(await postJson('/api/auth/sign-up',{name:name.trim(),email:email.trim(),password,businessName:businessName.trim()}))}
    catch(e:any){setErr(e.message||'Something went wrong');setBusy(false)}
  }
  const errProps=err?{'aria-invalid':true,'aria-describedby':'auth-error'}:{};
  return <AuthShell title="Create your workspace" sub="Tell me about your business and I will build your ERP around it. English, Urdu or Roman Urdu."
    footer={<>Already have an account? <a href="/sign-in" style={{color:'var(--link)',fontWeight:600}}>Sign in</a></>}>
    <form onSubmit={submit} aria-busy={busy}>
    <label style={label} htmlFor="name">Your name</label>
    <input id="name" style={input} type="text" autoComplete="name" required value={name} {...errProps} onChange={e=>setName(e.target.value)} placeholder="Ayesha Raza"/>
    <label style={label} htmlFor="business">Business name</label>
    <input id="business" style={input} type="text" autoComplete="organization" required value={businessName} {...errProps} onChange={e=>setBusinessName(e.target.value)} placeholder="Rehman Textile Mills"/>
    <label style={label} htmlFor="email">Email</label>
    <input id="email" style={input} type="email" autoComplete="email" required spellCheck={false} autoCapitalize="none" value={email} {...errProps} onChange={e=>setEmail(e.target.value)} placeholder="you@company.pk"/>
    <label style={label} htmlFor="password">Password</label>
    <input id="password" style={input} type="password" autoComplete="new-password" required minLength={8}
      aria-describedby={err?'auth-error password-hint':'password-hint'} aria-invalid={err?true:undefined}
      value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 8 characters"/>
    <p id="password-hint" style={{...muted,marginTop:8}}>At least 8 characters.</p>
    <ErrorBox msg={err}/>
    <button type="submit" style={{...primary,opacity:busy?0.6:1}} disabled={busy}>{busy?'Creating…':'Create workspace'}</button>
    <p style={{...muted,textAlign:'center',marginTop:14}}>Free Starter plan. No card needed.</p>
    </form>
  </AuthShell>;
}
