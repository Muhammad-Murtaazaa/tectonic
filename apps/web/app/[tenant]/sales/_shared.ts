/** Client-safe shared bits for Sales pages (no store/core imports). */
export const STAGES = [
  { key: 'qualified', label: 'Qualified', probability: 20 },
  { key: 'proposal', label: 'Proposal', probability: 40 },
  { key: 'negotiation', label: 'Negotiation', probability: 60 },
  { key: 'verbal_yes', label: 'Verbal yes', probability: 85 },
  { key: 'won', label: 'Won', probability: 100 },
  { key: 'lost', label: 'Lost', probability: 0 },
] as const;
export const stageLabel = (s?: string) => STAGES.find((x) => x.key === s)?.label ?? s ?? '—';
export const LIFECYCLE = ['Quotation', 'Sales order', 'Delivery', 'Invoice', 'Paid'] as const;

export function fmt(minor?: number | null): string {
  const v = (minor || 0) / 100;
  // Whole rupees for totals; exactly two decimals when paisa are present.
  const digits = Math.abs(minor || 0) % 100 ? 2 : 0;
  return `PKR ${Math.abs(v).toLocaleString('en-PK',
    { minimumFractionDigits: digits, maximumFractionDigits: digits })}${v < 0 ? ' (cr)' : ''}`;
}
export function fmtShort(minor?: number | null): string {
  const v = Math.abs(minor || 0) / 100;
  const sign = (minor || 0) < 0 ? '-' : '';
  if (v >= 1e6) return `${sign}PKR ${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${sign}PKR ${(v / 1e3).toFixed(v >= 1e5 ? 0 : 1)}K`;
  return fmt(minor);
}
export const rupees = (minor?: number | null) => ((minor || 0) / 100).toString();
export const toMinor = (r: string | number) => Math.round((Number(r) || 0) * 100);
export function fmtDate(d?: string | null): string {
  if (!d) return '—';
  const dt = new Date(`${String(d).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(dt.getTime()) ? String(d)
    : dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
export const today = () => new Date().toISOString().slice(0, 10);
/** ISO date for table cells (records use fmtDate: 02 Nov 2026). */
export function fmtIso(d?: string | null): string {
  if (!d) return '—';
  const iso = String(d).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : fmtDate(d);
}
export function invoiceBalance(inv: any): number {
  if (!inv || inv.status === 'draft' || inv.status === 'void') return 0;
  return Math.max(0, (inv.totalMinor || 0) - (inv.paidMinor || 0) - (inv.creditedMinor || 0));
}
export const isOverdue = (inv: any) => invoiceBalance(inv) > 0 && !!inv.dueDate && String(inv.dueDate).slice(0, 10) < today();
export const displayStatus = (inv: any) => (isOverdue(inv) ? 'overdue' : inv.status);
export const statusLabel = (s?: string) =>
  ({ draft: 'Draft', sent: 'Sent', accepted: 'Accepted', rejected: 'Rejected', expired: 'Expired',
     converted: 'Converted', confirmed: 'Confirmed', partially_delivered: 'Partly delivered',
     delivered: 'Delivered', invoiced: 'Invoiced', cancelled: 'Cancelled', issued: 'Issued',
     partially_paid: 'Partly paid', paid: 'Paid', overdue: 'Overdue', void: 'Void',
     active: 'Active', inactive: 'Inactive' } as Record<string, string>)[s || ''] ?? s ?? '—';
export function tone(s?: string): string {
  if (['paid', 'delivered', 'won', 'accepted', 'active', 'invoiced', 'converted'].includes(s || '')) return 'positive';
  if (['overdue', 'lost', 'rejected', 'cancelled', 'void'].includes(s || '')) return 'danger';
  if (['partially_paid', 'partially_delivered', 'negotiation', 'verbal_yes'].includes(s || '')) return 'caution';
  return 'muted';
}
/** Lifecycle step index (0..4) for StageTracker from a doc kind + status. */
export function lifecycleStep(kind: 'quote' | 'order' | 'delivery' | 'invoice', status?: string): number {
  if (kind === 'quote') return status === 'converted' ? 1 : 0;
  if (kind === 'order') return status === 'invoiced' ? 3 : status === 'delivered' || status === 'partially_delivered' ? 2 : 1;
  if (kind === 'delivery') return 2;
  return status === 'paid' ? 4 : 3;
}
export interface LineDraft { productId: string; description: string; qty: string; rate: string; discountPct: string; taxRate: string }
export const blankLine = (): LineDraft => ({ productId: '', description: '', qty: '1', rate: '', discountPct: '0', taxRate: '0' });
export function lineTotals(lines: LineDraft[]) {
  let subtotalMinor = 0, taxMinor = 0;
  for (const l of lines) {
    const disc = Math.min(100, Math.max(0, Number(l.discountPct) || 0));
    const amt = Math.round((Number(l.qty) || 0) * toMinor(l.rate) * (1 - disc / 100));
    const r = Math.max(0, Number(l.taxRate) || 0);
    subtotalMinor += amt; taxMinor += Math.round(amt * (r > 1 ? r / 100 : r));
  }
  return { subtotalMinor, taxMinor, totalMinor: subtotalMinor + taxMinor };
}
export const linePayload = (lines: LineDraft[]) => lines
  .filter((l) => l.description.trim() || l.productId)
  .map((l) => ({
    productId: l.productId || undefined, description: l.description.trim() || undefined,
    qty: Number(l.qty) || 0, unitPriceMinor: toMinor(l.rate),
    discountPct: Number(l.discountPct) || 0, taxRate: Number(l.taxRate) || 0,
  }));
