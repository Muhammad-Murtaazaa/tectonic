import { describe, expect, it } from 'vitest';
import { parseFigure, formatFigure } from '../components/Motion';
import { applyGrid, display, fillHref, filterOptions, parseEdit, toCsv, type GridColumn, type GridState } from './grid';

const cols: GridColumn[] = [
  { key: 'name', label: 'Customer', href: '/t/sales/customers/{id}' },
  { key: 'city', label: 'City' },
  { key: 'owedMinor', label: 'Owed', type: 'money' },
  { key: 'status', label: 'Status', type: 'status' },
];
const rows = [
  { id: 'a', name: 'City Fabrics', city: 'Lahore', owedMinor: 150000, status: 'active' },
  { id: 'b', name: 'Noor Textiles', city: 'Karachi', owedMinor: null, status: 'inactive' },
  { id: 'c', name: 'Ali Traders', city: 'Lahore', owedMinor: 5000, status: 'partially_paid' },
];
const st = (p: Partial<GridState> = {}): GridState => ({ q: '', filters: {}, sort: null, hidden: [], density: 'comfortable', ...p });

describe('grid', () => {
  it('searches across columns, including formatted values', () => {
    expect(applyGrid(rows, cols, st({ q: 'lahore ali' })).map((r) => r.id)).toEqual(['c']);
    expect(applyGrid(rows, cols, st({ q: 'partly' })).map((r) => r.id)).toEqual(['c']);
  });
  it('filters by exact values and sorts numbers with blanks last', () => {
    expect(applyGrid(rows, cols, st({ filters: { city: ['Lahore'] } })).map((r) => r.id)).toEqual(['a', 'c']);
    expect(applyGrid(rows, cols, st({ sort: { key: 'owedMinor', dir: 'asc' } })).map((r) => r.id)).toEqual(['c', 'a', 'b']);
    expect(applyGrid(rows, cols, st({ sort: { key: 'owedMinor', dir: 'desc' } })).map((r) => r.id)).toEqual(['a', 'c', 'b']);
  });
  it('formats cells and fills links only when every field is present', () => {
    expect(display(cols[2]!, rows[0]!)).toBe('PKR 1,500');
    expect(display(cols[2]!, rows[1]!)).toBe('—');
    expect(display(cols[3]!, rows[2]!)).toBe('Partly paid');
    expect(fillHref('/x/{id}', { id: 'a b' })).toBe('/x/a%20b');
    expect(fillHref('/x/{customerId}', { id: 'a' })).toBeUndefined();
  });
  it('counts filter options', () => {
    expect(filterOptions(rows, { key: 'city', label: 'City' })).toEqual([
      { value: 'Karachi', label: 'Karachi', count: 1 }, { value: 'Lahore', label: 'Lahore', count: 2 }]);
  });
  it('exports CSV with money as rupees and quotes commas', () => {
    const csv = toCsv([{ id: 'x', name: 'A, B', city: 'Lahore', owedMinor: 12345, status: 'paid' }], cols);
    expect(csv.split('\n')[1]).toBe('"A, B",Lahore,123.45,Paid');
  });
  it('parses inline edits', () => {
    expect(parseEdit('money', '1,500.5')).toEqual({ ok: true, value: 150050 });
    expect(parseEdit('number', '-2').ok).toBe(false);
    expect(parseEdit('text', '  hi ')).toEqual({ ok: true, value: 'hi' });
  });
});

describe('count-up figures', () => {
  it('keeps prefix, suffix, commas and decimals', () => {
    const f = parseFigure('PKR 1,234.5K')!;
    expect(f).toMatchObject({ pre: 'PKR ', n: 1234.5, post: 'K', dp: 1, commas: true });
    expect(formatFigure(f, f.n)).toBe('PKR 1,234.5K');
    expect(parseFigure('No limit')).toBeNull();
  });
});
