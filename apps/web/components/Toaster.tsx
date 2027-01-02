'use client';
import { Toaster as SileoToaster, sileo } from 'sileo';
import { useEffect, useState } from 'react';
import { TOAST_EVENT, TOAST_PROMISE_EVENT, type ToastItem, type ToastPromise } from '../lib/toast';

/**
 * App-wide toasts rendered by Sileo (gooey SVG morphing, spring physics).
 * Callers keep using lib/toast; this bridges its event to Sileo so the rest
 * of the app never imports the library directly.
 */
export default function Toaster() {
  // Dark glass toasts in both themes: the raised surface in dark mode, the
  // inverse ink in light mode. Sileo paints its SVG with a literal colour, so
  // the token is resolved at runtime (SVG fill attributes can't read var()).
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
      let id = '';
      const opts = {
        title: t.title,
        description: t.body,
        duration,
        button: t.action ? { title: t.action.label, onClick: () => { sileo.dismiss(id); void t.action!.run(); } } : undefined,
      };
      id = t.tone === 'danger' ? sileo.error(opts)
        : t.action ? sileo.action(opts)
        : t.tone === 'positive' ? sileo.success(opts)
        : sileo.info(opts);
    };
    const onPromise = (e: Event) => {
      const p = (e as CustomEvent<ToastPromise<unknown>>).detail;
      const text = (m: string | ((x: any) => string), x: unknown) => (typeof m === 'function' ? m(x) : m);
      sileo.promise(p.promise, {
        loading: { title: p.loading },
        success: (v) => ({ title: text(p.success, v) }),
        error: (err: any) => ({ title: text(p.error, err), description: err?.message }),
      }).catch(() => { /* the caller handles the failure; the toast already shows it */ });
    };
    window.addEventListener(TOAST_EVENT, on);
    window.addEventListener(TOAST_PROMISE_EVENT, onPromise);
    return () => { window.removeEventListener(TOAST_EVENT, on); window.removeEventListener(TOAST_PROMISE_EVENT, onPromise); };
  }, []);

  // Sileo's "light" theme is the one with light text on a dark body.
  return <SileoToaster position="bottom-center" theme="light" offset={{ bottom: 20 }} options={{ fill, roundness: 16 }} />;
}
