import { err } from './errors';
import type { Store } from './store';

/**
 * Document numbering: `PREFIX-YYYY-NNNN` (JE is `JE-YYYY-MM-NNNN`, the
 * sequence itself running per year). Synchronous, so interleaved async
 * callers cannot race it: each call reads and bumps the sequence before
 * returning.
 *
 * Hardened against corrupt/legacy sequence rows: a missing, non-integer
 * or behind-the-documents `next` used to mint `INV-2026-undefined`,
 * `INV-2026-0NaN` (duplicated forever) or re-issue numbers already on
 * documents. The next value is therefore floored at one past the highest
 * number already present on any tenant record (`number` or `code`), and
 * every duplicate sequence row for the prefix/year is advanced together.
 */
export function nextNumber(store: Store, tenantId: string, prefix: string, date = new Date()): string {
  const cleanPrefix = String(prefix ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]*$/.test(cleanPrefix)) {
    throw err('VALIDATION', `Document prefix "${prefix}" is not valid`, { prefix: 'Prefix must be letters or digits' });
  }
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw err('VALIDATION', 'Document date is not a valid date', { date: 'Date is not valid' });
  }
  // Callers pass a calendar date as UTC midnight (posting/finance) or
  // "now" (everyone else). A UTC-midnight instant is a calendar date:
  // read it in UTC so JE-2026-12-… does not become JE-2026-11-… on a
  // server west of Greenwich. Any other instant is "now": local calendar.
  const utcMidnight =
    date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0;
  const year = utcMidnight ? date.getUTCFullYear() : date.getFullYear();
  const month = (utcMidnight ? date.getUTCMonth() : date.getMonth()) + 1;

  const seqs = (store.data.docSequences as any[]).filter(
    (s) => s.tenantId === tenantId && String(s.prefix ?? '').trim().toUpperCase() === cleanPrefix && Number(s.year) === year,
  );
  let next = 1;
  for (const seq of seqs) {
    const candidate = Number(seq.next);
    if (Number.isFinite(candidate) && candidate >= 1) next = Math.max(next, Math.ceil(candidate));
  }
  // Floor at one past any number already issued for this prefix/year,
  // so a lost/corrupt sequence can never re-issue a live document number.
  const head = `${cleanPrefix}-${year}-`;
  for (const rows of Object.values(store.data) as any[][]) {
    for (const rec of rows) {
      if (!rec || rec.tenantId !== tenantId) continue;
      for (const field of ['number', 'code'] as const) {
        const value = rec[field];
        if (typeof value !== 'string' || !value.toUpperCase().startsWith(head)) continue;
        const tail = value.slice(head.length);
        // JE numbers carry an MM segment before the sequence.
        const match = /^(?:\d{2}-)?(\d+)$/.exec(tail);
        if (match) next = Math.max(next, parseInt(match[1], 10) + 1);
      }
    }
  }

  const now = new Date().toISOString();
  if (seqs.length === 0) {
    store.insert('docSequences', { tenantId, prefix: cleanPrefix, year, next: next + 1 });
  } else {
    for (const seq of seqs) {
      seq.prefix = cleanPrefix;
      seq.year = year;
      seq.next = next + 1;
      seq.updatedAt = now;
    }
  }
  const padded = String(next).padStart(4, '0');
  if (cleanPrefix === 'JE') return `JE-${year}-${String(month).padStart(2, '0')}-${padded}`;
  return `${cleanPrefix}-${year}-${padded}`;
}
