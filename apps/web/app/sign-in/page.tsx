'use client';
import {useEffect,useRef,useState} from 'react';
import {postJson} from '../../lib/api';
import {AuthShell,ErrorBox,input,label,primary,ghost,muted,goAfterAuth} from './shared';

export default function SignInPage(){
  const [tab,setTab]=useState<'password'|'otp'>('password');
  const [email,setEmail]=useState('');const [password,setPassword]=useState('');
  const [code,setCode]=useState('');const [sent,setSent]=useState(false);
  const [devCode,setDevCode]=useState('');const [err,setErr]=useState('');const [busy,setBusy]=useState(false);
  const codeRef=useRef<HTMLInputElement>(null);
  // The "Email me a code" button unmounts once the code is sent; move focus
  // to the code field so keyboard/screen-reader users are not dropped to body.
  useEffect(()=>{if(sent)codeRef.current?.focus()},[sent]);

  async function run(fn:()=>Promise<any>){setErr('');setBusy(true);try{return await fn()}catch(e:any){setErr(e.message||'Something went wrong')}finally{setBusy(false)}}
  const signIn=()=>run(async()=>goAfterAuth(await postJson('/api/auth/sign-in',{email:email.trim(),password})));
  const sendCode=()=>run(async()=>{
    const d:any=await postJson('/api/auth/otp',{email:email.trim()});
    setSent(true);setDevCode(d.devCode||'');
  });
  const verify=()=>run(async()=>goAfterAuth(await postJson('/api/auth/verify',{email:email.trim(),code})));
  const submit=(e:any)=>{e.preventDefault();if(busy)return;
    if(tab==='password')signIn();else if(sent)verify();else sendCode();};
  const errProps=err?{'aria-invalid':true,'aria-describedby':'auth-error'}:{};

  const tabBtn=(k:'password'|'otp',text:string)=>(
    <button type="button" onClick={()=>{setTab(k);setErr('')}} aria-pressed={tab===k}
      style={{flex:1,height:38,border:'none',borderRadius:'var(--radius-md)',fontWeight:600,fontSize:13,
        background:tab===k?'var(--surface-strong)':'transparent',color:tab===k?'var(--ink)':'var(--ink-muted)'}}>{text}</button>);

  return <AuthShell title="Sign in" sub="Welcome back. Sign in to your workspace."
    footer={<>New to Tectonic? <a href="/sign-up" style={{color:'var(--link)',fontWeight:600}}>Create an account</a></>}>
    <form onSubmit={submit} aria-busy={busy}>
    <div role="group" aria-label="Sign-in method" style={{display:'flex',gap:4,marginTop:20,padding:4,borderRadius:'var(--radius-lg)',background:'var(--surface-muted)'}}>
      {tabBtn('password','Password')}{tabBtn('otp','Email code')}
    </div>
    <label style={label} htmlFor="email">Email</label>
    <input id="email" style={input} type="email" autoComplete="email" required spellCheck={false}
      autoCapitalize="none" value={email} {...errProps}
      onChange={e=>{setEmail(e.target.value);setSent(false);setCode('');setDevCode('')}} placeholder="you@company.pk"/>
    {tab==='password'?<>
      <label style={label} htmlFor="password">Password</label>
      <input id="password" style={input} type="password" autoComplete="current-password" required value={password}
        {...errProps} onChange={e=>setPassword(e.target.value)} placeholder="Your password"/>
      <ErrorBox msg={err}/>
      <button type="submit" style={{...primary,opacity:busy?0.6:1}} disabled={busy}>{busy?'Signing in…':'Sign in'}</button>
      <p style={{...muted,textAlign:'center',marginTop:14}}>
        Forgot your password? <button type="button" style={ghost} onClick={()=>setTab('otp')}>Sign in with an email code</button></p>
    </>:<>
      {sent&&<>
        <label style={label} htmlFor="code">6-digit code</label>
        <input id="code" ref={codeRef} style={{...input,letterSpacing:6,fontFamily:'var(--font-mono)',textAlign:'center'}} inputMode="numeric"
          autoComplete="one-time-code" required pattern="[0-9]{6}" maxLength={6} value={code} {...errProps}
          onChange={e=>setCode(e.target.value.replace(/\D/g,''))} placeholder="000000"/>
        <p role="status" style={{...muted,marginTop:8}}>I sent a code to {email}. It expires in 10 minutes.
          {devCode&&<> Dev code: <b className="mono">{devCode}</b></>}</p>
      </>}
      <ErrorBox msg={err}/>
      {sent
        ?<><button type="submit" style={{...primary,opacity:busy?0.6:1}} disabled={busy||code.length!==6}>{busy?'Checking…':'Verify and sign in'}</button>
          <p style={{...muted,textAlign:'center',marginTop:14}}><button type="button" style={ghost} onClick={sendCode}>Send a new code</button></p></>
        :<button type="submit" style={{...primary,opacity:busy?0.6:1}} disabled={busy||!email}>{busy?'Sending…':'Email me a code'}</button>}
    </>}
    </form>
  </AuthShell>;
}
