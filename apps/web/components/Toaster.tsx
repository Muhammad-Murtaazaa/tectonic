'use client';
import { CircleAlert, CircleCheck, Info, LoaderCircle, Undo2 } from 'lucide-react';
import { Toaster as SileoToaster, sileo } from 'sileo';
import { useEffect, useState } from 'react';
import { TOAST_EVENT, TOAST_PROMISE_EVENT, type ToastItem, type ToastPromise } from '../lib/toast';

/**
 * App-wide toasts rendered by Sileo (gooey SVG morphing, spring physics),
 * bottom-right. Callers keep using lib/toast; this bridges its events to
 * Sileo so the rest of the app never imports the library directly.
 */
const STYLES = { title: 'tx-toast-title', description: 'tx-toast-desc', badge: 'tx-toast-badge', button: 'tx-toast-btn' };
const ICON = {
  success: <CircleCheck size={15} strokeWidth={2.2} />,
  error: <CircleAlert size={15} strokeWidth={2.2} />,
  info: <Info size={15} strokeWidth={2.2} />,
  action: <Undo2 size={15} strokeWidth={2.2} />,
  loading: <LoaderCircle size={15} strokeWidth={2.2} className="tx-spin" />,
};

export default function Toaster() {
  // Sileo paints its SVG with a literal colour, so the token is resolved at
  // runtime (SVG fill attributes can't read var()).
  const [fill, setFill] = useState('#1c1c1c');

  useEffect(() => {
    const read = () => {
      const css = getComputedStyle(document.documentElement);
      const light = document.documentElement.dataset.theme === 'light';
      const v = css.getPropertyValue(light ? '--inverse' : '--surface-strong').trim();
      if (v) setFill(v);
    };
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  }, []);

  useEffect(() => {
    const on = (e: Event) => {
      const t = (e as CustomEvent<ToastItem>).detail;
      const duration = t.duration === 0 ? null : t.duration ?? (t.action ? 8000 : 4500);
      const kind = t.tone === 'danger' ? 'error' : t.action ? 'action' : t.tone === 'positive' ? 'success' : 'info';
      let id = '';
      const opts = {
        title: t.title,
        description: t.body,
        duration,
        icon: ICON[kind],
        styles: STYLES,
        button: t.action ? { title: t.action.label, onClick: () => { sileo.dismiss(id); void t.action!.run(); } } : undefined,
      };
      id = kind === 'error' ? sileo.error(opts) : kind === 'action' ? sileo.action(opts) : kind === 'success' ? sileo.success(opts) : sileo.info(opts);
    };
    const onPromise = (e: Event) => {
      const p = (e as CustomEvent<ToastPromise<unknown>>).detail;
      const text = (m: string | ((x: any) => string), x: unknown) => (typeof m === 'function' ? m(x) : m);
      sileo.promise(p.promise, {
        loading: { title: p.loading, icon: ICON.loading, styles: STYLES },
        success: (v) => ({ title: text(p.success, v), icon: ICON.success, styles: STYLES }),
        error: (err: any) => ({ title: text(p.error, err), description: err?.message, icon: ICON.error, styles: STYLES }),
      }).catch(() => { /* the caller handles the failure; the toast already shows it */ });
    };
    window.addEventListener(TOAST_EVENT, on);
    window.addEventListener(TOAST_PROMISE_EVENT, onPromise);
    return () => { window.removeEventListener(TOAST_EVENT, on); window.removeEventListener(TOAST_PROMISE_EVENT, onPromise); };
  }, []);

  // Sileo's "light" theme is the one with light text on a dark body.
  return <SileoToaster position="bottom-right" theme="light" offset={{ bottom: 20, right: 20 }} options={{ fill, roundness: 18 }} />;
}
