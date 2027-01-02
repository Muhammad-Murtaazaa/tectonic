'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Avatar, Button, Icon, IconButton, ProgressBar, StatusPill, Tabs,
} from '@tectonic/ui';
import type { BlockCfg, ScreenCfg } from './types';
import { arr, btn, icon, num, pillTone, str } from './helpers';
import { PREVIEW_TITLE, PreviewContext, previewLabel, usePreview } from './preview';
import { Block } from './Block';

function HeadActions({ items }: { items: unknown }) {
  const preview = usePreview();
  return (
    <>
      {arr(items).map((a, i) => {
        const p = btn(a);
        return (
          <Button
            key={i}
            variant={p.variant}
            size={p.size}
            icon={p.icon}
            iconEnd={p.iconEnd}
            title={preview ? PREVIEW_TITLE : p.title}
            disabled={preview}
            aria-label={preview ? previewLabel(p.label) : undefined}
          >
            {p.label}
          </Button>
        );
      })}
    </>
  );
}

function PageHead({ head }: { head: NonNullable<ScreenCfg['head']> }) {
  const preview = usePreview();
  const tabItems = arr(head.tabs).map((t, i) => ({ id: `t${i}`, label: str(t) }));
  const [tab, setTab] = useState(tabItems[0]?.id ?? '');
  return (
    <div className="r-page-head">
      <div className="r-page-head-text">
        {head.back ? (
          preview ? (
            <span
              className="r-back"
              aria-disabled="true"
              title={PREVIEW_TITLE}
              aria-label={previewLabel(str(head.back))}
            >
              <Icon name={icon('arrow-left')} size={14} />
              {str(head.back)}
            </span>
          ) : (
            <a className="r-back" href="#" onClick={(e) => e.preventDefault()}>
              <Icon name={icon('arrow-left')} size={14} />
              {str(head.back)}
            </a>
          )
        ) : null}
        <h1>{str(head.title)}</h1>
        {head.sub ? <span className="r-sub">{str(head.sub)}</span> : null}
      </div>
      <div className="r-page-head-actions">
        {tabItems.length ? (
          <Tabs items={tabItems} value={tab} onChange={setTab} label="View" />
        ) : null}
        <HeadActions items={head.actions} />
        {head.tip ? (
          <div role="tooltip" className="r-tip">
            {str(head.tip.text)}
            {head.tip.key ? <kbd>{str(head.tip.key)}</kbd> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Rows({ rows, gapDefault }: { rows: unknown; gapDefault: string }) {
  return (
    <>
      {arr(rows).map((row, ri) => {
        const o = Array.isArray(row) ? { blocks: row } : (row ?? {});
        const blocks = arr(o.blocks);
        const cols = str(
          o.cols,
          blocks.length > 1
            ? `repeat(${blocks.length}, minmax(0, 1fr))`
            : 'minmax(0, 1fr)',
        );
        const gap = str(o.gap, gapDefault);
        return (
          <div
            key={ri}
            className="r-row"
            style={{ gridTemplateColumns: cols, gap }}
          >
            {blocks.map((blk, bi) => {
              const stack: BlockCfg[] = Array.isArray(blk) ? blk : [blk];
              const span = Array.isArray(blk) ? 1 : Math.max(1, num(blk?.span, 1));
              return (
                <div
                  key={bi}
                  className="r-row-col"
                  style={{ gridColumn: `span ${span}`, gap }}
                >
                  {stack.map((sb, si) => (
                    <Block key={`${str(sb?.type, 'block')}-${si}`} b={sb} />
                  ))}
                </div>
              );
            })}
          </div>
        );
      })}
    </>
  );
}

function Drawer({ drawer }: { drawer: NonNullable<ScreenCfg['drawer']> }) {
  const preview = usePreview();
  const [open, setOpen] = useState(true);
  const panelRef = useRef<HTMLElement>(null);
  const reopenRef = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  const initialOpen = useRef(true);

  useEffect(() => {
    if (!open) {
      // Closing hands focus to the reopen button instead of dropping it
      // on <body>; the drawer screen stays reachable without a reload.
      if (wasOpen.current) reopenRef.current?.querySelector('button')?.focus();
      wasOpen.current = false;
      return undefined;
    }
    wasOpen.current = true;
    const isInitialOpen = initialOpen.current;
    initialOpen.current = false;
    const panel = panelRef.current;
    const focusables = () => Array.from(
      panel?.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      ) ?? [],
    ).filter((el) => !el.hasAttribute('disabled'));
    if (preview) {
      // Preview drawer is shown for inspection, not as a modal the user
      // asked for: on load it must not steal focus or trap Tab away from
      // the preview banner/nav. Only a deliberate reopen moves focus in,
      // and Tab can still leave freely (no trap, no Esc handler).
      if (!isInitialOpen) focusables()[0]?.focus();
      return undefined;
    }
    focusables()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
      if (e.key !== 'Tab') return;
      // aria-modal promises a trap: keep Tab inside the drawer.
      const els = focusables();
      if (!els.length) return;
      const first = els[0];
      const last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, preview]);

  if (!open) {
    return (
      <div className="r-drawer-reopen" ref={reopenRef}>
        <Button variant="outline" onClick={() => setOpen(true)}>
          {preview
            ? `Open ${str(drawer.title, 'drawer')} (preview)`
            : `Open ${str(drawer.title, 'drawer')}`}
        </Button>
      </div>
    );
  }
  const width = Math.max(320, num(drawer.w, 560));
  return (
    <>
      {preview ? null : (
        <div
          aria-hidden="true"
          className="r-drawer-scrim"
          onClick={() => setOpen(false)}
        />
      )}
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal={preview ? false : true}
        aria-label={preview
          ? previewLabel(str(drawer.title, 'Drawer'))
          : str(drawer.title, 'Drawer')}
        className="r-drawer"
        style={{ width: `min(${width}px, 100vw)` }}
      >
        <header className="r-drawer-head">
          <div className="r-drawer-head-text">
            <h2>{str(drawer.title)}</h2>
            <div className="r-drawer-sub">
              {Array.isArray(drawer.pill) && drawer.pill[0] ? (
                <StatusPill tone={pillTone(drawer.pill[1])}>
                  {str(drawer.pill[0])}
                </StatusPill>
              ) : null}
              {drawer.sub ? <span>{str(drawer.sub)}</span> : null}
            </div>
          </div>
          <IconButton
            icon={icon('x')}
            label={preview ? 'Close preview drawer' : 'Close (Esc)'}
            title={preview ? 'Close preview drawer' : 'Close  Esc'}
            variant="outline"
            size="sm"
            onClick={() => setOpen(false)}
          />
        </header>
        <div className="r-drawer-body">
          {arr(drawer.blocks).map((sb: BlockCfg, i: number) => (
            <Block key={`${str(sb?.type, 'block')}-${i}`} b={sb} />
          ))}
        </div>
        <footer className="r-drawer-foot">
          <span className="r-drawer-note">{str(drawer.note)}</span>
          <HeadActions items={drawer.actions} />
        </footer>
      </aside>
    </>
  );
}

function BareHeader({ cfg }: { cfg: ScreenCfg }) {
  const preview = usePreview();
  const bare = cfg.bare ?? {};
  const [logoOk, setLogoOk] = useState(true);
  return (
    <header className="r-bare-head">
      {logoOk ? (
        // Brand asset copied to apps/web/public/brand by the landing stream.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src="/brand/app-icon.svg"
          alt=""
          width={34}
          height={34}
          className="r-bare-logo"
          onError={() => setLogoOk(false)}
        />
      ) : null}
      <span className="r-bare-brand">Tectonic</span>
      {bare.step ? (
        <span className="r-bare-step">
          <span>{str(bare.step)}</span>
          <span className="r-bare-progress">
            <ProgressBar
              value={num(bare.pct)}
              size="sm"
              tone="lime"
              label="Setup progress"
            />
          </span>
        </span>
      ) : null}
      <span className="r-flex" />
      {bare.right ? (
        <Button
          variant="ghost"
          disabled={preview}
          title={preview ? PREVIEW_TITLE : undefined}
          aria-label={preview ? previewLabel(str(bare.right)) : undefined}
        >
          {str(bare.right)}
        </Button>
      ) : null}
    </header>
  );
}

function PosHeader({ cfg }: { cfg: ScreenCfg }) {
  const preview = usePreview();
  const pos = cfg.pos ?? {};
  const [logoOk, setLogoOk] = useState(true);
  return (
    <header className="r-pos-head">
      {logoOk ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src="/brand/app-icon.svg"
          alt=""
          width={34}
          height={34}
          className="r-bare-logo"
          onError={() => setLogoOk(false)}
        />
      ) : null}
      <span className="r-pos-title">
        <span className="r-pos-register">{str(pos.register)}</span>
        <span className="r-pos-store">{str(pos.store)}</span>
      </span>
      <span className="r-flex" />
      {arr(pos.chips).map((p, i) => (
        <StatusPill key={i} tone={pillTone(p?.tone)} icon={icon(p?.i)}>
          {str(p?.t)}
        </StatusPill>
      ))}
      {pos.cashier ? <Avatar name={str(pos.cashier)} size={36} tone="lime" /> : null}
      <IconButton
        icon={icon('more')}
        label={preview ? previewLabel('Register menu') : 'Register menu'}
        title={preview ? PREVIEW_TITLE : undefined}
        variant="outline"
        disabled={preview}
      />
    </header>
  );
}

export interface PageProps {
  cfg: ScreenCfg;
  /**
   * Later-module design preview: sample data that cannot save. The drawer
   * renders open but non-modal (no auto-focus or Tab trap on load) and
   * inert action controls render disabled with a preview label. Default
   * false keeps normal behaviour for real screens and /dev/screens.
   */
  preview?: boolean;
}

/**
 * Render a whole ScreenCfg (P_Page). The `app` shell (sidebar + topbar) is
 * owned by apps/web, so Page renders the content column only; `bare`
 * (onboarding) and `pos` (register) headers are presentational, per design.
 * A cfg drawer renders open over the page and can be closed locally.
 */
export function Page({ cfg, preview = false }: PageProps) {
  const c: ScreenCfg = cfg && typeof cfg === 'object' ? cfg : { rows: [] };
  const shell = c.shell === 'bare' || c.shell === 'pos' ? c.shell : 'app';
  const maxW = c.maxW != null
    ? (typeof c.maxW === 'number' ? `${c.maxW}px` : str(c.maxW))
    : undefined;
  const main = (
    <main
      className="r-main"
      data-preview={preview || undefined}
      style={{
        maxWidth: maxW,
        padding: str(c.pad, shell === 'pos' ? '16px 20px' : '24px'),
      }}
    >
      {c.head ? <PageHead head={c.head} /> : null}
      <Rows rows={c.rows} gapDefault="16px" />
    </main>
  );

  const body = shell === 'app' && !c.drawer ? main : (
    <div
      className={`r-page r-page-${shell}`}
      data-preview={preview || undefined}
    >
      {shell === 'bare' ? <BareHeader cfg={c} /> : null}
      {shell === 'pos' ? <PosHeader cfg={c} /> : null}
      {main}
      {c.drawer ? <Drawer drawer={c.drawer} /> : null}
    </div>
  );
  return (
    <PreviewContext.Provider value={preview}>{body}</PreviewContext.Provider>
  );
}
