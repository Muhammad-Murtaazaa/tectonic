'use client';
import { Check, CircleAlert, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { TOAST_EVENT, type ToastItem } from '../lib/toast';
import s from './workspace.module.css';

/** Bottom-centre toast stack. Hover pauses the timer; at most four show. */
export default function Toaster() {
  const [items, setItems] = useState<(ToastItem & { leaving?: boolean })[]>([]);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const close = (id: number) => {
    const t = timers.current.get(id); if (t) clearTimeout(t); timers.current.delete(id);
    setItems((xs) => xs.map((x) => (x.id === id ? { ...x, leaving: true } : x)));
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 180);
  };
  const arm = (it: ToastItem) => {
    const ms = it.duration ?? (it.action ? 8000 : 5000);
    if (ms > 0) timers.current.set(it.id, setTimeout(() => close(it.id), ms));
  };

  useEffect(() => {
    const on = (e: Event) => {
      const it = (e as CustomEvent<ToastItem>).detail;
      setItems((xs) => [...xs.slice(-3), it]);
      arm(it);
    };
    window.addEventListener(TOAST_EVENT, on);
    return () => window.removeEventListener(TOAST_EVENT, on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={s.toasts} role="region" aria-label="Messages" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`${s.toast} ${t.leaving ? s.toastOut : ''}`} data-tone={t.tone || 'default'}
          onMouseEnter={() => { const x = timers.current.get(t.id); if (x) clearTimeout(x); }}
          onMouseLeave={() => arm({ ...t, duration: 2500 })}>
          <span className={s.toastIcon} aria-hidden>
            {t.tone === 'danger' ? <CircleAlert size={16} /> : <Check size={16} />}
          </span>
          <div className={s.toastText}><strong>{t.title}</strong>{t.body && <span>{t.body}</span>}</div>
          {t.action && (
            <button type="button" className={s.toastAction}
              onClick={async () => { const a = t.action!; close(t.id); await a.run(); }}>{t.action.label}</button>
          )}
          <button type="button" className={s.toastClose} aria-label="Dismiss" onClick={() => close(t.id)}><X size={14} /></button>
        </div>
      ))}
    </div>
  );
}
