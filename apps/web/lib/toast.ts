/**
 * App-wide toasts. Any client code calls toast(...); the Toaster mounted in
 * Shell listens for the event and renders the stack. No context needed, so
 * server-rendered pages' small client islands can use it too.
 */
export type ToastTone = 'default' | 'positive' | 'danger';
export interface ToastInput {
  title: string;
  body?: string;
  tone?: ToastTone;
  /** One action button, e.g. Undo. Runs once, then the toast closes. */
  action?: { label: string; run: () => void | Promise<void> };
  /** Milliseconds on screen; 0 keeps it until closed. Default 5000 (8000 with an action). */
  duration?: number;
}
export interface ToastItem extends ToastInput { id: number }

export const TOAST_EVENT = 'tectonic:toast';
let next = 1;

export function toast(t: ToastInput | string): number {
  const item: ToastItem = typeof t === 'string' ? { id: next++, title: t } : { ...t, id: next++ };
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<ToastItem>(TOAST_EVENT, { detail: item }));
  return item.id;
}
toast.success = (title: string, rest: Omit<ToastInput, 'title' | 'tone'> = {}) => toast({ ...rest, title, tone: 'positive' });
toast.error = (title: string, rest: Omit<ToastInput, 'title' | 'tone'> = {}) => toast({ ...rest, title, tone: 'danger' });

export const TOAST_PROMISE_EVENT = 'tectonic:toast-promise';
export interface ToastPromise<T> {
  promise: Promise<T>;
  loading: string;
  success: string | ((v: T) => string);
  error: string | ((e: any) => string);
}
/** One toast that morphs from "working…" to done or failed. Returns the promise. */
toast.promise = <T,>(promise: Promise<T>, msgs: Omit<ToastPromise<T>, 'promise'>): Promise<T> => {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(TOAST_PROMISE_EVENT, { detail: { ...msgs, promise } }));
  return promise;
};
