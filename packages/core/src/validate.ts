import { err } from './errors';
import { qty as roundQty } from './money';

/**
 * Small shared validators for the core engines and services.
 * Every failure is an AppError('VALIDATION', ...) with a `fields` map
 * keyed by input field name, so the API layer can render field errors.
 */

export function assertValid(cond: unknown, message: string, fields?: Record<string, string>): asserts cond {
  if (!cond) throw err('VALIDATION', message, fields);
}

export function reqString(value: unknown, field: string, label = field): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw err('VALIDATION', `${label} is required`, { [field]: `${label} is required` });
  }
  return value.trim();
}

export function optString(value: unknown, field: string, label = field): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') {
    throw err('VALIDATION', `${label} must be text`, { [field]: `${label} must be text` });
  }
  return value.trim();
}

export function reqNumber(value: unknown, field: string, label = field): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) {
    throw err('VALIDATION', `${label} must be a number`, { [field]: `${label} must be a number` });
  }
  return n;
}

/** Quantity: finite number, rounded to 4dp (numeric(18,4) in the data model). */
export function reqQty(value: unknown, field = 'qty', label = 'Quantity'): number {
  return roundQty(reqNumber(value, field, label));
}

export function positiveQty(value: unknown, field = 'qty', label = 'Quantity'): number {
  const n = reqQty(value, field, label);
  if (n <= 0) throw err('VALIDATION', `${label} must be greater than zero`, { [field]: `${label} must be greater than zero` });
  return n;
}

export function nonZeroQty(value: unknown, field = 'qty', label = 'Quantity'): number {
  const n = reqQty(value, field, label);
  if (n === 0) throw err('VALIDATION', `${label} must not be zero`, { [field]: `${label} must not be zero` });
  return n;
}

/** Money is integer minor units (paisa). Rejects floats and negatives. */
export function nonNegativeMinor(value: unknown, field: string, label = field): number {
  const n = reqNumber(value, field, label);
  if (!Number.isInteger(n) || n < 0) {
    throw err('VALIDATION', `${label} must be a whole number of paisa, zero or more`, {
      [field]: `${label} must be a whole number of paisa, zero or more`,
    });
  }
  return n;
}

export function positiveMinor(value: unknown, field: string, label = field): number {
  const n = nonNegativeMinor(value, field, label);
  if (n <= 0) throw err('VALIDATION', `${label} must be greater than zero`, { [field]: `${label} must be greater than zero` });
  return n;
}

/** Optional minor amount: undefined/null/'' become `fallback` (default 0). */
export function optMinor(value: unknown, field: string, label = field, fallback = 0): number {
  if (value === undefined || value === null || value === '') return fallback;
  return nonNegativeMinor(value, field, label);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Normalise a date input to YYYY-MM-DD. Accepts a Date, an ISO datetime
 * string, or a plain YYYY-MM-DD string; rejects impossible calendar dates.
 */
export function isoDate(value: unknown, field = 'date', label = 'Date'): string {
  let s: string;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw err('VALIDATION', `${label} is not a valid date`, { [field]: `${label} is not a valid date` });
    s = value.toISOString().slice(0, 10);
  } else if (typeof value === 'string' && value.trim() !== '') {
    s = value.trim().slice(0, 10);
  } else {
    throw err('VALIDATION', `${label} is required`, { [field]: `${label} is required` });
  }
  if (!DATE_RE.test(s)) throw err('VALIDATION', `${label} must be YYYY-MM-DD`, { [field]: `${label} must be YYYY-MM-DD` });
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw err('VALIDATION', `${label} is not a real calendar date`, { [field]: `${label} is not a real calendar date` });
  }
  return s;
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[], field: string, label = field): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw err('VALIDATION', `${label} must be one of: ${allowed.join(', ')}`, {
      [field]: `${label} must be one of: ${allowed.join(', ')}`,
    });
  }
  return value as T;
}

export function reqArray<T = any>(value: unknown, field: string, label = field, min = 1): T[] {
  if (!Array.isArray(value) || value.length < min) {
    throw err('VALIDATION', `${label} must contain at least ${min} item${min === 1 ? '' : 's'}`, {
      [field]: `${label} must contain at least ${min} item${min === 1 ? '' : 's'}`,
    });
  }
  return value as T[];
}
