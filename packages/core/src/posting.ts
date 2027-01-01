import { audit } from './audit';
import { err } from './errors';
import { nextNumber } from './numbering';
import type { Store } from './store';
import type { Ctx } from './types';
import { assertValid, isoDate, oneOf, optMinor, optString, reqArray, todayIso } from './validate';

/**
 * Posting engine (CONTRACTS.md cross-module API). Every module posts
 * through postEntry; posted entries are immutable and corrections are
 * reversing entries (docs/03-data-model.md §2, AGENTS.md golden rule 4).
 *
 * Money is integer minor units. An entry only counts towards the trial
 * balance / ledger once posted; a reversed original and its reversal
 * both count, so they net to zero.
 */

export interface PostLineInput {
  accountCode?: string;
  accountId?: string;
  subtype?: string;
  debitMinor?: number;
  creditMinor?: number;
  partnerType?: string;
  partnerId?: string;
  description?: string;
  locationId?: string;
}

export interface PostEntryInput {
  date?: string;
  memo?: string;
  journal?: string;
  lines: PostLineInput[];
  sourceType?: string;
  sourceId?: string;
  status?: 'draft' | 'pending_approval' | 'posted';
  /** Set only by reverseEntry. */
  reversalOfId?: string;
}

const ENTRY_STATUSES = ['draft', 'pending_approval', 'posted'] as const;
/** Statuses whose lines count in trialBalance/ledger. */
const COUNTED = new Set(['posted', 'reversed']);

/** Lookup by chart code. Returns undefined when the tenant has no such account. */
export function accountByCode(store: Store, tenantId: string, code: string): any | undefined {
  return store.all('accounts', tenantId).find((a: any) => String(a.code) === String(code));
}

/** Lookup by subtype (cash, bank, ar, ap, inventory, cogs, sales, ...). */
export function accountBySubtype(store: Store, tenantId: string, subtype: string): any | undefined {
  return store.all('accounts', tenantId).find((a: any) => a.subtype === subtype);
}

/** Fiscal period covering `date` (YYYY-MM-DD), or undefined if none does.
 *  Overlapping periods (bad setup data): an open one wins over a locked
 *  one, so the answer never depends on row order. */
export function periodForDate(store: Store, tenantId: string, date: string): any | undefined {
  const d = isoDate(date);
  const covering = store
    .all('fiscalPeriods', tenantId)
    .filter((p: any) => String(p.startsOn).slice(0, 10) <= d && d <= String(p.endsOn).slice(0, 10));
  return covering.find((p: any) => p.status === 'open') ?? covering[0];
}
export const findPeriod = periodForDate;
export const periodByDate = periodForDate;

/** The period covering `date`, which must exist and be open, else PERIOD_LOCKED. */
export function requireOpenPeriod(store: Store, tenantId: string, date: string): any {
  const d = isoDate(date);
  const period = periodForDate(store, tenantId, d);
  if (!period) {
    throw err('PERIOD_LOCKED', `No fiscal period covers ${d}. Open a period for that date before posting.`, {
      date: `No fiscal period covers ${d}`,
    });
  }
  if (period.status !== 'open') {
    throw err('PERIOD_LOCKED', `Period ${period.year}-${period.period} is ${period.status}. Post into an open period instead.`, {
      date: `Period covering ${d} is ${period.status}`,
    });
  }
  return period;
}

/**
 * Guard for edit/delete paths: posted (and reversed) entries are immutable.
 * Throws CONFLICT; drafts and pending entries pass.
 */
export function assertMutable(entry: any): void {
  if (!entry) {
    throw err('NOT_FOUND', 'Journal entry not found');
  }
  if (entry.status === 'posted' || entry.status === 'reversed') {
    throw err(
      'CONFLICT',
      `Journal entry ${entry.number ?? entry.id} is ${entry.status} and cannot be changed. Reverse it and post a corrected entry.`,
    );
  }
}
export const assertEntryMutable = assertMutable;

function resolveAccount(
  store: Store,
  tenantId: string,
  line: PostLineInput,
  idx: number,
  opts?: { allowInactiveAccounts?: boolean },
): any {
  let account: any;
  if (line.accountId) account = store.get('accounts', line.accountId, tenantId);
  else if (line.accountCode) account = accountByCode(store, tenantId, line.accountCode);
  else if (line.subtype) account = accountBySubtype(store, tenantId, line.subtype);
  else {
    throw err('VALIDATION', `Line ${idx + 1} needs an account (accountId, accountCode or subtype)`, {
      lines: `Line ${idx + 1} needs an account`,
    });
  }
  if (!account) {
    const what = line.accountId ?? line.accountCode ?? line.subtype;
    throw err('NOT_FOUND', `Account ${what} not found for this business`, { lines: `Account ${what} not found` });
  }
  // Reversals bypass the inactive/heading checks: deactivating an
  // account after posting must not make its entries un-reversible.
  if (account.isActive === false && !opts?.allowInactiveAccounts) {
    throw err('VALIDATION', `Account ${account.code} ${account.name} is inactive and cannot be posted to`, {
      lines: `Account ${account.code} is inactive`,
    });
  }
  if (account.isPostable === false && !opts?.allowInactiveAccounts) {
    throw err('VALIDATION', `Account ${account.code} ${account.name} is a heading account; post to one of its child accounts`, {
      lines: `Account ${account.code} is not postable`,
    });
  }
  return account;
}

/**
 * Validate and create a journal entry + lines. Balanced, open period,
 * JE numbering (JE-YYYY-MM-NNNN), audited. All validation happens before
 * anything is written, so a rejected posting burns no number and leaves
 * no partial entry. Returns the entry with its `lines` attached.
 */
export function postEntry(store: Store, ctx: Ctx, input: PostEntryInput): any {
  // reversalOfId is set only by reverseEntry; a caller-supplied value is
  // dropped so an ordinary posting cannot pose as a reversal.
  return postEntryInternal(store, ctx, input && typeof input === 'object' ? { ...input, reversalOfId: undefined } : input);
}

function postEntryInternal(
  store: Store,
  ctx: Ctx,
  input: PostEntryInput,
  opts?: { allowInactiveAccounts?: boolean },
): any {
  assertValid(input && typeof input === 'object', 'Journal entry is required');
  const tenantId = ctx.tenantId;
  const date = input.date ? isoDate(input.date) : todayIso();
  const status = input.status ? oneOf(input.status, ENTRY_STATUSES, 'status', 'Status') : 'posted';
  const journal = optString(input.journal, 'journal', 'Journal') ?? 'GJ';
  const memo = optString(input.memo, 'memo', 'Memo') ?? '';
  const rawLines = reqArray<PostLineInput>(input.lines, 'lines', 'Lines', 2);

  // Resolve + validate every line before mutating anything.
  const lines = rawLines.map((line, idx) => {
    assertValid(line && typeof line === 'object', `Line ${idx + 1} is invalid`, { lines: `Line ${idx + 1} is invalid` });
    const account = resolveAccount(store, tenantId, line, idx, opts);
    const debitMinor = optMinor(line.debitMinor, 'debitMinor', `Line ${idx + 1} debit`);
    const creditMinor = optMinor(line.creditMinor, 'creditMinor', `Line ${idx + 1} credit`);
    if (!Number.isSafeInteger(debitMinor) || !Number.isSafeInteger(creditMinor)) {
      throw err('VALIDATION', `Line ${idx + 1} amount is too large to record exactly`, {
        lines: `Line ${idx + 1} amount is too large`,
      });
    }
    if ((debitMinor === 0) === (creditMinor === 0)) {
      throw err('VALIDATION', `Line ${idx + 1} (${account.code} ${account.name}) must have either a debit or a credit, not both or neither`, {
        lines: `Line ${idx + 1} must have exactly one of debit/credit`,
      });
    }
    return {
      account,
      debitMinor,
      creditMinor,
      partnerType: optString(line.partnerType, 'partnerType') ?? null,
      partnerId: optString(line.partnerId, 'partnerId') ?? null,
      description: optString(line.description, 'description') ?? '',
      locationId: optString(line.locationId, 'locationId') ?? null,
    };
  });

  const totalDebit = lines.reduce((a, l) => a + l.debitMinor, 0);
  const totalCredit = lines.reduce((a, l) => a + l.creditMinor, 0);
  if (totalDebit !== totalCredit) {
    throw err(
      'UNBALANCED',
      `Journal entry does not balance: debits ${totalDebit} paisa, credits ${totalCredit} paisa, difference ${Math.abs(totalDebit - totalCredit)} paisa`,
      { lines: 'Debits must equal credits' },
    );
  }
  if (totalDebit === 0) {
    throw err('VALIDATION', 'Journal entry total must be greater than zero', { lines: 'Entry total must be greater than zero' });
  }
  if (!Number.isSafeInteger(totalDebit) || !Number.isSafeInteger(totalCredit)) {
    throw err('VALIDATION', 'Journal entry total is too large to record exactly', { lines: 'Entry total is too large' });
  }

  const period = requireOpenPeriod(store, tenantId, date);

  const number = nextNumber(store, tenantId, 'JE', new Date(`${date}T00:00:00Z`));
  const entry = store.insert('journalEntries', {
    tenantId,
    number,
    journal,
    date,
    periodId: period.id,
    memo,
    status,
    sourceType: optString(input.sourceType, 'sourceType') ?? null,
    sourceId: optString(input.sourceId, 'sourceId') ?? null,
    reversalOfId: input.reversalOfId ?? null,
    reversedById: null,
    totalMinor: totalDebit,
    debitMinor: totalDebit,
    creditMinor: totalCredit,
    postedAt: status === 'posted' ? new Date().toISOString() : null,
    postedBy: status === 'posted' ? ctx.userId : null,
    createdBy: ctx.userId,
  });
  const savedLines = lines.map((l, idx) =>
    store.insert('journalLines', {
      tenantId,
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
      locationId: l.locationId,
      createdBy: ctx.userId,
    }),
  );
  audit(store, ctx, status === 'posted' ? 'journalEntry.post' : 'journalEntry.create', 'journalEntry', entry.id, null, {
    ...entry,
    lines: savedLines,
  });
  return { ...entry, lines: savedLines };
}

/**
 * Reverse a posted entry: creates a new posted entry with debit/credit
 * swapped, marks the original `reversed` with `reversedById` set.
 * The reversal date must fall in an open period (defaults to today).
 */
export function reverseEntry(store: Store, ctx: Ctx, entryId: string, date?: string, memo?: string): any {
  const original = store.must('journalEntries', entryId, ctx.tenantId, 'Journal entry');
  if (original.status === 'reversed') {
    throw err('CONFLICT', `Journal entry ${original.number} has already been reversed`);
  }
  if (original.status !== 'posted') {
    throw err('CONFLICT', `Only a posted journal entry can be reversed; ${original.number} is ${original.status}`);
  }
  const originalLines = store
    .find('journalLines', ctx.tenantId, (l: any) => l.entryId === original.id)
    .sort((a: any, b: any) => a.lineNo - b.lineNo);
  assertValid(originalLines.length >= 2, `Journal entry ${original.number} has no lines to reverse`);
  const reversalDate = date ? isoDate(date) : todayIso();
  // Locked-period refusal wins over the backdate refusal below.
  requireOpenPeriod(store, ctx.tenantId, reversalDate);
  if (reversalDate < String(original.date).slice(0, 10)) {
    throw err(
      'VALIDATION',
      `Reversal date ${reversalDate} is before the original entry date ${String(original.date).slice(0, 10)}`,
      { date: 'Reversal cannot be dated before the original entry' },
    );
  }

  // Post first: if the reversal date is in a locked period this throws
  // and the original is left untouched.
  const reversal = postEntryInternal(store, ctx, {
    date: reversalDate,
    memo: memo ?? `Reversal of ${original.number}${original.memo ? `: ${original.memo}` : ''}`,
    journal: original.journal,
    sourceType: 'reversal',
    sourceId: original.id,
    reversalOfId: original.id,
    lines: originalLines.map((l: any) => ({
      accountId: l.accountId,
      debitMinor: l.creditMinor,
      creditMinor: l.debitMinor,
      partnerType: l.partnerType ?? undefined,
      partnerId: l.partnerId ?? undefined,
      description: l.description || undefined,
      locationId: l.locationId ?? undefined,
    })),
  }, { allowInactiveAccounts: true });
  const before = { ...original };
  original.status = 'reversed';
  original.reversedById = reversal.id;
  original.reversedAt = new Date().toISOString();
  original.updatedAt = original.reversedAt;
  audit(store, ctx, 'journalEntry.reverse', 'journalEntry', original.id, before, { ...original });
  return reversal;
}

/** YYYY-MM-DD shifted by whole days (UTC, so no DST drift). */
function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function countedEntries(store: Store, tenantId: string, opts?: { from?: string; to?: string; asOf?: string }): Map<string, any> {
  const from = opts?.from ? isoDate(opts.from, 'from', 'From date') : undefined;
  const to = opts?.to ? isoDate(opts.to, 'to', 'To date') : opts?.asOf ? isoDate(opts.asOf, 'asOf', 'As of date') : undefined;
  const map = new Map<string, any>();
  for (const e of store.all('journalEntries', tenantId)) {
    if (!COUNTED.has(e.status)) continue;
    const d = String(e.date).slice(0, 10);
    if (from && d < from) continue;
    if (to && d > to) continue;
    map.set(e.id, e);
  }
  return map;
}

export interface TrialBalanceRow {
  account: any;
  accountId: string;
  code: string;
  name: string;
  type: string;
  subtype?: string;
  debitMinor: number;
  creditMinor: number;
  /** debit - credit; positive is a debit balance. */
  balanceMinor: number;
}

/**
 * Trial balance over posted (+ reversed, which net against their
 * reversals) entries. Includes every tenant account, zero rows included,
 * sorted by code. Optional {from,to} / {asOf} date window.
 */
export function trialBalance(
  store: Store,
  tenantId: string,
  opts?: { from?: string; to?: string; asOf?: string },
): { rows: TrialBalanceRow[]; totals: { debitMinor: number; creditMinor: number; balanceMinor: number }; totalDebitMinor: number; totalCreditMinor: number } {
  const entries = countedEntries(store, tenantId, opts);
  const byAccount = new Map<string, { debitMinor: number; creditMinor: number; accountCode?: string }>();
  for (const line of store.all('journalLines', tenantId)) {
    if (!entries.has(line.entryId)) continue;
    const agg = byAccount.get(line.accountId) ?? { debitMinor: 0, creditMinor: 0, accountCode: line.accountCode };
    agg.debitMinor += Math.round(line.debitMinor || 0);
    agg.creditMinor += Math.round(line.creditMinor || 0);
    byAccount.set(line.accountId, agg);
  }
  const accounts = [...store.all('accounts', tenantId)].sort((a: any, b: any) => String(a.code).localeCompare(String(b.code)));
  const rows: TrialBalanceRow[] = accounts.map((account: any) => {
    const agg = byAccount.get(account.id) ?? { debitMinor: 0, creditMinor: 0 };
    return {
      account,
      accountId: account.id,
      code: account.code,
      name: account.name,
      type: account.type,
      subtype: account.subtype,
      debitMinor: agg.debitMinor,
      creditMinor: agg.creditMinor,
      balanceMinor: agg.debitMinor - agg.creditMinor,
    };
  });
  // Lines whose account was deleted after posting must not silently drop
  // out of the totals (that unbalances the trial balance invisibly).
  // Surface them as explicit unknown rows so totals still balance and
  // the damage is visible.
  const known = new Set(accounts.map((a: any) => a.id));
  for (const [accountId, agg] of byAccount) {
    if (known.has(accountId)) continue;
    rows.push({
      account: null,
      accountId,
      code: agg.accountCode ?? '',
      name: `Deleted account ${agg.accountCode ?? accountId}`,
      type: 'unknown',
      subtype: undefined,
      debitMinor: agg.debitMinor,
      creditMinor: agg.creditMinor,
      balanceMinor: agg.debitMinor - agg.creditMinor,
    });
  }
  rows.sort((a, b) => String(a.code).localeCompare(String(b.code)));
  const totalDebitMinor = rows.reduce((a, r) => a + r.debitMinor, 0);
  const totalCreditMinor = rows.reduce((a, r) => a + r.creditMinor, 0);
  return {
    rows,
    totals: { debitMinor: totalDebitMinor, creditMinor: totalCreditMinor, balanceMinor: totalDebitMinor - totalCreditMinor },
    totalDebitMinor,
    totalCreditMinor,
  };
}

/**
 * Account ledger: counted lines in date order with a running
 * balanceMinor (debit - credit). `accountId` may also be an account code.
 * With a `from` window the running balance starts from the opening
 * balance of counted lines before the window, not from zero.
 */
export function ledger(
  store: Store,
  tenantId: string,
  accountId: string,
  opts?: { from?: string; to?: string; asOf?: string },
): any[] {
  const account = store.get('accounts', accountId, tenantId) ?? accountByCode(store, tenantId, accountId);
  if (!account) throw err('NOT_FOUND', `Account ${accountId} not found for this business`);
  const entries = countedEntries(store, tenantId, opts);
  const rows = store
    .find('journalLines', tenantId, (l: any) => l.accountId === account.id && entries.has(l.entryId))
    .map((line: any) => {
      const entry = entries.get(line.entryId);
      return {
        ...line,
        entry,
        date: entry.date,
        number: entry.number,
        journal: entry.journal,
        memo: entry.memo,
        entryStatus: entry.status,
        sourceType: entry.sourceType,
        sourceId: entry.sourceId,
      };
    })
    .sort(
      (a: any, b: any) =>
        String(a.date).localeCompare(String(b.date)) ||
        String(a.entry.createdAt).localeCompare(String(b.entry.createdAt)) ||
        a.lineNo - b.lineNo,
    );
  let balance = 0;
  if (opts?.from) {
    const from = isoDate(opts.from, 'from', 'From date');
    const prior = countedEntries(store, tenantId, { to: shiftDate(from, -1) });
    for (const line of store.all('journalLines', tenantId)) {
      if (line.accountId === account.id && prior.has(line.entryId)) {
        balance += Math.round(line.debitMinor || 0) - Math.round(line.creditMinor || 0);
      }
    }
  }
  for (const row of rows) {
    balance += Math.round(row.debitMinor || 0) - Math.round(row.creditMinor || 0);
    row.balanceMinor = balance;
  }
  return rows;
}
