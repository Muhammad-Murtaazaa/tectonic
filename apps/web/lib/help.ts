/** Help for each screen: what it's for, how to do the common jobs, and handy tips. Matched by the longest path prefix. */
export interface HelpTopic { path: string; title: string; summary: string; howto: { q: string; steps: string[] }[]; tips?: string[]; related?: { label: string; path: string }[] }

export const HELP: HelpTopic[] = [
  { path: '', title: 'Home', summary: 'Your morning view: what changed, what needs you, and the numbers you chose to watch.',
    howto: [
      { q: 'Change what the dashboard shows', steps: ['Press Customize above the widgets.', 'Drag widgets to reorder them, or use the arrow buttons.', 'Pick S, M or L for each, remove what you don\'t need, and add more with Add widget.', 'Press Done. Only you see your layout.'] },
      { q: 'Open the list behind a number', steps: ['Click any number card, or the ↗ button on a chart.', 'The list opens already filtered, for example overdue invoices sorted by balance.'] },
    ],
    tips: ['Press G then H from anywhere to come back here.', 'The setup guide ticks itself off as your team does the work.'],
    related: [{ label: 'Approvals inbox', path: 'approvals' }] },
  { path: 'approvals', title: 'Approvals', summary: 'Everything waiting on a person: drafts from Blobby, purchase orders, requisitions and journals. Nothing posts until someone approves it.',
    howto: [{ q: 'Approve quickly', steps: ['Move with J and K (or the arrow keys).', 'Press A to approve or R to reject the highlighted item.', 'A toast confirms each decision; every decision is in the audit log.'] }],
    tips: ['New approvals appear on their own; the sidebar badge shows how many are waiting.'] },
  { path: 'sales', title: 'Sales overview', summary: 'Revenue this month, the pipeline, win rate and what is overdue.',
    howto: [{ q: 'Chase overdue money', steps: ['Open Invoices and filter Status: Overdue.', 'Tick the invoices and press Send reminders.', 'Each customer gets one WhatsApp reminder, recorded on the invoice.'] }],
    related: [{ label: 'Invoices', path: 'sales/invoices' }, { label: 'Pipeline', path: 'sales/pipeline' }] },
  { path: 'sales/customers', title: 'Customers', summary: 'Everyone you sell to, with what they owe, their credit limit and payment terms.',
    howto: [
      { q: 'Add a customer', steps: ['Press New customer (or N).', 'Fill in the name; everything else is optional unless your workspace made it required.', 'Set a credit limit to get a warning before over-selling.'] },
      { q: 'Edit in the table', steps: ['Double-click a phone number, limit or terms, or press E on a highlighted row.', 'Press Enter to save. The toast has an Undo button.'] },
      { q: 'Hide fields you never use', steps: ['Open Settings → Form fields → Customer.', 'Switch off the eye next to any field, or rename it.'] },
    ],
    tips: ['Press / to search, J/K to move, X to select, . for the row menu.', 'Save a filtered view with Views → Save current view.'] },
  { path: 'sales/invoices', title: 'Invoices', summary: 'Every invoice, its status and what is left to collect. Issuing posts the sale to the ledger automatically.',
    howto: [
      { q: 'Create and send an invoice', steps: ['Press New invoice, pick the customer and add lines.', 'Issue it; the ledger entries are written for you.', 'Open the invoice and press Print or PDF to send it.'] },
      { q: 'Print or save a PDF', steps: ['Use the ⋯ menu on a row, or Print / PDF on the invoice.', 'In the print dialog choose “Save as PDF”.', 'Change the design in Settings → Documents.'] },
    ],
    tips: ['Tick several invoices to send reminders or export them together.'], related: [{ label: 'Letterhead designer', path: 'settings/documents' }] },
  { path: 'sales/pipeline', title: 'Pipeline', summary: 'Deals by stage, from qualified to won. Drag a deal to move it.', howto: [{ q: 'Move a deal forward', steps: ['Drag the card to the next stage.', 'Won deals can turn into a quote and an order.'] }] },
  { path: 'sales/orders', title: 'Quotes & orders', summary: 'Quotes you sent and the orders they became.', howto: [{ q: 'Turn a quote into an order', steps: ['Open the quote.', 'Press Convert. Stock is reserved when the order is confirmed.'] }] },
  { path: 'pos', title: 'Point of sale', summary: 'Sell at the counter, open and close shifts, and post the day end.', howto: [{ q: 'Close the day', steps: ['Open Day-end.', 'Count the cash, confirm the totals and post. The ledger is updated for you.'] }] },
  { path: 'inventory', title: 'Inventory overview', summary: 'Stock value, what is running low and how stock moved.',
    howto: [{ q: 'Reorder low stock', steps: ['Open the Reorder list.', 'Pick the items and create a requisition, or ask Blobby to draft a purchase order.'] }],
    related: [{ label: 'Products', path: 'inventory/products' }, { label: 'Reorder list', path: 'inventory/reorder' }] },
  { path: 'inventory/products', title: 'Products', summary: 'Your catalogue with prices, stock on hand and reorder points.',
    howto: [
      { q: 'Change a price or reorder point fast', steps: ['Double-click the value in the table.', 'Type the new value and press Enter. Undo is in the toast.'] },
      { q: 'Import a spreadsheet', steps: ['Press Import products.', 'Match the columns and check the preview before importing.'] },
    ] },
  { path: 'inventory/stock', title: 'Stock levels', summary: 'Quantity by item, warehouse and lot, valued at moving average cost.', howto: [{ q: 'Move stock between warehouses', steps: ['Press Rebalance stock.', 'Choose from, to and quantities, then post the transfer.'] }] },
  { path: 'inventory/movements', title: 'Movements', summary: 'Every receipt, issue, transfer and adjustment, newest first.', howto: [{ q: 'Adjust stock', steps: ['Press New movement and choose Adjustment.', 'Give a reason; adjustments are audited.'] }] },
  { path: 'purchasing', title: 'Purchasing', summary: 'Requisitions, RFQs, purchase orders, receipts and supplier bills in one flow.', howto: [{ q: 'Buy something', steps: ['Raise a requisition (or let the reorder list do it).', 'Turn it into a purchase order; big orders go to the owner for approval.', 'Receive the goods, then match the supplier bill.'] }] },
  { path: 'purchasing/orders', title: 'Purchase orders', summary: 'Orders to suppliers and how much has arrived.',
    howto: [{ q: 'Approve several at once', steps: ['Filter Status: Waiting approval.', 'Tick the orders and press Approve.'] }, { q: 'Send a PO to the supplier', steps: ['Use Print or PDF on the order.', 'The layout follows Settings → Documents.'] }] },
  { path: 'purchasing/suppliers', title: 'Suppliers', summary: 'Who you buy from, what you billed this year and what you owe.', howto: [{ q: 'Change payment terms', steps: ['Double-click the terms in the table, type the days, press Enter.'] }] },
  { path: 'finance', title: 'Finance overview', summary: 'Cash, receivables, payables and profit from your posted ledger.', howto: [{ q: 'Post a manual entry', steps: ['Open Journal entries → New.', 'Debits must equal credits; submit for approval if your workspace requires it.'] }] },
  { path: 'finance/journals', title: 'Journal entries', summary: 'Draft, approve and post entries. Posted entries never change; corrections are reversing entries.', howto: [{ q: 'Fix a posted entry', steps: ['Open the entry and press Reverse.', 'Post a new, correct entry.'] }] },
  { path: 'finance/accounts', title: 'Chart of accounts', summary: 'Your accounts, grouped by type, with balances.', howto: [{ q: 'Add an account', steps: ['Press New account, pick the parent and type.', 'Only posting accounts take entries.'] }] },
  { path: 'reports', title: 'Reports', summary: 'Ready-made reports, a question box, a builder and scheduled emails.', howto: [{ q: 'Ask a question', steps: ['Open Ask a question.', 'Type it in plain words, in English or Urdu.'] }] },
  { path: 'settings/documents', title: 'Documents & letterhead', summary: 'Design how invoices, quotes and purchase orders look in print and PDF.',
    howto: [{ q: 'Match your brand', steps: ['Pick a layout and your brand colour.', 'Choose which company details appear in the header.', 'Add your bank details and terms, then Save. Every printed document uses it.'] }] },
  { path: 'settings/forms', title: 'Form fields', summary: 'Hide, rename or require fields on the customer and product forms.', howto: [{ q: 'Make a field required', steps: ['Press the * button next to the field.', 'Save. The form and the server both check it.'] }] },
  { path: 'settings/users', title: 'Users & roles', summary: 'Invite people and choose what each role can see and do.', howto: [{ q: 'Invite someone', steps: ['Press Invite, enter their email and role.', 'They only see the modules their role allows.'] }] },
  { path: 'settings/modules', title: 'Modules', summary: 'Install the modules your business needs, or build your own with Blobby.', howto: [{ q: 'Add a module', steps: ['Pick a module and press Install.', 'Or describe what you need and let the builder draft it for your approval.'] }] },
];

export function helpFor(rest: string): HelpTopic {
  const best = HELP.filter((h) => rest === h.path || rest.startsWith(`${h.path}/`) || h.path === '')
    .sort((a, b) => b.path.length - a.path.length)[0];
  return best ?? HELP[0]!;
}
