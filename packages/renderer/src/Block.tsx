'use client';

import React, { useMemo, useState } from 'react';
import {
  ActivityFeed, AgentComposer, AgentMark, AgentMessage, Alert, BarChart, BreakdownBar,
  Button, CartLine, Chip, Icon, IconButton, KpiCard, LineChart, ProductTile,
  ProgressBar, RecordHeader, SearchField, StageTracker, StatusPill, Switch,
  Tabs, TextField, Totals, WorkItemCard,
} from '@tectonic/ui';
import type { ActionCfg, BlockCfg, ColCfg, FieldCfg, RowCfg } from './types';
import { BLOCK_TYPES } from './types';
import {
  alertTone, arr, btn, chartFmt, deltaTone, fmtPKR, icon, num, parseMoney,
  pillTone, progressTone, str, tonePair, valueColor,
} from './helpers';
import { Cell, cellText } from './Cell';
import { PREVIEW_TITLE, PreviewContext, previewLabel, usePreview } from './preview';

/* ------------------------------------------------------------------ shell */

const BARE_BY_DEFAULT = ['kpis', 'record', 'stages', 'tabs', 'alert', 'actions'];

function BlockShell({ b, children }: { b: BlockCfg; children: React.ReactNode }) {
  const preview = usePreview();
  const type = str(b.type);
  const bare = b.bare ?? BARE_BY_DEFAULT.includes(type);
  const hasHead = !!b.title && type !== 'hero';
  return (
    <section
      aria-label={str(b.title, type)}
      className={`r-block${bare ? ' r-block-bare' : ''}${type === 'agent' ? ' r-block-agent' : ''}`}
      style={{
        padding: bare ? 0 : str(b.pad, '20px'),
        height: b.fill ? '100%' : undefined,
      }}
    >
      {hasHead ? (
        <div className="r-block-head">
          <div className="r-block-head-text">
            <h2>{str(b.title)}</h2>
            {b.sub ? <span className="r-sub">{str(b.sub)}</span> : null}
          </div>
          {b.link ? (
            preview ? (
              <span
                className="r-link"
                aria-disabled="true"
                title={PREVIEW_TITLE}
                aria-label={previewLabel(str(b.link))}
              >
                {str(b.link)}
              </span>
            ) : (
              <a className="r-link" href="#" onClick={(e) => e.preventDefault()}>
                {str(b.link)}
              </a>
            )
          ) : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

function ActionButtons({ items, size }: { items: unknown; size?: 'sm' | 'md' | 'lg' }) {
  const preview = usePreview();
  return (
    <>
      {arr(items).map((a: ActionCfg, i: number) => {
        const p = btn(a, size);
        return (
          <Button
            key={i}
            variant={p.variant}
            size={p.size}
            icon={p.icon}
            iconEnd={p.iconEnd}
            block={p.block}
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

function NoteBlock({ title, text }: { title?: string; text?: string }) {
  return (
    <section aria-label={title ?? 'Note'} className="r-block">
      {title ? (
        <div className="r-block-head">
          <div className="r-block-head-text"><h2>{title}</h2></div>
        </div>
      ) : null}
      <p className="r-note">{text ?? ''}</p>
    </section>
  );
}

/** A malformed block degrades to a note; it never takes the page down. */
class BlockBoundary extends React.Component<
  { type: string; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) {
      return (
        <NoteBlock
          title="Block unavailable"
          text={`I could not render this ${this.props.type} block from the screen data.`}
        />
      );
    }
    return this.props.children;
  }
}

/* ----------------------------------------------------------------- charts */

function KpisBlock({ b }: { b: BlockCfg }) {
  const items = arr(b.items);
  return (
    <div
      className="r-kpis"
      style={{ '--r-kcols': Math.max(1, Math.min(items.length || 4, 4)) } as React.CSSProperties}
    >
      {items.map((k, i) => (
        <KpiCard
          key={i}
          label={str(k?.label)}
          value={str(k?.value)}
          icon={icon(k?.icon)}
          delta={k?.delta != null ? str(k.delta) : undefined}
          deltaTone={deltaTone(k?.tone)}
          direction={k?.dir === 'down' ? 'down' : k?.dir === 'up' ? 'up' : undefined}
          caption={k?.caption != null ? str(k.caption) : undefined}
          trend={Array.isArray(k?.trend) ? k.trend.map((v: unknown) => num(v)) : undefined}
          trendColor={typeof k?.color === 'string' ? k.color : undefined}
        />
      ))}
    </div>
  );
}

const seriesOf = (b: BlockCfg) =>
  arr(b.series).map((s) => ({
    name: str(s?.name),
    values: arr(s?.values).map((v) => num(v)),
    ...(typeof s?.color === 'string' ? { color: s.color } : {}),
  }));

function LineBlock({ b }: { b: BlockCfg }) {
  return (
    <LineChart
      title={b.chartTitle ? str(b.chartTitle) : undefined}
      subtitle={b.chartSub ? str(b.chartSub) : undefined}
      labels={arr(b.labels).map((l) => str(l))}
      series={seriesOf(b)}
      height={num(b.h, 220)}
      format={chartFmt(b.fmt)}
      area={!!b.area}
    />
  );
}

function BarBlock({ b }: { b: BlockCfg }) {
  return (
    <BarChart
      title={b.chartTitle ? str(b.chartTitle) : undefined}
      subtitle={b.chartSub ? str(b.chartSub) : undefined}
      labels={arr(b.labels).map((l) => str(l))}
      series={seriesOf(b)}
      height={num(b.h, 220)}
      format={chartFmt(b.fmt)}
      stacked={!!b.stacked}
      target={typeof b.target === 'number' ? b.target : undefined}
      targetLabel={b.targetLabel ? str(b.targetLabel) : undefined}
      highlight={typeof b.highlight === 'number' ? b.highlight : undefined}
    />
  );
}

function BreakdownBlock({ b }: { b: BlockCfg }) {
  return (
    <BreakdownBar
      title={b.chartTitle ? str(b.chartTitle) : undefined}
      total={b.total != null ? str(b.total) : undefined}
      items={arr(b.items).map((it) => ({
        label: str(it?.label),
        value: num(it?.value),
        ...(typeof it?.color === 'string' ? { color: it.color } : {}),
      }))}
      format={chartFmt(b.fmt)}
    />
  );
}

/* ------------------------------------------------------------------ table */

const colsOf = (b: BlockCfg): ColCfg[] =>
  arr(b.cols).map((c) => (typeof c === 'string' ? { l: c } : (c as ColCfg) ?? {}));

const rowText = (r: RowCfg): string =>
  r.group ? `${r.group} ${r.sub ?? ''}` : arr(r.c).map(cellText).join(' ');

/**
 * table + lines. Search filters rows by their text projection. Chips filter
 * too, but only after the user picks one: in the designs the initially
 * selected chip describes the rows already shown (a pre-filtered subset),
 * so applying it on first render would empty tables whose rows do not
 * literally contain the chip label. Picking the initial chip again restores
 * the full sample set.
 */
function TableBlock({ b }: { b: BlockCfg }) {
  const preview = usePreview();
  const allRows: RowCfg[] = arr(b.rows).map((r) =>
    Array.isArray(r) ? { c: r } : ((r as RowCfg) ?? {}));
  const declared = colsOf(b);
  const cols: ColCfg[] = declared.length
    ? declared
    : Array.from(
      { length: Math.max(0, ...allRows.map((r) => arr(r.c).length)) },
      () => ({}),
    );
  const chips = arr(b.chips).map((c) =>
    Array.isArray(c)
      ? { label: str(c[0]), count: c[1] != null ? str(c[1]) : undefined, sel: !!c[2] }
      : { label: str(c?.label ?? c?.l), count: c?.count != null ? str(c.count) : undefined, sel: !!c?.sel });
  const initialChip = Math.max(0, chips.findIndex((c) => c.sel));

  const [query, setQuery] = useState('');
  const [chipIdx, setChipIdx] = useState(initialChip);
  const [chipTouched, setChipTouched] = useState(false);
  const [activeFilters, setActiveFilters] = useState<Set<number>>(new Set());
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const [page, setPage] = useState(1);

  const tools = b.tools && typeof b.tools === 'object' ? b.tools : null;
  const filters = arr(tools?.filters).map((f) => str(f));

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const chip = chips[chipIdx];
    const chipActive = chipTouched && chipIdx !== initialChip && chip
      && chip.label.toLowerCase() !== 'all';
    return allRows
      .map((r, idx) => ({ r, idx }))
      .filter(({ r }) => {
        if (r.group) return !q && !chipActive;
        const text = rowText(r).toLowerCase();
        if (q && !text.includes(q)) return false;
        if (chipActive && !text.includes(chip.label.toLowerCase())) return false;
        return true;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, chipIdx, chipTouched, b]);

  const gtc = str(b.gtc, cols.map((c) => c.w || 'minmax(110px, 1fr)').join(' '));
  const selectedCount = allRows.filter((r, i) =>
    arr(r.c).some((c) => c != null && typeof c === 'object' && c.chk != null
      && (checked[i] ?? !!c.chk))).length;
  const bulkText = b.bulk
    ? str(b.bulk).replace(/^\d+ selected/, `${selectedCount} selected`)
    : null;

  const totals = arr(b.totals).map((p) =>
    Array.isArray(p) ? { label: str(p[0]), value: str(p[1]) } : { label: str(p?.label), value: str(p?.value) });
  const totalPair = Array.isArray(b.total) ? b.total : null;

  return (
    <>
      {chips.length ? (
        <div className="r-chip-row" role="group" aria-label="Filter">
          {chips.map((c, i) => (
            <Chip
              key={i}
              selected={i === chipIdx}
              count={c.count}
              onClick={() => { setChipIdx(i); setChipTouched(true); }}
            >
              {c.label}
            </Chip>
          ))}
        </div>
      ) : null}

      {b.tools ? (
        <div className="r-tools" role="toolbar" aria-label="Table tools">
          <div className="r-tools-search">
            <SearchField
              label="Search"
              placeholder={str(tools?.search, 'Search…')}
              value={query}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
            />
          </div>
          {filters.map((f, i) => (
            <Button
              key={i}
              variant={activeFilters.has(i) ? 'inverse' : 'outline'}
              size="sm"
              iconEnd={icon('chevron-down')}
              aria-pressed={activeFilters.has(i)}
              onClick={() => setActiveFilters((prev) => {
                const next = new Set(prev);
                if (next.has(i)) next.delete(i); else next.add(i);
                return next;
              })}
            >
              {f}
            </Button>
          ))}
          <span className="r-flex" />
          <IconButton
            icon={icon('sliders')}
            label={preview ? previewLabel('Columns and density') : 'Columns and density'}
            title={preview ? PREVIEW_TITLE : undefined}
            variant="outline"
            size="sm"
            disabled={preview}
          />
        </div>
      ) : null}

      {bulkText ? (
        <div className="r-bulk" role="toolbar" aria-label="Bulk actions">
          <span className="r-bulk-text">{bulkText}</span>
          <span className="r-flex" />
          <ActionButtons items={b.bulkActions} size="sm" />
        </div>
      ) : null}

      <div className={`r-table-wrap${b.bare || b.flush ? ' r-table-flush' : ''}`}>
        <div className="r-table-scroll" style={{ maxHeight: str(b.maxH, 'none') }}>
          <div
            role="table"
            aria-label={str(b.title, str(b.type))}
            className="r-table"
            style={{ minWidth: str(b.minW, '0') }}
          >
            <div role="row" className="r-table-head" style={{ gridTemplateColumns: gtc }}>
              {cols.map((c, i) => (
                <span
                  key={i}
                  role="columnheader"
                  className="r-th"
                  style={{
                    // .r-th is inline-flex, so textAlign alone never moves
                    // a right/centre header over its column.
                    justifyContent: c.a === 'right'
                      ? 'flex-end' : c.a === 'center' ? 'center' : 'flex-start',
                    color: c.sort ? 'var(--ink)' : 'var(--ink-muted)',
                  }}
                >
                  {str(c.l ?? c.label)}
                  {c.sort ? <Icon name={icon('chevron-down')} size={12} /> : null}
                </span>
              ))}
            </div>
            {visible.length === 0 ? (
              <div role="row" className="r-table-empty">
                No rows match{query ? ` “${query}”` : ' this filter'}.
              </div>
            ) : visible.map(({ r, idx }) => {
              if (r.group) {
                return (
                  <div key={idx} role="row" className="r-table-group">
                    {r.group}
                    {r.sub ? <span className="r-table-group-sub">{r.sub}</span> : null}
                  </div>
                );
              }
              const bg = r.sel
                ? 'var(--lime-tint)'
                : r.hover
                  ? 'var(--surface-raised)'
                  : r.total
                    ? 'var(--surface-strong)'
                    : r.tone
                      ? tonePair(r.tone)[0]
                      : 'transparent';
              return (
                <div
                  key={idx}
                  role="row"
                  aria-selected={!!r.sel}
                  className="r-tr"
                  style={{
                    gridTemplateColumns: gtc,
                    background: bg,
                    fontWeight: r.total || r.strong ? 600 : 400,
                    minHeight: str(b.rowH, '44px'),
                  }}
                >
                  {/* Pad short rows so cells never shift into the wrong
                      column; extra cells beyond the columns are dropped. */}
                  {cols.map((col, j) => (
                    <span
                      key={j}
                      role="cell"
                      className="r-td"
                      style={{ textAlign: col.a ?? 'left' }}
                    >
                      <Cell
                        c={arr(r.c)[j]}
                        col={col}
                        checked={checked[idx]}
                        onCheck={(on) => setChecked((prev) => ({ ...prev, [idx]: on }))}
                      />
                    </span>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
        {b.foot ? (
          <div className="r-table-foot">
            <span>{str(b.foot)}</span>
            <span className="r-flex" />
            <IconButton
              icon={icon('chevron-left')} label="Previous page" variant="ghost" size="sm"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            />
            {[1, 2, 3].map((p) => (
              <button
                key={p}
                type="button"
                className={`r-page-num${p === page ? ' r-page-num-on' : ''}`}
                aria-current={p === page ? 'page' : undefined}
                onClick={() => setPage(p)}
              >
                {p}
              </button>
            ))}
            <IconButton
              icon={icon('chevron-right')} label="Next page" variant="ghost" size="sm"
              onClick={() => setPage((p) => Math.min(3, p + 1))}
            />
          </div>
        ) : null}
      </div>

      {totals.length || totalPair ? (
        <div className="r-totals-row">
          <div className="r-totals-box">
            <Totals
              rows={totals}
              total={totalPair ? str(totalPair[1]) : undefined}
              totalLabel={totalPair ? str(totalPair[0]) : undefined}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}

/* ------------------------------------------------------- board and record */

function BoardBlock({ b }: { b: BlockCfg }) {
  const [added, setAdded] = useState<Record<number, number>>({});
  const priority = (p: unknown) => {
    const t = str(p).toLowerCase();
    if (['high', 'urgent', 'blocking'].includes(t)) return 'high' as const;
    if (t === 'medium') return 'medium' as const;
    if (t === 'low') return 'low' as const;
    return undefined;
  };
  return (
    <div className="r-board">
      {arr(b.columns).map((col, ci) => (
        <div key={ci} className="r-board-col">
          <div className="r-board-col-head">
            <span
              className="r-board-dot"
              style={{ background: typeof col?.dot === 'string' ? col.dot : 'var(--chart-muted)' }}
            />
            <span className="r-board-col-title">{str(col?.title)}</span>
            <span className="r-board-count">
              {str(col?.count, String(arr(col?.cards).length))}
            </span>
            <IconButton
              icon={icon('plus')}
              label={`Add to ${str(col?.title)}`}
              variant="ghost"
              size="sm"
              onClick={() => setAdded((prev) => ({ ...prev, [ci]: (prev[ci] ?? 0) + 1 }))}
            />
          </div>
          {arr(col?.cards).map((k, i) => {
            const pri = priority(k?.pri);
            const priLabel = k?.pri && !['high', 'medium', 'low'].includes(str(k.pri).toLowerCase())
              ? str(k.pri) : null;
            return (
              <WorkItemCard
                key={i}
                id={k?.id != null ? str(k.id) : undefined}
                title={str(k?.title)}
                subtitle={[str(k?.sub), priLabel].filter(Boolean).join(' · ') || undefined}
                priority={pri}
                progress={typeof k?.prog === 'number' ? k.prog : undefined}
                progressLabel={k?.progL ? str(k.progL) : undefined}
                progressValue={k?.progV ? str(k.progV) : undefined}
                progressTone={k?.progT ? progressTone(k.progT) : undefined}
                due={k?.due ? str(k.due) : undefined}
                overdue={!!k?.overdue}
                people={arr(k?.people).map((p) => ({
                  name: str(p?.name ?? p),
                  ...(p?.role ? { role: str(p.role) } : {}),
                }))}
                active={!!k?.active}
              />
            );
          })}
          {Array.from({ length: added[ci] ?? 0 }).map((_, i) => (
            <WorkItemCard key={`new-${i}`} title="New item" subtitle="Added just now" />
          ))}
        </div>
      ))}
    </div>
  );
}

function RecordBlock({ b }: { b: BlockCfg }) {
  return (
    <RecordHeader
      id={str(b.id)}
      icon={icon(b.icon)}
      status={b.status ? str(b.status) : undefined}
      statusTone={pillTone(b.tone)}
      title={str(b.recTitle)}
      meta={arr(b.meta).map((m) => ({ label: str(m?.label), value: str(m?.value) }))}
    />
  );
}

function StagesBlock({ b }: { b: BlockCfg }) {
  return (
    <StageTracker
      label={str(b.title, 'Progress')}
      steps={arr(b.steps).map((s) => ({
        label: str(s?.label),
        ...(s?.caption ? { caption: str(s.caption) } : {}),
        status: (['done', 'current', 'todo', 'blocked'].includes(str(s?.status))
          ? str(s.status) : 'todo') as 'done' | 'current' | 'todo' | 'blocked',
      }))}
    />
  );
}

function TabsBlock({ b }: { b: BlockCfg }) {
  const items = arr(b.items).map((t, i) =>
    typeof t === 'string'
      ? { id: `t${i}`, label: t }
      : {
          id: str(t?.id, `t${i}`),
          label: str(t?.label ?? t?.l),
          ...(t?.icon || t?.i ? { icon: icon(t.icon ?? t.i) } : {}),
          ...(t?.count != null ? { count: str(t.count) } : {}),
        });
  const initial = typeof b.value === 'number'
    ? items[b.value]?.id
    : items.find((t) => t.id === b.value || t.label === b.value)?.id;
  const [value, setValue] = useState(initial ?? items[0]?.id ?? '');
  return <Tabs items={items} value={value} onChange={setValue} label={str(b.title, 'View')} />;
}

function FeedBlock({ b }: { b: BlockCfg }) {
  return (
    <ActivityFeed
      items={arr(b.items).map((it) => {
        const o = (it ?? {}) as Record<string, unknown>;
        return {
          ...(o.who ? { who: str(o.who) } : {}),
          action: str(o.action),
          ...(o.target != null ? { target: str(o.target) } : {}),
          time: str(o.time),
          ...(o.icon ? { icon: icon(o.icon) } : {}),
          ...(o.agent ? { agent: true } : {}),
        };
      })}
    />
  );
}

/* ------------------------------------------------------------------ fields */

const FIELD_ICON: Record<string, string> = {
  combo: 'chevron-down', date: 'calendar', search: 'search',
  // No lock glyph in the icon set; locked reads from the muted box + hint
  // rather than a misleading clock.
  file: 'paperclip',
};

function Field({ f }: { f: FieldCfg }) {
  const kind = str(f.k, 'text');
  const [value, setValue] = useState(str(f.v));
  const [on, setOn] = useState(!!f.on);
  const span = Math.max(1, num(f.span, 1));
  const style = { gridColumn: `span ${span}` } as React.CSSProperties;

  if (kind === 'switch') {
    // For switch fields `v` is the description under the label, not a value.
    return (
      <div className="r-field" style={style}>
        <Switch label={str(f.l)} checked={on} onChange={setOn} />
        {f.v ? <span className="r-field-hint">{str(f.v)}</span> : null}
        {f.h ? <span className="r-field-hint">{f.h}</span> : null}
        {f.e ? <span className="r-field-error">{f.e}</span> : null}
      </div>
    );
  }

  const locked = kind === 'locked';
  const money = kind === 'money';
  const suffixIcon = FIELD_ICON[kind];
  const common = {
    label: str(f.l),
    value,
    placeholder: f.ph,
    hint: f.e ? undefined : f.h,
    error: f.e,
    prefix: f.pre ?? (money ? 'PKR' : undefined),
    suffix: suffixIcon ? <Icon name={icon(suffixIcon)} size={16} /> : undefined,
    readOnly: locked || kind === 'file',
    className: [
      'r-field-input',
      f.mono || money ? 'r-mono-input' : '',
      money ? 'r-money-input' : '',
      locked ? 'r-locked-input' : '',
    ].filter(Boolean).join(' '),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setValue(e.target.value),
  };

  return (
    <div className="r-field" style={style}>
      {kind === 'file' ? (
        <label className="r-file-field">
          <TextField {...common} />
          <input
            type="file"
            className="r-file-hidden"
            aria-label={str(f.l, 'Choose file')}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) setValue(file.name);
            }}
          />
        </label>
      ) : (
        <TextField {...common} multiline={kind === 'area'} />
      )}
    </div>
  );
}

function FieldsBlock({ b }: { b: BlockCfg }) {
  return (
    <div
      className="r-fields"
      style={{ '--r-fcols': Math.max(1, num(b.colsN, 2)) } as React.CSSProperties}
    >
      {arr(b.items).map((f: FieldCfg, i: number) => <Field key={i} f={f ?? {}} />)}
    </div>
  );
}

/* ------------------------------------------------------------ list / cards */

function ListBlock({ b }: { b: BlockCfg }) {
  return (
    <div className="r-list">
      {arr(b.items).map((a, i) => (
        <div key={i} className="r-list-row">
          <span className="r-list-icon">
            <Icon name={icon(a?.i, 'grid')} size={16} />
          </span>
          <span className="r-list-text">
            <span className="r-list-title" title={str(a?.t)}>{str(a?.t)}</span>
            {a?.s ? <span className="r-list-sub" title={str(a.s)}>{str(a.s)}</span> : null}
          </span>
          {a?.amt ? (
            <span
              className="r-list-amt"
              style={{
                color: typeof a.amtColor === 'string' ? a.amtColor : valueColor(str(a.amt)),
              }}
            >
              {str(a.amt)}
            </span>
          ) : null}
          {a?.p ? <StatusPill tone={pillTone(a.tone)}>{str(a.p)}</StatusPill> : null}
        </div>
      ))}
    </div>
  );
}

function CardsBlock({ b }: { b: BlockCfg }) {
  const [picked, setPicked] = useState<Set<number>>(new Set());
  return (
    <div
      className="r-cards"
      style={{ '--r-card-min': str(b.min, '220px') } as React.CSSProperties}
    >
      {arr(b.items).map((k, i) => {
        const sel = !!k?.sel || picked.has(i);
        const lime = !!k?.lime;
        const variant = lime ? ' r-card-lime' : sel ? ' r-card-sel' : '';
        return (
          <button
            key={i}
            type="button"
            aria-pressed={sel}
            className={`r-card${variant}`}
            style={{ minHeight: str(b.cardH, 'auto') }}
            onClick={() => setPicked((prev) => {
              const next = new Set(prev);
              if (next.has(i)) next.delete(i); else next.add(i);
              return next;
            })}
          >
            <span className="r-card-top">
              <span className="r-card-disc">
                <Icon name={icon(k?.i, 'grid')} size={20} />
              </span>
              {k?.badge ? (
                <StatusPill tone={pillTone(k.btone ?? 'neutral')}>{str(k.badge)}</StatusPill>
              ) : null}
            </span>
            <span className="r-card-title">{str(k?.t)}</span>
            {k?.s ? <span className="r-card-sub">{str(k.s)}</span> : null}
            {k?.meta ? <span className="r-card-meta">{str(k.meta)}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ gantt */

function GanttBlock({ b }: { b: BlockCfg }) {
  const cols = arr(b.cols).map((c) => str(c));
  const gcols = Math.max(1, cols.length);
  return (
    <div className="r-gantt-scroll">
      <div
        className="r-gantt"
        style={{ gridTemplateColumns: `${str(b.labelW, '220px')} 1fr` }}
      >
        <span className="r-gantt-head r-gantt-head-label">{str(b.head)}</span>
        <div
          className="r-gantt-head-cols"
          style={{ gridTemplateColumns: `repeat(${gcols}, minmax(0, 1fr))` }}
        >
          {cols.map((g, i) => <span key={i} className="r-gantt-col">{g}</span>)}
        </div>
        {arr(b.rows).map((r, i) => (
          <React.Fragment key={i}>
            <span className="r-gantt-label">
              <span className="r-gantt-label-t" title={str(r?.t)}>{str(r?.t)}</span>
              {r?.s ? <span className="r-gantt-label-s">{str(r.s)}</span> : null}
            </span>
            <div
              className="r-gantt-track"
              style={{ backgroundSize: `${100 / gcols}% 100%` }}
            >
              {arr(r?.bars ?? [r]).filter((x) => num(x?.len) > 0).map((bar, j) => {
                const [bg, fg] = tonePair(bar?.tone ?? 'lime');
                const from = Math.min(gcols, Math.max(0, num(bar?.from)));
                const len = Math.min(gcols - from, Math.max(0, num(bar?.len)));
                return (
                  <span
                    key={j}
                    className="r-gantt-bar"
                    title={str(bar?.label)}
                    style={{
                      insetInlineStart: `${(from / gcols) * 100}%`,
                      width: `calc(${(len / gcols) * 100}% - 6px)`,
                      background: bg,
                      color: fg,
                    }}
                  >
                    {str(bar?.label)}
                  </span>
                );
              })}
              {typeof b.today === 'number' ? (
                <span
                  aria-hidden="true"
                  className="r-gantt-today"
                  style={{
                    insetInlineStart: `${(Math.min(gcols, Math.max(0, b.today)) / gcols) * 100}%`,
                  }}
                />
              ) : null}
            </div>
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- chat / POS */

interface ChatMsg {
  user?: string; agent?: string; time?: string; busy?: boolean;
  steps?: Array<{ label: string; detail?: string; status?: 'done' | 'running' | 'todo' | 'failed' }>;
  actions?: Array<{ label: string; icon?: string; primary?: boolean }>;
}

const normaliseMsg = (m: Record<string, unknown>): ChatMsg => ({
  ...(m?.u != null ? { user: str(m.u) } : { agent: str(m?.a) }),
  time: str(m?.time, 'now'),
  busy: !!m?.busy,
  steps: Array.isArray(m?.steps)
    ? m.steps.map((x: unknown) =>
        typeof x === 'string'
          ? { label: x, status: 'done' as const }
          : {
              label: str((x as Record<string, unknown>)?.label),
              ...((x as Record<string, unknown>)?.detail
                ? { detail: str((x as Record<string, unknown>).detail) } : {}),
              status: (['done', 'running', 'todo', 'failed'].includes(
                str((x as Record<string, unknown>)?.status))
                ? str((x as Record<string, unknown>).status) : 'done') as
                'done' | 'running' | 'todo' | 'failed',
            })
    : undefined,
  actions: Array.isArray(m?.actions)
    ? m.actions.map((a: ActionCfg) => ({
        label: str(a?.label ?? a?.l),
        ...(a?.icon ?? a?.i ? { icon: icon(a.icon ?? a.i) } : {}),
        primary: a?.v === 'primary' || !!a?.primary,
      }))
    : undefined,
});

function ChatBlock({ b }: { b: BlockCfg }) {
  const preview = usePreview();
  const [msgs, setMsgs] = useState<ChatMsg[]>(() =>
    arr(b.msgs).map((m) => normaliseMsg(m ?? {})));
  const composer = b.composer && typeof b.composer === 'object' ? b.composer : null;

  const send = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setMsgs((prev) => {
      const mine = prev.filter((m) => m.user != null).length + 1;
      return [
        ...prev,
        { user: clean, time: 'now' },
        {
          agent: `Got it. I have noted that here (${mine} ${mine === 1 ? 'message' : 'messages'} from you in this thread); in your live workspace I would act on it straight away and show you the result.`,
          time: 'now',
        },
      ];
    });
  };

  return (
    <div className="r-chat">
      {msgs.map((m, i) => {
        if (m.user != null) {
          return <span key={i} className="r-chat-user">{m.user}</span>;
        }
        const message = (
          <AgentMessage
            from="agent"
            name="Tectonic"
            time={m.time}
            busy={m.busy}
            steps={m.steps}
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            actions={m.actions as any}
          >
            {m.agent}
          </AgentMessage>
        );
        // Message actions have no handler; in a preview a disabled
        // fieldset makes them genuinely disabled (and un-focusable)
        // without changing the message layout.
        return preview && m.actions?.length ? (
          <fieldset
            key={i}
            disabled
            className="r-preview-fieldset"
            title={PREVIEW_TITLE}
            aria-label="Preview only: message actions are not yet functional."
          >
            {message}
          </fieldset>
        ) : (
          <React.Fragment key={i}>{message}</React.Fragment>
        );
      })}
      {b.composer ? (
        <AgentComposer
          placeholder={str(composer?.ph, 'Ask or tell Tectonic what to do…')}
          suggestions={arr(composer?.sug).map((s) => str(s))}
          hint={composer?.hint ? str(composer.hint) : undefined}
          onSubmit={send}
          onSuggestion={send}
        />
      ) : null}
    </div>
  );
}

function ProductsBlock({ b }: { b: BlockCfg }) {
  const [added, setAdded] = useState<Record<number, number>>({});
  return (
    <div className="r-products">
      {arr(b.items).map((p, i) => (
        <div key={i} className="r-product-wrap">
          <ProductTile
            name={str(p?.name)}
            price={str(p?.price)}
            icon={icon(p?.icon, 'tag')}
            image={typeof p?.image === 'string' ? p.image : undefined}
            onAdd={() => setAdded((prev) => ({ ...prev, [i]: (prev[i] ?? 0) + 1 }))}
          />
          {added[i] ? (
            <span className="r-product-count" aria-label={`${added[i]} added`}>
              {added[i]}
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function CartBlock({ b }: { b: BlockCfg }) {
  const initial = arr(b.items);
  const [qtys, setQtys] = useState<number[]>(() => initial.map((p) => Math.max(0, num(p?.qty, 1))));
  const [removed, setRemoved] = useState<Set<number>>(new Set());

  const lineTotal = (p: Record<string, unknown>, qty: number): string => {
    const unit = parseMoney(p?.price);
    return unit != null ? fmtPKR(unit * qty) : str(p?.total);
  };

  const subtotal = initial.reduce((sum, p, i) =>
    removed.has(i) ? sum : sum + (parseMoney(p?.price) ?? 0) * (qtys[i] ?? 0), 0);
  const allPriced = initial.every((p) => parseMoney(p?.price) != null);

  const totalsIn = arr(b.totals).map((p) =>
    Array.isArray(p) ? { label: str(p[0]), value: str(p[1]) }
      : { label: str(p?.label), value: str(p?.value) });
  const totals = allPriced
    ? totalsIn.map((row, i) => {
        if (i === 0 && /subtotal/i.test(row.label)) return { ...row, value: fmtPKR(subtotal) };
        const pct = row.label.match(/(\d+(?:\.\d+)?)\s*%/);
        if (pct && parseMoney(row.value) != null && parseMoney(row.value)! < 0) {
          return { ...row, value: fmtPKR(-(subtotal * Number(pct[1])) / 100) };
        }
        return row;
      })
    : totalsIn;
  const totalPair = Array.isArray(b.total) ? b.total : null;
  // Rows after the subtotal adjust the total (discounts, charges) — except
  // tax already included in the prices, which is shown for information and
  // must not be added again (POS total would read 19,391, not 16,824).
  const adjustments = totals.slice(1)
    .filter((row) => !/\(included\)/i.test(row.label))
    .reduce((sum, row) => sum + (parseMoney(row.value) ?? 0), 0);
  const totalValue = totalPair
    ? (allPriced && totals.length ? fmtPKR(subtotal + adjustments) : str(totalPair[1]))
    : undefined;

  return (
    <>
      <div className="r-cart">
        {initial.map((p, i) => (removed.has(i) ? null : (
          <CartLine
            key={i}
            name={str(p?.name)}
            price={str(p?.price)}
            qty={qtys[i] ?? 0}
            total={lineTotal(p ?? {}, qtys[i] ?? 0)}
            icon={icon(p?.icon, 'tag')}
            image={typeof p?.image === 'string' ? p.image : undefined}
            onQty={(n: number) => setQtys((prev) => {
              const next = [...prev];
              next[i] = Math.max(0, n);
              return next;
            })}
            onRemove={() => setRemoved((prev) => new Set(prev).add(i))}
          />
        )))}
        {removed.size === initial.length && initial.length > 0 ? (
          <p className="r-note">Cart is empty. Add a product to start a sale.</p>
        ) : null}
      </div>
      {totals.length || totalPair ? (
        <Totals
          rows={totals}
          total={totalValue}
          totalLabel={totalPair ? str(totalPair[0]) : undefined}
        />
      ) : null}
    </>
  );
}

/* ---------------------------------------------- stat / progress / kv / nav */

function StatBlock({ b }: { b: BlockCfg }) {
  const color = b.tone === 'danger'
    ? 'var(--danger-text)'
    : b.tone === 'lime' || b.tone === 'positive'
      ? 'var(--lime-text)'
      : b.tone === 'warning' || b.tone === 'caution'
        ? 'var(--warning-text)'
        : 'var(--ink)';
  return (
    <div className="r-stat">
      {b.statLabel ? <span className="r-stat-label">{str(b.statLabel)}</span> : null}
      <span className="r-stat-value" style={{ color }}>{str(b.value)}</span>
      {b.statSub ? <span className="r-stat-sub">{str(b.statSub)}</span> : null}
    </div>
  );
}

function ProgressBlock({ b }: { b: BlockCfg }) {
  return (
    <div className="r-progress-list">
      {arr(b.items).map((p, i) => (
        <ProgressBar
          key={i}
          label={str(p?.l ?? p?.label)}
          value={num(p?.v ?? p?.value)}
          max={num(p?.max, 100)}
          valueLabel={p?.vl != null ? str(p.vl) : undefined}
          tone={progressTone(p?.tone)}
        />
      ))}
    </div>
  );
}

function KvBlock({ b }: { b: BlockCfg }) {
  return (
    <div className="r-kv">
      {arr(b.items).map((p, i) => {
        const k = Array.isArray(p) ? str(p[0]) : str(p?.k ?? p?.label);
        const v = Array.isArray(p) ? str(p[1]) : str(p?.v ?? p?.value);
        return (
          <div key={i} className="r-kv-row">
            <span className="r-kv-k">{k}</span>
            <span className="r-kv-v" style={{ color: valueColor(v) }}>{v}</span>
          </div>
        );
      })}
    </div>
  );
}

function NavBlock({ b }: { b: BlockCfg }) {
  const items = arr(b.items);
  const [active, setActive] = useState(() => Math.max(0, items.findIndex((n) => n?.on)));
  return (
    <nav aria-label={str(b.title, 'Section')} className="r-nav">
      {items.map((n, i) => (
        <a
          key={i}
          href="#"
          aria-current={i === active ? 'page' : undefined}
          className={`r-nav-item${i === active ? ' r-nav-item-on' : ''}`}
          onClick={(e) => { e.preventDefault(); setActive(i); }}
        >
          <Icon name={icon(n?.i, 'grid')} size={18} />
          {str(n?.l ?? n?.label)}
        </a>
      ))}
    </nav>
  );
}

/* ------------------------------------------- toggles / choices / palette */

function TogglesBlock({ b }: { b: BlockCfg }) {
  const items = arr(b.items);
  const [state, setState] = useState<boolean[]>(() => items.map((t) => !!t?.on));
  return (
    <div className="r-toggles">
      {items.map((t, i) => (
        <div key={i} className="r-toggle-row">
          <span className="r-toggle-icon">
            <Icon name={icon(t?.i, 'grid')} size={20} />
          </span>
          <span className="r-toggle-text">
            <span className="r-toggle-title">{str(t?.t)}</span>
            {t?.s ? <span className="r-toggle-sub">{str(t.s)}</span> : null}
          </span>
          {t?.tag ? (
            <StatusPill tone={pillTone(t.tagTone ?? 'neutral')}>{str(t.tag)}</StatusPill>
          ) : null}
          <span className="r-switch-cell">
            <Switch
              label={str(t?.t, 'Toggle')}
              checked={state[i] ?? false}
              onChange={(on: boolean) => setState((prev) => {
                const next = [...prev];
                next[i] = on;
                return next;
              })}
            />
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * Choice questions: a question that starts with several options selected
 * ("Where do you sell?") toggles each option; a question with at most one
 * selected behaves like a radio group.
 */
function ChoicesBlock({ b }: { b: BlockCfg }) {
  const questions = arr(b.items);
  const [state, setState] = useState<boolean[][]>(() =>
    questions.map((q) => arr(q?.opts).map((o) => !!o?.sel)));
  return (
    <div className="r-choices">
      {questions.map((q, qi) => {
        const opts = arr(q?.opts);
        const multi = opts.filter((o) => o?.sel).length > 1;
        return (
          <fieldset key={qi} className="r-choice-q">
            <legend>{str(q?.q)}</legend>
            <div className="r-choice-opts">
              {opts.map((o, oi) => {
                const on = state[qi]?.[oi] ?? false;
                return (
                  <button
                    key={oi}
                    type="button"
                    aria-pressed={on}
                    className={`r-choice${on ? ' r-choice-on' : ''}`}
                    onClick={() => setState((prev) => prev.map((row, r) =>
                      r !== qi ? row : row.map((v, c) =>
                        c === oi ? (multi ? !v : true) : (multi ? v : false))))}
                  >
                    {str(o?.l ?? o?.label)}
                    {o?.rec ? <span className="r-choice-rec">Recommended</span> : null}
                  </button>
                );
              })}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}

function PaletteBlock({ b }: { b: BlockCfg }) {
  const [picked, setPicked] = useState<number | null>(null);
  return (
    <div className="r-palette">
      {arr(b.swatches).map((w, i) => (
        <button
          key={i}
          type="button"
          aria-pressed={picked === i}
          className={`r-swatch${picked === i ? ' r-swatch-on' : ''}`}
          // Swatch colours are brand data from the cfg, not renderer literals.
          style={{ background: str(w?.hex), color: str(w?.fg, 'var(--ink)') }}
          onClick={() => setPicked(i)}
        >
          <span className="r-swatch-name">{str(w?.n)}</span>
          <span className="r-swatch-hex">{str(w?.hex)}</span>
        </button>
      ))}
    </div>
  );
}

/* ----------------------------------------------------- hero / actions / agent */

function HeroBlock({ b }: { b: BlockCfg }) {
  const preview = usePreview();
  const [value, setValue] = useState(str(b.input?.v));
  const left = !!b.left;
  return (
    <div className={`r-hero${left ? ' r-hero-left' : ''}`}>
      {b.eyebrow ? <span className="r-hero-eyebrow">{str(b.eyebrow)}</span> : null}
      {b.mark ? <AgentMark size={56} /> : null}
      <h1 className={b.big ? 'r-hero-title r-hero-title-big' : 'r-hero-title'}>
        {str(b.heroTitle)}
      </h1>
      {b.text ? <p className="r-hero-text">{str(b.text)}</p> : null}
      {b.input ? (
        <div className="r-hero-input">
          <span className="r-hero-input-icon">
            <Icon name={icon(b.input.icon, 'search')} size={20} />
          </span>
          <input
            aria-label={str(b.input.ph, 'Search')}
            value={value}
            placeholder={str(b.input.ph)}
            onChange={(e) => setValue(e.target.value)}
          />
          <IconButton
            icon={icon('mic')}
            label={preview ? previewLabel('Speak instead') : 'Speak instead'}
            title={preview ? PREVIEW_TITLE : undefined}
            variant="outline"
            disabled={preview}
          />
        </div>
      ) : null}
      {arr(b.actions).length ? (
        <div className="r-hero-actions">
          <ActionButtons items={b.actions} size="lg" />
        </div>
      ) : null}
    </div>
  );
}

function ActionsBlock({ b }: { b: BlockCfg }) {
  const justify = str(b.justify, 'flex-start');
  // "stretch" means the buttons share the row (POS Hold / Discount / Pay);
  // justify-content alone leaves them natural-width and a block button
  // wraps onto its own line.
  return (
    <div
      className={`r-actions${justify === 'stretch' ? ' r-actions-stretch' : ''}`}
      style={{ justifyContent: justify === 'stretch' ? 'flex-start' : justify }}
    >
      <ActionButtons items={b.items} />
    </div>
  );
}

function AgentBlock({ b }: { b: BlockCfg }) {
  const size = num(b.size, 72);
  const [mascotOk, setMascotOk] = useState(true);
  return (
    <div className="r-agent">
      {mascotOk ? (
        // Brand asset copied to apps/web/public/brand by the landing stream.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src="/brand/mascot.png"
          alt="Tectonic agent"
          width={size}
          height={size}
          className="r-agent-mascot"
          onError={() => setMascotOk(false)}
        />
      ) : (
        <AgentMark size={size} />
      )}
      <div className="r-agent-text">
        <span className="r-agent-who">{str(b.who, 'Tectonic agent')}</span>
        {b.agentTitle ? <span className="r-agent-title">{str(b.agentTitle)}</span> : null}
        {b.text ? <span className="r-agent-body">{str(b.text)}</span> : null}
      </div>
      {arr(b.actions).length ? (
        <div className="r-agent-actions">
          <ActionButtons items={b.actions} />
        </div>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- dispatch */

function renderBlock(b: BlockCfg): React.ReactNode {
  switch (str(b.type)) {
    case 'kpis': return <KpisBlock b={b} />;
    case 'line': return <LineBlock b={b} />;
    case 'bar': return <BarBlock b={b} />;
    case 'breakdown': return <BreakdownBlock b={b} />;
    case 'table':
    case 'lines': return <TableBlock b={b} />;
    case 'board': return <BoardBlock b={b} />;
    case 'record': return <RecordBlock b={b} />;
    case 'stages': return <StagesBlock b={b} />;
    case 'tabs': return <TabsBlock b={b} />;
    case 'feed': return <FeedBlock b={b} />;
    case 'alert':
      return (
        <Alert tone={alertTone(b.tone)} title={b.alertTitle ? str(b.alertTitle) : undefined}>
          {str(b.text)}
        </Alert>
      );
    case 'note': return <p className="r-note">{str(b.text)}</p>;
    case 'fields': return <FieldsBlock b={b} />;
    case 'list': return <ListBlock b={b} />;
    case 'cards': return <CardsBlock b={b} />;
    case 'gantt': return <GanttBlock b={b} />;
    case 'chat': return <ChatBlock b={b} />;
    case 'products': return <ProductsBlock b={b} />;
    case 'cart': return <CartBlock b={b} />;
    case 'stat': return <StatBlock b={b} />;
    case 'progress': return <ProgressBlock b={b} />;
    case 'kv': return <KvBlock b={b} />;
    case 'nav': return <NavBlock b={b} />;
    case 'toggles': return <TogglesBlock b={b} />;
    case 'choices': return <ChoicesBlock b={b} />;
    case 'palette': return <PaletteBlock b={b} />;
    case 'hero': return <HeroBlock b={b} />;
    case 'actions': return <ActionsBlock b={b} />;
    case 'agent': return <AgentBlock b={b} />;
    default:
      return (
        <p className="r-note">
          {`I do not know how to render a “${str(b.type, 'unknown')}” block yet, so I have left the rest of this screen as it is.`}
        </p>
      );
  }
}

export interface BlockProps {
  b: BlockCfg;
  /**
   * Preview mode for a standalone block (see PageProps.preview). Omit to
   * inherit the surrounding Page's mode.
   */
  preview?: boolean;
}

/**
 * Render one cfg block (all 30 types). Unknown or malformed blocks render
 * as a note; Block never throws.
 */
export function Block({ b, preview }: BlockProps) {
  const safe: BlockCfg = b && typeof b === 'object' ? b : { type: 'note', text: '' };
  const known = (BLOCK_TYPES as string[]).includes(str(safe.type));
  const body = (
    <BlockBoundary type={str(safe.type, 'unknown')}>
      <BlockShell b={known ? safe : { ...safe, title: safe.title ?? 'Unsupported block' }}>
        {renderBlock(safe)}
      </BlockShell>
    </BlockBoundary>
  );
  return preview === undefined ? body : (
    <PreviewContext.Provider value={preview}>{body}</PreviewContext.Provider>
  );
}
