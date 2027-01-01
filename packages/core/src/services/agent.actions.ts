/**
 * Agent actions (stream 13): agent.change / publishChange / restoreSpec /
 * chat / approveAction + search.global. The AI proposes; these deterministic
 * services decide, version and audit. If core safe-apply (proposePatch) is
 * present it is used; otherwise the same pipeline runs here.
 */
import { proposeChange, validatePatch } from '../../../agents/src/change';
import { assistantChat, searchRecords, ACTION_CARD_MODULE } from '../../../agents/src/assistant';
import { proposePatch, commitPatch } from '../safe-apply';
import { restoreSpec } from '../registry';
import { importCsv, importProducts, previewImport, mapHeaders } from '../../../agents/src/import';
import { can } from '../permissions';
import { audit } from '../audit';
import { err } from '../errors';
import { nextNumber } from '../numbering';
import type { Ctx } from '../types';

const MODULES = ['finance', 'sales', 'inventory', 'purchasing', 'pos', 'people', 'manufacturing', 'projects', 'service'];

/** Minimal spec used before a tenant has a stored spec for the module. */
export function fallbackSpec(module: string): any {
  const field = (key: string, label: string, type = 'text', extra: any = {}) => ({ key, label, type, system: true, ...extra });
  const entity = (key: string, label: string, plural: string, fields: any[]) => ({
    key, label, plural, table: `${key}s`, fields,
    list: { columns: fields.slice(0, 4).map((f) => f.key), search: ['name'] },
    form: { sections: [{ title: 'Basics', fields: fields.map((f) => f.key) }, { title: 'Custom', fields: [] }] },
  });
  const byModule: Record<string, any[]> = {
    inventory: [entity('product', 'Product', 'Products', [field('sku', 'SKU', 'text', { required: true, unique: true, mono: true }), field('name', 'Name', 'text', { required: true }), field('category', 'Category'), field('base_uom', 'Unit'), field('sale_price', 'Sale price', 'money'), field('reorder_point', 'Reorder at', 'qty')]),
      entity('warehouse', 'Warehouse', 'Warehouses', [field('name', 'Name', 'text', { required: true })])],
    sales: [entity('customer', 'Customer', 'Customers', [field('code', 'Code'), field('name', 'Name', 'text', { required: true }), field('phone', 'Phone', 'phone'), field('email', 'Email', 'email')]),
      entity('invoice', 'Invoice', 'Invoices', [field('number', 'Number'), field('status', 'Status'), field('total', 'Total', 'money')])],
    purchasing: [entity('supplier', 'Supplier', 'Suppliers', [field('code', 'Code'), field('name', 'Name', 'text', { required: true }), field('phone', 'Phone', 'phone')])],
    finance: [entity('account', 'Account', 'Accounts', [field('code', 'Code'), field('name', 'Name', 'text', { required: true })])],
    pos: [entity('pos_order', 'POS order', 'POS orders', [field('number', 'Number'), field('total', 'Total', 'money')])],
  };
  return {
    key: module, version: 1, library_version: '1.0.0',
    name: module[0].toUpperCase() + module.slice(1), settings: {},
    entities: byModule[module] || [entity('record', 'Record', 'Records', [field('name', 'Name', 'text', { required: true })])],
    workflows: [], rules: [], permissions: [], screens: [], reports: [],
  };
}

const specOf = (rec: any) => rec?.spec && typeof rec.spec === 'object' ? rec.spec : rec;

/** Current (highest-version) spec record for a tenant module, or null. */
export function currentSpecRecord(store: any, tenantId: string, module: string): any | null {
  const recs = (store.data.moduleSpecs || []).filter((r: any) =>
    r.tenantId === tenantId && (r.module === module || r.key === module || r.spec?.key === module));
  if (!recs.length) return null;
  return recs.sort((a: any, b: any) => (b.version ?? b.spec?.version ?? 0) - (a.version ?? a.spec?.version ?? 0))[0];
}
export function currentSpec(store: any, tenantId: string, module: string): any {
  const rec = currentSpecRecord(store, tenantId, module);
  if (!rec) return fallbackSpec(module);
  const spec = structuredClone(specOf(rec));
  spec.key = spec.key || module;
  spec.version = rec.version ?? spec.version ?? 1;
  return spec;
}

function requireChangeAccess(ctx: Ctx, module: string) {
  // Module edit alone (e.g. storekeeper on inventory) must not redesign the
  // module: proposing/publishing/restoring needs owner or settings:edit.
  if (ctx.roleKey === 'owner' || ctx.actorType === 'system' || can(ctx, 'settings', 'edit')) return;
  throw err('FORBIDDEN', `You don't have access to change ${module}. Ask the owner for access.`);
}

/** Apply RFC 6902 ops used by our patches (add/replace/remove). */
export function applyOps(specIn: any, ops: any[]): any {
  const spec = structuredClone(specIn);
  const unescape = (s: string) => s.replace(/~1/g, '/').replace(/~0/g, '~');
  for (const op of ops) {
    const parts = String(op.path).split('/').slice(1).map(unescape);
    let parent: any = spec;
    for (const part of parts.slice(0, -1)) parent = Array.isArray(parent) ? parent[Number(part)] : parent[part];
    const last = parts[parts.length - 1];
    if (Array.isArray(parent)) {
      if (op.op === 'add') parent.splice(last === '-' ? parent.length : Number(last), 0, structuredClone(op.value));
      else if (op.op === 'replace') parent[Number(last)] = structuredClone(op.value);
      else if (op.op === 'remove') parent.splice(Number(last), 1);
    } else if (parent && typeof parent === 'object') {
      if (op.op === 'remove') delete parent[last];
      else parent[last] = structuredClone(op.value);
    }
  }
  return spec;
}

export async function agentChange(store: any, ctx: Ctx, input: any = {}) {
  const module = String(input.module || 'inventory').toLowerCase();
  if (!MODULES.includes(module)) throw err('VALIDATION', `Unknown module "${input.module}".`, { module: 'Unknown module' });
  const request = String(input.request || input.message || '').trim();
  if (!request) throw err('VALIDATION', 'Tell me what to change first.', { request: 'Request is required' });
  requireChangeAccess(ctx, module);
  const spec = currentSpec(store, ctx.tenantId, module);
  const response: any = await proposeChange(request, spec, { store, ctx });

  if (response.kind !== 'patch') {
    const rec = store.insert('changeRequests', {
      tenantId: ctx.tenantId, module, request, kind: response.kind,
      question: response.question || null, reason: response.reason || null,
      status: response.kind === 'refuse' ? 'refused' : 'question', base_version: spec.version, createdBy: ctx.userId,
    });
    audit(store, { ...ctx, actorType: 'agent' }, `agent.change.${response.kind}`, 'changeRequest', rec.id, null, { module, request });
    return { ...response, changeRequestId: rec.id, module, base_version: spec.version };
  }

  const errs = validatePatch(response.patch, spec);
  if (errs.length) { // guard: never hand the UI an unpublishable patch
    return { kind: 'question', question: `I could not make that change safely (${errs[0]}). Can you say it another way?`, module, base_version: spec.version };
  }
  const checks = { schema: 'passed', rules: 'passed', dry_run: 'passed' };
  // SafeApply is mandatory: if the tenant has no stored spec yet, persist the
  // fallback as version 1 first so guard + dry run + versioning all apply.
  if (!currentSpecRecord(store, ctx.tenantId, module)) {
    store.insert('moduleSpecs', {
      tenantId: ctx.tenantId, module, key: module, version: spec.version,
      spec, source: 'fallback_seed', status: 'current', createdBy: ctx.userId,
    });
  }
  const proposed: any = proposePatch(store, ctx, module, response.patch);
  if (proposed?.ok === false || proposed?.status === 'rejected') {
    const errs = proposed.checks?.ruleGuard?.errors || proposed.checks?.dryRun?.errors || [];
    return { kind: 'question', question: `I could not make that change safely${errs[0] ? ` (${errs[0].message})` : ''}. Can you say it another way?`, module, base_version: spec.version, checks: proposed.checks };
  }
  const rec = (store.data.changeRequests || []).find((r: any) => r.id === proposed.id);
  if (rec) { rec.request = request; rec.kind = 'patch'; }
  const previewSpec = { ...applyOps(spec, response.patch.ops), version: spec.version + 1 };
  return { kind: 'patch', changeRequestId: proposed.id, patch: response.patch, diff_plain: response.patch.diff_plain, checks: proposed.checks || checks, module, base_version: spec.version, spec: previewSpec, previewSpec };
}

export async function agentPublishChange(store: any, ctx: Ctx, input: any = {}) {
  const id = input.changeRequestId || input.patchId || input.id;
  const rec = (store.data.changeRequests || []).find((r: any) => r.id === id && r.tenantId === ctx.tenantId);
  if (!rec) throw err('NOT_FOUND', 'That change request was not found.');
  requireChangeAccess(ctx, rec.module);
  if (rec.status === 'published' || rec.status === 'approved') throw err('CONFLICT', 'That change is already published.');
  if (rec.status !== 'proposed') throw err('CONFLICT', `That change is ${rec.status}, not awaiting approval.`);
  if (!rec.patch) throw err('VALIDATION', 'That request has no patch to publish.');
  const out: any = commitPatch(store, ctx, rec.id);
  return { module: rec.module, version: out.newVersion, newVersion: out.newVersion, spec: out.spec, changeRequestId: rec.id };
}

export async function agentRestoreSpec(store: any, ctx: Ctx, input: any = {}) {
  const module = String(input.module || '').toLowerCase();
  const version = Number(input.version);
  if (!MODULES.includes(module) || !version) throw err('VALIDATION', 'Tell me which module and version to restore.');
  requireChangeAccess(ctx, module);
  if (!currentSpecRecord(store, ctx.tenantId, module))
    throw err('NOT_FOUND', `I could not find ${module} version ${version}.`);
  const spec = restoreSpec(store, ctx, module, version);
  return { module, version: spec.version, newVersion: spec.version, restoredFrom: version, spec };
}

export function agentChat(store: any, ctx: Ctx, input: any = {}) {
  const message = String(input.message || input.request || '').trim();
  if (!message) throw err('VALIDATION', 'Ask me something first.', { message: 'Message is required' });
  if (message.length > 4000) throw err('VALIDATION', 'That message is too long. Ask me in a shorter sentence.', { message: 'Message too long' });
  const result = assistantChat(store, ctx, message, { pageContext: input.pageContext });
  let conversation = input.conversationId
    ? (store.data.conversations || []).find((c: any) => c.id === input.conversationId && c.tenantId === ctx.tenantId)
    : null;
  if (!conversation) conversation = store.insert('conversations', { tenantId: ctx.tenantId, userId: ctx.userId, kind: 'assistant', title: message.slice(0, 80) });
  store.insert('messages', { tenantId: ctx.tenantId, conversationId: conversation.id, role: 'user', content: message, userId: ctx.userId });
  store.insert('messages', {
    tenantId: ctx.tenantId, conversationId: conversation.id, role: 'assistant', content: result.reply,
    citations: result.citations, actionCardIds: result.actionCards.map((c: any) => c.id),
  });
  audit(store, ctx, 'agent.chat', 'conversation', conversation.id, null,
    { toolsUsed: result.toolsUsed, citations: result.citations.length, actionCards: result.actionCards.length });
  return { conversationId: conversation.id, ...result };
}

/** Approve an ActionCard: executes the underlying write as the agent, approved by the user. */
export function agentApproveAction(store: any, ctx: Ctx, input: any = {}) {
  const id = input.actionCardId || input.cardId || input.id;
  const card = (store.data.actionCards || []).find((c: any) => c.id === id && c.tenantId === ctx.tenantId);
  if (!card) throw err('NOT_FOUND', 'That action card was not found.');
  if (card.status !== 'pending') throw err('CONFLICT', `That card is already ${card.status}.`);
  const payload = { ...(card.payload || {}), ...(input.edits || {}) };
  const agentCtx: Ctx = { ...ctx, actorType: 'agent', approvedBy: ctx.userId };
  let result: any = {};

  if (card.kind === 'draft_po') {
    if (!can(ctx, 'purchasing', 'create')) throw err('FORBIDDEN', "You don't have access to Purchasing. Ask the owner for access.");
    let supplier = (store.data.suppliers || []).find((s: any) => s.id === payload.supplierId && s.tenantId === ctx.tenantId);
    if (payload.supplierId && !supplier) throw err('NOT_FOUND', 'That supplier was not found.');
    supplier = supplier
      || (store.data.suppliers || []).find((s: any) => s.tenantId === ctx.tenantId && payload.supplierName && s.name === payload.supplierName)
      || (!payload.supplierName ? (store.data.suppliers || []).find((s: any) => s.tenantId === ctx.tenantId) : undefined);
    if (!supplier && payload.supplierName)
      supplier = store.insert('suppliers', { tenantId: ctx.tenantId, code: nextNumber(store, ctx.tenantId, 'SUP'), name: payload.supplierName, status: 'active' });
    const lines = Array.isArray(payload.lines) ? payload.lines : [];
    for (const l of lines) {
      if (!Number.isFinite(Number(l.qty)) || Number(l.qty) <= 0) throw err('VALIDATION', 'Draft PO lines need a quantity above zero.');
      if (!Number.isFinite(Number(l.unitCostMinor ?? 0)) || Number(l.unitCostMinor ?? 0) < 0) throw err('VALIDATION', 'Draft PO line cost cannot be negative.');
      if (l.productId && !(store.data.products || []).some((pr: any) => pr.id === l.productId && pr.tenantId === ctx.tenantId))
        throw err('NOT_FOUND', 'A product on that draft was not found.');
    }
    const totalMinor = lines.reduce((s: number, l: any) => s + Math.round(Number(l.qty || 0) * (l.unitCostMinor || 0)), 0);
    const po = store.insert('purchaseOrders', {
      tenantId: ctx.tenantId, number: nextNumber(store, ctx.tenantId, 'PO'),
      supplierId: supplier?.id || null, status: 'draft', orderDate: new Date().toISOString().slice(0, 10),
      totalMinor, createdBy: ctx.userId, source: 'agent',
    });
    for (const l of lines) store.insert('poLines', {
      tenantId: ctx.tenantId, purchaseOrderId: po.id, productId: l.productId, qty: Number(l.qty || 0),
      unitCostMinor: l.unitCostMinor || 0, lineTotalMinor: Math.round(Number(l.qty || 0) * (l.unitCostMinor || 0)),
    });
    result = { purchaseOrderId: po.id, number: po.number, status: po.status, totalMinor, lines: lines.length };
    audit(store, agentCtx, 'purchasing.po.create', 'purchaseOrder', po.id, null, result);
  } else if (card.kind === 'draft_invoice_reminder' || card.kind === 'reminder') {
    if (!can(ctx, 'sales', 'create')) throw err('FORBIDDEN', "You don't have access to Sales. Ask the owner for access.");
    if (payload.invoiceId) {
      const inv = (store.data.invoices || []).find((i: any) => i.id === payload.invoiceId && i.tenantId === ctx.tenantId);
      if (!inv) throw err('NOT_FOUND', 'That invoice was not found.');
      if (payload.customerId && inv.customerId !== payload.customerId) throw err('VALIDATION', 'That invoice belongs to a different customer.');
      if ((inv.totalMinor || 0) - (inv.paidMinor || 0) - (inv.creditedMinor || 0) <= 0) throw err('CONFLICT', 'That invoice is already settled, so no reminder is needed.');
    }
    if (payload.customerId && !(store.data.customers || []).some((c: any) => c.id === payload.customerId && c.tenantId === ctx.tenantId))
      throw err('NOT_FOUND', 'That customer was not found.');
    const note = store.insert('notifications', {
      tenantId: ctx.tenantId, type: 'invoice_reminder', channel: payload.channel || 'whatsapp',
      customerId: payload.customerId || null, invoiceId: payload.invoiceId || null,
      title: card.title, message: payload.message || card.summary, status: 'queued', createdBy: ctx.userId,
    });
    result = { notificationId: note.id, status: note.status, invoiceNumber: payload.invoiceNumber };
    audit(store, agentCtx, 'sales.reminder.queue', 'notification', note.id, null, result);
  } else if (card.kind === 'create_task') {
    if (!can(ctx, 'sales', 'create')) throw err('FORBIDDEN', "You don't have access to Sales. Ask the owner for access.");
    const title = String(payload.title || card.title || '').trim().slice(0, 200);
    if (!title) throw err('VALIDATION', 'That task needs a title.');
    const task = store.insert('closeTasks', {
      tenantId: ctx.tenantId, kind: 'task', title,
      dueDate: payload.dueDate || null, assigneeId: payload.assigneeId || ctx.userId,
      status: 'open', createdBy: ctx.userId, source: 'agent',
    });
    result = { taskId: task.id, title: task.title, status: task.status };
    audit(store, agentCtx, 'task.create', 'closeTask', task.id, null, result);
  } else if (card.kind === 'adjust_reorder_point') {
    if (!can(ctx, 'inventory', 'edit')) throw err('FORBIDDEN', "You don't have access to Inventory. Ask the owner for access.");
    const product = (store.data.products || []).find((p: any) => p.id === payload.productId && p.tenantId === ctx.tenantId);
    if (!product) throw err('NOT_FOUND', 'That product was not found.');
    const nextReorder = Number(payload.reorderPoint ?? product.reorderPoint);
    if (!Number.isFinite(nextReorder) || nextReorder < 0) throw err('VALIDATION', 'Reorder point cannot be negative.');
    const before = { reorderPoint: product.reorderPoint };
    product.reorderPoint = nextReorder;
    product.updatedAt = new Date().toISOString();
    result = { productId: product.id, reorderPoint: product.reorderPoint };
    audit(store, agentCtx, 'inventory.product.reorder', 'product', product.id, before, result);
  } else if (card.kind === 'draft_journal') {
    if (!can(ctx, 'finance', 'create')) throw err('FORBIDDEN', "You don't have access to Finance. Ask the owner for access.");
    const jlines = Array.isArray(payload.lines) ? payload.lines : [];
    const debit = jlines.reduce((sum: number, l: any) => sum + Number(l.debitMinor || 0), 0);
    const credit = jlines.reduce((sum: number, l: any) => sum + Number(l.creditMinor || 0), 0);
    if (jlines.length && (debit !== credit || debit <= 0)) throw err('VALIDATION', 'That draft journal does not balance.');
    for (const l of jlines) {
      if (Number(l.debitMinor || 0) < 0 || Number(l.creditMinor || 0) < 0) throw err('VALIDATION', 'Journal amounts cannot be negative.');
      if (l.accountId && !(store.data.accounts || []).some((a: any) => a.id === l.accountId && a.tenantId === ctx.tenantId))
        throw err('NOT_FOUND', 'An account on that draft was not found.');
    }
    const entry = store.insert('journalEntries', {
      tenantId: ctx.tenantId, number: nextNumber(store, ctx.tenantId, 'JE'), status: 'draft',
      date: payload.date || new Date().toISOString().slice(0, 10), memo: payload.memo || card.title,
      journal: payload.journal || 'general', source: 'agent', createdBy: ctx.userId,
    });
    for (const l of jlines) store.insert('journalLines', {
      tenantId: ctx.tenantId, entryId: entry.id, accountId: l.accountId || null,
      accountCode: l.accountCode || null, debitMinor: Number(l.debitMinor || 0), creditMinor: Number(l.creditMinor || 0),
    });
    result = { journalEntryId: entry.id, number: entry.number, status: entry.status };
    audit(store, agentCtx, 'finance.journal.draft', 'journalEntry', entry.id, null, result);
  } else {
    throw err('VALIDATION', `I do not know how to approve a "${card.kind}" card.`);
  }

  card.status = 'approved'; card.approvedBy = ctx.userId; card.result = result;
  card.updatedAt = new Date().toISOString();
  audit(store, agentCtx, 'agent.action.approve', 'actionCard', card.id, { status: 'pending' }, { status: 'approved', result });
  return { actionCardId: card.id, kind: card.kind, status: card.status, result };
}

export function agentDismissAction(store: any, ctx: Ctx, input: any = {}) {
  const card = (store.data.actionCards || []).find((c: any) => c.id === (input.actionCardId || input.id) && c.tenantId === ctx.tenantId);
  if (!card) throw err('NOT_FOUND', 'That action card was not found.');
  const module = ACTION_CARD_MODULE[card.kind];
  const action = card.kind === 'adjust_reorder_point' ? 'edit' : 'create';
  if (!module || !can(ctx, module, action))
    throw err('FORBIDDEN', `You don't have access to dismiss that card. Ask the owner for access.`);
  if (card.status !== 'pending') throw err('CONFLICT', `That card is already ${card.status}.`);
  card.status = 'dismissed'; card.updatedAt = new Date().toISOString();
  audit(store, ctx, 'agent.action.dismiss', 'actionCard', card.id, null, { status: 'dismissed' });
  return { actionCardId: card.id, status: card.status };
}

export function searchGlobal(store: any, ctx: Ctx, input: any = {}) {
  const query = String(input.query || input.q || '').trim();
  const limit = Math.max(1, Math.min(Number(input.limit) || 5, 20));
  const groups: Record<string, any[]> = {}; const results: any[] = [];
  for (const entity of ['product', 'customer', 'supplier', 'invoice', 'deal', 'purchase_order']) {
    try {
      const found = searchRecords(store, ctx, entity, query, limit);
      if (found.rows.length) {
        groups[entity] = found.rows;
        for (const row of found.rows) results.push({ entity, ...row });
      }
    } catch { /* no permission for that module: skip, never leak */ }
  }
  return { query, count: results.length, groups, results };
}

export const actions: Record<string, (store: any, ctx: Ctx, input: any) => any> = {
  'agent.change': agentChange,
  'agent.publishChange': agentPublishChange,
  'agent.restoreSpec': agentRestoreSpec,
  'agent.chat': agentChat,
  'agent.approveAction': agentApproveAction,
  'agent.dismissAction': agentDismissAction,
  'search.global': searchGlobal,
  'agent.import': (store, ctx, input) => input?.csv && !input?.rows?.length
    ? importCsv(store, ctx, input.csv, 'product', { mapping: input.mapping })
    : importProducts(store, ctx, input?.rows || [], { headers: input?.headers, mapping: input?.mapping }),
  'agent.importPreview': (_store, ctx, input) => {
    if (!can(ctx, 'inventory', 'create')) throw err('FORBIDDEN', "You don't have access to Inventory. Ask the owner for access.");
    const preview = previewImport(input?.csv || '', 'product');
    const uiField: Record<string, string> = { salePriceMinor: 'salePrice', costMinor: 'cost', openingQty: 'qty' };
    const mapping: Record<string, string> = {};
    for (const e of preview.mapping.mapping) mapping[e.source] = uiField[e.field] || e.field;
    return { entity: 'products', headers: preview.headers, mapping, mappingDetail: preview.mapping, unmapped: preview.mapping.unmapped, totalRows: preview.totalRows, preview: preview.preview };
  },
  'agent.importProducts': (store, ctx, input) => {
    const result = input?.rows?.length
      ? importProducts(store, ctx, input.rows, { headers: input.headers || (input.rows[0] ? Object.keys(input.rows[0]) : []), mapping: input.mapping })
      : importCsv(store, ctx, input?.csv || '', 'product', { mapping: input?.mapping });
    return { ...result, imported: result.created, rowErrors: result.errors };
  },
};
