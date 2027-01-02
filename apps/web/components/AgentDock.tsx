'use client';
/**
 * The Tectonic agent panel, with Blobby as the agent.
 *
 * Not a plain chat: Blobby reacts to what the agent is doing, the agent "thinks" in visible steps,
 * answers come back as a headline, a big number or clickable record rows (from the reply's citations),
 * drafted actions are rich cards you approve in place, and every answer offers the next useful step.
 * Voice input uses the browser's speech recognition where available (English or Urdu).
 */
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight, BellRing, Check, ChevronRight, ListChecks, LoaderCircle, Maximize2, Mic, MicOff,
  Minimize2, MousePointerClick, Send, Sparkles, Truck, X,
} from 'lucide-react';
import { Blobby, BlobbyIcon, type BlobbyHandle, type BlobbyMood } from '@tectonic/ui';
import { act, postJson } from '../lib/api';
import {
  BRIEFING, STARTERS, TOOL_LABEL, followUpsFor, normaliseCard, openFor, parseReply, thinkingSteps,
  type ActionCard, type AgentMsg, type Msg,
} from '../lib/agent-reply';
import s from './agent-dock.module.css';

const money = (minor?: number) => minor == null ? '' : `PKR ${(minor / 100).toLocaleString('en-PK', { maximumFractionDigits: 0 })}`;
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Reveals text quickly, like Blobby is saying it. Screen readers get the whole text at once. */
function Typed({ text, onDone }: { text: string; onDone?: () => void }) {
  const [n, setN] = useState(() => (reducedMotion() ? text.length : 0));
  useEffect(() => {
    if (n >= text.length) { onDone?.(); return; }
    const step = Math.max(1, Math.round(text.length / 40));
    const t = setTimeout(() => setN((x) => Math.min(text.length, x + step)), 16);
    return () => clearTimeout(t);
  }, [n, text, onDone]);
  return <><span aria-hidden="true">{text.slice(0, n)}{n < text.length && <span className={s.caret} />}</span><span className={s.srOnly}>{text}</span></>;
}

const KIND_ICON: Record<string, typeof Truck> = { draft_po: Truck, draft_invoice_reminder: BellRing, create_task: ListChecks };

/* ---------------- the panel ---------------- */

export default function AgentDock({ slug, path, canAct, initialAsk, modKey, onClose }: {
  slug: string; path: string; canAct: boolean; initialAsk?: string; modKey: string; onClose: () => void;
}) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [thinking, setThinking] = useState<{ steps: string[]; at: number } | null>(null);
  const [status, setStatus] = useState('Ready when you are');
  const [mood, setMood] = useState<BlobbyMood>('idle');
  const [wide, setWide] = useState(false);
  const [listening, setListening] = useState(false);
  const blobby = useRef<BlobbyHandle>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const conversationId = useRef<string | undefined>(undefined);
  const idRef = useRef(0);
  const moodTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const recog = useRef<any>(null);
  const nextId = () => ++idRef.current;

  const module = path.split('/')[2] ?? '';
  const where = module ? module[0].toUpperCase() + module.slice(1) : 'Workspace';
  const starters = STARTERS[module] ?? STARTERS.default;

  const showMood = useCallback((m: BlobbyMood, ms = 3200) => {
    setMood(m); clearTimeout(moodTimer.current);
    moodTimer.current = setTimeout(() => { setMood('idle'); setStatus('Ready when you are'); }, ms);
  }, []);
  useEffect(() => () => clearTimeout(moodTimer.current), []);
  useEffect(() => {
    composerRef.current?.focus();
    const t = setTimeout(() => blobby.current?.trick('boing'), 250);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => { bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight, behavior: reducedMotion() ? 'auto' : 'smooth' }); }, [msgs, thinking]);

  // Anything already waiting for approval shows up first.
  useEffect(() => {
    if (!canAct) return;
    let live = true;
    act('agent.pendingActions', {}).then((d: any) => {
      const rows: any[] = Array.isArray(d) ? d : d?.actionCards ?? d?.cards ?? [];
      if (live && rows.length) setMsgs((m) => [...m, {
        from: 'agent', id: nextId(), headline: `${rows.length} action${rows.length === 1 ? ' is' : 's are'} waiting for your approval.`,
        rows: [], tools: [], cards: rows.map(normaliseCard), followUps: [],
      }]);
    }).catch(() => { /* agent not live yet */ });
    return () => { live = false; };
  }, [canAct]);

  // One question to the agent. `section` labels briefing answers; `silent` skips the user bubble.
  const ask = useCallback(async (text: string, opts: { section?: string; silent?: boolean } = {}) => {
    const message = text.trim();
    if (!message) return;
    if (!opts.silent) setMsgs((m) => [...m, { from: 'user', id: nextId(), text: message }]);
    const steps = thinkingSteps(message);
    setThinking({ steps, at: Date.now() });
    setMood('thinking'); setStatus(`${steps[1]}…`);
    const started = Date.now();
    try {
      const d: any = await postJson('/api/agent/chat', {
        message, conversationId: conversationId.current, pageContext: path, context: { tenant: slug, path },
      });
      // Give Blobby a beat to think: answers that arrive instantly feel like canned text.
      const wait = Math.max(0, 900 - (Date.now() - started));
      if (wait && !reducedMotion()) { setMood('working'); await new Promise((r) => setTimeout(r, wait)); }
      if (d?.conversationId) conversationId.current = d.conversationId;
      const tools: string[] = (d?.toolsUsed ?? []).filter((t: string) => TOOL_LABEL[t]);
      const cards = (d?.actionCards ?? d?.cards ?? []).map(normaliseCard);
      const reply = String(d?.text ?? d?.reply ?? d?.message ?? 'I have finished.');
      const parsed = parseReply(slug, reply, d?.citations ?? []);
      setMsgs((m) => [...m, {
        from: 'agent', id: nextId(), section: opts.section, ...parsed, tools, cards,
        followUps: opts.section ? [] : followUpsFor(tools, message), open: openFor(slug, tools, message),
      }]);
      if (cards.length) { setStatus('Drafted a card for you'); showMood('talking'); }
      else { setStatus(tools.length ? 'Found it' : 'Here to help'); showMood(parsed.rows.length || parsed.stat ? 'happy' : 'talking'); }
    } catch (e: any) {
      setMsgs((m) => [...m, {
        from: 'agent', id: nextId(), error: true, rows: [], tools: [], cards: [], followUps: [message],
        headline: `I could not reach the agent just now (${e?.message ?? 'request failed'}). Nothing was changed. Try again in a moment.`,
      }]);
      setStatus('Something went wrong'); showMood('sad', 4500);
    } finally {
      setThinking(null);
    }
  }, [path, showMood, slug]);

  const send = useCallback(async (text: string) => {
    if (busy || !text.trim()) return;
    setDraft(''); setBusy(true);
    await ask(text);
    setBusy(false);
  }, [ask, busy]);

  const briefing = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setMsgs((m) => [...m, { from: 'user', id: nextId(), text: "Give me today's briefing" }]);
    for (const b of BRIEFING) await ask(b.q, { section: b.section, silent: true });
    setMsgs((m) => [...m, {
      from: 'agent', id: nextId(), headline: 'That is today. Want me to act on any of it?', rows: [], tools: [], cards: [],
      followUps: ['Remind the most overdue customer', 'Draft a PO for low stock'],
    }]);
    blobby.current?.trick('nod');
    setBusy(false);
  }, [ask, busy]);

  const askedRef = useRef(false);
  useEffect(() => {
    if (initialAsk && !askedRef.current) { askedRef.current = true; void send(initialAsk); }
  }, [initialAsk, send]);

  async function decide(msgId: number, card: ActionCard, approve: boolean) {
    const patch = (p: Partial<ActionCard>) => setMsgs((m) => m.map((msg) => msg.from !== 'agent' || msg.id !== msgId ? msg : {
      ...msg, cards: msg.cards.map((c) => (c.id === card.id ? { ...c, ...p } : c)),
    }));
    patch({ busy: true, busyAction: approve ? 'approve' : 'reject', error: undefined });
    try {
      await act(approve ? 'agent.approveAction' : 'agent.rejectAction', { id: card.id, actionCardId: card.id });
      patch({ busy: false, busyAction: undefined, status: approve ? 'approved' : 'rejected' });
      if (approve) { blobby.current?.trick('backflip'); setStatus('Done. It is in your records'); showMood('success'); }
      else { blobby.current?.trick('no'); setStatus('Okay, nothing changed'); }
    } catch (e: any) {
      patch({ busy: false, busyAction: undefined, error: e?.message ?? 'That did not go through. Try again.' });
      showMood('sad', 4500);
    }
  }

  // Voice: browser speech recognition, in the page's language.
  const SpeechRec = useMemo(() => (typeof window === 'undefined' ? null : (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition ?? null), []);
  function toggleMic() {
    if (!SpeechRec) return;
    if (listening) { recog.current?.stop(); return; }
    const r = new SpeechRec();
    r.lang = document.documentElement.lang === 'ur' ? 'ur-PK' : 'en-PK';
    r.interimResults = true;
    r.onresult = (e: any) => {
      const text = Array.from(e.results).map((x: any) => x[0].transcript).join(' ');
      setDraft(text);
      if (e.results[e.results.length - 1].isFinal) { r.stop(); void send(text); }
    };
    r.onend = () => { setListening(false); setMood('idle'); setStatus('Ready when you are'); };
    r.onerror = () => { setListening(false); setStatus('I could not hear that. Try typing instead.'); };
    recog.current = r;
    r.start(); setListening(true); setMood('happy'); setStatus('Listening…');
  }
  useEffect(() => () => recog.current?.stop(), []);

  const shownMood: BlobbyMood = listening ? 'happy' : mood;
  const empty = msgs.length === 0;

  return (
    <aside className={`${s.dock} ${wide ? s.wide : ''}`} aria-label="Tectonic Agent">
      <header className={s.stage}>
        <div className={s.stageGlow} aria-hidden />
        <Blobby ref={blobby} size={64} mood={shownMood} label={`Blobby, ${status}`} sleepAfterMs={null} />
        <div className={s.stageText}>
          <h2 className={s.name}>Blobby <span>Tectonic Agent</span></h2>
          <div className={s.status} role="status">
            {(busy || listening) && <span className={s.pulse} aria-hidden />}{status}
          </div>
          <div className={s.where}>On {where}</div>
        </div>
        <div className={s.stageBtns}>
          <button type="button" className={s.iconBtn} onClick={() => { onClose(); window.dispatchEvent(new Event('tectonic:agent-mode')); }}
            aria-label="Let Blobby do it: open agent mode" title="Let Blobby do it (agent mode)">
            <MousePointerClick size={16} strokeWidth={1.75} />
          </button>
          <button type="button" className={s.iconBtn} onClick={() => setWide((w) => !w)} aria-label={wide ? 'Make the panel narrow' : 'Make the panel wide'} aria-pressed={wide}>
            {wide ? <Minimize2 size={16} strokeWidth={1.75} /> : <Maximize2 size={16} strokeWidth={1.75} />}
          </button>
          <button type="button" className={s.iconBtn} onClick={onClose} aria-label={`Close agent panel (${modKey}J)`}>
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
      </header>

      <div className={s.body} ref={bodyRef} role="log" aria-label="Conversation with Blobby">
        {empty && (
          <section className={s.welcome} aria-label="Start here">
            <p className={s.hello}>Salaam! I check your real records before I answer, and I only <b>draft</b> things. You approve anything that moves money or stock.</p>
            <button type="button" className={s.briefing} onClick={briefing} disabled={busy}>
              <Sparkles size={18} strokeWidth={1.75} aria-hidden />
              <span><b>Today&rsquo;s briefing</b><small>Money to collect, stock and cash, in one go</small></span>
              <ChevronRight size={18} aria-hidden />
            </button>
            <div className={s.quick}>
              {starters.map((q) => (
                <button key={q.q} type="button" className={s.quickCard} onClick={() => send(q.q)} disabled={busy}>
                  <b>{q.title}</b><small>{q.hint}</small>
                </button>
              ))}
            </div>
          </section>
        )}

        {msgs.map((m) => m.from === 'user' ? (
          <div key={m.id} className={s.user}>{m.text}</div>
        ) : (
          <article key={m.id} className={`${s.answer} ${m.error ? s.answerErr : ''}`}>
            <BlobbyIcon mood={m.error ? 'sad' : m.cards.length ? 'talking' : 'happy'} size={28} className={s.avatar} />
            <div className={s.answerBody}>
              {m.section && <div className={s.section}>{m.section}</div>}
              <p className={s.headline}><Typed text={m.headline} /></p>
              {m.stat && <div className={s.stat}>{m.stat}</div>}
              {m.rows.length > 0 && (
                <ul className={s.rows}>
                  {m.rows.map((r, i) => {
                    const inner = (
                      <>
                        <span className={s.rowMain}>
                          <b>{r.title}</b>{r.code && <code>{r.code}</code>}
                          <small>{r.amount ? r.detail.replace(r.amount, '').replace(/^[,\s]+|[,\s]+$/g, '').replace(/\s{2,}/g, ' ') : r.detail}</small>
                        </span>
                        {r.amount && <span className={s.rowAmt}>{r.amount}</span>}
                        {r.href && <ArrowUpRight size={15} className={s.rowGo} aria-hidden />}
                      </>
                    );
                    return (
                      <li key={i} style={{ animationDelay: `${Math.min(i, 8) * 45}ms` }}>
                        {r.href ? <Link href={r.href} className={s.row} prefetch={false}>{inner}</Link> : <div className={s.row}>{inner}</div>}
                      </li>
                    );
                  })}
                </ul>
              )}
              {m.note && <p className={s.note}>{m.note}</p>}
              {m.cards.map((c) => {
                const Icon = KIND_ICON[c.kind] ?? Sparkles;
                return (
                  <div key={c.id} className={`${s.card} ${c.status !== 'pending' ? s.cardDone : ''}`} aria-busy={!!c.busy}>
                    <div className={s.cardHead}><span className={s.cardIc}><Icon size={16} strokeWidth={1.75} aria-hidden /></span><b>{c.title}</b></div>
                    {c.text && <p className={s.cardText}>{c.text}</p>}
                    {c.lines && c.lines.length > 0 && (
                      <ul className={s.lines}>
                        {c.lines.slice(0, 6).map((l, i) => (
                          <li key={i}><span>{l.name ?? l.sku}</span><span>{l.qty?.toLocaleString('en-PK')}{l.unitCostMinor ? ` × ${money(l.unitCostMinor)}` : ''}</span></li>
                        ))}
                        {c.lines.length > 6 && <li className={s.more}>and {c.lines.length - 6} more</li>}
                      </ul>
                    )}
                    {c.status === 'pending' ? (canAct ? (
                      <div className={s.cardBtns}>
                        <button type="button" className={s.approve} disabled={c.busy} onClick={() => decide(m.id, c, true)}>
                          {c.busy && c.busyAction === 'approve' ? <LoaderCircle size={15} className={s.spin} aria-hidden /> : <Check size={15} strokeWidth={2} aria-hidden />} Approve
                        </button>
                        <button type="button" className={s.reject} disabled={c.busy} onClick={() => decide(m.id, c, false)}>
                          {c.busy && c.busyAction === 'reject' && <LoaderCircle size={15} className={s.spin} aria-hidden />} Not now
                        </button>
                      </div>
                    ) : <p className={s.cardText}>Your role can view this card. The owner approves it.</p>) : (
                      <div className={s.cardResult}>
                        {c.status === 'approved' ? <><Check size={15} strokeWidth={2.25} aria-hidden /> Approved. It is in your records.</> : 'Dismissed. Nothing changed.'}
                      </div>
                    )}
                    {c.error && <div className={s.err} role="alert">{c.error}</div>}
                  </div>
                );
              })}
              {(m.tools.length > 0 || m.open) && (
                <div className={s.meta}>
                  {m.tools.map((t) => <span key={t} className={s.tool}><Check size={12} strokeWidth={2.5} aria-hidden />{TOOL_LABEL[t]}</span>)}
                  {m.open && <Link href={m.open.href} className={s.openLink} prefetch={false}>{m.open.label}<ArrowUpRight size={13} aria-hidden /></Link>}
                </div>
              )}
              {m.followUps.length > 0 && m.id === idRef.current && !busy && (
                <div className={s.follow} aria-label="Suggested next questions">
                  {m.followUps.map((q) => <button key={q} type="button" onClick={() => send(q)}>{q}</button>)}
                </div>
              )}
            </div>
          </article>
        ))}

        {thinking && (
          <div className={s.thinking} role="status" aria-label="Blobby is working">
            <BlobbyIcon mood="thinking" size={28} className={s.avatar} />
            <ol>
              {thinking.steps.map((st, i) => (
                <li key={st} className={s.step} style={{ animationDelay: `${i * 300}ms` }}>
                  <span className={s.stepDot} aria-hidden style={{ animationDelay: `${i * 300}ms` }} />{st}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>

      <form className={s.composer} onSubmit={(e) => { e.preventDefault(); void send(draft); }}>
        <div className={s.inputWrap}>
          <textarea ref={composerRef} value={draft} onChange={(e) => setDraft(e.target.value)} rows={1}
            placeholder={listening ? 'Listening…' : 'Ask Blobby in English, Urdu or Roman Urdu…'} aria-label="Message Blobby"
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(draft); } }} />
          {SpeechRec && (
            <button type="button" className={`${s.mic} ${listening ? s.micOn : ''}`} onClick={toggleMic}
              aria-label={listening ? 'Stop listening' : 'Speak to Blobby'} aria-pressed={listening}>
              {listening ? <MicOff size={17} strokeWidth={1.75} /> : <Mic size={17} strokeWidth={1.75} />}
            </button>
          )}
          <button type="submit" className={s.send} disabled={busy || !draft.trim()} aria-label="Send">
            {busy ? <LoaderCircle size={17} className={s.spin} aria-hidden /> : <Send size={17} strokeWidth={1.75} />}
          </button>
        </div>
        <p className={s.hint}>Blobby drafts, you approve. Enter to send, Shift+Enter for a new line.</p>
      </form>
    </aside>
  );
}
