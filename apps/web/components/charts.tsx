'use client';
/**
 * Tectonic chart set on Bklit (animated d3 + Motion charts). Server pages pass
 * plain, serializable data; formatting functions live here because they can't
 * cross the server/client boundary. Colours come from --chart-* tokens.
 */
import {
  Area, AreaChart, AreaSparkline, Bar, BarChart, BarXAxis, BarYAxis, ChartLegend, ChartTooltip, FunnelChart, Gauge, Grid,
  LineSparkline, PieCenter, PieChart, PieSlice, XAxis, YAxis,
} from '@bklit/ui';
import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { fmtValue, type Fmt } from '../lib/chart-format';

export { fmtValue, type Fmt };
export interface Series { key: string; label: string; color?: string }

const PALETTE = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)'];
const colorOf = (s: Series, i: number) => s.color || PALETTE[i % PALETTE.length]!;
const GRID = { strokeDasharray: '2 6', strokeOpacity: 0.9 } as const;

/**
 * Charts render on the client only: they measure their box and animate in on
 * mount, so server HTML would never match. Until then a shimmer of the same
 * shape holds the space, so nothing jumps.
 */
function Frame({ children, label, aspect }: { children: ReactNode; label: string; aspect?: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <figure className="tx-chart" aria-label={label} role="group">
      {ready ? children : <div className="tx-chart-skel" style={{ aspectRatio: aspect || '2 / 1' }} aria-hidden />}
    </figure>
  );
}

/** A card that frames a chart: title, headline figure, change chip and optional controls. */
export function ChartCard({ title, sub, value, delta, deltaLabel = 'vs previous', controls, children, glow = true, className, href }: {
  title: string; sub?: string; value?: string; delta?: number | null; deltaLabel?: string; controls?: ReactNode;
  children: ReactNode; glow?: boolean; className?: string; href?: string;
}) {
  return (
    <section className={`tx-card ${glow ? 'tx-card-glow' : ''} ${className || ''}`}>
      <header className="tx-card-head">
        <div className="tx-card-titles">
          <h3>{title}</h3>
          {sub && <p>{sub}</p>}
        </div>
        {(controls || href) && (
          <div className="tx-card-controls">
            {controls}
            {href && <Link href={href} className="tx-card-open" aria-label={`Open ${title}`} title="Open the list behind this"><ArrowUpRight size={15} /></Link>}
          </div>
        )}
      </header>
      {(value || delta != null) && (
        <div className="tx-card-figure">
          {value && <strong>{value}</strong>}
          {delta != null && Number.isFinite(delta) && (
            <span className={`tx-chip ${delta >= 0 ? 'up' : 'down'}`}>{delta >= 0 ? '↑' : '↓'} {Math.abs(delta)}% <em>{deltaLabel}</em></span>
          )}
        </div>
      )}
      {children}
    </section>
  );
}

/** Segmented control for chart ranges (7D / 30D / 12M …). */
export function RangeTabs<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="tx-seg" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

/** Date series as an animated area chart (one or more series). Dates are ISO strings. */
export function TrendChart({ data, series, format = 'money', label, aspect = '5 / 2', compact }: {
  data: Record<string, string | number>[]; series: Series[]; format?: Fmt; label: string; aspect?: string; compact?: boolean;
}) {
  const rows = data.map((d) => ({ ...d, date: new Date(String(d.date)) }));
  return (
    <Frame label={label} aspect={aspect}>
      <AreaChart data={rows} aspectRatio={aspect} revealSignature={`${rows.length}-${series.map((s) => s.key).join()}`}
        margin={{ left: compact ? 8 : format === 'money' ? 84 : 52, right: 16, top: 12, bottom: compact ? 8 : 28 }}>
        <Grid horizontal fadeHorizontal hideHorizontalEdgeLines {...GRID} />
        {series.map((s, i) => (
          <Area key={s.key} dataKey={s.key} fill={colorOf(s, i)} stroke={colorOf(s, i)} strokeWidth={2.5}
            fillOpacity={series.length > 1 ? 0.22 : 0.38} gradientToOpacity={0} showHighlight fadeEdges />
        ))}
        {!compact && <XAxis numTicks={6} />}
        {!compact && <YAxis numTicks={4} formatValue={(v) => fmtValue(v, format)} />}
        <ChartTooltip showDatePill={!compact} dotVariant="ring"
          rows={(p) => series.map((s, i) => ({ color: colorOf(s, i), label: s.label, value: fmtValue(Number(p[s.key] ?? 0), format, false) }))} />
      </AreaChart>
    </Frame>
  );
}

/** Categories as grouped (or stacked) animated bars. */
export function BarsChart({ data, series, format = 'money', label, stacked, aspect = '2 / 1', horizontal }: {
  data: Record<string, string | number>[]; series: Series[]; format?: Fmt; label: string; stacked?: boolean; aspect?: string; horizontal?: boolean;
}) {
  return (
    <Frame label={label} aspect={aspect}>
      <BarChart data={data} xDataKey="name" aspectRatio={aspect} stacked={stacked} stackGap={2} barGap={horizontal ? 0.45 : 0.32}
        orientation={horizontal ? 'horizontal' : 'vertical'}
        margin={horizontal ? { left: 128, right: 24, top: 8 } : { left: format === 'money' ? 84 : 52, right: 8, top: 12 }}>
        <Grid horizontal={!horizontal} vertical={horizontal} fadeHorizontal hideHorizontalEdgeLines {...GRID} />
        {series.map((s, i) => <Bar key={s.key} dataKey={s.key} fill={colorOf(s, i)} lineCap="round" staggerDelay={0.045} fadedOpacity={0.35} />)}
        {horizontal ? <>
          <BarYAxis showAllLabels />
          <BarXAxis numTicks={3} formatValue={(v) => fmtValue(v, format)} />
        </> : <>
          <BarXAxis showAllLabels />
          <YAxis numTicks={4} formatValue={(v) => fmtValue(v, format)} />
        </>}
        <ChartTooltip rows={(p) => series.map((s, i) => ({ color: colorOf(s, i), label: s.label, value: fmtValue(Number(p[s.key] ?? 0), format, false) }))} />
      </BarChart>
    </Frame>
  );
}

/** Share of a whole: animated donut with a live centre figure and a hover-linked legend. */
export function ShareDonut({ data, format = 'money', label, total, size = 200, stack }: {
  data: { label: string; value: number }[]; format?: Fmt; label: string; total?: string; size?: number; stack?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const items = data.filter((d) => d.value > 0).map((d, i) => ({ ...d, color: PALETTE[i % PALETTE.length]! }));
  if (!items.length) return <p className="tx-chart-empty">Nothing to show yet.</p>;
  const sum = items.reduce((a, d) => a + d.value, 0);
  return (
    <Frame label={label} aspect="5 / 2">
      <div className={`tx-donut ${stack ? 'tx-donut-stack' : ''}`}>
        <PieChart data={items} size={size} innerRadius={size * 0.34} padAngle={0.025} cornerRadius={7} hoveredIndex={hover} onHoverChange={setHover}>
          {items.map((_, i) => <PieSlice key={i} index={i} hoverEffect="grow" showGlow />)}
          <PieCenter defaultLabel={total || 'Total'}>
            {({ value, label: l }) => (
              <div className="tx-donut-center">
                <strong>{fmtValue(hover === null ? sum : value, format)}</strong>
                <span>{hover === null ? total || 'Total' : l}</span>
              </div>
            )}
          </PieCenter>
        </PieChart>
        <ChartLegend items={items} hoveredIndex={hover} onHover={setHover} showPercentage showMarker showProgress
          formatValue={(v) => fmtValue(v, format)} className="tx-legend" />
      </div>
    </Frame>
  );
}

/** Resolve CSS tokens to literal colours for SVG attributes that can't read var(). Re-reads on theme change. */
function useTokens(names: string[]): string[] {
  const [vals, setVals] = useState<string[]>(names.map(() => ''));
  const key = names.join();
  useEffect(() => {
    const read = () => { const css = getComputedStyle(document.documentElement); setVals(names.map((n) => css.getPropertyValue(n).trim())); };
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return vals;
}

/** A 0–100 score as a glowing arc gauge, e.g. collection rate. */
export function ScoreGauge({ value, label, caption }: { value: number; label: string; caption: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const [c1, c2, off] = useTokens(['--chart-1', '--lime', '--surface-strong']);
  return (
    <Frame label={`${label}: ${v}%`} aspect="2 / 1">
      {c1 ? (
        <div className="tx-gauge">
          <Gauge value={v} centerValue={v} suffix="%" defaultLabel={caption} arcStyle="notches" totalNotches={36}
            useGradient activeGradient={[c1, c2 || c1]} inactiveGradient={[off, off]} inactiveFill={off} activeFill={c1}
            glow={{ blur: 8, intensity: 0.6 }} />
        </div>
      ) : <div className="tx-chart-skel" style={{ aspectRatio: '2 / 1' }} />}
    </Frame>
  );
}

/** Stage-by-stage drop-off, e.g. the sales pipeline. */
export function StageFunnel({ data, format = 'money', label }: {
  data: { label: string; value: number }[]; format?: Fmt; label: string;
}) {
  const stages = data.filter((d) => d.value > 0);
  if (!stages.length) return <p className="tx-chart-empty">No open deals yet.</p>;
  return (
    <Frame label={label}>
      <FunnelChart data={stages.map((s) => ({ ...s, displayValue: fmtValue(s.value, format) }))} color="var(--chart-1)"
        showLabels showValues showPercentage layers={3} edges="curved" labelLayout="grouped" formatValue={(v) => fmtValue(v, format)} />
    </Frame>
  );
}

/** Tiny trend for KPI cards; `area` fills under the line. */
export function Spark({ values, color = 'var(--chart-1)', label, width = 120, height = 36, area }: {
  values: number[]; color?: string; label: string; width?: number; height?: number; area?: boolean;
}) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  if (values.length < 2) return null;
  const data = values.map((v, i) => ({ i, v }));
  return (
    <span className="tx-spark" role="img" aria-label={label} style={{ width, height }}>
      {ready && (area
        ? <AreaSparkline data={data} dataKey="v" width={width} height={height} color={color} strokeWidth={2} fill="gradient" fillOpacity={0.35} endDot animate />
        : <LineSparkline data={data} dataKey="v" width={width} height={height} color={color} strokeWidth={2} endDot animate />)}
    </span>
  );
}
