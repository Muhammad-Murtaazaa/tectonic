'use client';
import { Blobby } from '@tectonic/ui';
import { ArrowLeft, ArrowRight, Check, GripVertical, LayoutGrid, Plus, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { act } from '../../lib/api';
import type { DashboardData } from '../../lib/dashboard-data';
import {
  DEFAULT_LAYOUT, WIDGETS, WIDGET_BY_ID, addTile, moveTile, removeTile, resizeTile, sanitizeLayout, type Size, type Tile,
} from '../../lib/dashboard-layout';
import { toast } from '../../lib/toast';
import { renderWidget } from './widgets';

const SIZE_LABEL: Record<Size, string> = { s: 'S', m: 'M', l: 'L' };
const MODULE_LABEL: Record<string, string> = { sales: 'Sales', finance: 'Finance', inventory: 'Inventory', purchasing: 'Purchasing', any: 'Workspace' };

export default function DashboardWall({ slug, data, available, initialLayout }: {
  slug: string; data: DashboardData; available: string[]; initialLayout: Tile[];
}) {
  const reduce = useReducedMotion();
  const [layout, setLayout] = useState<Tile[]>(initialLayout);
  const [editing, setEditing] = useState(false);
  const [picker, setPicker] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const lastMove = useRef(0);
  const dirty = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const change = (next: Tile[]) => { dirty.current = true; setLayout(next); };
  // ?customize=1 (from search or the setup guide) opens edit mode.
  useEffect(() => {
    const u = new URL(window.location.href);
    if (u.searchParams.get('customize') === '1') {
      setEditing(true);
      u.searchParams.delete('customize'); window.history.replaceState(null, '', u.pathname + u.search);
      requestAnimationFrame(() => document.getElementById('dash-title')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  }, []);
  // Save shortly after each change, per member.
  useEffect(() => {
    if (!dirty.current) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      act('views.save', { list: 'dashboard.home', name: 'Layout', state: { layout } }).catch((e) => toast.error('Could not save your dashboard', { body: e.message }));
    }, 500);
    return () => clearTimeout(saveTimer.current);
  }, [layout]);

  const spare = useMemo(() => WIDGETS.filter((w) => available.includes(w.id) && !layout.some((t) => t.id === w.id)), [available, layout]);

  const finish = () => {
    setEditing(false); setPicker(false);
    if (dirty.current) toast.success('Dashboard saved', { body: 'Only you see this layout.' });
  };
  const reset = () => {
    const before = layout;
    change(sanitizeLayout(DEFAULT_LAYOUT, available));
    toast({ title: 'Dashboard reset', body: 'Back to the default widgets.', action: { label: 'Undo', run: () => change(before) } });
  };
  const remove = (id: string) => {
    const before = layout;
    change(removeTile(layout, id));
    toast({ title: `Removed ${WIDGET_BY_ID.get(id)?.title}`, action: { label: 'Undo', run: () => change(before) } });
  };
  const add = (id: string) => {
    change(addTile(layout, id));
    toast.success(`Added ${WIDGET_BY_ID.get(id)?.title}`);
    requestAnimationFrame(() => document.getElementById(`tile-${id}`)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' }));
  };

  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; if (picker) setPicker(false); else finish(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <section className={`tx-dash ${editing ? 'is-editing' : ''}`} aria-labelledby="dash-title">
      <header className="tx-dash-head">
        <div>
          <h2 id="dash-title">Dashboard</h2>
          <p>{editing ? 'Drag widgets to reorder, pick a size, or add new ones. Changes save as you go.' : 'Your numbers at a glance. Make it yours with Customize.'}</p>
        </div>
        <div className="tx-dash-actions">
          {editing ? (
            <>
              <button type="button" className="tx-btn ghost" onClick={reset}><RotateCcw size={15} /> Reset</button>
              <button type="button" className="tx-btn ghost" onClick={() => setPicker(true)} disabled={!spare.length}><Plus size={15} /> Add widget</button>
              <button type="button" className="tx-btn primary" onClick={finish}><Check size={15} /> Done</button>
            </>
          ) : (
            <button type="button" className="tx-btn ghost" onClick={() => setEditing(true)}><SlidersHorizontal size={15} /> Customize</button>
          )}
        </div>
      </header>

      {layout.length === 0 ? (
        <div className="tx-dash-empty">
          <Blobby mood="sleepy" size={72} decorative />
          <h3>Your dashboard is empty</h3>
          <p>Add charts and numbers you want to see every morning.</p>
          <button type="button" className="tx-btn primary" onClick={() => { setEditing(true); setPicker(true); }}><Plus size={15} /> Add widgets</button>
        </div>
      ) : (
        <div className="tx-wall" role="list">
          <AnimatePresence initial={false}>
            {layout.map((t, i) => {
              const meta = WIDGET_BY_ID.get(t.id)!;
              const body = renderWidget(t.id, { data, slug, size: t.size });
              if (!body) return null;
              return (
                <motion.div key={t.id} id={`tile-${t.id}`} role="listitem" layout={!reduce}
                  initial={reduce ? false : { opacity: 0, scale: 0.96, y: 8 }} animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.94 }}
                  transition={{ type: 'spring', stiffness: 380, damping: 32, mass: 0.8 }}
                  className={`tx-tile size-${t.size} ${dragId === t.id ? 'is-dragging' : ''}`}
                  draggable={editing}
                  onDragStartCapture={(e: React.DragEvent) => { if (!editing) return; setDragId(t.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.id); }}
                  onDragEnterCapture={() => {
                    if (!dragId || dragId === t.id || Date.now() - lastMove.current < 140) return;
                    lastMove.current = Date.now();
                    const from = layout.findIndex((x) => x.id === dragId);
                    change(moveTile(layout, from, i));
                  }}
                  onDragOverCapture={(e: React.DragEvent) => { if (dragId) e.preventDefault(); }}
                  onDragEndCapture={() => setDragId(null)}
                  aria-label={meta.title}>
                  {editing && (
                    <div className="tx-tile-tools" role="toolbar" aria-label={`${meta.title} options`}>
                      <span className="tx-grip" title="Drag to move" aria-hidden><GripVertical size={15} /></span>
                      <button type="button" aria-label={`Move ${meta.title} earlier`} disabled={i === 0} onClick={() => change(moveTile(layout, i, i - 1))}><ArrowLeft size={14} /></button>
                      <button type="button" aria-label={`Move ${meta.title} later`} disabled={i === layout.length - 1} onClick={() => change(moveTile(layout, i, i + 1))}><ArrowRight size={14} /></button>
                      {meta.sizes.length > 1 && (
                        <span className="tx-sizes" role="radiogroup" aria-label="Size">
                          {meta.sizes.map((sz) => (
                            <button key={sz} type="button" role="radio" aria-checked={t.size === sz} aria-label={`Size ${SIZE_LABEL[sz]}`}
                              onClick={() => change(resizeTile(layout, t.id, sz))}>{SIZE_LABEL[sz]}</button>
                          ))}
                        </span>
                      )}
                      <button type="button" className="tx-tile-remove" aria-label={`Remove ${meta.title}`} onClick={() => remove(t.id)}><X size={14} /></button>
                    </div>
                  )}
                  <div className="tx-tile-body">{body}</div>
                </motion.div>
              );
            })}
          </AnimatePresence>
          {editing && spare.length > 0 && (
            <button type="button" className="tx-tile tx-tile-add size-s" onClick={() => setPicker(true)}>
              <Plus size={22} /><span>Add widget</span>
            </button>
          )}
        </div>
      )}

      <AnimatePresence>
        {picker && (
          <motion.div className="tx-picker-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onMouseDown={(e) => { if (e.target === e.currentTarget) setPicker(false); }}>
            <motion.aside className="tx-picker" role="dialog" aria-modal="true" aria-labelledby="picker-title"
              initial={reduce ? { opacity: 0 } : { x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={reduce ? { opacity: 0 } : { x: 40, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              >
              <header>
                <div><h3 id="picker-title"><LayoutGrid size={16} /> Add widgets</h3><p>{spare.length} available for your role</p></div>
                <button type="button" className="tx-icon-btn" aria-label="Close" autoFocus onClick={() => setPicker(false)}><X size={16} /></button>
              </header>
              {spare.length === 0 ? <p className="tx-chart-empty">Every widget is already on your dashboard.</p> : (
                Object.entries(spare.reduce<Record<string, typeof spare>>((g, w) => { (g[w.module] ||= []).push(w); return g; }, {})).map(([mod, ws]) => (
                  <div key={mod} className="tx-picker-group">
                    <h4>{MODULE_LABEL[mod]}</h4>
                    {ws.map((w) => (
                      <button key={w.id} type="button" className="tx-picker-item" onClick={() => add(w.id)}>
                        <span className={`tx-picker-thumb kind-${w.kind}`} aria-hidden><i /><i /><i /><i /></span>
                        <span className="tx-picker-text"><strong>{w.title}</strong><span>{w.description}</span></span>
                        <Plus size={16} className="tx-picker-plus" aria-hidden />
                      </button>
                    ))}
                  </div>
                ))
              )}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
