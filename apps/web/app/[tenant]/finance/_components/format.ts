/** Client-safe money helpers (mirror @tectonic/core/money; core index pulls fs). */
export function fmtPKR(minor: number): string {
  const v = (minor || 0) / 100;
  const s = Math.abs(v).toLocaleString('en-PK', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return `${minor < 0 ? '-' : ''}PKR ${s}`;
}
export const toMinor = (rupees: number) => Math.round(rupees * 100);
export const minorToInput = (minor: number) => (minor ? String(minor / 100) : '');
export function parseRupees(s: string): number {
  const n = Number(String(s).replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? toMinor(n) : 0;
}
export function fmtDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
export const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  pending_approval: 'Pending approval',
  approved: 'Approved',
  posted: 'Posted',
  reversed: 'Reversed',
  open: 'Open',
  locked: 'Locked',
  closed: 'Closed',
  pending: 'Pending',
  in_progress: 'In progress',
  done: 'Done',
  blocked: 'Blocked',
  active: 'Active',
  archived: 'Archived',
};
export const TYPE_LABELS: Record<string, string> = {
  asset: 'Assets',
  liability: 'Liabilities',
  equity: 'Equity',
  income: 'Income',
  expense: 'Expenses',
};
