/**
 * Money helpers. Amounts are integer minor units (paisa); quantities are
 * numbers rounded to 4dp. Rounding is decimal-exact (half away from zero
 * on the value's shortest decimal form), so toMinor(1.005) is 101, not
 * the 100 that Math.round(1.005 * 100) gives from binary float drift.
 */

/** Round half away from zero at `decimals` places, without float drift. */
export function roundDecimal(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return value;
  if (value === 0) return 0;
  const sign = value < 0 ? -1 : 1;
  // Shortest round-trip decimal, e.g. "1.005", "0.30000000000000004", "1e-7".
  const s = Math.abs(value).toString();
  const [mantissa, expPart] = s.split('e');
  const exp = expPart ? parseInt(expPart, 10) : 0;
  const dot = mantissa.indexOf('.');
  const intPart = dot === -1 ? mantissa : mantissa.slice(0, dot);
  const fracPart = dot === -1 ? '' : mantissa.slice(dot + 1);
  let digits = intPart + fracPart;
  // Position of the decimal point within `digits`, after the exponent.
  let point = intPart.length + exp;
  // Keep `decimals` digits after the point; look at the first dropped digit.
  const keep = point + decimals;
  if (keep < digits.length) {
    const firstDropped = digits.charCodeAt(keep) - 48;
    digits = digits.slice(0, Math.max(keep, 0));
    if (firstDropped >= 5) {
      // Increment the kept digit string as a big integer.
      const arr = digits.split('');
      let i = arr.length - 1;
      let carry = 1;
      while (i >= 0 && carry) {
        const d = arr[i].charCodeAt(0) - 48 + carry;
        arr[i] = String(d % 10);
        carry = d >= 10 ? 1 : 0;
        i--;
      }
      if (carry) {
        arr.unshift('1');
        point++;
      }
      digits = arr.join('');
    }
  }
  if (!digits || /^0+$/.test(digits)) return 0;
  let out: string;
  if (point <= 0) out = '0.' + '0'.repeat(-point) + digits;
  else if (point >= digits.length) out = digits + '0'.repeat(point - digits.length);
  else out = digits.slice(0, point) + '.' + digits.slice(point);
  const n = sign * Number(out);
  return n === 0 ? 0 : n;
}

/** Rupees -> integer paisa, decimal-exact: toMinor(1.005) === 101. */
export const toMinor = (rupees: number) => {
  const rounded = roundDecimal(rupees, 2);
  // `rounded` has at most 2dp, so this product is an integer; roundDecimal
  // again only to strip any binary representation dust.
  return Number.isFinite(rounded) ? roundDecimal(rounded * 100, 0) : rounded;
};
export const fromMinor = (m: number) => m / 100;
/** Quantity rounded to 4dp (numeric(18,4)), -0 normalised to 0. */
export const qty = (n: number) => roundDecimal(n, 4);

export function fmtMoney(minor: number, currency = 'PKR'): string {
  if (!Number.isFinite(minor)) return `${currency} ${String(minor)}`;
  const whole = roundDecimal(minor, 0);
  const abs = Math.abs(whole);
  const rupees = Math.floor(abs / 100);
  const paisa = abs - rupees * 100;
  const grouped = rupees.toLocaleString('en-PK');
  const frac = paisa === 0 ? '' : paisa % 10 === 0 ? `.${paisa / 10}` : `.${String(paisa).padStart(2, '0')}`;
  return `${whole < 0 ? '-' : ''}${currency} ${grouped}${frac}`;
}
export const fmtPKR = (m: number) => fmtMoney(m, 'PKR');

export function fmtCompact(minor: number): string {
  const v = roundDecimal(minor, 0) / 100;
  if (!Number.isFinite(v)) return String(v);
  if (Math.abs(v) >= 1e7) return (v / 1e7).toFixed(2) + ' Cr';
  if (Math.abs(v) >= 1e5) return (v / 1e5).toFixed(1) + ' lakh';
  if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(1) + 'K';
  return String(roundDecimal(v, 0));
}

/** Sum minor amounts as integers; each input is rounded half away from zero. */
export const sumMinor = (xs: number[]) => xs.reduce((a, b) => a + roundDecimal(b, 0), 0);
