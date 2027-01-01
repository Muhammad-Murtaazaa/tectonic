"use client";
/**
 * <Blobby />: Tectonic's 3D mascot as a React component (Next.js App Router ready).
 *
 *   <Blobby mood="thinking" say="Finding last month's invoices…" />
 *   const ref = useRef<BlobbyHandle>(null); ref.current?.trick("backflip");
 *
 * Controlled by `mood` and `say`. Short reactions (taps, tricks, dizzy) are shown on top and then
 * fall back to the mood you passed. Styles live in blobby.css (imported by ui.css); colours are the
 * --blobby-* tokens in design/system/tokens.css. All classes are prefixed `blobby-`.
 */
import {
  forwardRef, useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState,
  type CSSProperties, type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ANIMATED_FACES, AUTO_TRICKS, FACE_ORIGIN, MOODS, TRICKS, faceMarkup,
  type BlobbyMood, type BlobbyTrick,
} from "./blobby-faces";

export type BlobbyHandle = {
  /** play one of the 17 tricks */
  trick: (name: BlobbyTrick) => void;
  /** show a speech bubble for a while (typed out), with the talking face */
  say: (text: string, ms?: number) => void;
  /** same reaction as a tap */
  poke: () => void;
};

export type BlobbyProps = {
  /** what he feels right now; agent turns map straight onto this */
  mood?: BlobbyMood;
  /** pixel size of the body (width = height). Default 160 */
  size?: number;
  /** controlled speech bubble: shown while this is a non-empty string */
  say?: string | null;
  /** tap to poke, drag to spin. Default true */
  interactive?: boolean;
  /** eyes follow the pointer. Default = interactive */
  followPointer?: boolean;
  /** does a random trick every few seconds while idle. Default false (turn on for empty states / dashboards) */
  autoTricks?: boolean;
  /** falls asleep after this long idle; null = never. Default 30000 */
  sleepAfterMs?: number | null;
  /** accessible name; default "Blobby, <mood>" */
  label?: string;
  /** purely visual (e.g. inside a labelled button): hidden from assistive tech */
  decorative?: boolean;
  className?: string;
  style?: CSSProperties;
  onPoke?: () => void;
};

type Fx = { id: number; ch: string; left: number; dx: number; delay: number };

export const Blobby = forwardRef<BlobbyHandle, BlobbyProps>(function Blobby(
  { mood = "idle", size = 160, say, interactive = true, followPointer, autoTricks = false, sleepAfterMs = 30000,
    label, decorative = false, className, style, onPoke },
  ref,
) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [override, setOverride] = useState<BlobbyMood | null>(null);
  const [asleep, setAsleep] = useState(false);
  const [trickName, setTrickName] = useState<BlobbyTrick | null>(null);
  const [bubble, setBubble] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [fx, setFx] = useState<Fx[]>([]);
  const shown: BlobbyMood = override ?? (asleep ? "sleepy" : mood);

  const rootRef = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);
  const fidgetRef = useRef<HTMLDivElement>(null);
  const faceRef = useRef<SVGGElement>(null);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const S = useRef({
    ry: 0, rx: 0, vy: 0, vx: 0, squash: 0, spunFast: false,
    drag: null as null | { x: number; y: number; sx: number; sy: number; moved: boolean; hist: [number, number, number][] },
    look: { x: 0, y: 0 }, want: { x: 0, y: 0 }, blinkUntil: 0, frame: 0, frameT: 0, lastT: 0,
    faceKey: "", active: performance.now(), nextTrick: performance.now() + 8000, taps: [] as number[],
    reduced: false, trickOn: false, shown: "idle" as BlobbyMood,
  });
  S.current.shown = shown;
  S.current.trickOn = trickName !== null;

  const later = useCallback((fn: () => void, ms: number) => {
    const t = setTimeout(() => { timers.current.delete(t); fn(); }, ms);
    timers.current.add(t);
    return t;
  }, []);
  useEffect(() => () => { timers.current.forEach(clearTimeout); }, []);

  const wake = useCallback(() => { S.current.active = performance.now(); setAsleep(false); }, []);
  useEffect(() => { wake(); }, [mood, wake]);

  const burst = useCallback((ch: string, n: number) => {
    const items = Array.from({ length: n }, (_, i) => ({ id: Math.random(), ch, left: 30 + Math.random() * 40, dx: Math.random() * 80 - 40, delay: i * 0.12 }));
    setFx(f => [...f, ...items]);
    later(() => setFx(f => f.filter(x => !items.includes(x))), 2200);
  }, [later]);

  const bubbleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showBubble = useCallback((text: string, ms: number) => {
    setBubble(text);
    if (bubbleTimer.current) clearTimeout(bubbleTimer.current);
    bubbleTimer.current = later(() => setBubble(null), Math.max(ms, text.length * 28 + 900));
  }, [later]);

  const dizzy = useCallback(() => {
    setOverride("error"); burst("✦", 3); showBubble("Whoa… the room is spinning", 2000);
    later(() => setOverride(null), 2200);
  }, [burst, showBubble, later]);

  const trick = useCallback((name: BlobbyTrick) => {
    if (S.current.trickOn) return;
    const d: { ms: number; face: BlobbyMood; after?: BlobbyMood | "dizzy" } = TRICKS[name];
    wake(); S.current.trickOn = true;
    setTrickName(name); setOverride(d.face);
    later(() => {
      setTrickName(null); S.current.trickOn = false;
      if (d.after === "dizzy") dizzy();
      else if (d.after) { setOverride(d.after); later(() => setOverride(null), 1200); }
      else setOverride(null);
      S.current.active = performance.now();
    }, d.ms);
  }, [dizzy, later, wake]);

  const poke = useCallback(() => {
    wake(); onPoke?.();
    const s = S.current, now = performance.now();
    s.taps = s.taps.filter(t => now - t < 1500); s.taps.push(now);
    if (s.taps.length >= 5) { s.taps = []; trick("twirl"); return; }
    if (s.trickOn) return;
    setOverride(Math.random() < 0.5 ? "happy" : "wink"); burst("♥", 2);
    later(() => setOverride(o => (o === "happy" || o === "wink" ? null : o)), 1400);
  }, [burst, later, onPoke, trick, wake]);

  const sayFn = useCallback((text: string, ms = 2600) => {
    wake(); setOverride("talking"); showBubble(text, ms);
    later(() => setOverride(o => (o === "talking" ? null : o)), Math.max(ms, text.length * 28 + 900));
  }, [later, showBubble, wake]);

  useImperativeHandle(ref, () => ({ trick, say: sayFn, poke }), [trick, sayFn, poke]);

  // speech bubble text: controlled `say` wins over imperative bubbles; typed out like the agent is speaking
  const bubbleText = say ? say : bubble;
  useEffect(() => {
    if (!bubbleText) { setTyped(""); return; }
    if (S.current.reduced) { setTyped(bubbleText); return; }
    let i = 0; setTyped("");
    const iv = setInterval(() => { i++; setTyped(bubbleText.slice(0, i)); if (i >= bubbleText.length) clearInterval(iv); }, 22);
    return () => clearInterval(iv);
  }, [bubbleText]);

  // one animation loop per Blobby: look-at, blink, face frames, drag-spin physics, sleep, auto tricks
  useEffect(() => {
    const s = S.current;
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    s.reduced = !!mq?.matches;
    const onMq = () => { s.reduced = !!mq?.matches; };
    mq?.addEventListener?.("change", onMq);
    let raf = 0;
    s.lastT = performance.now();
    const tick = (t: number) => {
      const dt = Math.min(0.05, (t - s.lastT) / 1000); s.lastT = t;
      s.look.x += (s.want.x - s.look.x) * 0.12; s.look.y += (s.want.y - s.look.y) * 0.12;
      if (t - s.frameT > 110) { s.frame++; s.frameT = t; }
      if (Math.random() < 0.006 && t > s.blinkUntil + 800) s.blinkUntil = t + 130;
      if (!s.drag) {
        for (const [p, v] of [["ry", "vy"], ["rx", "vx"]] as const) {
          s[p] += s[v] * dt; s[v] *= Math.pow(0.3, dt);
          if (Math.abs(s[v]) < 45) { const target = Math.round(s[p] / 360) * 360; s[p] += (target - s[p]) * Math.min(1, dt * 6); s[v] *= 0.9; }
        }
        if (s.spunFast && Math.abs(s.vy) < 45 && Math.abs(s.vx) < 45 && Math.abs(s.ry % 360) < 3 && Math.abs(s.rx % 360) < 3) { s.spunFast = false; dizzy(); }
      }
      s.squash *= Math.pow(0.02, dt);
      if (tiltRef.current) tiltRef.current.style.transform = `rotateY(${-14 + s.look.x * 2.4}deg) rotateX(${12 - s.look.y * 2.4}deg)`;
      if (fidgetRef.current) fidgetRef.current.style.transform = `rotateX(${s.rx}deg) rotateY(${s.ry}deg) scale3d(${1 + s.squash * 0.1},${1 - s.squash * 0.14},1)`;
      const blink = t < s.blinkUntil, frame = ANIMATED_FACES.has(s.shown) ? s.frame : 0;
      const key = `${s.shown}|${blink}|${frame}`;
      const g = faceRef.current;
      if (g) {
        if (key !== s.faceKey) { g.innerHTML = faceMarkup(s.shown, blink, frame); s.faceKey = key; }
        g.setAttribute("transform", `translate(${FACE_ORIGIN.x + s.look.x * 0.5} ${FACE_ORIGIN.y + s.look.y * 0.5})`);
      }
      if (sleepAfterMs != null && s.shown === "idle" && !s.trickOn && !s.drag && t - s.active > sleepAfterMs) { s.active = t; setAsleep(true); }
      if (t > s.nextTrick) {
        s.nextTrick = t + 7000 + Math.random() * 6000;
        if (autoTricks && !s.reduced && !s.trickOn && !s.drag && Math.abs(s.vy) + Math.abs(s.vx) < 5 && ["idle", "happy", "wink"].includes(s.shown))
          trick(AUTO_TRICKS[Math.floor(Math.random() * AUTO_TRICKS.length)]);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); mq?.removeEventListener?.("change", onMq); };
  }, [autoTricks, dizzy, sleepAfterMs, trick]);

  // eyes follow the pointer anywhere on the page
  const follow = followPointer ?? interactive;
  useEffect(() => {
    if (!follow) return;
    const onMove = (e: PointerEvent) => {
      const el = rootRef.current; if (!el) return;
      const b = el.getBoundingClientRect();
      const dx = (e.clientX - (b.left + b.width / 2)) / b.width, dy = (e.clientY - (b.top + b.height / 2)) / b.height;
      S.current.want = { x: Math.max(-1, Math.min(1, dx)) * 7, y: Math.max(-1, Math.min(1, dy)) * 5 };
      if (Math.abs(dx) < 3 && Math.abs(dy) < 3) wake();
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, [follow, wake]);

  // tap = poke; drag = spin him in 3D (sideways turns, up/down flips)
  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!interactive) return;
    e.preventDefault(); wake();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const s = S.current;
    s.drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, hist: [[performance.now(), s.ry, s.rx]] };
    s.vy = s.vx = 0; s.squash = 1;
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = S.current, d = s.drag; if (!d) return;
    s.ry += (e.clientX - d.x) * 0.8; s.rx -= (e.clientY - d.y) * 0.8;
    d.x = e.clientX; d.y = e.clientY;
    d.hist.push([performance.now(), s.ry, s.rx]); d.hist = d.hist.slice(-6);
    if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 8) d.moved = true;
  };
  const onUp = () => {
    const s = S.current, d = s.drag; if (!d) return;
    s.drag = null;
    if (d.moved && d.hist.length > 1) {
      const [t0, y0, x0] = d.hist[0], [t1, y1, x1] = d.hist[d.hist.length - 1], dt = Math.max(0.016, (t1 - t0) / 1000);
      s.vy = (y1 - y0) / dt; s.vx = (x1 - x0) / dt;
      if (Math.hypot(s.vy, s.vx) > 900) { s.spunFast = true; setOverride("happy"); }
      return;
    }
    poke();
  };

  // the coin edge: thin strips around the circle, lit from the top-left
  const rim = useMemo(() => {
    const R = size * 98 / 240, D = size * 0.2, n = size < 90 ? 24 : 48, w = 2 * Math.PI * R / n + 1.5;
    return Array.from({ length: n }, (_, i) => {
      const a = i * 360 / n, k = (Math.cos((a + 45) * Math.PI / 180) + 1) / 2;
      const c = `color-mix(in srgb, var(--blobby-rim-light) ${Math.round(k * 100)}%, var(--blobby-rim-dark))`;
      return <i key={i} style={{ left: (size - w) / 2, top: (size - D) / 2, width: w, height: D,
        background: `linear-gradient(${c}, color-mix(in srgb, ${c} 82%, black))`, transform: `rotateZ(${a}deg) translateY(${-R + 0.5}px) rotateX(90deg)` }} />;
    });
  }, [size]);

  const cls = ["blobby", interactive && "blobby-interactive", `blobby-m-${MOODS[shown].body}`, trickName && `blobby-t-${trickName}`, className]
    .filter(Boolean).join(" ");
  const id = (n: string) => `${uid}-${n}`;
  return (
    <div ref={rootRef} className={cls} role={decorative ? undefined : "img"} aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : label ?? `Blobby, ${MOODS[shown].label}`}
      style={{ ["--s" as string]: `${size}px`, ["--d" as string]: `${size * 0.2}px`, ...style }}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div className="blobby-shadow" />
      <div className="blobby-body"><div className="blobby-tilt" ref={tiltRef}><div className="blobby-fidget" ref={fidgetRef}><div className="blobby-trick">
        <div className="blobby-rim">{rim}</div>
        <svg className="blobby-face3d blobby-back" viewBox="0 0 240 240" aria-hidden="true">
          <circle cx="120" cy="120" r="98" fill={`url(#${id("side")})`} />
          <circle cx="120" cy="120" r="86" style={{ fill: "var(--blobby-back)" }} /><circle cx="120" cy="120" r="86" fill={`url(#${id("lip")})`} />
          <path d="M92 92h56v16h-20v40h-16v-40h-20z" style={{ fill: "var(--blobby-side-lo)" }} fillOpacity=".55" />
        </svg>
        <svg className="blobby-face3d blobby-front" viewBox="0 0 240 240" aria-hidden="true">
          <defs>
            <radialGradient id={id("top")} cx="42%" cy="34%" r="75%"><stop offset="0" style={{ stopColor: "var(--blobby-top-hi)" }} /><stop offset=".6" style={{ stopColor: "var(--blobby-top)" }} /><stop offset="1" style={{ stopColor: "var(--blobby-top-lo)" }} /></radialGradient>
            <linearGradient id={id("side")} x1=".2" y1="0" x2=".8" y2="1"><stop offset="0" style={{ stopColor: "var(--blobby-side-hi)" }} /><stop offset=".55" style={{ stopColor: "var(--blobby-side)" }} /><stop offset="1" style={{ stopColor: "var(--blobby-side-lo)" }} /></linearGradient>
            <radialGradient id={id("lip")} cx="42%" cy="36%" r="62%"><stop offset=".86" style={{ stopColor: "var(--blobby-lip)" }} stopOpacity="0" /><stop offset="1" style={{ stopColor: "var(--blobby-lip)" }} stopOpacity=".35" /></radialGradient>
          </defs>
          <circle cx="120" cy="120" r="98" fill={`url(#${id("side")})`} />
          <circle cx="120" cy="120" r="86" fill={`url(#${id("top")})`} />
          <circle cx="120" cy="120" r="86" fill={`url(#${id("lip")})`} />
          <path d="M48 104 A74 74 0 0 1 108 46" fill="none" style={{ stroke: "var(--blobby-highlight)" }} strokeOpacity=".8" strokeWidth="6" strokeLinecap="round" />
          <path d="M44 128 A78 78 0 0 1 46 112" fill="none" style={{ stroke: "var(--blobby-highlight)" }} strokeOpacity=".5" strokeWidth="4" strokeLinecap="round" />
          <g ref={faceRef} style={{ fill: "var(--blobby-ink)" }} shapeRendering="crispEdges" transform={`translate(${FACE_ORIGIN.x} ${FACE_ORIGIN.y})`}
            dangerouslySetInnerHTML={{ __html: faceMarkup(shown) }} />
        </svg>
      </div></div></div></div>
      <div className="blobby-fx" aria-hidden="true">
        {fx.map(f => <span key={f.id} style={{ left: `${f.left}%`, animationDelay: `${f.delay}s`, ["--dx" as string]: `${f.dx}px` }}>{f.ch}</span>)}
      </div>
      {bubbleText ? <div className="blobby-bubble" aria-live="polite">{typed || "\u00a0"}</div> : null}
    </div>
  );
});

/**
 * <BlobbyIcon />: small, still Blobby for avatars, chat messages, sidebars and favicons (16–64 px).
 * No hooks, no animation, so it also works in Server Components.
 *
 *   <BlobbyIcon mood="success" size={24} />
 */
export function BlobbyIcon({ mood = "idle", size = 32, title, className }: { mood?: BlobbyMood; size?: number; title?: string; className?: string }) {
  const name = title ?? `Blobby, ${MOODS[mood].label}`;
  return (
    <svg width={size} height={size} viewBox="0 0 240 240" role="img" aria-label={name} className={className}>
      <defs>
        <radialGradient id="blobby-icon-top" cx="42%" cy="34%" r="75%"><stop offset="0" style={{ stopColor: "var(--blobby-top-hi)" }} /><stop offset="1" style={{ stopColor: "var(--blobby-top-lo)" }} /></radialGradient>
        <linearGradient id="blobby-icon-side" x1=".2" y1="0" x2=".8" y2="1"><stop offset="0" style={{ stopColor: "var(--blobby-side-hi)" }} /><stop offset="1" style={{ stopColor: "var(--blobby-side-lo)" }} /></linearGradient>
      </defs>
      <circle cx="122" cy="126" r="104" fill="url(#blobby-icon-side)" />
      <circle cx="118" cy="116" r="90" fill="url(#blobby-icon-top)" />
      <g transform={`translate(${FACE_ORIGIN.x - 2} ${FACE_ORIGIN.y - 8})`} style={{ fill: "var(--blobby-ink)" }} shapeRendering="crispEdges"
        dangerouslySetInnerHTML={{ __html: faceMarkup(mood) }} />
    </svg>
  );
}
