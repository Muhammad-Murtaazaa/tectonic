import {NextResponse} from 'next/server';
import {getSession} from '../../../../lib/session';
export const dynamic='force-dynamic';
/**
 * Voice -> text (docs/06 §2). Forwards audio to WHISPER_URL when configured
 * (multipart field "file", OpenAI-compatible /v1/audio/transcriptions or a
 * plain endpoint returning {text}); otherwise reports plainly so the UI can
 * keep the editable text box. JSON {text} passes through for typed input.
 */
export async function POST(req:Request){
  const session=await getSession();
  if(!session) return NextResponse.json({ok:false,error:{code:'UNAUTHENTICATED',message:'Sign in first'}},{status:401});
  const len=Number(req.headers.get('content-length')||0);
  if(len>25*1024*1024) return NextResponse.json({ok:false,error:{code:'VALIDATION',message:'Audio file is too large (25 MB max).'}},{status:413});
  const type=req.headers.get('content-type')||'';
  if(type.includes('application/json')){
    const body=await req.json().catch(()=>({}));
    if(body.text) return NextResponse.json({ok:true,data:{text:String(body.text),language:body.language||'en'}});
    return NextResponse.json({ok:false,error:{code:'VALIDATION',message:'Send audio, or type your message instead.'}},{status:400});
  }
  const url=process.env.WHISPER_URL;
  if(!url) return NextResponse.json({ok:false,error:{code:'MODEL_TIMEOUT',message:'Voice transcription is not set up on this server yet. Type your message and I will take it from there.'}},{status:503});
  try{
    const form=await req.formData();
    const file=form.get('file')||form.get('audio');
    if(!file) return NextResponse.json({ok:false,error:{code:'VALIDATION',message:'No audio file was sent.'}},{status:400});
    const out=new FormData(); out.append('file',file as File);
    out.append('model',process.env.WHISPER_MODEL||'whisper-1');
    const res=await fetch(url,{method:'POST',body:out,signal:AbortSignal.timeout(60000),
      headers:process.env.WHISPER_API_KEY?{authorization:`Bearer ${process.env.WHISPER_API_KEY}`}:undefined});
    if(!res.ok) throw new Error(`Transcription answered ${res.status}`);
    const j:any=await res.json();
    return NextResponse.json({ok:true,data:{text:j.text||'',language:j.language||'en'}});
  }catch(e:any){
    return NextResponse.json({ok:false,error:{code:'MODEL_TIMEOUT',message:e?.message||'Transcription failed. Type your message instead.'}},{status:503});
  }
}
