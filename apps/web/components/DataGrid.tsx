'use client';
import {
  ArrowDown, ArrowUp, ArrowUpDown, Bookmark, Check, ChevronDown, Columns3, Copy, Download, Rows3, Rows4, Search, Trash2, X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { act } from '../lib/api';
import {
  applyGrid, display, editText, fillHref, filterOptions, parseEdit, statusTone, toCsv, toTsv,
  type GridBulk, type GridColumn, type GridFilter, type GridState, type Row,
} from '../lib/grid';
import { toast } from '../lib/toast';
import { typingIn } from './Shortcuts';
import s from './workspace.module.css';

export type { GridBulk, GridColumn, GridFilter } from '../lib/grid';

interface Props {
  /** Stable list key for saved views, e.g. "sales.customers". */
  list: string;
  caption: string;
  columns: GridColumn[];
  rows: Row[];
  filters?: GridFilter[];
  bulk?: GridBulk[];
  searchKeys?: string[];
  defaultSort?: GridState['sort'];
  empty?: string;
  pageSize?: number;
  /** File name stem for CSV export. */
  exportName?: string;
}
interface View { id: string; name: string; state: Partial<GridState> }

function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const on = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('mousedown', on); document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('mousedown', on); document.removeEventListener('keydown', key, true); };
  }, [open, close]);
  return ref;
}
function Pop({ label, icon, active, children, align = 'start' }: { label: ReactNode; icon?: ReactNode; active?: boolean; children: (close: () => void) => ReactNode; align?: 'start' | 'end' }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useOutside(open, close);
  return (
    <div className={s.popWrap} ref={ref}>
      <button type="button" className={`${s.tool} ${active ? s.toolOn : ''}`} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((v) => !v)}>
        {icon}{label}<ChevronDown size={13} aria-hidden />
      </button>
      {open && <div className={s.pop} data-align={align}>{children(close)}</div>}
    </div>
  );
}

const BLANK: GridState = { q: '', filters: {}, sort: null, hidden: [], density: 'comfortable' };

export default function DataGrid({ list, caption, columns, rows, filters = [], bulk = [], searchKeys, defaultSort = null, empty, pageSize = 50, exportName }: Props) {
  const router = useRouter();
  const initial = useMemo<GridState>(() => ({ ...BLANK, sort: defaultSort, hidden: columns.filter((c) => c.hidden).map((c) => c.key) }), [columns, defaultSort]);
  const [st, setSt] = useState<GridState>(initial);
  // Deep links from dashboards: ?q=text&f.status=overdue,issued&sort=balanceMinor:desc
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const filtersFromUrl: Record<string, string[]> = {};
    p.forEach((v, k) => { if (k.startsWith('f.') && filters.some((f) => f.key === k.slice(2))) filtersFromUrl[k.slice(2)] = v.split(',').filter(Boolean); });
    const [sk, sd] = (p.get('sort') || '').split(':');
    const sort = sk && columns.some((c) => c.key === sk) ? { key: sk, dir: (sd === 'asc' ? 'asc' : 'desc') as 'asc' | 'desc' } : null;
    if (p.get('q') || Object.keys(filtersFromUrl).length || sort) {
      setSt((x) => ({ ...x, q: p.get('q') || x.q, filters: { ...x.filters, ...filtersFromUrl }, sort: sort || x.sort }));
      requestAnimationFrame(() => rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [views, setViews] = useState<View[]>([]);
  const [viewId, setViewId] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const [viewName, setViewName] = useState('');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const [limit, setLimit] = useState(pageSize);
  const [editing, setEditing] = useState<{ id: string; key: string; value: string; error?: string } | null>(null);
  const [over, setOver] = useState<Record<string, Record<string, unknown>>>({});
  const [flash, setFlash] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Fresh server rows replace optimistic overrides.
  useEffect(() => { setOver({}); }, [rows]);
  useEffect(() => {
    let live = true;
    act<View[]>('views.list', { list }).then((v) => { if (live) setViews(v); }).catch(() => {});
    return () => { live = false; };
  }, [list]);

  const merged = useMemo(() => rows.map((r) => (over[r.id] ? { ...r, ...over[r.id] } : r)), [rows, over]);
  const visibleCols = columns.filter((c) => !st.hidden.includes(c.key));
  const out = useMemo(() => applyGrid(merged, columns, st, searchKeys), [merged, columns, st, searchKeys]);
  const page = out.slice(0, limit);
  const linkCol = columns.find((c) => c.href);
  const selectedRows = out.filter((r) => sel.has(r.id));
  const allOn = out.length > 0 && out.every((r) => sel.has(r.id));
  const dirty = JSON.stringify({ ...st }) !== JSON.stringify(viewId ? { ...initial, ...views.find((v) => v.id === viewId)?.state } : initial);
  const activeFilters = Object.values(st.filters).reduce((a, v) => a + v.length, 0);

  const patch = (p: Partial<GridState>) => { setSt((x) => ({ ...x, ...p })); setLimit(pageSize); setActive(-1); };
  const toggleSort = (key: string) => {
    const cur = st.sort?.key === key ? st.sort.dir : null;
    patch({ sort: cur === null ? { key, dir: 'asc' } : cur === 'asc' ? { key, dir: 'desc' } : defaultSort });
  };
  const toggleRow = (id: string, shift = false) => {
    setSel((cur) => {
      const n = new Set(cur);
      if (shift && anchor) {
        const ids = out.map((r) => r.id);
        const a = ids.indexOf(anchor), b = ids.indexOf(id);
        if (a >= 0 && b >= 0) { const on = !cur.has(id); for (const x of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) on ? n.add(x) : n.delete(x); return n; }
      }
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
    setAnchor(id);
  };

  /* ---- saved views ---- */
  const applyView = (v: View | null) => {
    setViewId(v?.id ?? null);
    setSt(v ? { ...initial, ...v.state } : initial);
    setSel(new Set()); setLimit(pageSize);
  };
  const saveView = async () => {
    const name = viewName.trim();
    if (!name) return;
    try {
      const v = await act<View>('views.save', { list, name, state: st });
      setViews((xs) => [...xs.filter((x) => x.id !== v.id), v].sort((a, b) => a.name.localeCompare(b.name)));
      setViewId(v.id); setNaming(false); setViewName('');
      toast.success(`Saved view “${v.name}”`);
    } catch (e: any) { toast.error('Could not save the view', { body: e.message }); }
  };
  const deleteView = async (v: View) => {
    try {
      await act('views.delete', { id: v.id });
      setViews((xs) => xs.filter((x) => x.id !== v.id));
      if (viewId === v.id) applyView(null);
      toast(`Deleted view “${v.name}”`);
    } catch (e: any) { toast.error('Could not delete the view', { body: e.message }); }
  };

  /* ---- export / copy / bulk ---- */
  const exportCsv = (which: Row[]) => {
    const blob = new Blob([toCsv(which, visibleCols)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${exportName || list.replace(/\W+/g, '-')}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast.success(`Exported ${which.length} row${which.length === 1 ? '' : 's'}`);
  };
  const copyRows = async (which: Row[]) => {
    try { await navigator.clipboard.writeText(toTsv(which, visibleCols)); toast.success(`Copied ${which.length} row${which.length === 1 ? '' : 's'}`, { body: 'Paste straight into a spreadsheet.' }); }
    catch { toast.error('Clipboard is blocked in this browser'); }
  };
  const runBulk = async (b: GridBulk) => {
    const eligible = selectedRows.filter((r) => !b.only || b.only.values.includes(String(r[b.only.key])));
    if (!eligible.length) { toast.error(`None of the selected rows can use “${b.label}”`); return; }
    if (b.confirm && !window.confirm(b.confirm.replace('{n}', String(eligible.length)))) return;
    if (b.each) {
      let ok = 0; const errors: string[] = [];
      for (const r of eligible) {
        try { await act(b.action, { [b.idsKey]: r.id }); ok++; }
        catch (e: any) { errors.push(`${r[linkCol?.key || 'id']}: ${e.message}`); }
      }
      if (ok) toast.success(`${b.label}: ${ok} done`, errors.length ? { body: `${errors.length} failed — ${errors[0]}` } : {});
      else toast.error(`${b.label} failed`, { body: errors[0] });
      setSel(new Set()); router.refresh();
      return;
    }
    try {
      await toast.promise(act<any>(b.action, { [b.idsKey]: eligible.map((r) => r.id) }), {
        loading: `${b.label}: working on ${eligible.length}…`,
        success: (res: any) => `${b.label}: ${res?.queued ?? res?.count ?? eligible.length} done${res?.skipped?.length ? `, ${res.skipped.length} skipped` : ''}`,
        error: `${b.label} failed`,
      });
      setSel(new Set()); router.refresh();
    } catch { /* the toast shows the failure */ }
  };

  /* ---- inline edit ---- */
  const startEdit = (row: Row, col: GridColumn) => {
    if (!col.edit) return;
    setEditing({ id: row.id, key: col.key, value: editText(col.edit.kind, row[col.key]) });
  };
  const commitEdit = async () => {
    if (!editing) return;
    const col = columns.find((c) => c.key === editing.key)!;
    const row = merged.find((r) => r.id === editing.id)!;
    const parsed = parseEdit(col.edit!.kind, editing.value);
    if (!parsed.ok) { setEditing({ ...editing, error: parsed.error }); return; }
    const old = row[col.key];
    setEditing(null);
    if (JSON.stringify(old ?? null) === JSON.stringify(parsed.value ?? null) || (old == null && parsed.value === '')) return;
    const send = (value: unknown) => act(col.edit!.action, { ...(col.edit!.input || {}), id: row[col.edit!.idField || 'id'], [col.edit!.field]: value });
    setOver((o) => ({ ...o, [row.id]: { ...o[row.id], [col.key]: parsed.value } }));
    try {
      await send(parsed.value);
      setFlash(`${row.id}:${col.key}`); setTimeout(() => setFlash(null), 900);
      toast.success(`${col.edit!.label || col.label} updated`, {
        body: String(row[linkCol?.key || 'id'] ?? ''),
        action: { label: 'Undo', run: async () => {
          setOver((o) => ({ ...o, [row.id]: { ...o[row.id], [col.key]: old } }));
          try { await send(old); toast('Change undone'); router.refresh(); }
          catch (e: any) { toast.error('Could not undo', { body: e.message }); router.refresh(); }
        } },
      });
      router.refresh();
    } catch (e: any) {
      setOver((o) => ({ ...o, [row.id]: { ...o[row.id], [col.key]: old } }));
      toast.error(`Could not update ${col.label.toLowerCase()}`, { body: e.message });
    }
  };

  /* ---- keyboard ---- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      // Only the first grid on the page owns the list keys.
      if (document.querySelector('[data-grid]') !== rootRef.current) return;
      if (e.key === '/' && !typingIn(e.target)) { e.preventDefault(); searchRef.current?.focus(); return; }
      if (typingIn(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === 'j' || k === 'arrowdown') { e.preventDefault(); setActive((a) => Math.min(page.length - 1, a + 1)); }
      else if (k === 'k' || k === 'arrowup') { if (active >= 0) { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); } }
      else if (k === 'enter' && active >= 0) {
        const href = fillHref(linkCol?.href, page[active]!);
        if (href && !(e.target as HTMLElement)?.closest?.('a,button')) { e.preventDefault(); router.push(href); }
      } else if (k === 'x' && active >= 0) { e.preventDefault(); toggleRow(page[active]!.id, e.shiftKey); }
      else if (k === 'e' && active >= 0) {
        const c = visibleCols.find((x) => x.edit);
        if (c) { e.preventDefault(); startEdit(page[active]!, c); }
      } else if (k === 'escape') {
        if (sel.size) { setSel(new Set()); e.preventDefault(); }
        else if (active >= 0) setActive(-1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => {
    if (active >= 0) rootRef.current?.querySelector<HTMLElement>(`[data-row="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const cell = (row: Row, col: GridColumn) => {
    const isEdit = editing?.id === row.id && editing.key === col.key;
    if (isEdit) {
      return (
        <div className={s.editWrap}>
          <input autoFocus className={s.editInput} aria-label={`Edit ${col.label}`} value={editing.value} inputMode={col.edit?.kind === 'text' ? undefined : 'decimal'}
            aria-invalid={!!editing.error} onChange={(e) => setEditing({ ...editing, value: e.target.value, error: undefined })}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitEdit(); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEditing(null); } }}
            onBlur={commitEdit} />
          {editing.error && <span className={s.editErr} role="alert">{editing.error}</span>}
        </div>
      );
    }
    const text = display(col, row);
    const href = fillHref(col.href, row);
    const body = col.type === 'status' && row[col.key]
      ? <span className={s.pill} data-tone={statusTone(row[col.key])}>{text}</span>
      : href ? <Link href={href} className={s.cellLink} onClick={(e) => e.stopPropagation()}>{text}</Link>
      : <span className={text === (col.empty ?? '—') ? s.dim : undefined}>{text}</span>;
    return (
      <>
        {body}
        {col.sub && row[col.sub] ? <div className={s.sub}>{row[col.sub]}</div> : null}
      </>
    );
  };

  return (
    <div className={s.grid} data-grid data-density={st.density} ref={rootRef}>
      <div className={s.toolbar} role="toolbar" aria-label={`${caption} tools`}>
        <label className={s.search}>
          <Search size={15} aria-hidden />
          <input ref={searchRef} value={st.q} placeholder={`Search ${caption.toLowerCase()}`} aria-label={`Search ${caption}`}
            onChange={(e) => patch({ q: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); if (st.q) patch({ q: '' }); else (e.target as HTMLInputElement).blur(); } if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); setActive(0); } }} />
          {st.q ? <button type="button" className={s.clearQ} aria-label="Clear search" onClick={() => patch({ q: '' })}><X size={13} /></button> : <kbd aria-hidden>/</kbd>}
        </label>

        {filters.map((f) => {
          const col = columns.find((c) => c.key === f.key);
          const on = st.filters[f.key] || [];
          const opts = filterOptions(merged, f, col);
          return (
            <Pop key={f.key} active={on.length > 0}
              label={on.length ? <>{f.label}: <b>{on.length === 1 ? opts.find((o) => o.value === on[0])?.label ?? on[0] : `${on.length} picked`}</b></> : f.label}>
              {() => (
                <div className={s.menuList} role="group" aria-label={f.label}>
                  {opts.map((o) => (
                    <label key={o.value} className={s.menuCheck}>
                      <input type="checkbox" checked={on.includes(o.value)}
                        onChange={() => patch({ filters: { ...st.filters, [f.key]: on.includes(o.value) ? on.filter((x) => x !== o.value) : [...on, o.value] } })} />
                      <span className={s.grow}>{o.label}</span><span className={s.count}>{o.count}</span>
                    </label>
                  ))}
                  {on.length > 0 && <button type="button" className={s.menuItem} onClick={() => patch({ filters: { ...st.filters, [f.key]: [] } })}>Clear {f.label.toLowerCase()}</button>}
                </div>
              )}
            </Pop>
          );
        })}
        {activeFilters > 0 && <button type="button" className={s.linkBtn} onClick={() => patch({ filters: {} })}>Clear filters</button>}

        <span className={s.grow} />
        <span className={s.countLabel} aria-live="polite">{out.length === rows.length ? `${rows.length}` : `${out.length} of ${rows.length}`} {caption.toLowerCase()}</span>

        <Pop align="end" icon={<Bookmark size={14} aria-hidden />} active={!!viewId}
          label={viewId ? views.find((v) => v.id === viewId)?.name ?? 'View' : 'Views'}>
          {(close) => (
            <div className={s.menuList}>
              <button type="button" className={s.menuItem} onClick={() => { applyView(null); close(); }}>
                <span className={s.grow}>Default</span>{!viewId && <Check size={14} />}
              </button>
              {views.map((v) => (
                <div key={v.id} className={s.menuRow}>
                  <button type="button" className={`${s.menuItem} ${s.grow}`} onClick={() => { applyView(v); close(); }}>
                    <span className={s.grow}>{v.name}</span>{viewId === v.id && <Check size={14} />}
                  </button>
                  <button type="button" className={s.menuIcon} aria-label={`Delete view ${v.name}`} onClick={() => deleteView(v)}><Trash2 size={13} /></button>
                </div>
              ))}
              <div className={s.menuSep} />
              {naming ? (
                <form className={s.menuForm} onSubmit={(e) => { e.preventDefault(); saveView(); }}>
                  <input autoFocus value={viewName} onChange={(e) => setViewName(e.target.value)} placeholder="Name this view" aria-label="View name" maxLength={60} />
                  <button type="submit" className={s.primaryBtn} disabled={!viewName.trim()}>Save</button>
                </form>
              ) : (
                <button type="button" className={s.menuItem} onClick={() => { setNaming(true); setViewName(viewId ? views.find((v) => v.id === viewId)?.name ?? '' : ''); }}>
                  {dirty || !viewId ? 'Save current view…' : 'Save as…'}
                </button>
              )}
            </div>
          )}
        </Pop>
        <Pop align="end" icon={<Columns3 size={14} aria-hidden />} label="Columns" active={st.hidden.length !== initial.hidden.length}>
          {() => (
            <div className={s.menuList}>
              {columns.map((c, i) => (
                <label key={c.key} className={s.menuCheck}>
                  <input type="checkbox" checked={!st.hidden.includes(c.key)} disabled={i === 0}
                    onChange={() => patch({ hidden: st.hidden.includes(c.key) ? st.hidden.filter((x) => x !== c.key) : [...st.hidden, c.key] })} />
                  <span className={s.grow}>{c.label}</span>
                </label>
              ))}
            </div>
          )}
        </Pop>
        <button type="button" className={s.tool} aria-label={st.density === 'compact' ? 'Comfortable rows' : 'Compact rows'} title="Row density"
          onClick={() => patch({ density: st.density === 'compact' ? 'comfortable' : 'compact' })}>
          {st.density === 'compact' ? <Rows3 size={15} /> : <Rows4 size={15} />}
        </button>
        <button type="button" className={s.tool} onClick={() => exportCsv(out)} title="Export CSV" aria-label="Export CSV"><Download size={15} /></button>
      </div>

      <div className={s.scroll} tabIndex={0} role="region" aria-label={`${caption}, scrollable`}>
        <table className={s.table}>
          <caption className={s.srOnly}>{caption}</caption>
          <thead>
            <tr>
              <th scope="col" className={s.checkCol}>
                <input type="checkbox" aria-label={allOn ? 'Clear selection' : `Select all ${out.length}`} checked={allOn}
                  ref={(el) => { if (el) el.indeterminate = !allOn && sel.size > 0; }}
                  onChange={() => setSel(allOn ? new Set() : new Set(out.map((r) => r.id)))} />
              </th>
              {visibleCols.map((c) => {
                const dir = st.sort?.key === c.key ? st.sort.dir : null;
                return (
                  <th key={c.key} scope="col" data-align={c.align} aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : undefined}>
                    {c.sortable === false ? c.label : (
                      <button type="button" className={s.sortBtn} onClick={() => toggleSort(c.key)}>
                        {c.label}
                        <span className={s.sortIcon} data-on={!!dir || undefined} aria-hidden>
                          {dir === 'asc' ? <ArrowUp size={12} /> : dir === 'desc' ? <ArrowDown size={12} /> : <ArrowUpDown size={12} />}
                        </span>
                      </button>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {page.map((r, i) => {
              const href = fillHref(linkCol?.href, r);
              return (
                <tr key={r.id} data-row={i} data-active={i === active || undefined} data-selected={sel.has(r.id) || undefined}
                  onClick={(e) => {
                    const t = e.target as HTMLElement;
                    if (t.closest('a,button,input,label,[data-edit]')) return;
                    setActive(i);
                    if (href && !window.getSelection()?.toString()) router.push(href);
                  }}>
                  <td className={s.checkCol}>
                    <input type="checkbox" aria-label={`Select ${r[linkCol?.key || columns[0]!.key] ?? 'row'}`} checked={sel.has(r.id)}
                      onClick={(e) => { e.stopPropagation(); toggleRow(r.id, e.shiftKey); }} onChange={() => {}} />
                  </td>
                  {visibleCols.map((c) => (
                    <td key={c.key} data-align={c.align} data-flash={flash === `${r.id}:${c.key}` || undefined}
                      data-edit={c.edit ? '' : undefined} className={c.edit ? s.editable : undefined}
                      onDoubleClick={c.edit ? () => startEdit(r, c) : undefined}
                      title={c.edit && editing?.id !== r.id ? 'Double-click to edit' : undefined}>
                      {cell(r, c)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        {out.length === 0 && (
          <div className={s.gridEmpty}>
            {rows.length === 0 ? (empty || 'Nothing here yet.') : <>No {caption.toLowerCase()} match. <button type="button" className={s.linkBtn} onClick={() => patch({ q: '', filters: {} })}>Clear search and filters</button></>}
          </div>
        )}
      </div>
      {out.length > limit && (
        <div className={s.more}><button type="button" className={s.ghostBtn} onClick={() => setLimit((l) => l + pageSize)}>Show {Math.min(pageSize, out.length - limit)} more</button><span className={s.muted}>{limit} of {out.length}</span></div>
      )}

      {sel.size > 0 && (
        <div className={s.bulkBar} role="region" aria-label="Bulk actions">
          <strong>{sel.size} selected</strong>
          <button type="button" className={s.bulkBtn} onClick={() => exportCsv(selectedRows)}><Download size={14} /> Export</button>
          <button type="button" className={s.bulkBtn} onClick={() => copyRows(selectedRows)}><Copy size={14} /> Copy</button>
          {bulk.map((b) => <button key={b.action} type="button" className={`${s.bulkBtn} ${s.bulkPrimary}`} onClick={() => runBulk(b)}>{b.label}</button>)}
          <button type="button" className={s.bulkClose} aria-label="Clear selection" onClick={() => setSel(new Set())}><X size={14} /></button>
        </div>
      )}
    </div>
  );
}
