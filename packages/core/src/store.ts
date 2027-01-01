import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
import {COLLECTIONS,type Collection,type Data,type Rec} from './types';
import {err} from './errors';
export const uid=()=>crypto.randomUUID();
export const nowIso=()=>new Date().toISOString();
export function emptyData():Data{const d:any={};for(const c of COLLECTIONS)d[c]=[];return d}
export class Store{
  data:Data; private file:string|null; private lock:Promise<any>=Promise.resolve();
  constructor(opts:{file?:string|null;data?:Data}={}){this.file=opts.file===undefined?defaultFile():opts.file;this.data=opts.data??this.load()}
  private load():Data{if(this.file&&fs.existsSync(this.file)){try{const d=JSON.parse(fs.readFileSync(this.file,'utf8'));const e=emptyData();for(const c of COLLECTIONS)if(Array.isArray(d[c]))e[c]=d[c];return e}catch{return emptyData()}}return emptyData()}
  save(){if(!this.file)return;fs.mkdirSync(path.dirname(this.file),{recursive:true});const tmp=this.file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(this.data));fs.renameSync(tmp,this.file)}
  async withLock<T>(fn:()=>T|Promise<T>):Promise<T>{let r!:T;let e:any;this.lock=this.lock.then(async()=>{try{r=await fn();this.save()}catch(x){e=x}});await this.lock;if(e)throw e;return r}
  all<T=any>(c:Collection,tenantId?:string):T[]{const xs=this.data[c] as T[];return tenantId!==undefined?xs.filter((x:any)=>x.tenantId===tenantId):xs}
  get<T=any>(c:Collection,id:string,tenantId?:string):T|undefined{return (this.data[c] as any[]).find(x=>x.id===id&&(tenantId===undefined||x.tenantId===tenantId))}
  must<T=any>(c:Collection,id:string,tenantId:string,label='Record'):T{const x=this.get(c,id,tenantId);if(!x)throw err('NOT_FOUND',`${label} not found`);return x}
  find<T=any>(c:Collection,tenantId:string,pred:(x:any)=>boolean):T[]{return this.all(c,tenantId).filter(pred)}
  insert<T=any>(c:Collection,rec:any):T{const r={id:rec.id??uid(),createdAt:rec.createdAt??nowIso(),updatedAt:rec.updatedAt??nowIso(),custom:rec.custom??{},...rec};(this.data[c] as any[]).push(r);return r}
  update<T=any>(c:Collection,id:string,tenantId:string,patch:any):T{const x:any=this.must(c,id,tenantId);Object.assign(x,patch,{updatedAt:nowIso()});return x}
  remove(c:Collection,id:string,tenantId:string){const xs=this.data[c] as any[];const i=xs.findIndex(x=>x.id===id&&x.tenantId===tenantId);if(i<0)throw err('NOT_FOUND','Record not found');xs.splice(i,1)}
}
function defaultFile(){if(process.env.TECTONIC_DATA_FILE)return path.resolve(process.env.TECTONIC_DATA_FILE);let dir=process.cwd();for(let i=0;i<6;i++){if(fs.existsSync(path.join(dir,'CONTRACTS.md')))return path.join(dir,'data','tectonic.json');const p=path.dirname(dir);if(p===dir)break;dir=p}return path.resolve('data/tectonic.json')}
let singleton:Store|null=null;
export function getStore():Store{if(!singleton)singleton=new Store();return singleton}
export function setStore(s:Store|null){singleton=s}
export function createMemoryStore(data?:Data){return new Store({file:null,data})}
