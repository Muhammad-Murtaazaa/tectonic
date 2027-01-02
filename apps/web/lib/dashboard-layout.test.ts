import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUT, addTile, moveTile, removeTile, resizeTile, sanitizeLayout, WIDGETS } from './dashboard-layout';

const all = WIDGETS.map((w) => w.id);

describe('dashboard layout', () => {
  it('falls back to the default, limited to what the member may see', () => {
    expect(sanitizeLayout(null, all)).toEqual(DEFAULT_LAYOUT);
    const salesOnly = WIDGETS.filter((w) => w.module === 'sales' || w.module === 'any').map((w) => w.id);
    expect(sanitizeLayout(null, salesOnly).every((t) => salesOnly.includes(t.id))).toBe(true);
    expect(sanitizeLayout(null, salesOnly).some((t) => t.id === 'kpi.stock')).toBe(false);
  });
  it('drops unknown and duplicate tiles and fixes sizes a widget does not allow', () => {
    const out = sanitizeLayout([{ id: 'nope' }, { id: 'kpi.cash', size: 'l' }, { id: 'kpi.cash', size: 's' }, { id: 'chart.sales', size: 'l' }], all);
    expect(out).toEqual([{ id: 'kpi.cash', size: 's' }, { id: 'chart.sales', size: 'l' }]);
  });
  it('moves, resizes, adds and removes', () => {
    const l = [{ id: 'kpi.cash', size: 's' as const }, { id: 'chart.sales', size: 'm' as const }, { id: 'kpi.stock', size: 's' as const }];
    expect(moveTile(l, 2, 0).map((t) => t.id)).toEqual(['kpi.stock', 'kpi.cash', 'chart.sales']);
    expect(moveTile(l, 0, 9)).toBe(l);
    expect(resizeTile(l, 'chart.sales', 'l')[1]!.size).toBe('l');
    expect(resizeTile(l, 'kpi.cash', 'l')[0]!.size).toBe('s');
    expect(addTile(l, 'chart.pnl').at(-1)).toEqual({ id: 'chart.pnl', size: 'm' });
    expect(addTile(l, 'kpi.cash')).toBe(l);
    expect(removeTile(l, 'kpi.cash').map((t) => t.id)).toEqual(['chart.sales', 'kpi.stock']);
  });
});
