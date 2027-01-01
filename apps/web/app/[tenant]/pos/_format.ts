export const fmt = (minor: number, currency = 'PKR') =>
  `${minor < 0 ? '-' : ''}${currency} ${Math.abs(minor / 100).toLocaleString('en-PK', { maximumFractionDigits: 2 })}`;
/** Parse a cashier-typed amount ("10,000", "1 500.50") to minor units; never negative. */
export const toMinorInput = (v: string) =>
  Math.max(0, Math.round((parseFloat(String(v).replace(/[,\s]/g, '')) || 0) * 100));
export const todayLocal = () => new Date().toISOString().slice(0, 10);
