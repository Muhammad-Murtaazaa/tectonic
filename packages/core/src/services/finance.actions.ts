import { audit } from '../audit';
import { err } from '../errors';
import { nextNumber } from '../numbering';
import { can, requireCan } from '../permissions';
import {
  accountByCode,
  accountBySubtype,
  assertMutable,
  ledger,
  periodForDate,
  postEntry,
  requireOpenPeriod,
  reverseEntry,
  trialBalance,
} from '../posting';
import type { Store } from '../store';
import type { Ctx } from '../types';
import { assertValid, isoDate, optMinor, optString, reqString, todayIso } from '../validate';

/**
 * Finance & GL actions (docs/01 §8.1). Posting, reversal, trial balance
 * and ledger delegate to the posting engine (../posting); this file owns
 * account CRUD, the draft -> pending_approval -> approved -> posted
 * journal workflow, and period close. Money is integer minor units.
 * Posted/reversed entries are immutable (assertMutable); corrections
 * are reversing entries. Every mutation is tenant-scoped and audited.
 */

const ACCOUNT_TYPES = ['asset', 'liability', 'equity', 'income', 'expense'] as const;
const CLOSE_STATUSES = ['pending', 'in_progress', 'done', 'blocked'] as const;

function normType(v: unknown): string {
  const raw = String(v ?? '').trim().toLowerCase();
  const t = ({ assets: 'asset', liabilities: 'liability', equities: 'equity', incomes: 'income', expenses: 'expense' } as Record<string, string>)[raw] ?? raw;
  if (!(ACCOUNT_TYPES as readonly string[]).includes(t)) {
    throw err('VALIDATION', `Account type must be one of: ${ACCOUNT_TYPES.join(', ')}`, { type: 'Pick an account type' });
  }
  return t;
}

/** Account codes are chart keys (and CSV cells): keep them plain. Numbers accepted. */
function normCode(v: unknown, field = 'code', label = 'Account code'): string {
  const code = typeof v === 'number' && Number.isFinite(v) ? String(v) : reqString(v, field, label);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(code)) {
    throw err('VALIDATION', `${label} may only contain letters, digits, dots, dashes and underscores`, { [field]: 'Use letters, digits, . - _ only' });
  }
  return code;
}

/** Subtypes are machine keys other modules match exactly (ar, ap, cash...). */
function normSubtype(v: unknown): string | null {
  const raw = optString(v, 'subtype', 'Subtype');
  if (!raw) return null;
  const sub = raw.toLowerCase().replace(/[\s-]+/g, '_');
  if (!/^[a-z][a-z0-9_]*$/.test(sub)) {
    throw err('VALIDATION', 'Subtype must be a lowercase key like cash, bank or ar', { subtype: 'Use a lowercase key like ar' });
  }
  return sub;
}

/** Finance screens and posting are PKR-only until FX exists; never sum USD as PKR. */
function normCurrency(v: unknown): string {
  const ccy = (optString(v, 'currency', 'Currency') ?? 'PKR').toUpperCase();
  if (ccy !== 'PKR') {
    throw err('VALIDATION', `Only PKR accounts are supported right now; ${ccy} balances would be summed as rupees. Create the account in PKR.`, { currency: 'Only PKR for now' });
  }
  return ccy;
}

/** Net posted balance (debit - credit) in minor units. */
function accountBalanceMinor(store: Store, tenantId: string, accountId: string): number {
  const counted = new Set(
    store.all('journalEntries', tenantId).filter((e: any) => e.status === 'posted' || e.status === 'reversed').map((e: any) => e.id),
  );
  return store.all('journalLines', tenantId)
    .filter((l: any) => l.accountId === accountId && counted.has(l.entryId))
    .reduce((a: number, l: any) => a + Math.round(l.debitMinor || 0) - Math.round(l.creditMinor || 0), 0);
}

function accountHasPostings(store: Store, tenantId: string, accountId: string): boolean {
  const counted = new Set(
    store.all('journalEntries', tenantId).filter((e: any) => e.status === 'posted' || e.status === 'reversed').map((e: any) => e.id),
  );
  return store.all('journalLines', tenantId).some((l: any) => l.accountId === accountId && counted.has(l.entryId));
}

function checkCodeFree(store: Store, tenantId: string, code: string, exceptId?: string) {
  const clash = store.all('accounts', tenantId).find((a: any) => String(a.code) === code && a.id !== exceptId);
  if (clash) throw err('CONFLICT', `Account code ${code} is already used by ${clash.name}`, { code: `Code ${code} is taken` });
}

function checkParent(store: Store, tenantId: string, parentCode: string | undefined, code: string, type?: string, selfId?: string) {
  if (!parentCode) return;
  if (parentCode === code) throw err('VALIDATION', 'An account cannot be its own parent', { parentCode: 'Pick a different parent' });
  const parent = accountByCode(store, tenantId, parentCode);
  if (!parent) {
    throw err('NOT_FOUND', `Parent account ${parentCode} not found`, { parentCode: `Parent ${parentCode} not found` });
  }
  if (parent.isActive === false) {
    throw err('VALIDATION', `Parent account ${parent.code} ${parent.name} is archived; reactivate it or pick another parent`, { parentCode: 'Parent is archived' });
  }
  if (type && parent.type !== type) {
    throw err('VALIDATION', `Parent ${parent.code} ${parent.name} is ${parent.type}, so its sub-accounts must be ${parent.type} too`, { parentCode: `Parent is ${parent.type}` });
  }
  // Walk ancestors: reparenting under your own descendant would create a cycle.
  const seen = new Set<string>([code]);
  let cur: any = parent;
  while (cur) {
    if (seen.has(String(cur.code)) || (selfId && cur.id === selfId)) {
      throw err('VALIDATION', 'That parent is a sub-account of this account; the chart cannot loop', { parentCode: 'Parent is a descendant' });
    }
    seen.add(String(cur.code));
    cur = cur.parentCode ? accountByCode(store, tenantId, String(cur.parentCode)) : undefined;
  }
}

export function createAccount(store: Store, ctx: Ctx, input: any) {
  requireCan(ctx, 'finance.account', 'create');
  const code = normCode(input?.code);
  const name = reqString(input?.name, 'name', 'Account name');
  const type = normType(input?.type);
  const parentCode = input?.parentCode == null || input?.parentCode === '' ? null : normCode(input.parentCode, 'parentCode', 'Parent account');
  checkCodeFree(store, ctx.tenantId, code);
  checkParent(store, ctx.tenantId, parentCode ?? undefined, code, type);
  const account = store.insert('accounts', {
    tenantId: ctx.tenantId,
    code,
    name,
    type,
    subtype: normSubtype(input?.subtype),
    parentCode,
    currency: normCurrency(input?.currency),
    isPostable: input?.isPostable === undefined ? true : !!input.isPostable,
    isActive: true,
    status: 'active',
    description: optString(input?.description, 'description') ?? '',
    createdBy: ctx.userId,
  });
  audit(store, ctx, 'account.create', 'account', account.id, null, account);
  return account;
}

export function updateAccount(store: Store, ctx: Ctx, input: any) {
  requireCan(ctx, 'finance.account', 'edit');
  const account = store.must('accounts', reqString(input?.id, 'id', 'Account'), ctx.tenantId, 'Account');
  const before = { ...account };
  const patch: any = {};
  if (input.name !== undefined) patch.name = reqString(input.name, 'name', 'Account name');
  if (input.description !== undefined) patch.description = optString(input.description, 'description') ?? '';
  if (input.subtype !== undefined) patch.subtype = normSubtype(input.subtype);
  if (input.isPostable !== undefined) patch.isPostable = !!input.isPostable;
  if (input.parentCode !== undefined) patch.parentCode = input.parentCode == null || input.parentCode === '' ? null : normCode(input.parentCode, 'parentCode', 'Parent account');
  // Code, type and currency lock once the account has postings (design: account drawer).
  const locked = accountHasPostings(store, ctx.tenantId, account.id);
  const nextCode = input.code !== undefined ? normCode(input.code) : String(account.code);
  const nextType = input.type !== undefined ? normType(input.type) : account.type;
  const nextCurrency = input.currency !== undefined ? normCurrency(input.currency) : account.currency || 'PKR';
  if (locked && (nextCode !== account.code || nextType !== account.type || nextCurrency !== (account.currency || 'PKR'))) {
    throw err('CONFLICT', `Account ${account.code} has postings, so its code, type and currency are locked. Rename it, or archive it and create a new account.`);
  }
  if (nextCode !== String(account.code)) checkCodeFree(store, ctx.tenantId, nextCode, account.id);
  const children = store.all('accounts', ctx.tenantId).filter((a: any) => a.parentCode === account.code);
  if (nextType !== account.type && children.length > 0) {
    throw err('CONFLICT', `Account ${account.code} has sub-accounts, so its type cannot change. Move the sub-accounts first.`);
  }
  if (patch.isPostable === true && account.isPostable === false && children.some((a: any) => a.isActive !== false)) {
    throw err('CONFLICT', `Account ${account.code} is a heading with sub-accounts; entries post to the sub-accounts, not the heading.`);
  }
  if (patch.isPostable === false && account.isPostable !== false && locked) {
    throw err('CONFLICT', `Account ${account.code} has postings, so it cannot become a heading account. Archive it once its balance is zero instead.`);
  }
  // Only re-validate the parent when it (or the type) actually changes, so
  // renaming an account whose parent was archived later still works.
  const parentChanged = patch.parentCode !== undefined && patch.parentCode !== (account.parentCode ?? null);
  if (parentChanged || nextType !== account.type) {
    checkParent(store, ctx.tenantId, patch.parentCode !== undefined ? patch.parentCode ?? undefined : account.parentCode ?? undefined, nextCode, nextType, account.id);
  }
  if (input.isActive !== undefined) {
    patch.isActive = !!input.isActive;
    patch.status = patch.isActive ? 'active' : 'archived';
    if (patch.isActive) { patch.archivedAt = null; patch.archivedBy = null; }
  }
  Object.assign(patch, { code: nextCode, type: nextType, currency: nextCurrency });
  const oldCode = String(account.code); // store.update mutates in place
  const updated = store.update('accounts', account.id, ctx.tenantId, patch);
  // Children point at the parent by code: cascade a rename or they orphan.
  if (nextCode !== oldCode) {
    for (const child of children) store.update('accounts', child.id, ctx.tenantId, { parentCode: nextCode });
  }
  audit(store, ctx, 'account.update', 'account', account.id, before, updated);
  return updated;
}

export function archiveAccount(store: Store, ctx: Ctx, input: any) {
  requireCan(ctx, 'finance.account', 'edit');
  const account = store.must('accounts', reqString(input?.id, 'id', 'Account'), ctx.tenantId, 'Account');
  if (account.isActive === false) return account;
  const balanceMinor = accountBalanceMinor(store, ctx.tenantId, account.id);
  if (balanceMinor !== 0) {
    throw err('CONFLICT', `Account ${account.code} ${account.name} still has a balance of PKR ${(Math.abs(balanceMinor) / 100).toLocaleString('en-PK')} (${balanceMinor > 0 ? 'debit' : 'credit'}). Post a clearing entry to bring it to zero before archiving.`);
  }
  const activeChild = store.all('accounts', ctx.tenantId).find((a: any) => a.parentCode === account.code && a.isActive !== false);
  if (activeChild) {
    throw err('CONFLICT', `Archive ${activeChild.code} ${activeChild.name} first; ${account.code} still has active sub-accounts.`);
  }
  const before = { ...account };
  const updated = store.update('accounts', account.id, ctx.tenantId, { isActive: false, status: 'archived', archivedAt: new Date().toISOString(), archivedBy: ctx.userId });
  audit(store, ctx, 'account.archive', 'account', account.id, before, updated);
  return updated;
}

/* ---------------- journal entries ---------------- */

interface NormLine {
  account: any;
  debitMinor: number;
  creditMinor: number;
  description: string;
  partnerType: string | null;
  partnerId: string | null;
}

function resolveLineAccount(store: Store, tenantId: string, line: any, idx: number): any {
  let account: any;
  if (line.accountId) account = store.get('accounts', line.accountId, tenantId);
  else if (line.accountCode) account = accountByCode(store, tenantId, String(line.accountCode));
  else if (line.subtype) account = accountBySubtype(store, tenantId, line.subtype);
  else throw err('VALIDATION', `Line ${idx + 1} needs an account`, { lines: `Line ${idx + 1} needs an account` });
  if (!account) throw err('NOT_FOUND', `Account ${line.accountId ?? line.accountCode ?? line.subtype} not found`, { lines: `Line ${idx + 1} account not found` });
  return account;
}

/** Normalise drawer lines. Empty rows (no account, no amount) are dropped. */
function normLines(store: Store, tenantId: string, raw: any): NormLine[] {
  assertValid(Array.isArray(raw), 'Journal lines are required', { lines: 'Add at least two lines' });
  const out: NormLine[] = [];
  raw.forEach((line: any, idx: number) => {
    if (!line || typeof line !== 'object') return;
    const debitMinor = optMinor(line.debitMinor, 'debitMinor', `Line ${idx + 1} debit`);
    const creditMinor = optMinor(line.creditMinor, 'creditMinor', `Line ${idx + 1} credit`);
    if (!Number.isSafeInteger(debitMinor) || !Number.isSafeInteger(creditMinor)) {
      throw err('VALIDATION', `Line ${idx + 1} amount is too large to record exactly`, { lines: `Line ${idx + 1} amount is too large` });
    }
    const hasAccount = !!(line.accountId || line.accountCode || line.subtype);
    if (!hasAccount && debitMinor === 0 && creditMinor === 0) return;
    if (debitMinor > 0 && creditMinor > 0) {
      throw err('VALIDATION', `Line ${idx + 1} has both a debit and a credit; split it into two lines`, { lines: `Line ${idx + 1} has both sides` });
    }
    out.push({
      account: resolveLineAccount(store, tenantId, line, idx),
      debitMinor,
      creditMinor,
      description: optString(line.description, 'description') ?? '',
      partnerType: optString(line.partnerType, 'partnerType') ?? null,
      partnerId: optString(line.partnerId, 'partnerId') ?? null,
    });
  });
  return out;
}

function entryLines(store: Store, tenantId: string, entryId: string): any[] {
  return store.find('journalLines', tenantId, (l: any) => l.entryId === entryId).sort((a: any, b: any) => (a.lineNo || 0) - (b.lineNo || 0));
}

function withLines(store: Store, tenantId: string, entry: any) {
  return { ...entry, lines: entryLines(store, tenantId, entry.id) };
}

function writeLines(store: Store, ctx: Ctx, entry: any, lines: NormLine[]) {
  for (const old of entryLines(store, ctx.tenantId, entry.id)) store.remove('journalLines', old.id, ctx.tenantId);
  return lines.map((l, idx) =>
    store.insert('journalLines', {
      tenantId: ctx.tenantId,
      entryId: entry.id,
      journalEntryId: entry.id,
      lineNo: idx + 1,
      accountId: l.account.id,
      accountCode: l.account.code,
      debitMinor: l.debitMinor,
      creditMinor: l.creditMinor,
      partnerType: l.partnerType,
      partnerId: l.partnerId,
      description: l.description,
      createdBy: ctx.userId,
    }),
  );
}

const totalsOf = (lines: { debitMinor: number; creditMinor: number }[]) => ({
  debitMinor: lines.reduce((a, l) => a + Math.round(l.debitMinor || 0), 0),
  creditMinor: lines.reduce((a, l) => a + Math.round(l.creditMinor || 0), 0),
});

/**
 * Create or update a draft. Drafts may be unbalanced or incomplete
 * (the drawer shows the difference); submit/post enforce balance,
 * postable active accounts and an open period.
 */
export function saveJournalDraft(store: Store, ctx: Ctx, input: any) {
  // Editing an existing entry needs edit; a brand-new draft is part of the
  // same workflow as posting, so create OR edit may start one.
  if (input?.id) requireCan(ctx, 'finance.journal', 'edit');
  else if (!can(ctx, 'finance.journal', 'create') && !can(ctx, 'finance.journal', 'edit')) {
    requireCan(ctx, 'finance.journal', 'create');
  }
  const date = input?.date ? isoDate(input.date) : todayIso();
  const lines = normLines(store, ctx.tenantId, input?.lines ?? []);
  assertValid(lines.length >= 1, 'Add at least one line before saving a draft', { lines: 'Add at least one line' });
  const t = totalsOf(lines);
  const period = periodForDate(store, ctx.tenantId, date);
  const fields = {
    journal: optString(input?.journal, 'journal', 'Journal') ?? 'GJ',
    date,
    periodId: period?.id ?? null,
    memo: optString(input?.memo, 'memo', 'Memo') ?? '',
    reference: optString(input?.reference, 'reference', 'Reference') ?? '',
    status: 'draft',
    submittedBy: null,
    submittedAt: null,
    approvedBy: null,
    approvedAt: null,
    totalMinor: t.debitMinor,
    debitMinor: t.debitMinor,
    creditMinor: t.creditMinor,
  };
  let entry: any;
  let before: any = null;
  if (input?.id) {
    entry = store.must('journalEntries', input.id, ctx.tenantId, 'Journal entry');
    assertMutable(entry);
    before = { ...entry };
    entry = store.update('journalEntries', entry.id, ctx.tenantId, fields);
  } else {
    entry = store.insert('journalEntries', {
      tenantId: ctx.tenantId,
      number: nextNumber(store, ctx.tenantId, 'JE', new Date(`${date}T00:00:00Z`)),
      ...fields,
      sourceType: optString(input?.sourceType, 'sourceType') ?? 'manual',
      sourceId: optString(input?.sourceId, 'sourceId') ?? null,
      reversalOfId: null,
      reversedById: null,
      postedAt: null,
      postedBy: null,
      createdBy: ctx.userId,
    });
  }
  const saved = writeLines(store, ctx, entry, lines);
  audit(store, ctx, before ? 'journalEntry.updateDraft' : 'journalEntry.createDraft', 'journalEntry', entry.id, before, { ...entry, lines: saved });
  return { ...entry, lines: saved };
}

/** Delete a draft (the lock message tells users to post or delete drafts). */
export function deleteJournalDraft(store: Store, ctx: Ctx, input: any) {
  requireCan(ctx, 'finance.journal', 'edit');
  const entry = store.must('journalEntries', reqString(input?.id ?? input?.entryId, 'id', 'Journal entry'), ctx.tenantId, 'Journal entry');
  assertMutable(entry);
  if (entry.status !== 'draft') {
    throw err('CONFLICT', `${entry.number} is ${entry.status}; only a draft can be deleted. Save it as a draft first, or post and reverse it.`);
  }
  const before = withLines(store, ctx.tenantId, entry);
  for (const l of entryLines(store, ctx.tenantId, entry.id)) store.remove('journalLines', l.id, ctx.tenantId);
  store.remove('journalEntries', entry.id, ctx.tenantId);
  audit(store, ctx, 'journalEntry.deleteDraft', 'journalEntry', entry.id, before, null);
  return { id: entry.id, number: entry.number, deleted: true };
}

/** Balance + account + period gate shared by submit and post. */
function assertPostable(store: Store, ctx: Ctx, entry: any) {
  const lines = entryLines(store, ctx.tenantId, entry.id);
  assertValid(lines.length >= 2, `${entry.number} needs at least two lines`, { lines: 'Add at least two lines' });
  for (const [idx, l] of lines.entries()) {
    const account = store.get('accounts', l.accountId, ctx.tenantId);
    if (!account) throw err('NOT_FOUND', `Line ${idx + 1} account not found`, { lines: `Line ${idx + 1} account not found` });
    if (account.isActive === false) throw err('VALIDATION', `Account ${account.code} ${account.name} is archived and cannot be posted to`, { lines: `Account ${account.code} is archived` });
    if (account.isPostable === false) throw err('VALIDATION', `Account ${account.code} ${account.name} is a heading account; post to a child account`, { lines: `Account ${account.code} is not postable` });
    if ((Math.round(l.debitMinor || 0) === 0) === (Math.round(l.creditMinor || 0) === 0)) {
      throw err('VALIDATION', `Line ${idx + 1} (${account.code}) must have either a debit or a credit`, { lines: `Line ${idx + 1} needs one side` });
    }
  }
  const t = totalsOf(lines);
  if (t.debitMinor !== t.creditMinor) {
    const side = t.debitMinor > t.creditMinor ? 'Debits exceed credits' : 'Credits exceed debits';
    throw err('UNBALANCED', `${entry.number} does not balance: ${side} by ${Math.abs(t.debitMinor - t.creditMinor)} paisa`, { lines: 'Debits must equal credits' });
  }
  assertValid(t.debitMinor > 0, `${entry.number} total must be greater than zero`, { lines: 'Entry total must be greater than zero' });
  const period = requireOpenPeriod(store, ctx.tenantId, entry.date);
  return { lines, period, ...t };
}

function loadEntry(store: Store, ctx: Ctx, input: any): any {
  const id = input?.id ?? input?.entryId;
  // Drawer may send unsaved edits with the transition; persist them as a draft first.
  if (id && Array.isArray(input?.lines)) return saveJournalDraft(store, ctx, input);
  if (!id && Array.isArray(input?.lines)) return saveJournalDraft(store, ctx, input);
  return store.must('journalEntries', reqString(id, 'id', 'Journal entry'), ctx.tenantId, 'Journal entry');
}

export function submitJournal(store: Store, ctx: Ctx, input: any) {
  requireCan(ctx, 'finance.journal', 'edit');
  const entry = loadEntry(store, ctx, input);
  assertMutable(entry);
  if (entry.status !== 'draft') throw err('CONFLICT', `${entry.number} is ${entry.status}; only a draft can be submitted for approval`);
  assertPostable(store, ctx, entry);
  const before = { ...entry };
  const updated = store.update('journalEntries', entry.id, ctx.tenantId, {
    status: 'pending_approval',
    submittedBy: ctx.userId,
    submittedAt: new Date().toISOString(),
  });
  audit(store, ctx, 'journalEntry.submit', 'journalEntry', entry.id, before, updated);
  return withLines(store, ctx.tenantId, updated);
}

export function approveJournal(store: Store, ctx: Ctx, input: any) {
  requireCan(ctx, 'finance.journal', 'approve');
  const entry = store.must('journalEntries', reqString(input?.id ?? input?.entryId, 'id', 'Journal entry'), ctx.tenantId, 'Journal entry');
  assertMutable(entry);
  if (entry.status !== 'pending_approval') throw err('CONFLICT', `${entry.number} is ${entry.status}; only a pending entry can be approved`);
  assertPostable(store, ctx, entry);
  const before = { ...entry };
  const updated = store.update('journalEntries', entry.id, ctx.tenantId, {
    status: 'approved',
    approvedBy: ctx.userId,
    approvedAt: new Date().toISOString(),
  });
  audit(store, ctx, 'journalEntry.approve', 'journalEntry', entry.id, before, updated);
  return withLines(store, ctx.tenantId, updated);
}

export function postJournal(store: Store, ctx: Ctx, input: any) {
  requireCan(ctx, 'finance.journal', 'edit');
  // An entry waiting for approval (or already approved, then edited) must
  // not be posted past the approver by someone without approve rights.
  // Check before loadEntry, which would demote it to draft and hide this.
  const existingId = input?.id ?? input?.entryId;
  if (existingId) {
    const existing = store.get('journalEntries', existingId, ctx.tenantId);
    if (existing && existing.status === 'pending_approval' && !can(ctx, 'finance.journal', 'approve')) {
      throw err('FORBIDDEN', `${existing.number} is waiting for approval. An approver must approve it before it can post.`);
    }
    if (existing && existing.status === 'approved' && Array.isArray(input?.lines) && !can(ctx, 'finance.journal', 'approve')) {
      throw err('FORBIDDEN', `${existing.number} was approved as-is. Editing it needs re-approval: save it as a draft and submit it again.`);
    }
  }
  // Brand-new entry posted straight from the drawer goes through the engine.
  if (!input?.id && !input?.entryId && Array.isArray(input?.lines) && input?.viaDraft !== true) {
    const reference = optString(input.reference, 'reference', 'Reference') ?? '';
    for (const [idx, l] of input.lines.entries()) {
      for (const side of ['debitMinor', 'creditMinor'] as const) {
        const v = l?.[side];
        if (v !== undefined && v !== null && v !== '' && !Number.isSafeInteger(Number(v))) {
          throw err('VALIDATION', `Line ${idx + 1} amount is too large to record exactly`, { lines: `Line ${idx + 1} amount is too large` });
        }
      }
    }
    const entry = postEntry(store, ctx, {
      date: input.date,
      memo: input.memo,
      journal: input.journal,
      sourceType: input.sourceType ?? 'manual',
      sourceId: input.sourceId,
      lines: input.lines,
    });
    if (reference) {
      const before = { ...entry };
      const updated = store.update('journalEntries', entry.id, ctx.tenantId, { reference });
      audit(store, ctx, 'journalEntry.updateReference', 'journalEntry', entry.id, before, updated);
      return { ...updated, lines: entry.lines };
    }
    return { ...entry, reference: entry.reference ?? '' };
  }
  const entry = loadEntry(store, ctx, input);
  assertMutable(entry);
  if (!['draft', 'pending_approval', 'approved'].includes(entry.status)) {
    throw err('CONFLICT', `${entry.number} is ${entry.status} and cannot be posted`);
  }
  const { period, debitMinor, creditMinor } = assertPostable(store, ctx, entry);
  const before = { ...entry };
  const updated = store.update('journalEntries', entry.id, ctx.tenantId, {
    status: 'posted',
    periodId: period.id,
    totalMinor: debitMinor,
    debitMinor,
    creditMinor,
    postedAt: new Date().toISOString(),
    postedBy: ctx.userId,
  });
  audit(store, ctx, 'journalEntry.post', 'journalEntry', entry.id, before, updated);
  return withLines(store, ctx.tenantId, updated);
}

export function reverseJournal(store: Store, ctx: Ctx, input: any) {
  requireCan(ctx, 'finance.journal', 'edit');
  const id = reqString(input?.id ?? input?.entryId, 'id', 'Journal entry');
  return reverseEntry(store, ctx, id, input?.date ? isoDate(input.date) : undefined, optString(input?.memo, 'memo'));
}

/* ---------------- period close ---------------- */

export function closeTaskUpdate(store: Store, ctx: Ctx, input: any) {
  requireCan(ctx, 'finance.close', 'edit');
  const task = store.must('closeTasks', reqString(input?.id ?? input?.taskId, 'id', 'Close task'), ctx.tenantId, 'Close task');
  let status = input?.status;
  if (status === undefined && typeof input?.done === 'boolean') status = input.done ? 'done' : 'pending';
  if (status === 'complete' || status === 'completed') status = 'done';
  if (status === 'todo' || status === 'open') status = 'pending';
  if (!(CLOSE_STATUSES as readonly string[]).includes(status)) {
    throw err('VALIDATION', `Task status must be one of: ${CLOSE_STATUSES.join(', ')}`, { status: 'Pick a task status' });
  }
  if (task.periodId) {
    const period = store.get('fiscalPeriods', task.periodId, ctx.tenantId);
    if (period && (period.status === 'locked' || period.status === 'closed')) {
      throw err('CONFLICT', `Period ${period.year}-${period.period} is ${period.status}; its close checklist can no longer change.`);
    }
  }
  const before = { ...task };
  const updated = store.update('closeTasks', task.id, ctx.tenantId, {
    status,
    done: status === 'done',
    completedBy: status === 'done' ? ctx.userId : null,
    completedAt: status === 'done' ? new Date().toISOString() : null,
  });
  audit(store, ctx, 'closeTask.update', 'closeTask', task.id, before, updated);
  return updated;
}

export function lockPeriod(store: Store, ctx: Ctx, input: any) {
  requireCan(ctx, 'finance.close', 'approve');
  const period = store.must('fiscalPeriods', reqString(input?.id ?? input?.periodId, 'id', 'Fiscal period'), ctx.tenantId, 'Fiscal period');
  if (period.status === 'locked' || period.status === 'closed') {
    throw err('CONFLICT', `Period ${period.year}-${period.period} is already ${period.status}`);
  }
  const tasks = store.find('closeTasks', ctx.tenantId, (t: any) => t.periodId === period.id);
  const required = tasks.filter((t: any) => t.required !== false);
  const open = required.filter((t: any) => t.status !== 'done' && t.done !== true);
  if (open.length > 0) {
    throw err('CONFLICT', `${open.length} required close task${open.length === 1 ? '' : 's'} still open for ${period.year}-${period.period}: ${open.slice(0, 3).map((t: any) => t.title ?? t.name ?? 'task').join(', ')}. Finish the checklist before locking.`);
  }
  const starts = String(period.startsOn).slice(0, 10);
  const ends = String(period.endsOn).slice(0, 10);
  const unposted = store.find(
    'journalEntries',
    ctx.tenantId,
    (e: any) => ['draft', 'pending_approval', 'approved'].includes(e.status) && (e.periodId === period.id || (String(e.date).slice(0, 10) >= starts && String(e.date).slice(0, 10) <= ends)),
  );
  if (unposted.length > 0) {
    throw err('CONFLICT', `${unposted.length} unposted journal entr${unposted.length === 1 ? 'y' : 'ies'} in ${period.year}-${period.period} (${unposted.slice(0, 3).map((e: any) => e.number).join(', ')}). Post or delete them before locking.`);
  }
  const before = { ...period };
  const updated = store.update('fiscalPeriods', period.id, ctx.tenantId, {
    status: 'locked',
    lockedAt: new Date().toISOString(),
    lockedBy: ctx.userId,
  });
  audit(store, ctx, 'fiscalPeriod.lock', 'fiscalPeriod', period.id, before, updated);
  return updated;
}

/* ---------------- queries ---------------- */

export function getTrialBalance(store: Store, ctx: Ctx, input: any = {}) {
  requireCan(ctx, 'finance', 'view');
  const tb = trialBalance(store, ctx.tenantId, { from: input?.from, to: input?.to, asOf: input?.asOf });
  return {
    rows: tb.rows.map((r) => ({
      accountId: r.accountId,
      code: r.code,
      name: r.name,
      type: r.type,
      subtype: r.subtype ?? null,
      isActive: r.account.isActive !== false,
      debitMinor: r.debitMinor,
      creditMinor: r.creditMinor,
      balanceMinor: r.balanceMinor,
    })),
    totals: tb.totals,
    totalDebitMinor: tb.totalDebitMinor,
    totalCreditMinor: tb.totalCreditMinor,
  };
}

export function getLedger(store: Store, ctx: Ctx, input: any) {
  requireCan(ctx, 'finance', 'view');
  const accountId = reqString(input?.accountId ?? input?.accountCode ?? input?.code, 'accountId', 'Account');
  const account = store.get('accounts', accountId, ctx.tenantId) ?? accountByCode(store, ctx.tenantId, accountId);
  if (!account) throw err('NOT_FOUND', `Account ${accountId} not found`);
  const rows = ledger(store, ctx.tenantId, account.id, { from: input?.from, to: input?.to, asOf: input?.asOf });
  return {
    account: { id: account.id, code: account.code, name: account.name, type: account.type, subtype: account.subtype ?? null },
    rows: rows.map((r: any) => ({
      id: r.id,
      entryId: r.entryId,
      number: r.number,
      date: r.date,
      journal: r.journal,
      memo: r.memo,
      description: r.description ?? '',
      entryStatus: r.entryStatus,
      debitMinor: Math.round(r.debitMinor || 0),
      creditMinor: Math.round(r.creditMinor || 0),
      balanceMinor: r.balanceMinor,
    })),
    closingBalanceMinor: rows.length ? rows[rows.length - 1].balanceMinor : 0,
  };
}

export const actions: Record<string, (store: Store, ctx: Ctx, input: any) => any> = {
  'finance.createAccount': createAccount,
  'finance.updateAccount': updateAccount,
  'finance.archiveAccount': archiveAccount,
  'finance.saveJournalDraft': saveJournalDraft,
  'finance.deleteJournalDraft': deleteJournalDraft,
  'finance.submitJournal': submitJournal,
  'finance.approveJournal': approveJournal,
  'finance.postJournal': postJournal,
  'finance.reverseJournal': reverseJournal,
  'finance.closeTaskUpdate': closeTaskUpdate,
  'finance.lockPeriod': lockPeriod,
  'finance.getTrialBalance': getTrialBalance,
  'finance.getLedger': getLedger,
};
