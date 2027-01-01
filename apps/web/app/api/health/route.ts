import {NextResponse} from 'next/server';
import {getStore} from '@tectonic/core';
import {gatewayHealth} from '@tectonic/model-gateway';
import {getSession} from '../../../lib/session';
export const dynamic='force-dynamic';

/**
 * G10: public health check, minimal disclosure. Unauthenticated callers get
 * status only (db / ollama / agents) — never model names, the configured
 * model inventory, missing list, or the Ollama URL. A signed-in caller gets
 * the full gateway detail (URL already credential-stripped by the gateway).
 *
 * Ollama state comes from gatewayHealth(), not a local /api/tags fetch:
 * `ok` requires the server up AND both agent models present; a reachable
 * server with zero/missing models is `degraded`, never `ok`.
 */
export async function GET(){
  let db='ok';try{getStore()}catch{db='error'}
  const gw=await gatewayHealth();
  const status=db!=='ok'?'error':gw.ok?'ok':'degraded';
  const base={ok:status==='ok',status,db,ollama:gw.ollama,degraded:gw.degraded,agents:gw.agents};
  let authed=false;
  try{authed=!!(await getSession())}catch{authed=false}
  if(!authed)return NextResponse.json(base);
  return NextResponse.json({...base,models:gw.models,missing:gw.missing,configured:gw.configured,url:gw.url});
}
