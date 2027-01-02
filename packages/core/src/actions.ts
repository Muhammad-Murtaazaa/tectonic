import {actions as waitlist} from './services/waitlist.actions';
import {actions as settings} from './services/settings.actions';
import {actions as onboarding} from './services/onboarding.actions';
import {actions as agent} from './services/agent.actions';
import {actions as finance} from './services/finance.actions';
import {actions as inventory} from './services/inventory.actions';
import {actions as sales} from './services/sales.actions';
import {actions as purchasing} from './services/purchasing.actions';
import {actions as pos} from './services/pos.actions';
import {actions as reports} from './services/reports.actions';
import {actions as notifications} from './services/notifications.actions';
import {actions as workspace} from './services/workspace.actions';
import {actions as engage} from './services/engage.actions';
import {actions as customize} from './services/customize.actions';
const pending={
  'agent.pendingActions':(store:any,ctx:any)=>store.all('actionCards',ctx.tenantId).filter((a:any)=>a.status==='pending'&&(['owner','manager'].includes(ctx.roleKey)||a.createdBy===ctx.userId)),
};
export const ACTIONS:Record<string,(store:any,ctx:any,input:any)=>any>={
  ...waitlist,...settings,...onboarding,...agent,...finance,...inventory,...sales,...purchasing,...pos,...reports,...notifications,...workspace,...engage,...customize,...pending,
  'agent.rejectAction':(agent as any)['agent.dismissAction'],
  'agent.ask':(agent as any)['agent.chat'],
  'assistant.ask':(agent as any)['agent.chat'],
  'reports.arAgeing':(store:any,ctx:any,input:any)=>(reports as any)['reports.getReport'](store,ctx,{...input,key:'ar-ageing'}),
  'import.run':(agent as any)['agent.importProducts'],
};
