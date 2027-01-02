'use client';
/**
 * Tectonic chart set on Bklit (animated d3 + Motion charts). Server pages pass
 * plain, serializable data; formatting functions live here because they can't
 * cross the server/client boundary. Colours come from --chart-* tokens.
 */
import {
  Area, AreaChart, Bar, BarChart, BarXAxis, BarYAxis, ChartLegend, ChartTooltip, FunnelChart, Grid,
  LineSparkline, PieCenter, PieChart, PieSlice, XAxis, YAxis,
} from '@bklit/ui';
import { useEffect, useState } from 'react';
import { fmtValue, type Fmt } from '../lib/chart-format';

export { fmtValue, type Fmt };

export interface Series { key: string; label: string; color?: string }

const PALETTE = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)'];
const colorOf = (s: Series, i: number) => s.color || PALETTE[i % PALETTE.length]!;

/**
 * Charts render on the client only: they measure their box and animate in on
 * mount, so server HTML would never match. Until then a shimmer of the same
 * shape holds the space, so nothing jumps.
 */
function Frame({ children, label, aspect }: { children: React.ReactNode; label: string; aspect?: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <figure className="tx-chart" aria-label={label} role="group">
      {ready ? children : <div className="tx-chart-skel" style={{ aspectRatio: aspect || '2 / 1' }} aria-hidden />}
    </figure>
  );
}

/** Date series as an animated area chart (one or more series). Dates are ISO strings. */
export function TrendChart({ data, series, format = 'money', label, aspect = '5 / 2' }: {
  data: Record<string, string | number>[]; series: Series[]; format?: Fmt; label: string; aspect?: string;
}) {
  const rows = data.map((d) => ({ ...d, date: new Date(String(d.date)) }));
  return (
    <Frame label={label} aspect={aspect}>
      <AreaChart data={rows} aspectRatio={aspect} margin={{ left: format === 'money' ? 84 : 56, right: 16 }}>
        <Grid horizontal fadeHorizontal />
        {series.map((s, i) => <Area key={s.key} dataKey={s.key} fill={colorOf(s, i)} stroke={colorOf(s, i)} gradientToOpacity={0} />)}
        <XAxis numTicks={6} />
        <YAxis numTicks={4} formatValue={(v) => fmtValue(v, format)} />
        <ChartTooltip rows={(p) => series.map((s, i) => ({ color: colorOf(s, i), label: s.label, value: fmtValue(Number(p[s.key] ?? 0), format, false) }))} />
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
      <BarChart data={data} xDataKey="name" aspectRatio={aspect} stacked={stacked} barGap={0.3}
        orientation={horizontal ? 'horizontal' : 'vertical'} margin={horizontal ? { left: 96, right: 24 } : { left: format === 'money' ? 84 : 56, right: 8 }}>
        <Grid horizontal={!horizontal} vertical={horizontal} fadeHorizontal />
        {series.map((s, i) => <Bar key={s.key} dataKey={s.key} fill={colorOf(s, i)} lineCap="round" staggerDelay={0.05} />)}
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
export function ShareDonut({ data, format = 'money', label, total }: {
  data: { label: string; value: number }[]; format?: Fmt; label: string; total?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const items = data.filter((d) => d.value > 0).map((d, i) => ({ ...d, color: PALETTE[i % PALETTE.length]! }));
  if (!items.length) return <p className="tx-chart-empty">Nothing to show yet.</p>;
  const sum = items.reduce((a, d) => a + d.value, 0);
  return (
    <Frame label={label} aspect="5 / 2">
      <div className="tx-donut">
        <PieChart data={items} size={200} innerRadius={64} padAngle={0.02} cornerRadius={6} hoveredIndex={hover} onHoverChange={setHover}>
          {items.map((_, i) => <PieSlice key={i} index={i} hoverEffect="translate" />)}
          <PieCenter defaultLabel={total || 'Total'}>
            {({ value, label: l }) => (
              <div className="tx-donut-center">
                <strong>{fmtValue(hover === null ? sum : value, format)}</strong>
                <span>{hover === null ? total || 'Total' : l}</span>
              </div>
            )}
          </PieCenter>
        </PieChart>
        <ChartLegend items={items} hoveredIndex={hover} onHover={setHover} showPercentage showMarker
          formatValue={(v) => fmtValue(v, format)} className="tx-legend" />
      </div>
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

/** Tiny trend line for KPI cards. */
export function Spark({ values, color = 'var(--chart-1)', label, width = 120, height = 36 }: {
  values: number[]; color?: string; label: string; width?: number; height?: number;
}) {
  if (values.length < 2) return null;
  const data = values.map((v, i) => ({ i, v }));
  return (
    <span className="tx-spark" role="img" aria-label={label}>
      <LineSparkline data={data} dataKey="v" width={width} height={height} color={color} strokeWidth={2} endDot animate />
    </span>
  );
}
