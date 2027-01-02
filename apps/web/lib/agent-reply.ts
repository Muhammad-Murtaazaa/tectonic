/**
 * Pure helpers for the Blobby agent panel: turning an agent reply into rows, a big number or a note,
 * linking cited records, and choosing follow-up questions. Kept apart from the component so they are tested.
 */
export type Citation = { entity: string; id: string; label: string; number?: string };
export type CardLine = { name?: string; sku?: string; qty?: number; unitCostMinor?: number };
export type ActionCard = {
  id: string; kind: string; title: string; text?: string; status: string;
  lines?: CardLine[]; busy?: boolean; busyAction?: 'approve' | 'reject'; error?: string;
};
export type Row = { title: string; code?: string; detail: string; amount?: string; href?: string };
export type AgentMsg = {
  from: 'agent'; id: number; headline: string; section?: string; rows: Row[]; stat?: string; note?: string;
  tools: string[]; cards: ActionCard[]; followUps: string[]; open?: { label: string; href: string }; error?: boolean;
};
export type UserMsg = { from: 'user'; id: number; text: string };
export type Msg = AgentMsg | UserMsg;

/* ---------------- what the agent can do, in words ---------------- */

export const TOOL_LABEL: Record<string, string> = {
  list_overdue: 'Checked invoices and due dates',
  low_stock: 'Checked stock against reorder points',
  query_metric: 'Added up the ledger',
  run_report: 'Ran a report',
  search_records: 'Searched your records',
  get_record: 'Opened the record',
  propose_action: 'Drafted a card for your approval',
};

export const STARTERS: Record<string, { title: string; hint: string; q: string }[]> = {
  sales: [
    { title: 'Overdue invoices', hint: 'Who owes you and since when', q: 'Which invoices are overdue?' },
    { title: 'Slowest payers', hint: 'Customers who pay late', q: 'Who pays slowest?' },
    { title: 'Best sellers', hint: 'Top products by revenue', q: 'What sold best?' },
    { title: 'Chase a payment', hint: 'Draft a reminder card', q: 'Remind the most overdue customer' },
  ],
  inventory: [
    { title: 'Running low', hint: 'Below reorder point', q: 'What stock is running low?' },
    { title: 'Draft a purchase order', hint: 'For everything that is low', q: 'Draft a PO for low stock' },
    { title: 'Stock value', hint: 'What your stock is worth', q: "What's my stock value?" },
    { title: 'Best sellers', hint: 'What moves fastest', q: 'What sold best?' },
  ],
  purchasing: [
    { title: 'Draft a purchase order', hint: 'For everything that is low', q: 'Draft a PO for low stock' },
    { title: 'Running low', hint: 'Below reorder point', q: 'What stock is running low?' },
    { title: 'Cash position', hint: 'Cash and bank right now', q: 'How much cash do we have?' },
    { title: 'Stock value', hint: 'What your stock is worth', q: "What's my stock value?" },
  ],
  finance: [
    { title: 'Cash position', hint: 'Cash and bank right now', q: 'How much cash do we have?' },
    { title: 'Profit this month', hint: 'Sales, cost and margin', q: 'What was my profit this month?' },
    { title: 'Who owes the most', hint: 'Biggest balances', q: 'Who owes us the most?' },
    { title: 'Overdue invoices', hint: 'Money to collect', q: 'Which invoices are overdue?' },
  ],
  default: [
    { title: 'Overdue invoices', hint: 'Who owes you and since when', q: 'Which invoices are overdue?' },
    { title: 'Running low', hint: 'Below reorder point', q: 'What stock is running low?' },
    { title: 'Cash position', hint: 'Cash and bank right now', q: 'How much cash do we have?' },
    { title: 'Best sellers', hint: 'Top products by revenue', q: 'What sold best?' },
  ],
};
export const BRIEFING = [
  { section: 'Money to collect', q: 'Which invoices are overdue?' },
  { section: 'Stock', q: 'What stock is running low?' },
  { section: 'Cash', q: 'How much cash do we have?' },
];

export function followUpsFor(tools: string[], q: string): string[] {
  const l = q.toLowerCase();
  if (tools.includes('propose_action')) return ['What else needs my attention?', 'Which invoices are overdue?'];
  if (tools.includes('low_stock')) return ['Draft a PO for low stock', "What's my stock value?", 'What sold best?'];
  if (tools.includes('list_overdue')) return /slow/.test(l)
    ? ['Remind the most overdue customer', 'Who owes us the most?']
    : ['Who pays slowest?', 'Remind the most overdue customer', 'Who owes us the most?'];
  if (tools.includes('run_report')) return ['Compare profit with last month', 'Who pays slowest?'];
  if (tools.includes('query_metric')) return /cash|bank/.test(l)
    ? ['What was my profit this month?', 'Which invoices are overdue?']
    : ['How much cash do we have?', 'What sold best?'];
  return ['Which invoices are overdue?', 'What stock is running low?', 'How much cash do we have?'];
}
export function openFor(slug: string, tools: string[], q: string): AgentMsg['open'] {
  const l = q.toLowerCase();
  if (tools.includes('low_stock')) return { label: 'Open the reorder list', href: `/${slug}/inventory/reorder` };
  if (tools.includes('list_overdue')) return { label: 'Open invoices', href: `/${slug}/sales/invoices` };
  if (tools.includes('query_metric') && /cash|bank|profit|margin/.test(l)) return { label: 'Open finance', href: `/${slug}/finance` };
  if (tools.includes('run_report')) return { label: 'Open reports', href: `/${slug}/reports` };
  return undefined;
}
export function hrefFor(slug: string, c: Citation): string | undefined {
  switch (c.entity) {
    case 'invoice': return `/${slug}/sales/invoices/${c.id}`;
    case 'product': return `/${slug}/inventory/products/${c.id}`;
    case 'customer': return `/${slug}/sales/customers/${c.id}`;
    case 'purchase_order': case 'purchaseOrder': return `/${slug}/purchasing/orders/${c.id}`;
    case 'account': return `/${slug}/finance/accounts`;
    default: return undefined;
  }
}
/** What Blobby says he is doing while he thinks, guessed from the question. */
export function thinkingSteps(q: string): string[] {
  const l = q.toLowerCase();
  const area = /invoice|overdue|owe|pay|remind|udhaar|baqaya/.test(l) ? 'your invoices'
    : /stock|reorder|po|purchase|inventory/.test(l) ? 'your stock'
      : /cash|bank|profit|margin|munafa/.test(l) ? 'your ledger'
        : /sold|sale|bikri|revenue/.test(l) ? 'your sales' : 'your records';
  return ['Reading your question', `Checking ${area}`, 'Writing the answer'];
}

/* ---------------- turning a reply into something to look at ---------------- */

const PKR = /-?PKR\s?[\d,]+(?:\.\d+)?/;
export function parseReply(slug: string, text: string, citations: Citation[]): Pick<AgentMsg, 'headline' | 'rows' | 'stat' | 'note'> {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const headline = lines[0] ?? '';
  // Record lines become rows; a closing sentence ("Say draft a PO and…") stays as a note under them.
  const isRecord = (l: string) => /^\d+\.\s/.test(l) || citations.some((c) => l.includes(c.label)) || /^[^.]{2,60}(?::| — )/.test(l);
  const notes = lines.slice(1).filter((l) => !isRecord(l));
  const rows: Row[] = lines.slice(1).filter(isRecord).map((raw) => {
    const line = raw.replace(/^\d+\.\s*/, '');
    const cite = citations.find((c) => line.startsWith(c.label)) ?? citations.find((c) => line.includes(c.label));
    let title: string, rest: string;
    if (cite && line.startsWith(cite.label)) { title = cite.label; rest = line.slice(cite.label.length); }
    else { const m = line.match(/^(.+?)(?::| — )\s*(.*)$/); title = m ? m[1] : line; rest = m ? m[2] : ''; }
    const code = rest.match(/^\s*\(([^)]+)\)/)?.[1];
    if (code) rest = rest.replace(/^\s*\([^)]+\)/, '');
    rest = rest.replace(/^\s*(?::|—|-)\s*/, '').replace(/\.$/, '');
    const amount = rest.match(PKR)?.[0];
    return { title, code, detail: rest, amount, href: cite ? hrefFor(slug, cite) : undefined };
  });
  const amounts = headline.match(new RegExp(PKR.source, 'g'));
  const stat = !rows.length && amounts?.length ? amounts[amounts.length - 1] : undefined;
  return { headline, rows, stat, note: notes.join(' ') || undefined };
}
export function normaliseCard(c: any): ActionCard {
  const title = c.title ?? c.label ?? c.action ?? 'Proposed action';
  const text = c.summary ?? c.description ?? c.text ?? c.detail;
  return {
    id: String(c.id ?? c.actionCardId ?? Math.random()),
    kind: String(c.kind ?? c.action ?? ''),
    title, text: text && text !== title ? text : undefined,
    status: String(c.status ?? 'pending').toLowerCase(),
    lines: Array.isArray(c.payload?.lines) ? c.payload.lines : undefined,
  };
}
