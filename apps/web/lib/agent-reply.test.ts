import { describe, expect, it } from 'vitest';
import { followUpsFor, hrefFor, normaliseCard, openFor, parseReply, thinkingSteps } from './agent-reply';

const overdue = `I checked 84 invoices: 5 are overdue, totalling PKR 2,666,099.29.
INV-2026-0069 (Sialkot Stitch Co): PKR 722,955.08, due 2026-11-25.
INV-2026-0067 (Al-Karam Garments): PKR 509,914.58, due 2026-12-04.`;
const cites = [
  { entity: 'invoice', id: 'a1', label: 'INV-2026-0069' },
  { entity: 'invoice', id: 'a2', label: 'INV-2026-0067' },
];

describe('parseReply', () => {
  it('turns cited lines into linked rows with the amount pulled out', () => {
    const r = parseReply('rehman', overdue, cites);
    expect(r.headline).toMatch(/^I checked 84 invoices/);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ title: 'INV-2026-0069', code: 'Sialkot Stitch Co', amount: 'PKR 722,955.08', href: '/rehman/sales/invoices/a1' });
    expect(r.stat).toBeUndefined();
  });
  it('shows a single-figure answer as a big number', () => {
    const r = parseReply('rehman', 'I checked 277 cash and bank movements. Cash and bank together are PKR 24,556,470.46.', []);
    expect(r.rows).toHaveLength(0);
    expect(r.stat).toBe('PKR 24,556,470.46');
  });
  it('keeps numbered lists and closing sentences apart', () => {
    const text = 'Your best sellers are:\n1. Finished shirting — 14885 sold, PKR 5,345,010.81.\nSay "draft a PO" and I will prepare a card.';
    const r = parseReply('rehman', text, [{ entity: 'product', id: 'p1', label: 'Finished shirting' }]);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ title: 'Finished shirting', amount: 'PKR 5,345,010.81', href: '/rehman/inventory/products/p1' });
    expect(r.note).toMatch(/^Say "draft a PO"/);
  });
});

describe('agent panel helpers', () => {
  it('links records and offers the right next step', () => {
    expect(hrefFor('t', { entity: 'customer', id: 'c', label: 'X' })).toBe('/t/sales/customers/c');
    expect(hrefFor('t', { entity: 'unknown', id: 'z', label: 'X' })).toBeUndefined();
    expect(followUpsFor(['low_stock'], 'what is low')[0]).toBe('Draft a PO for low stock');
    expect(followUpsFor(['list_overdue'], 'who pays slowest')).not.toContain('Who pays slowest?');
    expect(openFor('t', ['list_overdue'], 'overdue')).toEqual({ label: 'Open invoices', href: '/t/sales/invoices' });
    expect(thinkingSteps('how much cash')[1]).toBe('Checking your ledger');
  });
  it('reads draft PO lines off a card', () => {
    const c = normaliseCard({ id: 1, kind: 'draft_po', title: 'Draft PO', summary: 'For 2 products', payload: { lines: [{ name: 'Yarn', qty: 5 }] } });
    expect(c).toMatchObject({ id: '1', kind: 'draft_po', text: 'For 2 products', status: 'pending' });
    expect(c.lines).toHaveLength(1);
  });
});
