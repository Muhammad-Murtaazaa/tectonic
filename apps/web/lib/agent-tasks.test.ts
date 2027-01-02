import { describe, expect, it } from 'vitest';
import { AGENT_SUGGESTIONS, parseNewCustomer, planTask } from './agent-tasks';

const kinds = (task: string) => planTask(task, 'rehman').steps.map((s) => s.t);

describe('Blobby agent planner', () => {
  it('opens the module, then the page, then reads and asks for overdue invoices', () => {
    const p = planTask('Show me overdue invoices', 'rehman');
    expect(p.steps.filter((s) => s.t === 'go').map((s: any) => s.path)).toEqual(['/rehman/sales', '/rehman/sales/invoices']);
    expect(kinds('Show me overdue invoices')).toEqual(['go', 'go', 'rows', 'ask']);
  });
  it('fills in a new customer but never saves it', () => {
    const p = planTask('Add a customer named zarnish looms in lahore', 'rehman');
    const typed = p.steps.filter((s) => s.t === 'type').map((s: any) => s.text);
    expect(typed).toEqual(['Zarnish Looms', 'Lahore']);
    expect(p.steps.some((s) => s.t === 'click' && /create|save/i.test((s as any).text ?? ''))).toBe(false);
    expect(p.steps.at(-1)).toMatchObject({ t: 'done' });
  });
  it('parses customer names with and without a city', () => {
    expect(parseNewCustomer('create new customer called "Chenab Mills"')).toEqual({ name: 'Chenab Mills', city: undefined });
    expect(parseNewCustomer('what sold best')).toBeNull();
  });
  it('drafting a PO goes through the agent (a card to approve), not a direct save', () => {
    const p = planTask('What is running low? Draft a PO', 'rehman');
    expect(p.steps.at(-1)).toMatchObject({ t: 'ask', q: 'Draft a PO for low stock' });
  });
  it('routes cash, reminders, navigation and anything else', () => {
    expect(planTask('how much cash do we have', 'r').steps[0]).toMatchObject({ t: 'go', path: '/r/finance' });
    expect(planTask('Remind Sialkot Stitch about their payment', 'r').steps.at(-1)).toMatchObject({ t: 'ask', q: 'Remind Sialkot Stitch about their payment' });
    expect(planTask('open the pipeline', 'r').steps[1]).toMatchObject({ t: 'go', path: '/r/sales/pipeline' });
    expect(planTask('open pos', 'r').steps[0]).toMatchObject({ t: 'go', path: '/r/pos' });
    expect(planTask('who is our biggest supplier?', 'r').steps).toEqual([{ t: 'ask', q: 'who is our biggest supplier?', say: 'Checking your records', follow: true }]);
  });
  it('every suggestion makes a real plan', () => {
    for (const s of AGENT_SUGGESTIONS) expect(planTask(s, 'r').steps.length).toBeGreaterThan(0);
  });
});
