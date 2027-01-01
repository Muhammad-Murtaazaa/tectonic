'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import {
  BarChart3, Bell, Building2, Calculator, Check, ChevronDown, ChevronLeft, ChevronRight,
  Factory, Headset, KanbanSquare, LoaderCircle, LogOut, Menu, Moon, Package,
  PanelLeftOpen, Search, Send, Settings, ShoppingCart, Sparkles, Sun,
  TrendingUp, Truck, Users, Workflow, X, Languages } from 'lucide-react';
import { Blobby, type BlobbyHandle, type BlobbyMood } from '@tectonic/ui';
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

interface ActionCard { id: string; title: string; text?: string; status: string; busy?: boolean; busyAction?: 'approve' | 'reject'; error?: string }
interface ChatMsg { from: 'agent' | 'user'; text: string; steps?: string[]; cards?: ActionCard[] }
interface PaletteHit { title: string; sub?: string; href?: string; kind: string; ask?: string }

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
  const railView = (rail || narrow) && !isMobile;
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
  const crumbLeaf = (() => {
    if (!rest) return 'Workspace';
    const item = activeGroup?.items.filter((i) => rest === i.path || rest.startsWith(`${i.path}/`))
      .sort((a, b) => b.path.length - a.path.length)[0];
    if (item && rest !== item.path) return `${item.label} / ${humanise(rest.slice(item.path.length + 1).split('/')[0] ?? '')}`;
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
      className={`${s.side} ${railView ? s.rail : ''} ${mobileOpen ? s.mobileOpen : ''}`}>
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
                  {notifs.length === 0 && <p style={{ padding: '8px 10px', color: 'var(--ink-muted)', margin: 0 }}>Nothing new. Approvals, low stock and overdue invoices will appear here.</p>}
                  {notifs.slice(0, 12).map((n) => (
                    <div key={n.id} className={s.notifItem}>
                      {safeHref(slug, n.href)
                        ? <Link className={s.notifLink} href={safeHref(slug, n.href)!} onClick={() => setMenu(null)}><strong>{n.title}</strong>{n.body && <div style={{ color: 'var(--ink-muted)', fontSize: 13 }}>{n.body}</div>}</Link>
                        : <><strong>{n.title}</strong>{n.body && <div style={{ color: 'var(--ink-muted)', fontSize: 13 }}>{n.body}</div>}</>}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <button type="button" className={`${s.iconBtn} ${s.wideOnly}`} aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              onClick={() => { const t = theme === 'dark' ? 'light' : 'dark'; setTheme(t); applyTheme(t); }}>
              {theme === 'dark' ? <Sun size={18} strokeWidth={1.5} /> : <Moon size={18} strokeWidth={1.5} />}
            </button>
            <span className={s.wideOnly}><LocaleToggle /></span>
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
                    onClick={() => { const t = theme === 'dark' ? 'light' : 'dark'; setTheme(t); applyTheme(t); setMenu(null); }}>
                    {theme === 'dark' ? <Sun size={16} strokeWidth={1.5} /> : <Moon size={16} strokeWidth={1.5} />} {theme === 'dark' ? 'Light theme' : 'Dark theme'}
                  </button>
                  <button type="button" role="menuitem" className={`${s.menuItem} ${s.narrowOnly}`} lang={locale === 'ur' ? 'en' : 'ur'}
                    onClick={() => { setLocaleNow(locale === 'ur' ? 'en' : 'ur'); window.location.reload(); }}>
                    <Languages size={16} strokeWidth={1.5} /> {locale === 'ur' ? 'English' : 'اردو'}
                  </button>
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
          onAsk={(q) => { setInitialAsk(q); openDock(); }} />
      )}
      {!dockOpen && (
        // phones: the agent lives in a floating Blobby instead of the top bar spark button
        <button type="button" className={s.agentFab} onClick={openDock} aria-label="Ask Tectonic">
          <Blobby size={52} mood="idle" interactive={false} followPointer={false} sleepAfterMs={60000} decorative />
        </button>
      )}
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
function Palette({ slug, groups, modKey, onClose, onAsk }: {
  slug: string; groups: ModuleGroup[]; modKey: string; onClose: (restore?: boolean) => void; onAsk: (q: string) => void;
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
    ]).filter((h) => (seen.has(h.href) ? false : (seen.add(h.href), true)));
  }, [groups, slug]);

  useEffect(() => {
    const query = q.trim();
    setSel(0);
    if (!query) { setHits(screens.filter((h) => h.kind === 'Module')); setBusy(false); return; }
    const words = query.toLowerCase().split(/\s+/);
    const local = screens.filter((h) => {
      const hay = `${h.title} ${h.sub ?? ''}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    }).slice(0, 8);
    setHits(local);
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
        if (live && remote.length) setHits([...remote.slice(0, 10), ...local.filter((l) => !remote.some((r) => r.href === l.href))].slice(0, 12));
      } catch { /* search.global not live yet: static screen list stands */ }
      if (live) setBusy(false);
    }, 220);
    return () => { live = false; clearTimeout(t); };
  }, [q, screens, groups, slug]);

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
                : <Search size={16} strokeWidth={1.5} aria-hidden />}
              <span className={s.paletteTitle}>{h.title}{h.sub && <span className={s.sub}> · {h.sub}</span>}</span>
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
function AgentDock({ slug, path, canAct, initialAsk, modKey, onClose }: { slug: string; path: string; canAct: boolean; initialAsk?: string; modKey: string; onClose: () => void }) {
  const [msgs, setMsgs] = useState<ChatMsg[]>([{
    from: 'agent',
    text: 'I am here on every screen. Ask me about your numbers, or tell me what to draft. I propose anything that moves money or stock, and you approve it.',
  }]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [mood, setMood] = useState<BlobbyMood>('idle');
  const blobby = useRef<BlobbyHandle>(null);
  const moodTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const showMood = (m: BlobbyMood, ms = 3000) => {
    setMood(m); clearTimeout(moodTimer.current);
    moodTimer.current = setTimeout(() => setMood('idle'), ms);
  };
  useEffect(() => () => clearTimeout(moodTimer.current), []);
  const bodyRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { composerRef.current?.focus(); const t = setTimeout(() => blobby.current?.trick('boing'), 250); return () => clearTimeout(t); }, []);
  const conversationId = useRef<string | undefined>(undefined);

  useEffect(() => { bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight }); }, [msgs, busy]);
  const askedRef = useRef(false);
  useEffect(() => {
    if (initialAsk && !askedRef.current) { askedRef.current = true; void send(initialAsk); }
  }); // once, on mount: the palette hands its query over as a prop

  // Surface anything already waiting for approval.
  useEffect(() => {
    if (!canAct) return; // view-only roles cannot approve; do not surface cards
    let live = true;
    act('agent.pendingActions', {}).then((d: any) => {
      const rows: any[] = Array.isArray(d) ? d : d?.actionCards ?? d?.cards ?? [];
      if (live && rows.length) setMsgs((m) => [...m, {
        from: 'agent', text: `I have ${rows.length} action${rows.length === 1 ? '' : 's'} waiting for your approval.`,
        cards: rows.map(normaliseCard),
      }]);
    }).catch(() => { /* not live yet */ });
    return () => { live = false; };
  }, [canAct]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setDraft('');
    setMsgs((m) => [...m, { from: 'user', text: message }]);
    setBusy(true);
    try {
      const d: any = await postJson('/api/agent/chat', {
        message, conversationId: conversationId.current,
        pageContext: path, context: { tenant: slug, path },
      });
      if (d?.conversationId) conversationId.current = d.conversationId;
      const cards: any[] = d?.actionCards ?? d?.cards ?? d?.actions ?? [];
      setMsgs((m) => [...m, {
        from: 'agent',
        text: d?.text ?? d?.message ?? d?.reply ?? d?.content ?? 'I have finished.',
        steps: (d?.steps ?? []).map((x: any) => (typeof x === 'string' ? x : x.label ?? x.detail)?.replace(/_/g, ' ')).filter(Boolean),
        cards: cards.length ? cards.map(normaliseCard) : undefined,
      }]);
      showMood(cards.length ? 'talking' : 'happy');
    } catch (e: any) {
      showMood('sad', 4000);
      setMsgs((m) => [...m, {
        from: 'agent',
        text: `I could not reach the agent service just now (${e?.message ?? 'request failed'}). Your message is not lost. Try again in a moment.`,
      }]);
    }
    setBusy(false);
  }

  async function decide(mi: number, card: ActionCard, approve: boolean) {
    const patch = (p: Partial<ActionCard>) => setMsgs((m) => m.map((msg, i) => i !== mi ? msg : {
      ...msg, cards: msg.cards?.map((c) => c.id === card.id ? { ...c, ...p } : c),
    }));
    patch({ busy: true, busyAction: approve ? 'approve' : 'reject', error: undefined });
    try {
      await act(approve ? 'agent.approveAction' : 'agent.rejectAction', { id: card.id, actionCardId: card.id });
      patch({ busy: false, busyAction: undefined, status: approve ? 'approved' : 'rejected' });
      if (approve) blobby.current?.trick('backflip'); else blobby.current?.trick('no');
    } catch (e: any) {
      patch({ busy: false, busyAction: undefined, error: e?.message ?? 'That did not go through. Try again.' });
      showMood('sad', 4000);
    }
  }

  return (
    <aside className={s.dock} aria-label="Tectonic Agent">
      <div className={s.dockHead}>
        <Blobby ref={blobby} size={36} mood={busy ? 'working' : mood} label="Tectonic Agent" sleepAfterMs={null} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ fontWeight: 600, fontSize: 14, margin: 0 }}>Tectonic Agent</h2>
          <div title={path} style={{ color: 'var(--ink-muted)', fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Viewing {path}</div>
        </div>
        <kbd className={s.kbd} aria-hidden>{modKey}J</kbd>
        <button type="button" className={`${s.iconBtn} ${s.ghost}`} onClick={onClose} aria-label="Close agent panel">
          <X size={18} strokeWidth={1.5} />
        </button>
      </div>
      <div className={s.dockBody} ref={bodyRef} role="log" aria-live="polite" aria-label="Conversation with Tectonic Agent">
        {msgs.map((m, mi) => (
          <div key={mi} className={`${s.msg} ${m.from === 'agent' ? s.agent : s.user}`}>
            {m.text}
            {m.steps && m.steps.length > 0 && (
              <div className={s.steps}>{m.steps.map((st, i) => <span key={i}>· {st}</span>)}</div>
            )}
            {m.cards?.map((c) => (
              <div key={c.id} className={s.card} aria-busy={!!c.busy}>
                <div className={s.cardTitle}>{c.title}</div>
                {c.text && <div className={s.cardText}>{c.text}</div>}
                {c.status === 'pending' ? (
                  <div className={s.cardBtns}>
                    <button type="button" className={`${s.btn} ${s.primary}`} disabled={c.busy} onClick={() => decide(mi, c, true)}>
                      {c.busy && c.busyAction === 'approve' ? <LoaderCircle size={14} className={s.spin} aria-hidden /> : <Check size={14} strokeWidth={1.5} />} Approve
                    </button>
                    <button type="button" className={s.btn} disabled={c.busy} onClick={() => decide(mi, c, false)}>
                      {c.busy && c.busyAction === 'reject' && <LoaderCircle size={14} className={s.spin} aria-hidden />} Reject
                    </button>
                  </div>
                ) : (
                  <div className={s.cardText} style={{ marginTop: 8, fontWeight: 600 }}>
                    {c.status === 'approved' ? 'Approved.' : c.status === 'rejected' || c.status === 'dismissed' ? 'Rejected. Nothing changed.' : `${humanise(c.status)}.`}
                  </div>
                )}
                {c.error && <div className={s.err} role="alert" style={{ marginTop: 8 }}>{c.error}</div>}
              </div>
            ))}
          </div>
        ))}
        {busy && <div className={`${s.msg} ${s.agent}`} role="status"><LoaderCircle size={16} className={s.spin} aria-hidden /> Working on it…</div>}
        {msgs.length <= 1 && !busy && (
          <div className={s.chips}>
            {['What needs my attention today?', 'Which invoices are overdue?', 'What stock is running low?'].map((q) => (
              <button key={q} type="button" className={s.chip} onClick={() => send(q)}>{q}</button>
            ))}
          </div>
        )}
      </div>
      <form className={s.composer} onSubmit={(e) => { e.preventDefault(); void send(draft); }}>
        <textarea ref={composerRef} value={draft} onChange={(e) => setDraft(e.target.value)} rows={1}
          placeholder="Ask in English, Urdu or Roman Urdu…" aria-label="Message Tectonic Agent"
          aria-describedby="dock-composer-hint" title="Enter to send · Shift+Enter for a new line"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(draft); } }} />
        <button type="submit" className={`${s.iconBtn} ${s.lime}`} disabled={busy || !draft.trim()}
          aria-label="Send message" style={{ width: 44, height: 44 }}>
          <Send size={18} strokeWidth={1.5} />
        </button>
        <span id="dock-composer-hint" className={s.srOnly}>Enter to send. Shift and Enter for a new line.</span>
      </form>
    </aside>
  );
}

function normaliseCard(c: any): ActionCard {
  const title = c.title ?? c.label ?? c.action ?? 'Proposed action';
  const text = c.description ?? c.text ?? c.detail ?? c.summary;
  return {
    id: String(c.id ?? c.actionCardId ?? Math.random()),
    title,
    text: text && text !== title ? text : undefined,
    status: String(c.status ?? 'pending').toLowerCase(),
  };
}

