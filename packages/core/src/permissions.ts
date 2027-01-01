import type {Ctx} from './types';import {err} from './errors';
export function can(ctx:Ctx,resource:string,action='view'):boolean{
  if(!resource||!action)return false;
  if(ctx.roleKey==='owner'||ctx.actorType==='system')return true;
  const p=ctx.permissions||{};
  // Grants are action lists; a legacy string grant counts as that one
  // action only. (String.includes made {finance:'view'} also grant the
  // actions 'vie' and 'ew' by substring.)
  const check=(k:string)=>{const a=p[k];const acts=Array.isArray(a)?a:typeof a==='string'?[a]:[];return acts.includes('*')||acts.includes(action)};
  if(check(resource))return true;
  const mod=resource.split('.')[0];
  if(check(mod))return true;
  if(check('*'))return true;
  if(action==='view'){
    // Coarse module visibility (CONTRACTS `<module>.view`): a view grant
    // on any entity in the module, or a `<module>.view` key, makes the
    // module itself viewable. View only — entity approve/edit grants
    // never widen into coarse module approve/edit.
    if(check(`${mod}.view`))return true;
    if(!resource.includes('.')&&Object.keys(p).some(k=>k.startsWith(`${mod}.`)&&check(k)))return true;
  }
  return false;
}
export function requireCan(ctx:Ctx,resource:string,action='view'){if(!can(ctx,resource,action))throw err('FORBIDDEN',`You don't have access to ${resource.split('.')[0]}. Ask the owner for access.`)}
export const ROLE_PERMISSIONS:Record<string,Record<string,string[]>>={
 owner:{'*':['*']},
 manager:{finance:['view','create','edit'],sales:['*'],inventory:['*'],purchasing:['*'],pos:['*'],reports:['view','create'],settings:['view','edit'],people:['view'],manufacturing:['view'],projects:['view'],service:['view']},
 accountant:{finance:['*'],sales:['view'],inventory:['view'],purchasing:['view'],reports:['view','create'],settings:['view']},
 cashier:{pos:['view','create','edit'],sales:['view'],inventory:['view']},
 storekeeper:{inventory:['*'],purchasing:['view','create','edit'],sales:['view']},
 viewer:{finance:['view'],sales:['view'],inventory:['view'],purchasing:['view'],pos:['view'],reports:['view'],settings:['view']},
};
export const ROLE_LABELS:Record<string,string>={owner:'Owner',manager:'Manager',accountant:'Accountant',cashier:'Cashier',storekeeper:'Storekeeper',viewer:'Viewer'};
