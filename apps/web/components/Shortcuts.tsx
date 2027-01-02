'use client';
import { X } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { takeOpenNew } from '../lib/engage';
import { useEffect, useRef, useState } from 'react';
import s from './workspace.module.css';

export const SHORTCUTS_EVENT = 'tectonic:shortcuts';

/** G-then-letter jumps. Only routes whose module the member can see are used. */
export const GO: { key: string; label: string; path: string; module?: string }[] = [
  { key: 'h', label: 'Home', path: '' },
  { key: 'a', label: 'Approvals', path: 'approvals' },
  { key: 's', label: 'Sales pipeline', path: 'sales', module: 'sales' },
  { key: 'c', label: 'Customers', path: 'sales/customers', module: 'sales' },
  { key: 'i', label: 'Invoices', path: 'sales/invoices', module: 'sales' },
  { key: 'p', label: 'Products', path: 'inventory/products', module: 'inventory' },
  { key: 'k', label: 'Stock', path: 'inventory/stock', module: 'inventory' },
  { key: 'o', label: 'Purchase orders', path: 'purchasing/orders', module: 'purchasing' },
  { key: 'f', label: 'Finance', path: 'finance', module: 'finance' },
  { key: 'j', label: 'Journals', path: 'finance/journals', module: 'finance' },
  { key: 'r', label: 'Reports', path: 'reports', module: 'reports' },
  { key: 't', label: 'Settings', path: 'settings/company', module: 'settings' },
];

const SHEET: [string, [string, string][]][] = [
  ['Anywhere', [['⌘K / Ctrl K', 'Search and jump'], ['⌘J / Ctrl J', 'Ask Tectonic'], ['⌘. / Ctrl .', 'Blobby agent mode'],
    ['G then a letter', 'Go to a page (below)'], ['N', 'New record on this page'], ['[', 'Collapse the sidebar'], ['?', 'This sheet']]],
  ['In a list', [['/', 'Search the list'], ['J / K', 'Next / previous row'], ['Enter', 'Open the row'], ['X', 'Select the row'],
    ['Shift click', 'Select a range'], ['E', 'Edit the first editable cell'], ['Esc', 'Clear search or selection']]],
  ['Approvals', [['A', 'Approve the focused item'], ['R', 'Reject it'], ['J / K', 'Move between items']]],
];

/** Click the page's primary "New …" control. Returns whether one was found. */
export function clickNew(): boolean {
  const main = document.getElementById('shell-main');
  const explicit = main?.querySelector<HTMLElement>('[data-shortcut="new"]');
  const byText = [...(main?.querySelectorAll<HTMLElement>('button, a') ?? [])]
    .find((b) => b.offsetParent && /^\s*(\+\s*)?(new|add)\b/i.test(b.textContent || ''));
  const target = explicit || byText;
  target?.click();
  return !!target;
}

export function typingIn(el: EventTarget | null): boolean {
  const t = el as HTMLElement | null;
  if (!t || !t.tagName) return false;
  return t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || !!t.closest('[role="dialog"][aria-modal="true"]');
}

/** Global keyboard layer: ? sheet, G+letter navigation, N for new. */
export default function Shortcuts({ slug, modules }: { slug: string; modules: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [leader, setLeader] = useState(false);
  const leaderTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closeRef = useRef<HTMLButtonElement>(null);
  const go = GO.filter((g) => !g.module || modules.includes(g.module));
  const pathname = usePathname();
  // A palette action like "New customer" navigates, then opens the form here.
  useEffect(() => {
    if (!takeOpenNew()) return;
    let tries = 0;
    const t = setInterval(() => { if (clickNew() || ++tries > 20) clearInterval(t); }, 150);
    return () => clearInterval(t);
  }, [pathname]);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(SHORTCUTS_EVENT, onOpen);
    const onKey = (e: KeyboardEvent) => {
      if (open) { if (e.key === 'Escape') { e.preventDefault(); setOpen(false); } return; }
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      if (typingIn(e.target)) return;
      if (leader) {
        const hit = go.find((g) => g.key === e.key.toLowerCase());
        setLeader(false); clearTimeout(leaderTimer.current);
        if (hit) { e.preventDefault(); router.push(`/${slug}${hit.path ? `/${hit.path}` : ''}`); }
        return;
      }
      if (e.key === '?') { e.preventDefault(); setOpen(true); return; }
      if (e.key === 'g' || e.key === 'G') {
        setLeader(true); clearTimeout(leaderTimer.current);
        leaderTimer.current = setTimeout(() => setLeader(false), 1200);
        return;
      }
      if (e.key === 'n' || e.key === 'N') {
        if (clickNew()) e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener(SHORTCUTS_EVENT, onOpen); };
  }, [open, leader, go, router, slug]);

  useEffect(() => { if (open) closeRef.current?.focus(); }, [open]);

  return (
    <>
      {leader && <div className={s.leader} aria-live="polite">G … {go.map((g) => <span key={g.key}><kbd>{g.key.toUpperCase()}</kbd>{g.label}</span>)}</div>}
      {open && (
        <div className={s.scrim} onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className={s.sheet} role="dialog" aria-modal="true" aria-labelledby="kbd-title">
            <div className={s.sheetHead}>
              <h2 id="kbd-title">Keyboard shortcuts</h2>
              <button ref={closeRef} type="button" className={s.iconBtn} aria-label="Close" onClick={() => setOpen(false)}><X size={16} /></button>
            </div>
            <div className={s.sheetGrid}>
              {SHEET.map(([title, rows]) => (
                <section key={title}>
                  <h3>{title}</h3>
                  <dl>{rows.map(([k, v]) => <div key={k}><dt>{k.split(' / ').map((p, i) => <span key={p}>{i ? ' / ' : ''}<kbd>{p}</kbd></span>)}</dt><dd>{v}</dd></div>)}</dl>
                </section>
              ))}
              <section>
                <h3>G then…</h3>
                <dl>{go.map((g) => <div key={g.key}><dt><kbd>{g.key.toUpperCase()}</kbd></dt><dd>{g.label}</dd></div>)}</dl>
              </section>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
