'use client';
/**
 * Blobby agent mode: separate from the chat panel. Open it (top bar button, Ctrl/⌘ + .) and the screen edge
 * lights up. Give Blobby a task or a question and watch him do it with his own cursor: he opens pages,
 * reads rows, fills in forms and asks the agent, then shows the answer in place.
 *
 * Safety: plans (lib/agent-tasks.ts) only navigate, point, highlight, fill in and ask. Saving a form or
 * approving a drafted card is always the owner's click.
 */
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowUpRight, Check, CornerDownLeft, LoaderCircle, Square, X } from 'lucide-react';
import { Blobby, BlobbyIcon, type BlobbyHandle, type BlobbyMood } from '@tectonic/ui';
import { act, postJson } from '../lib/api';
import { normaliseCard, parseReply, type ActionCard, type Row } from '../lib/agent-reply';
import { AGENT_SUGGESTIONS, planTask, type Plan } from '../lib/agent-tasks';
import s from './blobby-agent.module.css';

type Box = { top: number; left: number; width: number; height: number };
type Answer = { headline: string; stat?: string; rows: Row[]; cards: ActionCard[]; note?: string };

export const AGENT_MODE_EVENT = 'tectonic:agent-mode';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
const boxOf = (el: Element): Box => { const r = el.getBoundingClientRect(); return { top: r.top, left: r.left, width: r.width, height: r.height }; };

/** Type into a React-controlled input the way a person would, one character at a time. */
async function typeInto(el: HTMLInputElement | HTMLTextAreaElement, text: string, alive: () => boolean) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  el.focus();
  for (let i = 1; i <= text.length && alive(); i++) {
    setter?.call(el, text.slice(0, i));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(reduced() ? 0 : 38);
  }
}

export default function BlobbyAgent({ slug, canAct }: { slug: string; canAct: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'running' | 'done'>('idle');
  const [task, setTask] = useState('');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [say, setSay] = useState('What should I do?');
  const [mood, setMood] = useState<BlobbyMood>('idle');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number; on: boolean; clicking: boolean }>({ x: 0, y: 0, on: false, clicking: false });
  const [focus, setFocus] = useState<Box | null>(null);
  const [rows, setRows] = useState<Box[]>([]);
  const runId = useRef(0);
  const focusEl = useRef<Element | null>(null);
  const rowEls = useRef<Element[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const blobby = useRef<BlobbyHandle>(null);

  // open: top bar button / dock button (custom event) or Ctrl/⌘ + .
  useEffect(() => {
    const onOpen = () => setOpen(true);
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '.') { e.preventDefault(); setOpen((o) => !o); }
    };
    window.addEventListener(AGENT_MODE_EVENT, onOpen);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener(AGENT_MODE_EVENT, onOpen); window.removeEventListener('keydown', onKey); };
  }, []);
  useEffect(() => { if (open && phase !== 'running') setTimeout(() => inputRef.current?.focus(), 50); }, [open, phase]);

  // highlight boxes follow their elements through scrolling and layout changes
  useEffect(() => {
    if (!open) return;
    let raf = 0;
    const tick = () => {
      if (focusEl.current) setFocus(focusEl.current.isConnected ? boxOf(focusEl.current) : null);
      if (rowEls.current.length) setRows(rowEls.current.filter((e) => e.isConnected).map(boxOf));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open]);

  const clearMarks = () => { focusEl.current = null; rowEls.current = []; setFocus(null); setRows([]); };

  const stop = useCallback((msg = 'Stopped. Nothing was changed.') => {
    runId.current++;
    setPhase((p) => (p === 'running' ? 'done' : p));
    setSay(msg); setMood('idle'); setCursor((c) => ({ ...c, on: false }));
  }, []);
  const close = useCallback(() => {
    runId.current++;
    setOpen(false); setPhase('idle'); setPlan(null); setAnswer(null); setTask(''); setSay('What should I do?');
    setMood('idle'); setCursor((c) => ({ ...c, on: false })); clearMarks();
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (phase === 'running') stop(); else close(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, phase, stop, close]);

  /* -------- cursor moves -------- */
  const moveTo = useCallback(async (el: Element, alive: () => boolean) => {
    const r0 = el.getBoundingClientRect();
    if (r0.top < 60 || r0.bottom > window.innerHeight - 160) { el.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' }); await sleep(350); }
    if (!alive()) return;
    const r = el.getBoundingClientRect();
    setCursor({ x: r.left + Math.min(r.width / 2, 48), y: r.top + r.height / 2, on: true, clicking: false });
    focusEl.current = el;
    await sleep(reduced() ? 60 : 700);
  }, []);
  const clickFx = useCallback(async () => {
    setCursor((c) => ({ ...c, clicking: true })); await sleep(reduced() ? 0 : 260); setCursor((c) => ({ ...c, clicking: false }));
  }, []);
  const waitFor = useCallback(async <T,>(fn: () => T | null | undefined | false, alive: () => boolean, ms = 8000): Promise<T | null> => {
    const end = Date.now() + ms;
    while (Date.now() < end && alive()) { const v = fn(); if (v) return v as T; await sleep(80); }
    return null;
  }, []);

  /* -------- play a plan -------- */
  const run = useCallback(async (text: string) => {
    const t = text.trim(); if (!t) return;
    const id = ++runId.current; const alive = () => runId.current === id;
    const p = planTask(t, slug);
    setPlan(p); setAnswer(null); setPhase('running'); setStepIdx(0); setMood('thinking'); clearMarks();
    setSay('Planning…'); await sleep(reduced() ? 0 : 500);
    const start = document.querySelector('[data-agent-origin]') ?? null;
    if (start) { const r = start.getBoundingClientRect(); setCursor({ x: r.left + r.width / 2, y: r.top + r.height / 2, on: true, clicking: false }); await sleep(50); }
    else setCursor({ x: window.innerWidth / 2, y: window.innerHeight - 140, on: true, clicking: false });
    setMood('working');
    try {
      for (let i = 0; i < p.steps.length; i++) {
        if (!alive()) return;
        const st = p.steps[i]; setStepIdx(i); setSay(st.say);
        if (st.t === 'go') {
          if (window.location.pathname === st.path) continue;
          const link = [...document.querySelectorAll(`a[href="${st.path}"]`)].find(visible);
          if (link) { rowEls.current = []; await moveTo(link, alive); await clickFx(); if (!alive()) return; (link as HTMLElement).click(); }
          else router.push(st.path);
          await waitFor(() => window.location.pathname === st.path, alive);
          await waitFor(() => document.querySelector('main h1, main table, main section'), alive, 4000);
          focusEl.current = null; await sleep(reduced() ? 0 : 450);
        } else if (st.t === 'point') {
          const el = await waitFor(() => [...document.querySelectorAll(st.sel)].find(visible), alive, 4000);
          if (el) { await moveTo(el, alive); await sleep(reduced() ? 0 : 500); }
        } else if (st.t === 'click') {
          const el = await waitFor(() => st.sel
            ? [...document.querySelectorAll(st.sel)].find(visible)
            : [...document.querySelectorAll('main button, main a, [role=dialog] button')].find((b) => visible(b) && b.textContent?.trim() === st.text), alive, 5000);
          if (el) { await moveTo(el, alive); await clickFx(); if (!alive()) return; (el as HTMLElement).click(); await sleep(reduced() ? 50 : 500); }
        } else if (st.t === 'type') {
          const el = await waitFor(() => [...document.querySelectorAll<HTMLInputElement>(st.sel)].find(visible), alive, 5000);
          if (el) { await moveTo(el, alive); await clickFx(); await typeInto(el, st.text, alive); await sleep(reduced() ? 0 : 250); }
        } else if (st.t === 'rows') {
          const els = await waitFor(() => { const all = [...document.querySelectorAll(st.sel)].filter(visible); return all.length ? all : null; }, alive, 5000);
          if (els) {
            focusEl.current = null;
            for (const el of els.slice(0, st.n)) {
              if (!alive()) return;
              const r = el.getBoundingClientRect();
              setCursor({ x: r.left + 40, y: r.top + r.height / 2, on: true, clicking: false });
              rowEls.current = [...rowEls.current, el];
              await sleep(reduced() ? 0 : 170);
            }
            await sleep(reduced() ? 0 : 400);
          }
        } else if (st.t === 'ask') {
          setMood('thinking');
          const d: any = await postJson('/api/agent/chat', { message: st.q, pageContext: window.location.pathname, context: { tenant: slug, path: window.location.pathname } });
          if (!alive()) return;
          const parsed = parseReply(slug, String(d?.text ?? d?.reply ?? ''), d?.citations ?? []);
          const cards = (d?.actionCards ?? []).map(normaliseCard);
          setAnswer({ ...parsed, cards });
          setMood(cards.length ? 'talking' : 'happy');
          setSay(cards.length ? 'I drafted this for you. Approve it, or say not now.' : 'Here is what I found.');
          const first = parsed.rows.find((r) => r.href);
          if (st.follow && first?.href) {
            setSay(`Opening ${first.title}`);
            const link = [...document.querySelectorAll(`a[href="${first.href}"]`)].find(visible);
            if (link) { await moveTo(link, alive); await clickFx(); (link as HTMLElement).click(); } else router.push(first.href);
            await waitFor(() => window.location.pathname === first.href, alive);
            setSay('Here is what I found.');
          }
        } else if (st.t === 'done') {
          setSay(st.say);
        }
      }
      if (!alive()) return;
      setPhase('done'); setMood((m) => (m === 'talking' ? m : 'success'));
      if (!p.steps.some((x) => x.t === 'ask')) blobby.current?.trick('nod');
      setCursor((c) => ({ ...c, on: false }));
      setTimeout(() => { if (runId.current === id) { focusEl.current = null; setFocus(null); } }, 2500);
    } catch (e: any) {
      if (!alive()) return;
      setPhase('done'); setMood('sad'); setCursor((c) => ({ ...c, on: false }));
      setSay(`I got stuck (${e?.message ?? 'something failed'}). Nothing was changed.`);
    }
  }, [clickFx, moveTo, router, slug, waitFor]);

  async function decide(card: ActionCard, approve: boolean) {
    const patch = (p: Partial<ActionCard>) => setAnswer((a) => a && ({ ...a, cards: a.cards.map((c) => (c.id === card.id ? { ...c, ...p } : c)) }));
    patch({ busy: true, error: undefined });
    try {
      await act(approve ? 'agent.approveAction' : 'agent.rejectAction', { id: card.id, actionCardId: card.id });
      patch({ busy: false, status: approve ? 'approved' : 'rejected' });
      if (approve) { blobby.current?.trick('backflip'); setMood('success'); setSay('Done. It is in your records.'); router.refresh(); }
      else { blobby.current?.trick('no'); setMood('idle'); setSay('Okay, nothing changed.'); }
    } catch (e: any) {
      patch({ busy: false, error: e?.message ?? 'That did not go through.' }); setMood('sad');
    }
  }

  if (!open) return null;
  const running = phase === 'running';
  const submit = () => { if (!running && task.trim()) { void run(task); setTask(''); } };

  return (
    <>
      <div className={`${s.glow} ${running ? s.glowFast : ''}`} aria-hidden />
      {running && <div className={s.shield} aria-hidden onClick={(e) => e.stopPropagation()} />}
      {rows.map((b, i) => <div key={i} className={s.rowMark} style={{ top: b.top, left: b.left, width: b.width, height: b.height } as CSSProperties} aria-hidden />)}
      {focus && <div className={s.focus} style={{ top: focus.top - 4, left: focus.left - 4, width: focus.width + 8, height: focus.height + 8 }} aria-hidden />}
      <div className={`${s.cursor} ${cursor.on ? s.cursorOn : ''} ${cursor.clicking ? s.clicking : ''}`}
        style={{ transform: `translate(${cursor.x}px, ${cursor.y}px)` }} aria-hidden>
        <svg viewBox="0 0 24 24" className={s.arrow}><path d="M3 2l7.5 19 2.6-7.9L21 10.6z" /></svg>
        <span className={s.ripple} />
        <span className={s.tag}><BlobbyIcon mood={mood} size={18} />{say}</span>
      </div>

      <section className={`${s.pill} ${answer ? s.pillTall : ''} ${running ? s.pillBusy : ''}`} role="dialog" aria-label="Blobby agent" aria-modal="false">
        <div className={s.head}>
          <span data-agent-origin><Blobby ref={blobby} size={42} mood={mood} decorative sleepAfterMs={null} /></span>
          <div className={s.headText}>
            <div className={s.title}>{plan?.title ?? 'Blobby agent'}</div>
            <div className={s.say} role="status">{running && <LoaderCircle size={13} className={s.spin} aria-hidden />}{say}</div>
            {plan && (
              <ol className={s.dots} aria-label={`Step ${Math.min(stepIdx + 1, plan.steps.length)} of ${plan.steps.length}`}>
                {plan.steps.map((_, i) => <li key={i} className={i < stepIdx || phase === 'done' ? s.dotDone : i === stepIdx ? s.dotNow : ''} />)}
              </ol>
            )}
          </div>
          {running
            ? <button type="button" className={s.stop} onClick={() => stop()}><Square size={12} fill="currentColor" aria-hidden /> Stop</button>
            : <button type="button" className={s.x} onClick={close} aria-label="Close Blobby agent (Esc)"><X size={18} strokeWidth={1.75} /></button>}
        </div>

        {answer && (
          <div className={s.answer}>
            <p className={s.headline}>{answer.headline}</p>
            {answer.stat && <div className={s.stat}>{answer.stat}</div>}
            {answer.rows.length > 0 && (
              <ul className={s.rows}>
                {answer.rows.slice(0, 4).map((r, i) => (
                  <li key={i}>
                    <button type="button" className={s.row} disabled={!r.href} onClick={() => r.href && router.push(r.href)}>
                      <b>{r.title}</b>{r.code && <small>{r.code}</small>}
                      {r.amount && <span className={s.amt}>{r.amount}</span>}
                      {r.href && <ArrowUpRight size={14} aria-hidden />}
                    </button>
                  </li>
                ))}
                {answer.rows.length > 4 && <li className={s.more}>and {answer.rows.length - 4} more</li>}
              </ul>
            )}
            {answer.cards.map((c) => (
              <div key={c.id} className={s.card}>
                <b>{c.title}</b>{c.text && <p>{c.text}</p>}
                {c.status === 'pending' ? (canAct ? (
                  <div className={s.cardBtns}>
                    <button type="button" className={s.approve} disabled={c.busy} onClick={() => decide(c, true)}>
                      {c.busy ? <LoaderCircle size={14} className={s.spin} aria-hidden /> : <Check size={14} strokeWidth={2.25} aria-hidden />} Approve
                    </button>
                    <button type="button" className={s.reject} disabled={c.busy} onClick={() => decide(c, false)}>Not now</button>
                  </div>
                ) : <p>The owner approves this card.</p>) : (
                  <div className={s.result}>{c.status === 'approved' ? <><Check size={14} strokeWidth={2.5} aria-hidden /> Approved. It is in your records.</> : 'Dismissed. Nothing changed.'}</div>
                )}
                {c.error && <div role="alert" className={s.err}>{c.error}</div>}
              </div>
            ))}
          </div>
        )}

        {!running && (
          <>
            <form className={s.ask} onSubmit={(e) => { e.preventDefault(); submit(); }}>
              <input ref={inputRef} value={task} onChange={(e) => setTask(e.target.value)} aria-label="Give Blobby a task or ask anything"
                placeholder={phase === 'done' ? 'Give Blobby another task…' : 'Give Blobby a task or ask anything…'} />
              <button type="submit" className={s.go} disabled={!task.trim()} aria-label="Start"><CornerDownLeft size={15} strokeWidth={2.25} /></button>
            </form>
            {phase === 'idle' && (
              <div className={s.sugg} aria-label="Try">
                {AGENT_SUGGESTIONS.map((q) => <button key={q} type="button" onClick={() => void run(q)}>{q}</button>)}
              </div>
            )}
          </>
        )}
        <p className={s.fine}>Blobby opens, reads and fills in. Saving and approving stay with you · Esc to {running ? 'stop' : 'close'}</p>
      </section>
    </>
  );
}
