'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import {
  BarChart3, Bell, Building2, Calculator, Check, ChevronDown, ChevronLeft, ChevronRight,
  Factory, Headset, KanbanSquare, LoaderCircle, LogOut, Menu, Moon, Package,
  PanelLeftOpen, Search, Settings, ShoppingCart, Sparkles, Sun,
  TrendingUp, Truck, Users, Workflow, X, Languages, Home, Inbox, Keyboard, Star, Clock, Zap, Compass, CheckCircle2, Palette as PaletteIcon, HelpCircle } from 'lucide-react';
import { Blobby, BlobbyIcon } from '@tectonic/ui';
import AgentDock from './AgentDock';
import BlobbyAgent, { AGENT_MODE_EVENT } from './BlobbyAgent';
import Motion from './Motion';
import Shortcuts, { SHORTCUTS_EVENT } from './Shortcuts';
import Toaster from './Toaster';
import { toast } from '../lib/toast';
import ProductTour from './ProductTour';
import AppearancePanel, { APPEARANCE_OPEN_EVENT } from './AppearancePanel';
import HelpPanel, { HELP_EVENT } from './HelpPanel';
import { PINS_EVENT, openNewOnNextPage, startTour } from '../lib/engage';
import { APPEARANCE_EVENT, applyAppearance, readCachedAppearance, type Appearance } from '../lib/appearance';
import { act, postJson } from '../lib/api';
import LocaleToggle from './LocaleToggle';
export { applyLocale } from '../lib/i18n';
import { applyLocale as setLocaleNow, getStoredLocale, t, type Locale } from '../lib/i18n';
import { groupForPath, groupLabel, humanise, visibleGroups, type ModuleGroup } from './nav';
import s from './shell.module.css';

const ICONS: Record<string, any> = {
  'trend-up': TrendingUp, cart: ShoppingCart, box: Package, truck: Truck, factory: Factory,
  calculator: Calculator, users: Users, kanban: KanbanSquare, headset: Headset,
  chart: BarChart3, settings: Settings,
};
const ROLE_LABELS: Record<string, string> = {
  owner: 'Owner', manager: 'Manager', accountant: 'Accountant', cashier: 'Cashier',
  storekeeper: 'Storekeeper', viewer: 'Viewer',
};

export interface ShellTenant { slug: string; name: string; currency?: string; city?: string }
export interface ShellUser { name: string; email?: string; roleKey?: string }
export interface ShellNotification { id: string; title: string; body?: string; href?: string; read?: boolean; createdAt?: string }
export interface ShellProps {
  tenant: ShellTenant | string;
  user?: ShellUser;
  modules?: string[];
  permissions?: Record<string, string[]>;
  notifications?: ShellNotification[];
  /** Total unread, when notifications is a capped page of the list. */
  notificationsUnread?: number;
  children: ReactNode;
}

interface PaletteHit { title: string; sub?: string; href?: string; kind: string; ask?: string; run?: () => void; hint?: string }
interface PinItem { id?: string; href: string; label: string; kind?: string }

const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

export function applyTheme(t: 'dark' | 'light') {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('tectonic-theme', t); } catch { /* private mode */ }
}

export default function Shell({ tenant: tenantProp, user, modules, permissions, notifications: notifProp, notificationsUnread, children }: ShellProps) {
  const tenant: ShellTenant = typeof tenantProp === 'string' ? { slug: tenantProp, name: humanise(tenantProp) } : tenantProp;
  const slug = tenant.slug;
  const pathname = usePathname() ?? `/${slug}`;
  const router = useRouter();
  const rest = pathname.startsWith(`/${slug}`) ? pathname.slice(slug.length + 1).replace(/^\//, '') : '';
  const groups = useMemo(() => visibleGroups(modules, permissions, user?.roleKey), [modules, permissions, user?.roleKey]);
  const activeGroup = groupForPath(rest);

  const [rail, setRail] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(activeGroup?.key ?? groups[0]?.key ?? null);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [dockOpen, setDockOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [menu, setMenu] = useState<'user' | 'notif' | null>(null);
  const [notifs, setNotifs] = useState<ShellNotification[]>(notifProp ?? []);
  const [pending, setPending] = useState(0);
  const [pins, setPins] = useState<PinItem[]>([]);
  const [recents, setRecents] = useState<PinItem[]>([]);
  const [initialAsk, setInitialAsk] = useState('');
  const [unreadOverride, setUnreadOverride] = useState<number | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [isMac, setIsMac] = useState(true);
  const [locale, setLocale] = useState<Locale>('en');
  const modKey = isMac ? '⌘' : 'Ctrl+';
  // A persisted icon rail must not shrink the mobile drawer to icons only,
  // at any point of its open/close transition. Between 901-1150px (incl.
  // 1024) the sidebar auto-collapses to the rail so the topbar keeps one
  // row instead of wrapping/clipping.
  const [sidebarMode, setSidebarMode] = useState<'expanded' | 'rail' | 'autohide'>('expanded');
  const [peek, setPeek] = useState(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const autohide = sidebarMode === 'autohide' && !isMobile && !narrow;
  const railView = (rail || narrow || sidebarMode === 'rail' || (autohide && !peek)) && !isMobile;
  const peekOpen = (on: boolean) => {
    clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => setPeek(on), on ? 120 : 280);
  };
  // Element to return focus to when an overlay (palette/dock/menu/drawer)
  // closes, so keyboard users land back where they invoked it (WCAG 2.4.3).
  const openerRef = useRef<HTMLElement | null>(null);
  const hamburgerRef = useRef<HTMLButtonElement | null>(null);
  const drawerCloseRef = useRef<HTMLButtonElement | null>(null);
  const notifMenuRef = useRef<HTMLDivElement | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);
  const rememberOpener = useCallback((explicit?: HTMLElement) => {
    const el = explicit ?? document.activeElement as HTMLElement | null;
    if (el && el !== document.body) openerRef.current = el;
  }, []);
  const restoreFocus = useCallback(() => {
    const el = openerRef.current;
    openerRef.current = null;
    if (el?.isConnected) requestAnimationFrame(() => el.focus());
  }, []);
  const canSettings = groups.some((g) => g.key === 'settings');
  const canAct = user?.roleKey === 'owner' || Object.values(permissions ?? {})
    .some((a) => a?.some((x) => ['*', 'create', 'edit', 'approve'].includes(x)));

  useEffect(() => { if (activeGroup) setOpenKey(activeGroup.key); }, [activeGroup?.key]); // eslint-disable-line
  useEffect(() => { setMobileOpen(false); setMenu(null); }, [pathname]);
  useEffect(() => { if (!dockOpen) setInitialAsk(''); }, [dockOpen]);
  useEffect(() => {
    try {
      setTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
      setRail(localStorage.getItem('tectonic-rail') === '1');
    } catch { /* ignore */ }
    setLocale(getStoredLocale());
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent));
    const mq = window.matchMedia('(max-width: 900px)');
    const mqNarrow = window.matchMedia('(max-width: 1150px)');
    const onMq = () => {
      setIsMobile(mq.matches); setNarrow(mqNarrow.matches);
      if (!mq.matches) setMobileOpen(false);
    };
    onMq();
    mq.addEventListener('change', onMq);
    mqNarrow.addEventListener('change', onMq);
    return () => { mq.removeEventListener('change', onMq); mqNarrow.removeEventListener('change', onMq); };
  }, []);

  const toggleRail = useCallback(() => setRail((r) => {
    try { localStorage.setItem('tectonic-rail', r ? '0' : '1'); } catch { /* ignore */ }
    return !r;
  }), []);

  const openPalette = useCallback(() => { rememberOpener(); setPaletteOpen(true); }, [rememberOpener]);
  const closePalette = useCallback((restore = true) => {
    setPaletteOpen(false); if (restore) restoreFocus();
  }, [restoreFocus]);
  const openDock = useCallback(() => {
    // From the palette, keep the original opener so closing the dock
    // returns past the (unmounted) palette to the search button.
    if (!paletteOpen) rememberOpener();
    setPaletteOpen(false); setDockOpen(true);
  }, [paletteOpen, rememberOpener]);
  const closeDock = useCallback((restore = true) => {
    setDockOpen(false); setInitialAsk(''); if (restore) restoreFocus();
  }, [restoreFocus]);
  const closeMenu = useCallback((restore = true) => {
    setMenu(null); if (restore) restoreFocus();
  }, [restoreFocus]);
  const closeMobile = useCallback((restore = true) => {
    setMobileOpen(false);
    if (restore) requestAnimationFrame(() => hamburgerRef.current?.focus());
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement)?.tagName ?? '')
        || (e.target as HTMLElement)?.isContentEditable;
      if (mod && e.key.toLowerCase() === 'k' && !e.repeat) {
        e.preventDefault(); if (paletteOpen) closePalette(); else openPalette();
      } else if (mod && e.key.toLowerCase() === 'j' && !e.repeat) {
        e.preventDefault(); if (dockOpen && !paletteOpen) closeDock(); else openDock();
      } else if (e.key === '[' && !typing && !mod && !e.altKey
        && !paletteOpen && !dockOpen && !menu && !mobileOpen && window.innerWidth > 1150) {
        toggleRail();
      } else if (e.key === 'Escape') {
        // Close only the topmost layer, and return focus to its opener.
        if (paletteOpen) closePalette();
        else if (menu) closeMenu();
        else if (mobileOpen) closeMobile();
        else if (dockOpen) closeDock();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleRail, paletteOpen, dockOpen, menu, mobileOpen, openPalette, closePalette, openDock, closeDock, closeMenu, closeMobile]);

  // Focus the first item when a topbar menu opens; the notifications
  // popover focuses its container so Enter cannot hit "Mark all read".
  useEffect(() => {
    if (menu === 'user') userMenuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    if (menu === 'notif') notifMenuRef.current?.focus();
  }, [menu]);
  useEffect(() => { if (mobileOpen) drawerCloseRef.current?.focus(); }, [mobileOpen]);

  const menuKeys = (e: ReactKeyboardEvent) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const items = [...(e.currentTarget as HTMLElement)
      .querySelectorAll<HTMLElement>('[role="menuitem"], a[href], button:not([disabled])')]
      .filter((el) => el.offsetParent !== null);
    if (!items.length) return;
    e.preventDefault();
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1
      : e.key === 'ArrowDown' ? (i + 1) % items.length
      : (i - 1 + items.length) % items.length;
    items[next]?.focus();
  };
  const menuBlur = (e: ReactFocusEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setMenu(null);
  };
  // The mobile drawer is modal: keep Tab inside it (plus its close scrim).
  const drawerKeys = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Tab' || !mobileOpen) return;
    const els = [...document.querySelectorAll<HTMLElement>(
      '#shell-nav a[href], #shell-nav button:not([disabled]), [data-shell-scrim]')]
      .filter((el) => el.offsetParent !== null);
    if (!els.length) return;
    const first = els[0]!, last = els[els.length - 1]!;
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  // Appearance: the server copy wins over the local cache, so it follows the member across devices.
  useEffect(() => {
    const on = (e: Event) => { const a = (e as CustomEvent<Appearance>).detail; setSidebarMode(a.sidebar); setTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'); };
    window.addEventListener(APPEARANCE_EVENT, on);
    setSidebarMode(readCachedAppearance().sidebar);
    act<Appearance>('appearance.get', {}).then((a) => { if (a) applyAppearance({ ...readCachedAppearance(), ...a }); }).catch(() => {});
    return () => window.removeEventListener(APPEARANCE_EVENT, on);
  }, []);
  const saveTheme = (t: 'dark' | 'light') => {
    const a = { ...readCachedAppearance(), theme: t };
    try { localStorage.setItem('tectonic-appearance', JSON.stringify(a)); } catch { /* ignore */ }
    act('appearance.set', { theme: t }).catch(() => {});
  };

  // Pins and recent pages, per member.
  useEffect(() => {
    const load = () => act<PinItem[]>('pins.list', {}).then(setPins).catch(() => {});
    load();
    act<any>('prefs.get', {}).then((p) => setRecents(p?.recents ?? [])).catch(() => {});
    window.addEventListener(PINS_EVENT, load);
    return () => window.removeEventListener(PINS_EVENT, load);
  }, []);
  // Record each page view (recent pages, last-visit mark), named by the page's own heading.
  useEffect(() => {
    const t = setTimeout(() => {
      const h1 = document.querySelector('#shell-main h1')?.textContent?.trim();
      const label = (h1 && h1.length < 60 ? h1 : '') || document.title.split('·')[0]?.trim() || pathname;
      const href = pathname;
      setRecents((r) => [{ href, label }, ...r.filter((x) => x.href !== href)].slice(0, 8));
      act('prefs.visit', { href, label }).catch(() => {});
    }, 700);
    return () => clearTimeout(t);
  }, [pathname]);
  const pinned = pins.some((p) => p.href === pathname);
  const togglePin = async () => {
    const h1 = document.querySelector('#shell-main h1')?.textContent?.trim();
    const label = (h1 && h1.length < 60 ? h1 : '') || pathname;
    try {
      const r = await act<{ pinned: boolean; pins: PinItem[] }>('pins.toggle', { href: pathname, label });
      setPins(r.pins);
      toast.success(r.pinned ? `Pinned ${label}` : `Unpinned ${label}`, { body: r.pinned ? 'Find it in the sidebar and in search.' : undefined });
    } catch (e: any) { toast.error('Could not pin this page', { body: e.message }); }
  };

  // Approvals badge: refreshed on every navigation (the inbox is a cheap read).
  useEffect(() => {
    let live = true;
    act<{ total: number }>('approvals.inbox', { slug }).then((d) => { if (live) setPending(d?.total ?? 0); }).catch(() => {});
    return () => { live = false; };
  }, [pathname, slug]);

  // Live updates: every 30 s while the tab is visible, pick up new approvals and
  // notifications (mentions, reminders) and say so once, without a reload.
  const seenPending = useRef<number | null>(null);
  const seenNotifs = useRef<Set<string> | null>(null);
  useEffect(() => { seenPending.current = pending; }, [pending]);
  useEffect(() => {
    if (seenNotifs.current === null) seenNotifs.current = new Set(notifs.map((n) => n.id));
  }, [notifs]);
  useEffect(() => {
    const poll = async () => {
      if (document.hidden) return;
      try {
        const box = await act<{ total: number; items: any[] }>('approvals.inbox', { slug });
        const before = seenPending.current ?? box.total;
        if (box.total > before) {
          const newest = box.items[box.items.length - 1];
          toast({ title: box.total - before === 1 ? 'New approval waiting' : `${box.total - before} new approvals waiting`, body: newest?.title,
            action: { label: 'Review', run: () => router.push(`/${slug}/approvals`) } });
        }
        setPending(box.total);
        const rows: any[] = await act<any[]>('notifications.list', {});
        const list = (Array.isArray(rows) ? rows : []).map(normaliseNotif);
        const known = seenNotifs.current ?? new Set<string>();
        const fresh = list.filter((n) => !known.has(n.id) && !n.read);
        if (fresh.length) {
          setNotifs(list); setUnreadOverride(null);
          const n = fresh[0]!;
          toast({ title: n.title, body: n.body, action: n.href && safeHref(slug, n.href) ? { label: 'Open', run: () => router.push(safeHref(slug, n.href)!) } : undefined });
        }
        seenNotifs.current = new Set(list.map((n) => n.id));
      } catch { /* offline or signed out: try again next tick */ }
    };
    const t = setInterval(poll, 30000);
    const onVis = () => { if (!document.hidden) poll(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  // Notifications: server-passed list wins; otherwise ask the action registry.
  useEffect(() => {
    if (notifProp) { setNotifs(notifProp); return; }
    let live = true;
    act('notifications.list', {}).then((d: any) => {
      const rows = Array.isArray(d) ? d : d?.notifications ?? d?.items ?? [];
      if (live && Array.isArray(rows)) setNotifs(rows.map(normaliseNotif));
    }).catch(() => { /* action may not exist yet; bell stays empty */ });
    return () => { live = false; };
  }, [notifProp]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement)?.closest?.('[data-shell-menu]')) setMenu(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menu]);

  const unread = unreadOverride ?? Math.max(notificationsUnread ?? 0, notifs.filter((n) => !n.read).length);
  const has = (k: string) => groups.some((g) => g.key === k);
  const paletteActions: PaletteHit[] = [
    has('sales') && { title: 'New invoice', sub: 'Sales', kind: 'Action', href: `/${slug}/sales/invoices/new`, hint: 'N' },
    has('sales') && { title: 'New customer', sub: 'Sales', kind: 'Action', run: () => { openNewOnNextPage(); router.push(`/${slug}/sales/customers`); } },
    has('sales') && { title: 'New quote', sub: 'Sales', kind: 'Action', run: () => { openNewOnNextPage(); router.push(`/${slug}/sales`); } },
    has('inventory') && { title: 'New product', sub: 'Inventory', kind: 'Action', run: () => { openNewOnNextPage(); router.push(`/${slug}/inventory/products`); } },
    has('purchasing') && { title: 'New purchase order', sub: 'Purchasing', kind: 'Action', run: () => { openNewOnNextPage(); router.push(`/${slug}/purchasing/orders`); } },
    has('finance') && { title: 'New journal entry', sub: 'Finance', kind: 'Action', href: `/${slug}/finance/journals?new=1` },
    { title: 'Review approvals', sub: pending ? `${pending} waiting` : 'Inbox', kind: 'Action', href: `/${slug}/approvals` },
    { title: 'Customize dashboard', sub: 'Home', kind: 'Action', href: `/${slug}?customize=1` },
    { title: 'Give Blobby a task', sub: 'Agent mode', kind: 'Action', run: () => window.dispatchEvent(new Event(AGENT_MODE_EVENT)), hint: `${modKey}.` },
    { title: theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme', kind: 'Action', run: () => { const t = theme === 'dark' ? 'light' : 'dark'; setTheme(t); applyTheme(t); saveTheme(t); } },
    { title: 'Take the product tour', sub: '2 minutes', kind: 'Action', run: () => startTour() },
    { title: 'Appearance', sub: 'Accent colour, sidebar, density, text size', kind: 'Action', run: () => window.dispatchEvent(new Event(APPEARANCE_OPEN_EVENT)) },
    { title: 'Help for this page', kind: 'Action', run: () => window.dispatchEvent(new Event(HELP_EVENT)), hint: 'F1' },
    { title: 'Keyboard shortcuts', kind: 'Action', run: () => window.dispatchEvent(new Event(SHORTCUTS_EVENT)), hint: '?' },
  ].filter(Boolean) as PaletteHit[];
  const crumbLeaf = (() => {
    if (!rest) return 'Workspace';
    const item = activeGroup?.items.filter((i) => rest === i.path || rest.startsWith(`${i.path}/`))
      .sort((a, b) => b.path.length - a.path.length)[0];
    if (item && rest !== item.path) {
      const seg = rest.slice(item.path.length + 1).split('/')[0] ?? '';
      // Record ids (uuids, long hex) read as "Details", not as a string of digits.
      const leaf = /^[0-9a-f-]{16,}$/i.test(seg) ? 'Details' : humanise(seg);
      return `${item.label} / ${leaf}`;
    }
    return item?.label ?? humanise(rest.split('/').pop() ?? rest);
  })();

  async function signOut() {
    try { await postJson('/api/auth/sign-out', {}); } catch { /* still leave */ }
    router.push('/sign-in');
    router.refresh();
  }
  async function markAllRead() {
    const before = notifs;
    setNotifs((ns) => ns.map((n) => ({ ...n, read: true })));
    setUnreadOverride(0);
    try { await act('notifications.markAllRead', {}); }
    catch { setNotifs(before); setUnreadOverride(null); /* never claim read when the server refused */ }
  }

  const sidebar = (
    <nav id="shell-nav" aria-label={t(locale, 'shell.mainNavigation')} onKeyDown={drawerKeys}
      className={`${s.side} ${railView ? s.rail : ''} ${mobileOpen ? s.mobileOpen : ''} ${autohide && peek ? s.peek : ''}`}
      onMouseEnter={autohide ? () => peekOpen(true) : undefined} onMouseLeave={autohide ? () => peekOpen(false) : undefined}
      onFocus={autohide ? () => peekOpen(true) : undefined}
      onBlur={autohide ? (e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) peekOpen(false); } : undefined}>
      <div className={s.brand}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/app-icon.svg" alt="" width={32} height={32} />
        {!railView && <span className={s.brandName}>Tectonic</span>}
        {mobileOpen ? (
          <button type="button" ref={drawerCloseRef} className={`${s.iconBtn} ${s.ghost}`}
            onClick={() => closeMobile()} aria-label="Close navigation">
            <X size={18} strokeWidth={1.5} />
          </button>
        ) : !railView && !isMobile && (
          <button type="button" className={`${s.iconBtn} ${s.ghost}`} onClick={toggleRail}
            aria-label={t(locale, 'shell.collapseSidebar')} title={`${t(locale, 'shell.collapseSidebar')}  [`}>
            <ChevronLeft size={18} strokeWidth={1.5} className={s.dirIcon} />
          </button>
        )}
      </div>
      {railView ? (
        <button type="button" className={s.railBtn} onClick={openDock} aria-keyshortcuts="Meta+J Control+J"
          aria-label={`Ask Tectonic (${modKey}J)`} title={`Ask Tectonic  ${modKey}J`}>
          <span className={s.spark}><Sparkles size={16} strokeWidth={1.5} /></span>
        </button>
      ) : (
        <button type="button" className={s.ask} onClick={openDock} aria-keyshortcuts="Meta+J Control+J">
          <span className={s.spark}><Sparkles size={16} strokeWidth={1.5} /></span>
          <span className={s.grow}>Ask Tectonic</span>
          <kbd className={s.kbd} aria-hidden>{modKey}J</kbd>
        </button>
      )}
      {railView ? (
        <>
          <Link href={`/${slug}`} className={`${s.railBtn} ${rest === '' ? s.active : ''}`} aria-label="Home" title="Home  G H"
            aria-current={rest === '' ? 'page' : undefined}><Home size={19} strokeWidth={1.5} /></Link>
          <Link href={`/${slug}/approvals`} className={`${s.railBtn} ${rest === 'approvals' ? s.active : ''}`}
            aria-label={`Approvals${pending ? `, ${pending} waiting` : ''}`} title="Approvals  G A"
            aria-current={rest === 'approvals' ? 'page' : undefined}>
            <Inbox size={19} strokeWidth={1.5} />{pending > 0 && <span className={s.badge} aria-hidden>{pending > 99 ? '99+' : pending}</span>}
          </Link>
        </>
      ) : (
        <div className={s.quick}>
          <Link href={`/${slug}`} className={`${s.groupHead} ${rest === '' ? s.quickOn : ''}`} aria-current={rest === '' ? 'page' : undefined}>
            <Home size={18} strokeWidth={1.5} /><span className={s.grow}>Home</span>
          </Link>
          <Link href={`/${slug}/approvals`} className={`${s.groupHead} ${rest === 'approvals' ? s.quickOn : ''}`} aria-current={rest === 'approvals' ? 'page' : undefined}>
            <Inbox size={18} strokeWidth={1.5} /><span className={s.grow}>Approvals</span>
            {pending > 0 && <span className={s.quickCount} aria-label={`${pending} waiting`}>{pending > 99 ? '99+' : pending}</span>}
          </Link>
          {pins.length > 0 && <>
            <span className={s.navLabel}>Pinned</span>
            {pins.map((p) => (
              <Link key={p.href} href={p.href} className={`${s.groupHead} ${s.pinLink} ${pathname === p.href ? s.quickOn : ''}`} title={p.label}>
                <Star size={15} strokeWidth={1.8} className={s.pinStar} /><span className={s.grow}>{p.label}</span>
              </Link>
            ))}
          </>}
        </div>
      )}
      {!railView && <span className={s.navLabel}>Modules</span>}
      {groups.map((g) => <Group key={g.key} g={g} slug={slug} rest={rest} rail={railView}
        open={openKey === g.key} onToggle={() => setOpenKey(openKey === g.key ? null : g.key)} />)}
      <div className={s.sideFoot}>
        {railView ? (
          <>
            {canSettings && (
              <Link className={s.railBtn} href={`/${slug}/settings/modules`} aria-label="Build a module" title="Build a module"
                aria-current={rest === 'settings/modules' ? 'page' : undefined}>
                <Workflow size={18} strokeWidth={1.5} />
              </Link>
            )}
            {!narrow && (
              <button type="button" className={s.railBtn} onClick={toggleRail}
                aria-label={t(locale, 'shell.expandSidebar')} title={`${t(locale, 'shell.expandSidebar')}  [`}>
                <PanelLeftOpen size={18} strokeWidth={1.5} />
              </button>
            )}
          </>
        ) : canSettings ? (
          <Link className={`${s.groupHead} ${rest === 'settings/modules' ? s.open : ''}`} href={`/${slug}/settings/modules`}
            aria-current={rest === 'settings/modules' ? 'page' : undefined}>
            <Workflow size={18} strokeWidth={1.5} /><span className={s.grow}>Build a module</span>
          </Link>
        ) : null}
      </div>
    </nav>
  );

  return (
    <div className={s.shell}>
      <a className={s.skipLink} href="#shell-main">{t(locale, 'shell.skipToContent')}</a>
      {sidebar}
      {mobileOpen && (
        <button type="button" data-shell-scrim aria-label="Close navigation"
          className={`${s.scrim} ${s.scrimBtn}`} onClick={() => closeMobile()} onKeyDown={drawerKeys} />
      )}
      <div className={s.main}>
        <header className={s.topbar}>
          <button type="button" ref={hamburgerRef} className={`${s.iconBtn} ${s.hamburger}`}
            onClick={() => setMobileOpen(true)} aria-label="Open navigation"
            aria-expanded={mobileOpen} aria-controls="shell-nav">
            <Menu size={18} strokeWidth={1.5} />
          </button>
          <nav aria-label={t(locale, 'shell.breadcrumb')} className={s.crumb}>
            <Link className={s.mod} title={activeGroup ? groupLabel(activeGroup) : tenant.name}
              href={activeGroup ? `/${slug}/${activeGroup.items[0]?.path ?? activeGroup.key}` : `/${slug}`}>
              {activeGroup?.label ?? tenant.name}
              {activeGroup?.preview && <span className={s.previewPill}>Preview</span>}
            </Link>
            <span className={s.sep} aria-hidden>/</span>
            <span className={s.leaf} title={crumbLeaf} aria-current="page">{crumbLeaf}</span>
            <button type="button" className={`${s.pinBtn} ${pinned ? s.pinOn : ''}`} onClick={togglePin}
              aria-pressed={pinned} aria-label={pinned ? 'Unpin this page' : 'Pin this page'} title={pinned ? 'Unpin this page' : 'Pin this page'}>
              <Star size={14} strokeWidth={1.8} />
            </button>
          </nav>
          <button type="button" className={s.searchBtn} onClick={openPalette} aria-keyshortcuts="Meta+K Control+K"
            aria-label={`Search or ask anything (${modKey}K)`}>
            <Search size={16} strokeWidth={1.5} />
            <span className={s.grow} aria-hidden>Search or ask anything…</span>
            <kbd className={s.kbd} aria-hidden>{modKey}K</kbd>
          </button>
          <div className={s.topRight}>
            {canSettings ? (
            <Link className={s.tenantChip} href={`/${slug}/settings/company`} title={tenant.name}
              aria-current={rest === 'settings/company' ? 'page' : undefined}
              aria-label={`Company: ${tenant.name}${tenant.city ? `, ${tenant.city}` : ''}, ${tenant.currency ?? 'PKR'}. Open company settings`}>
              <span className={s.tenantIcon}><Building2 size={18} strokeWidth={1.5} /></span>
              <span className={s.tenantText}>
                <span className={s.tenantName}>{tenant.name}</span>
                <span className={s.tenantSub}>{[tenant.city, tenant.currency ?? 'PKR'].filter(Boolean).join(' · ')}</span>
              </span>
              <ChevronDown size={16} strokeWidth={1.5} />
            </Link>
            ) : (
            <span className={s.tenantChip} title={tenant.name}>
              <span className={s.tenantIcon}><Building2 size={18} strokeWidth={1.5} /></span>
              <span className={s.tenantText}>
                <span className={s.tenantName}>{tenant.name}</span>
                <span className={s.tenantSub}>{[tenant.city, tenant.currency ?? 'PKR'].filter(Boolean).join(' · ')}</span>
              </span>
            </span>
            )}
            <button type="button" className={`${s.iconBtn} ${s.wideOnly}`} aria-label="Help for this page (F1)" title="Help  F1"
              onClick={() => window.dispatchEvent(new Event(HELP_EVENT))}>
              <HelpCircle size={18} strokeWidth={1.5} />
            </button>
            <div className={s.menuWrap} data-shell-menu onBlur={menuBlur}>
              <button type="button" className={s.iconBtn}
                aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
                aria-haspopup="dialog" aria-expanded={menu === 'notif'}
                onClick={(e) => { if (menu === 'notif') setMenu(null); else { rememberOpener(e.currentTarget); setMenu('notif'); } }}>
                <Bell size={18} strokeWidth={1.5} />
                {unread > 0 && <span className={s.badge} aria-hidden>{unread > 99 ? '99+' : unread}</span>}
              </button>
              {menu === 'notif' && (
                <div className={`${s.menu} ${s.menuWide}`} role="dialog" aria-label="Notifications"
                  ref={notifMenuRef} tabIndex={-1} onKeyDown={menuKeys}>
                  <div className={s.menuHead} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>Notifications</strong>
                    {unread > 0 && <button type="button" className={s.btn} style={{ height: 30 }} onClick={markAllRead}>Mark all read</button>}
                  </div>
                  {pending > 0 && (
                    <Link href={`/${slug}/approvals`} className={s.notifApprovals} onClick={() => setMenu(null)}>
                      <Inbox size={16} strokeWidth={1.5} />
                      <span className={s.grow}><strong>{pending} waiting for approval</strong><span>Agent drafts, purchase orders and journals</span></span>
                      <ChevronRight size={14} strokeWidth={1.5} className={s.dirIcon} />
                    </Link>
                  )}
                  {notifs.length === 0 && <p style={{ padding: '8px 10px', color: 'var(--ink-muted)', margin: 0 }}>Nothing new. Approvals, low stock and overdue invoices will appear here.</p>}
                  {groupNotifs(notifs.slice(0, 15)).map(([label, items]) => (
                    <div key={label}>
                      <div className={s.notifGroup}>{label}</div>
                      {items.map((n) => {
                        const inner = <>
                          {!n.read && <span className={s.unreadDot} aria-label="Unread" />}
                          <strong>{n.title}</strong>
                          {n.body && <div style={{ color: 'var(--ink-muted)', fontSize: 13 }}>{n.body}</div>}
                          {n.createdAt && <div className={s.notifTime}>{relTime(n.createdAt)}</div>}
                        </>;
                        return (
                          <div key={n.id} className={`${s.notifItem} ${n.read ? '' : s.notifUnread}`}>
                            {safeHref(slug, n.href)
                              ? <Link className={s.notifLink} href={safeHref(slug, n.href)!} onClick={() => setMenu(null)}>{inner}</Link>
                              : inner}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <button type="button" className={`${s.iconBtn} ${s.wideOnly}`} aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              onClick={() => { const t = theme === 'dark' ? 'light' : 'dark'; setTheme(t); applyTheme(t); saveTheme(t); }}>
              {theme === 'dark' ? <Sun size={18} strokeWidth={1.5} /> : <Moon size={18} strokeWidth={1.5} />}
            </button>
            <span className={s.wideOnly}><LocaleToggle /></span>
            <button type="button" className={s.agentBtn} onClick={() => window.dispatchEvent(new Event(AGENT_MODE_EVENT))}
              aria-keyshortcuts="Meta+Period Control+Period" aria-label={`Blobby agent: give him a task (${modKey}.)`} title={`Blobby agent  ${modKey}.`}>
              <BlobbyIcon mood="happy" size={22} /><span>Agent</span>
            </button>
            <button type="button" className={`${s.iconBtn} ${s.lime} ${s.sparkBtn}`} onClick={openDock}
              aria-keyshortcuts="Meta+J Control+J" aria-label={`Ask Tectonic (${modKey}J)`}>
              <Sparkles size={18} strokeWidth={1.5} />
            </button>
            <div className={s.menuWrap} data-shell-menu onBlur={menuBlur}>
              <button type="button" className={s.avatar} aria-label={`Account: ${user?.name ?? 'User'}`}
                aria-haspopup="menu" aria-expanded={menu === 'user'}
                onClick={(e) => { if (menu === 'user') setMenu(null); else { rememberOpener(e.currentTarget); setMenu('user'); } }}>
                {initials(user?.name ?? 'User')}
              </button>
              {menu === 'user' && (
                <div className={s.menu} role="menu" aria-label="Account" ref={userMenuRef} onKeyDown={menuKeys}>
                  <div className={s.menuHead}>
                    <div style={{ fontWeight: 600 }}>{user?.name ?? 'User'}</div>
                    <div style={{ color: 'var(--ink-muted)', fontSize: 13, overflowWrap: 'anywhere' }}>
                      {[user?.email, ROLE_LABELS[user?.roleKey ?? ''] ?? user?.roleKey].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  {canSettings && <Link role="menuitem" className={s.menuItem} href={`/${slug}/settings/company`}><Settings size={16} strokeWidth={1.5} /> Company settings</Link>}
                  {canSettings && <Link role="menuitem" className={s.menuItem} href={`/${slug}/settings/modules`}><Workflow size={16} strokeWidth={1.5} /> Modules</Link>}
                  {/* on phones the theme and language switches live here instead of the top bar */}
                  <button type="button" role="menuitem" className={`${s.menuItem} ${s.narrowOnly}`}
                    onClick={() => { const t = theme === 'dark' ? 'light' : 'dark'; setTheme(t); applyTheme(t); saveTheme(t); setMenu(null); }}>
                    {theme === 'dark' ? <Sun size={16} strokeWidth={1.5} /> : <Moon size={16} strokeWidth={1.5} />} {theme === 'dark' ? 'Light theme' : 'Dark theme'}
                  </button>
                  <button type="button" role="menuitem" className={`${s.menuItem} ${s.narrowOnly}`} lang={locale === 'ur' ? 'en' : 'ur'}
                    onClick={() => { setLocaleNow(locale === 'ur' ? 'en' : 'ur'); window.location.reload(); }}>
                    <Languages size={16} strokeWidth={1.5} /> {locale === 'ur' ? 'English' : 'اردو'}
                  </button>
                  <button type="button" role="menuitem" className={s.menuItem} onClick={() => { setMenu(null); window.dispatchEvent(new Event(SHORTCUTS_EVENT)); }}><Keyboard size={16} strokeWidth={1.5} /> Keyboard shortcuts <kbd className={s.kbd} aria-hidden style={{ marginInlineStart: 'auto' }}>?</kbd></button>
                  <button type="button" role="menuitem" className={s.menuItem} onClick={() => { setMenu(null); window.dispatchEvent(new Event(APPEARANCE_OPEN_EVENT)); }}><PaletteIcon size={16} strokeWidth={1.5} /> Appearance</button>
                  <button type="button" role="menuitem" className={s.menuItem} onClick={() => { setMenu(null); startTour(); }}><Compass size={16} strokeWidth={1.5} /> Take the product tour</button>
                  <button type="button" role="menuitem" className={s.menuItem} onClick={async () => {
                    setMenu(null);
                    await act('onboarding.set', { key: 'setupDismissedAt', value: null }).catch(() => {});
                    if (rest !== '') router.push(`/${slug}`); else router.refresh();
                  }}><CheckCircle2 size={16} strokeWidth={1.5} /> Show setup guide</button>
                  <button type="button" role="menuitem" className={s.menuItem} onClick={signOut}><LogOut size={16} strokeWidth={1.5} /> Sign out</button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main id="shell-main" tabIndex={-1} className={s.content}>{children}</main>
      </div>
      {paletteOpen && (
        <Palette slug={slug} groups={groups} modKey={modKey} onClose={(restore) => closePalette(restore)}
          pins={pins} recents={recents.filter((r) => r.href !== pathname)} actions={paletteActions}
          onAsk={(q) => { setInitialAsk(q); openDock(); }} />
      )}
      {!dockOpen && (
        // phones: the agent lives in a floating Blobby instead of the top bar spark button
        <button type="button" className={s.agentFab} onClick={openDock} aria-label="Ask Tectonic">
          <Blobby size={52} mood="idle" interactive={false} followPointer={false} sleepAfterMs={60000} decorative />
        </button>
      )}
      <BlobbyAgent slug={slug} canAct={canAct} />
      <Shortcuts slug={slug} modules={groups.map((g) => g.key)} />
      <ProductTour slug={slug} />
      <AppearancePanel />
      <HelpPanel slug={slug} onAsk={(q) => { setInitialAsk(q); openDock(); }} />
      <Toaster />
      <Motion />
      {dockOpen && <AgentDock slug={slug} path={pathname} canAct={canAct} initialAsk={initialAsk} modKey={modKey} onClose={() => closeDock()} />}
    </div>
  );
}

function Group({ g, slug, rest, rail, open, onToggle }: {
  g: ModuleGroup; slug: string; rest: string; rail: boolean; open: boolean; onToggle: () => void;
}) {
  const Icon = ICONS[g.icon] ?? Package;
  const active = rest === g.key || rest.startsWith(`${g.key}/`) ||
    g.items.some((i) => rest === i.path || rest.startsWith(`${i.path}/`));
  if (rail) {
    return (
      <Link href={`/${slug}/${g.items[0]?.path ?? g.key}`} className={`${s.railBtn} ${active ? s.active : ''}`}
        aria-label={groupLabel(g)} title={groupLabel(g)}
        aria-current={active ? 'true' : undefined}>
        <Icon size={19} strokeWidth={1.5} />
        {g.preview && <span className={s.railPreview} aria-hidden />}
      </Link>
    );
  }
  return (
    <div className={s.group}>
      <button type="button" className={`${s.groupHead} ${open || active ? s.open : ''}`}
        aria-expanded={open} aria-controls={open ? `shell-group-${g.key}` : undefined}
        title={groupLabel(g)} onClick={onToggle}>
        <Icon size={18} strokeWidth={1.5} />
        <span className={s.grow}>{g.label}</span>
        {g.preview && <span className={s.previewPill}>Preview</span>}
        {open ? <ChevronDown size={14} strokeWidth={1.5} /> : <ChevronRight size={14} strokeWidth={1.5} className={s.dirIcon} />}
      </button>
      {open && (
        <div className={s.items} id={`shell-group-${g.key}`} role="group" aria-label={groupLabel(g)}>
          {g.items.map((i) => {
            const on = rest === i.path || (i.path !== g.key && rest.startsWith(`${i.path}/`));
            return (
              <Link key={i.path + i.label} href={`/${slug}/${i.path}`} title={i.label}
                className={`${s.item} ${on ? s.active : ''}`}
                aria-current={on ? (rest === i.path ? 'page' : 'true') : undefined}>
                <span className={s.dot} aria-hidden /><span className={s.itemLabel}>{i.label}</span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Only same-tenant paths are navigable; anything else renders as plain text. */
function safeHref(slug: string, href?: string): string | undefined {
  if (!href) return undefined;
  const h = href.startsWith('/') ? href : `/${slug}/${href.replace(/^\//, '')}`;
  return h === `/${slug}` || h.startsWith(`/${slug}/`) ? h : undefined;
}

function normaliseNotif(n: any): ShellNotification {
  return {
    id: String(n.id ?? Math.random()),
    title: n.title ?? n.message ?? n.payload?.title ?? n.payload?.message ?? 'Notification',
    body: n.body ?? n.detail ?? n.payload?.body,
    href: n.href ?? n.link ?? n.payload?.href,
    read: !!(n.read ?? n.readAt ?? n.isRead), createdAt: n.createdAt,
  };
}

/* ---------------- ⌘K palette ---------------- */
function Palette({ slug, groups, modKey, onClose, onAsk, pins, recents, actions }: {
  slug: string; groups: ModuleGroup[]; modKey: string; onClose: (restore?: boolean) => void; onAsk: (q: string) => void;
  pins: PinItem[]; recents: PinItem[]; actions: PaletteHit[];
}) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<PaletteHit[]>([]);
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { inputRef.current?.focus(); }, []);

  const screens: PaletteHit[] = useMemo(() => {
    const seen = new Set<string>();
    return groups.flatMap((g) => [
      { title: groupLabel(g), sub: g.blurb, href: `/${slug}/${g.items[0]?.path ?? g.key}`, kind: 'Module' },
      ...g.items.map((i) => ({ title: `${groupLabel(g)} / ${i.label}`, href: `/${slug}/${i.path}`, kind: 'Screen' })),
    ]).concat([
      { title: 'Approvals', sub: 'Everything waiting on a person', href: `/${slug}/approvals`, kind: 'Screen' },
      { title: 'Home', sub: 'Dashboard', href: `/${slug}`, kind: 'Screen' },
    ]).filter((h) => (seen.has(h.href) ? false : (seen.add(h.href), true)));
  }, [groups, slug]);

  useEffect(() => {
    const query = q.trim();
    setSel(0);
    const pinHits: PaletteHit[] = pins.map((p) => ({ title: p.label, href: p.href, kind: 'Pinned' }));
    const recentHits: PaletteHit[] = recents.slice(0, 5).map((p) => ({ title: p.label, href: p.href, kind: 'Recent' }));
    if (!query) { setHits([...pinHits, ...recentHits, ...actions.slice(0, 6), ...screens.filter((h) => h.kind === 'Module')]); setBusy(false); return; }
    const words = query.toLowerCase().split(/\s+/);
    const matches = (h: PaletteHit) => words.every((w) => `${h.title} ${h.sub ?? ''} ${h.kind}`.toLowerCase().includes(w));
    const quick = [...actions, ...pinHits, ...recentHits].filter(matches).slice(0, 6);
    const local = screens.filter((h) => {
      const hay = `${h.title} ${h.sub ?? ''}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    }).slice(0, 8);
    setHits([...quick, ...local.filter((l) => !quick.some((x) => x.href && x.href === l.href))]);
    let live = true;
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        const d: any = await act('search.global', { q: query, query });
        const rows: any[] = Array.isArray(d) ? d : [...(d?.records ?? []), ...(d?.results ?? []), ...(d?.screens ?? [])];
        // search.global rows carry entity+id, no href: map to real routes,
        // and only for modules this user can actually see in the sidebar.
        const visible = new Set(groups.map((g) => g.key));
        const routeFor = (r: any): string | undefined => {
          const given = safeHref(slug, r.href ?? r.path ?? r.url);
          if (given) return given;
          const id = r.id ? `/${encodeURIComponent(String(r.id))}` : '';
          const map: Record<string, [string, string]> = {
            product: ['inventory', `/inventory/products${id}`],
            customer: ['sales', `/sales/customers${id}`],
            invoice: ['sales', `/sales/invoices${id}`],
            deal: ['sales', `/sales/deals${id}`],
            supplier: ['purchasing', '/purchasing/suppliers'],
            purchase_order: ['purchasing', `/purchasing/orders${id}`],
          };
          const hit = map[String(r.entity ?? r.kind ?? r.type ?? '').toLowerCase()];
          return hit && visible.has(hit[0]) ? `/${slug}${hit[1]}` : undefined;
        };
        const remote: PaletteHit[] = rows.map((r) => ({
          title: r.title ?? r.label ?? r.name ?? r.number ?? 'Record',
          sub: r.subtitle ?? r.sub ?? r.detail ?? r.number ?? r.sku ?? r.status,
          href: routeFor(r), kind: String(r.entity ?? r.kind ?? r.type ?? 'Record').replace(/_/g, ' '),
        })).filter((h) => h.href);
        if (live && remote.length) setHits([...quick, ...remote.slice(0, 10), ...local.filter((l) => !remote.some((r) => r.href === l.href))].slice(0, 14));
      } catch { /* search.global not live yet: static screen list stands */ }
      if (live) setBusy(false);
    }, 220);
    return () => { live = false; clearTimeout(t); };
  }, [q, screens, groups, slug, pins, recents, actions.length]);

  const all: PaletteHit[] = [...hits, { title: q.trim() ? `Ask Tectonic: “${q.trim()}”` : 'Ask Tectonic…', kind: 'Agent', ask: q.trim() }];
  useEffect(() => {
    document.getElementById(`palette-option-${sel}`)?.scrollIntoView({ block: 'nearest' });
  }, [sel]);
  const trapTab = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Tab') return;
    const els = [...(e.currentTarget as HTMLElement)
      .querySelectorAll<HTMLElement>('input, button:not([disabled]):not([tabindex="-1"])')];
    if (!els.length) return;
    const first = els[0]!, last = els[els.length - 1]!;
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  const choose = (h: PaletteHit) => {
    if (h.run) { onClose(false); h.run(); return; }
    if (h.ask !== undefined && !h.href) { onAsk(h.ask); return; }
    const href = safeHref(slug, h.href);
    if (href) { onClose(false); router.push(href); }
  };

  return (
    <div className={s.scrim} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={s.palette} role="dialog" aria-modal="true" aria-label="Search" onKeyDown={trapTab}>
        <div className={s.paletteInput}>
          <Search size={18} strokeWidth={1.5} aria-hidden />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Search records, screens, or ask anything…" aria-label="Search"
            role="combobox" aria-expanded="true" aria-controls="palette-listbox"
            aria-autocomplete="list" aria-activedescendant={`palette-option-${sel}`}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel((v) => Math.min(v + 1, all.length - 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((v) => Math.max(v - 1, 0)); }
              else if (e.key === 'Home') { e.preventDefault(); setSel(0); }
              else if (e.key === 'End') { e.preventDefault(); setSel(all.length - 1); }
              else if (e.key === 'PageDown') { e.preventDefault(); setSel((v) => Math.min(v + 5, all.length - 1)); }
              else if (e.key === 'PageUp') { e.preventDefault(); setSel((v) => Math.max(v - 5, 0)); }
              else if (e.key === 'Enter' && all[sel]) choose(all[sel]);
            }} />
          {busy && <LoaderCircle size={16} className={s.spin} aria-hidden />}
          <kbd className={s.kbd} aria-hidden>esc</kbd>
          <button type="button" className={`${s.iconBtn} ${s.ghost}`} onClick={() => onClose()} aria-label="Close search">
            <X size={18} strokeWidth={1.5} />
          </button>
        </div>
        <span className={s.srOnly} role="status">
          {busy ? 'Searching…' : q.trim() ? `${hits.length} result${hits.length === 1 ? '' : 's'}` : ''}
        </span>
        <div className={s.paletteList} role="listbox" id="palette-listbox" aria-label="Results">
          {all.map((h, i) => (
            <button key={`${h.title}-${i}`} id={`palette-option-${i}`} type="button" role="option"
              tabIndex={-1} aria-selected={i === sel}
              className={`${s.paletteItem} ${i === sel ? s.sel : ''}`}
              onMouseEnter={() => setSel(i)} onClick={() => choose(h)}>
              {h.kind === 'Agent'
                ? <span className={s.spark}><Sparkles size={14} strokeWidth={1.5} /></span>
                : h.kind === 'Action' ? <Zap size={16} strokeWidth={1.6} aria-hidden className={s.paletteAction} />
                : h.kind === 'Pinned' ? <Star size={16} strokeWidth={1.6} aria-hidden className={s.pinStar} />
                : h.kind === 'Recent' ? <Clock size={16} strokeWidth={1.5} aria-hidden />
                : <Search size={16} strokeWidth={1.5} aria-hidden />}
              <span className={s.paletteTitle}>{h.title}{h.sub && <span className={s.sub}> · {h.sub}</span>}</span>
              {h.hint && <kbd className={s.kbd} aria-hidden>{h.hint}</kbd>}
              <span className={s.paletteKind}>{h.kind}</span>
            </button>
          ))}
          {hits.length === 0 && q.trim() && (
            <p style={{ padding: '8px 12px', color: 'var(--ink-muted)', margin: 0 }}>
              No screen matches “{q.trim()}”. Ask me and I will find the record.
            </p>
          )}
        </div>
        <div className={s.paletteFoot} aria-hidden>
          <span>↑↓ Navigate</span><span>Enter Open</span><span>Esc Close</span>
          <span>{modKey}J Ask Tectonic</span>
        </div>
      </div>
    </div>
  );
}

/* ---------------- ⌘J agent dock ---------------- */


function relTime(iso: string): string {
  const d = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!Number.isFinite(d)) return '';
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)} min ago`;
  if (d < 86400) return `${Math.floor(d / 3600)} h ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}
/** Today / Yesterday / Earlier, keeping the list's order inside each group. */
function groupNotifs(ns: ShellNotification[]): [string, ShellNotification[]][] {
  const day = (iso?: string) => (iso ? new Date(iso).toDateString() : '');
  const today = new Date().toDateString();
  const yest = new Date(Date.now() - 86400000).toDateString();
  const out: Record<string, ShellNotification[]> = {};
  for (const n of ns) {
    const k = day(n.createdAt) === today ? 'Today' : day(n.createdAt) === yest ? 'Yesterday' : 'Earlier';
    (out[k] ||= []).push(n);
  }
  return (['Today', 'Yesterday', 'Earlier'] as const).filter((k) => out[k]).map((k) => [k, out[k]!]);
}
