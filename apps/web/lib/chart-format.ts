/** Number formatting shared by charts (client) and the pages that feed them (server). */
export type Fmt = 'money' | 'number' | 'qty';

/** Minor units → "PKR 1.2M"; plain numbers get K/M too. */
export function fmtValue(v: number, f: Fmt = 'number', short = true): string {
  const n = f === 'money' ? v / 100 : v;
  const a = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  const body = short && a >= 1e6 ? `${(a / 1e6).toFixed(1)}M`
    : short && a >= 1e4 ? `${(a / 1e3).toFixed(a >= 1e5 ? 0 : 1)}K`
    : a.toLocaleString('en-PK', { maximumFractionDigits: f === 'money' ? 0 : 2 });
  return f === 'money' ? `${sign}PKR ${body}` : `${sign}${body}`;
}

