/**
 * Blobby agent mode: turns a task ("show overdue invoices", "add a customer named Zarnish Looms in Lahore")
 * into a short plan of visible UI steps that BlobbyAgent.tsx plays with an on-screen cursor.
 *
 * Safety: plans only navigate, point, highlight, fill in forms and ask the agent API (which only drafts).
 * Nothing is saved or posted by the plan itself: the owner presses Save or Approve.
 */

export type Step =
  | { t: 'go'; path: string; say: string }
  | { t: 'point'; sel: string; say: string }
  | { t: 'click'; sel?: string; text?: string; say: string }
  | { t: 'type'; sel: string; text: string; say: string }
  | { t: 'rows'; sel: string; n: number; say: string }
  | { t: 'ask'; q: string; say: string; follow?: boolean }
  | { t: 'done'; say: string };
export type Plan = { title: string; steps: Step[] };

/** Page names people use → path under the tenant, with the module root first so the cursor visibly opens it. */
const PAGES: { words: RegExp; path: string[]; name: string }[] = [
  { words: /\b(invoices?|bills? to customers)\b/, path: ['/sales', '/sales/invoices'], name: 'Invoices' },
  { words: /\b(customers?|clients?|gahak)\b/, path: ['/sales', '/sales/customers'], name: 'Customers' },
  { words: /\b(pipeline|deals?|leads?)\b/, path: ['/sales', '/sales/pipeline'], name: 'Pipeline' },
  { words: /\b(quotes?|sales orders?)\b/, path: ['/sales', '/sales/orders'], name: 'Quotes & orders' },
  { words: /\b(reorder)\b/, path: ['/inventory', '/inventory/reorder'], name: 'Reorder' },
  { words: /\b(products?|items?)\b/, path: ['/inventory', '/inventory/products'], name: 'Products' },
  { words: /\b(stock levels?|stock|inventory|maal)\b/, path: ['/inventory', '/inventory/stock'], name: 'Stock levels' },
  { words: /\b(purchase orders?)\b/, path: ['/purchasing', '/purchasing/orders'], name: 'Purchase orders' },
  { words: /\b(purchasing|suppliers?|vendors?)\b/, path: ['/purchasing'], name: 'Purchasing' },
  { words: /\b(journals?|journal entries)\b/, path: ['/finance', '/finance/journals'], name: 'Journal entries' },
  { words: /\b(chart of accounts|accounts)\b/, path: ['/finance', '/finance/accounts'], name: 'Chart of accounts' },
  { words: /\b(trial balance)\b/, path: ['/finance', '/finance/trial-balance'], name: 'Trial balance' },
  { words: /\b(finance|ledger|hisaab)\b/, path: ['/finance'], name: 'Finance' },
  { words: /\b(reports?)\b/, path: ['/reports'], name: 'Reports' },
  { words: /\b(point of sale|pos|register|till)\b/, path: ['/pos'], name: 'Point of sale' },
  { words: /\b(settings?)\b/, path: ['/settings/company'], name: 'Settings' },
  { words: /\b(sales)\b/, path: ['/sales'], name: 'Sales' },
  { words: /\b(dashboard|home|workspace)\b/, path: [''], name: 'your workspace' },
];

const go = (slug: string, paths: string[], name: string): Step[] =>
  paths.map((p, i) => ({ t: 'go' as const, path: `/${slug}${p}`, say: i === paths.length - 1 ? `Opening ${name}` : 'Opening the module' }));

/** "add a customer named Zarnish Looms in Lahore" → { name, city } */
export function parseNewCustomer(task: string): { name: string; city?: string } | null {
  const m = task.match(/\b(?:add|create|new|make|banao)\b.*?\bcustomer\b\s*(?:called|named|name|:)?\s*(.+)$/i);
  if (!m) return null;
  let rest = m[1].trim().replace(/[.!]$/, '');
  let city: string | undefined;
  const c = rest.match(/^(.*?)\s+(?:in|from|at|,)\s+([A-Za-z][A-Za-z\s]{1,30})$/i);
  if (c) { rest = c[1].trim(); city = c[2].trim(); }
  rest = rest.replace(/^["“']|["”']$/g, '').trim();
  if (!rest) return null;
  const title = (s: string) => s.replace(/\b\w/g, (ch) => ch.toUpperCase());
  return { name: title(rest), city: city ? title(city) : undefined };
}

export function planTask(task: string, slug: string): Plan {
  const l = task.toLowerCase().trim();

  const cust = parseNewCustomer(task);
  if (cust) return {
    title: `Add ${cust.name} as a customer`,
    steps: [
      ...go(slug, ['/sales', '/sales/customers'], 'Customers'),
      { t: 'click', text: 'New customer', say: 'Opening a new customer form' },
      { t: 'type', sel: 'input[aria-label="Customer name"]', text: cust.name, say: 'Typing the name' },
      ...(cust.city ? [{ t: 'type' as const, sel: 'input[aria-label="City"]', text: cust.city, say: 'Adding the city' }] : []),
      { t: 'point', sel: 'form.sx-form .sx-actions .primary', say: 'Filled in. Check it, then press Create customer.' },
      { t: 'done', say: `I filled in ${cust.name}. Nothing is saved until you press Create customer.` },
    ],
  };

  if (/\b(draft|make|create|banao)\b.*\b(po|purchase order|order)\b|\breorder (everything|all)\b/.test(l)) return {
    title: 'Draft a purchase order for low stock',
    steps: [
      ...go(slug, ['/inventory', '/inventory/reorder'], 'Reorder'),
      { t: 'rows', sel: 'main table tbody tr', n: 8, say: 'Checking what is below its reorder point' },
      { t: 'ask', q: 'Draft a PO for low stock', say: 'Drafting the purchase order' },
    ],
  };

  if (/\b(overdue|owe|owes|udhaar|baqaya|late pay|unpaid|collect)\b/.test(l)) return {
    title: 'Find overdue invoices',
    steps: [
      ...go(slug, ['/sales', '/sales/invoices'], 'Invoices'),
      { t: 'rows', sel: 'main table tbody tr', n: 5, say: 'Reading the oldest open invoices' },
      { t: 'ask', q: /slow/.test(l) ? 'Who pays slowest?' : 'Which invoices are overdue?', say: 'Adding it up' },
    ],
  };

  if (/\b(remind|reminder|chase|yaad)\b/.test(l)) return {
    title: 'Draft a payment reminder',
    steps: [
      ...go(slug, ['/sales', '/sales/invoices'], 'Invoices'),
      { t: 'rows', sel: 'main table tbody tr', n: 3, say: 'Finding the invoice to chase' },
      { t: 'ask', q: task, say: 'Drafting the reminder' },
    ],
  };

  if (/\b(low stock|running low|kam|short|out of stock|reorder)\b/.test(l)) return {
    title: 'Check what is running low',
    steps: [
      ...go(slug, ['/inventory', '/inventory/reorder'], 'Reorder'),
      { t: 'rows', sel: 'main table tbody tr', n: 8, say: 'Comparing stock with reorder points' },
      { t: 'ask', q: 'What stock is running low?', say: 'Summing it up' },
    ],
  };

  if (/\b(cash|bank|paisa|profit|margin|munafa)\b/.test(l)) return {
    title: /profit|margin|munafa/.test(l) ? 'Check profit' : 'Check cash',
    steps: [
      ...go(slug, ['/finance'], 'Finance'),
      { t: 'point', sel: 'main .fin-kpi', say: 'Reading the ledger' },
      { t: 'ask', q: /profit|margin|munafa/.test(l) ? 'What was my profit this month?' : 'How much cash do we have?', say: 'Adding up the accounts' },
    ],
  };

  if (/\b(best|top|sold most|bestsell)/.test(l)) return {
    title: 'Find your best sellers',
    steps: [
      ...go(slug, ['/inventory', '/inventory/products'], 'Products'),
      { t: 'ask', q: 'What sold best?', say: 'Ranking products by sales', follow: true },
    ],
  };

  if (/\b(new|create|make|raise)\b.*\binvoice\b/.test(l)) return {
    title: 'Start a new invoice',
    steps: [
      ...go(slug, ['/sales', '/sales/invoices'], 'Invoices'),
      { t: 'click', text: 'New invoice', say: 'Opening a new invoice' },
      { t: 'done', say: 'The invoice form is open. Pick the customer and lines; I will wait.' },
    ],
  };

  if (/\b(open|show|go to|take me|dikhao|kholo)\b/.test(l)) {
    const page = PAGES.find((p) => p.words.test(l));
    if (page) return { title: `Open ${page.name}`, steps: [...go(slug, page.path, page.name), { t: 'done', say: `Here is ${page.name}.` }] };
  }

  // Anything else: ask the agent, then go to the first record it cites.
  return { title: 'Look into it', steps: [{ t: 'ask', q: task, say: 'Checking your records', follow: true }] };
}

export const AGENT_SUGGESTIONS = [
  'Show me overdue invoices',
  'What is running low? Draft a PO',
  'Add a customer named Zarnish Looms in Lahore',
  'How much cash do we have?',
  'Remind Sialkot Stitch about their payment',
  'Open the pipeline',
];
