'use client';

/**
 * Tectonic data / cards / shell / agent / chart components (stream 6).
 * Props follow design/system/components/index.d.ts; look follows
 * design/system/README.md. Token vars only — no hex literals.
 * Primitives come from './primitives', Icon from './icon' (stream 5).
 */
import * as React from 'react';
import {
  Avatar,
  AvatarStack,
  Button,
  Checkbox,
  HeatMeter,
  IconButton,
  QuantityStepper,
  StatusPill,
} from './primitives';
import { Icon } from './icon';

export type IconName =
  | 'arrow-up-right' | 'arrow-left' | 'chevron-left' | 'chevron-right' | 'chevron-down' | 'plus' | 'minus' | 'x' | 'check'
  | 'search' | 'sliders' | 'calendar' | 'bell' | 'mail' | 'phone' | 'file' | 'home' | 'chat' | 'folder' | 'grid' | 'cart'
  | 'box' | 'users' | 'user' | 'chart' | 'settings' | 'scan' | 'more' | 'printer' | 'trash' | 'download' | 'edit' | 'video'
  | 'send' | 'paperclip' | 'mic' | 'layers' | 'workflow' | 'card' | 'spark' | 'loader' | 'alert' | 'info' | 'check-circle'
  | 'clock' | 'trend-up' | 'trend-down' | 'factory' | 'truck' | 'receipt' | 'briefcase' | 'wrench' | 'clipboard-check' | 'tag' | 'bag'
  | 'building' | 'headset' | 'wallet' | 'kanban' | 'calculator' | 'globe';
export type Tone = 'positive' | 'caution' | 'warning' | 'danger' | 'neutral' | 'lime';
export interface Person { name: string; role?: string; src?: string }

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');
const CHART_COLORS = [
  'var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)',
  'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)',
];
const seriesColor = (color: string | undefined, i: number) => color ?? CHART_COLORS[i % CHART_COLORS.length];
/** NaN/Infinity in series data must not poison coordinates or tooltips. */
const cleanSeries = (series: Series[]): Series[] =>
  (Array.isArray(series) ? series : []).slice(0, 6).map((s) => ({
    ...s,
    values: (Array.isArray(s?.values) ? s.values : []).map((v) => (Number.isFinite(v) ? v : 0)),
  }));

/** Compact number formatter used by charts: 1200 → "1.2K". */
export function compact(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  const trim = (v: number) => {
    const s = v >= 100 ? String(Math.round(v)) : v.toFixed(1);
    return s.endsWith('.0') ? s.slice(0, -2) : s;
  };
  if (abs >= 1e9) return `${sign}${trim(abs / 1e9)}B`;
  if (abs >= 1e6) return `${sign}${trim(abs / 1e6)}M`;
  if (abs >= 1e3) return `${sign}${trim(abs / 1e3)}K`;
  return `${sign}${Number.isInteger(abs) ? abs : trim(abs)}`;
}

/* ============================== DataTable ============================== */

export interface Column<R> {
  key: string;
  header: React.ReactNode;
  width?: number | string;
  align?: 'left' | 'right' | 'center';
  render?: (row: R) => React.ReactNode;
}
/**
 * Row flags (extension): a row may carry `__group` (ReactNode label, rendered
 * as a full-width group header row) or `__total: true` (bold total row).
 * `isGroup` / `isTotal` are accepted as aliases. Group/total rows are never
 * selectable. `onRowClick` and `empty` are optional extensions.
 */
export interface DataTableProps<R = Record<string, unknown>> {
  columns: Column<R>[];
  rows: R[];
  rowKey?: keyof R & string;
  selectable?: boolean;
  selected?: unknown[];
  onSelect?: (keys: unknown[]) => void;
  footer?: React.ReactNode;
  page?: number;
  pages?: number;
  onPage?: (page: number) => void;
  caption?: string;
  onRowClick?: (row: R) => void;
  empty?: React.ReactNode;
  className?: string;
}

type RowFlags = { __group?: React.ReactNode; __total?: boolean; isGroup?: boolean; isTotal?: boolean };
const flagsOf = (row: unknown): RowFlags => (row && typeof row === 'object' ? (row as RowFlags) : {});
const isGroupRow = (row: unknown) => {
  const f = flagsOf(row);
  return f.__group !== undefined && f.__group !== false && f.__group !== null ? true : !!f.isGroup;
};
const isTotalRow = (row: unknown) => { const f = flagsOf(row); return !!f.__total || !!f.isTotal; };

export function DataTable<R>(props: DataTableProps<R>) {
  const {
    columns, rows, rowKey, selectable, selected, onSelect, footer,
    page, pages, onPage, caption, onRowClick, empty, className,
  } = props;
  const [internal, setInternal] = React.useState<unknown[]>([]);
  const sel = selected ?? internal;
  const keyOf = (row: R, i: number): unknown =>
    rowKey && row && typeof row === 'object' ? (row as Record<string, unknown>)[rowKey] ?? i : i;
  const selectableKeys = rows
    .map((row, i) => ({ row, key: keyOf(row, i) }))
    .filter(({ row }) => !isGroupRow(row) && !isTotalRow(row))
    .map(({ key }) => key);
  const allSelected = selectableKeys.length > 0 && selectableKeys.every((k) => sel.includes(k));
  const someSelected = selectableKeys.some((k) => sel.includes(k));
  const commit = (next: unknown[]) => { if (selected === undefined) setInternal(next); onSelect?.(next); };
  const toggle = (key: unknown, on: boolean) =>
    commit(on ? [...sel, key] : sel.filter((k) => k !== key));
  const colSpan = columns.length + (selectable ? 1 : 0);
  const showFoot = footer !== undefined || (pages !== undefined && pages > 1);

  return (
    <div className={cx('tt-table', className)}>
      <div className="tt-table__scroll">
        <table>
          {caption ? <caption className="tt-sr">{caption}</caption> : null}
          <thead>
            <tr>
              {selectable ? (
                <th className="tt-table__check" scope="col">
                  <Checkbox
                    label="Select all rows"
                    hideLabel
                    checked={allSelected}
                    aria-checked={someSelected && !allSelected ? 'mixed' : undefined}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      commit(e.target.checked ? selectableKeys : [])}
                  />
                </th>
              ) : null}
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  style={{
                    width: col.width,
                    textAlign: col.align ?? 'left',
                  }}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td className="tt-table__empty" colSpan={colSpan}>
                  {empty ?? 'No records yet.'}
                </td>
              </tr>
            ) : rows.map((row, i) => {
              const key = keyOf(row, i);
              if (isGroupRow(row)) {
                const label = flagsOf(row).__group;
                return (
                  <tr key={`group-${i}`} className="tt-table__group">
                    <th colSpan={colSpan} scope="colgroup">
                      {label === true || label === undefined
                        ? String((row as Record<string, unknown>)?.label ?? '')
                        : label}
                    </th>
                  </tr>
                );
              }
              const total = isTotalRow(row);
              const checked = sel.includes(key);
              return (
                <tr
                  key={`${String(key)}-${i}`}
                  className={cx(checked && 'is-selected', total && 'tt-table__total', onRowClick && !total && 'is-clickable')}
                  tabIndex={onRowClick && !total ? 0 : undefined}
                  onClick={onRowClick && !total ? () => onRowClick(row) : undefined}
                  onKeyDown={onRowClick && !total ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRowClick(row); }
                  } : undefined}
                >
                  {selectable ? (
                    <td className="tt-table__check">
                      {!total ? (
                        <Checkbox
                          label={`Select row ${i + 1}`}
                          hideLabel
                          checked={checked}
                          onChange={(e: React.ChangeEvent<HTMLInputElement>) => toggle(key, e.target.checked)}
                          onClick={(e: React.MouseEvent) => e.stopPropagation()}
                        />
                      ) : null}
                    </td>
                  ) : null}
                  {columns.map((col) => (
                    <td key={col.key} style={{ textAlign: col.align ?? 'left' }} className={col.align === 'right' ? 'tt-num' : undefined}>
                      {col.render
                        ? col.render(row)
                        : String((row as Record<string, unknown>)?.[col.key] ?? '')}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {showFoot ? (
        <div className="tt-table__foot">
          <span>{footer}</span>
          {pages !== undefined && pages > 1 ? (
            <span className="tt-pager">
              <IconButton
                icon="chevron-left"
                label="Previous page"
                variant="ghost"
                size="sm"
                disabled={(page ?? 1) <= 1}
                onClick={() => onPage?.(Math.max(1, (page ?? 1) - 1))}
              />
              <span className="tt-pager__page" aria-label={`Page ${page ?? 1} of ${pages}`}>
                {page ?? 1} / {pages}
              </span>
              <IconButton
                icon="chevron-right"
                label="Next page"
                variant="ghost"
                size="sm"
                disabled={(page ?? 1) >= pages}
                onClick={() => onPage?.(Math.min(pages, (page ?? 1) + 1))}
              />
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* ========================= Record / stages / board ========================= */

export interface RecordHeaderProps {
  id: string; icon?: IconName; status?: string; statusTone?: Tone;
  title: React.ReactNode; actions?: React.ReactNode;
  meta?: Array<{ label: string; value: React.ReactNode }>; className?: string;
}
export function RecordHeader({ id, icon, status, statusTone, title, actions, meta, className }: RecordHeaderProps) {
  return (
    <header className={cx('tt-record', className)}>
      <div className="tt-record__top">
        <div className="tt-record__titles">
          <div className="tt-record__id">
            {icon ? <Icon name={icon} size={16} aria-hidden /> : null}
            <span className="mono">{id}</span>
            {status ? <StatusPill tone={statusTone ?? 'neutral'}>{status}</StatusPill> : null}
          </div>
          <h1 className="title">{title}</h1>
        </div>
        {actions ? <div className="tt-record__actions">{actions}</div> : null}
      </div>
      {Array.isArray(meta) && meta.length > 0 ? (
        <dl className="tt-record__meta">
          {meta.map((m) => (
            <div key={m.label}>
              <dt>{m.label}</dt>
              <dd>{m.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </header>
  );
}

export interface StageTrackerProps {
  steps: Array<{ label: string; caption?: string; status?: 'done' | 'current' | 'todo' | 'blocked' }>;
  label?: string; className?: string;
}
export function StageTracker({ steps, label, className }: StageTrackerProps) {
  return (
    <ol className={cx('tt-stages', className)} aria-label={label ?? 'Progress'}>
      {(Array.isArray(steps) ? steps : []).map((rawStep) => {
        const step = (typeof rawStep === 'string' ? { label: rawStep } : rawStep) as StageTrackerProps['steps'][number];
        const status = step.status ?? 'todo';
        return (
          <li
            key={step.label}
            className={cx('tt-stage', `tt-stage--${status}`)}
            aria-current={status === 'current' ? 'step' : undefined}
          >
            <span className="tt-stage__dot" aria-hidden>
              {status === 'done' ? <Icon name="check" size={13} /> : null}
              {status === 'blocked' ? <Icon name="alert" size={13} /> : null}
            </span>
            <span className="tt-stage__text">
              <span className="label">{step.label}</span>
              {step.caption ? <span className="caption tt-muted">{step.caption}</span> : null}
              <span className="tt-sr">({status})</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export interface BoardColumnProps {
  title: string; count?: React.ReactNode; onAdd?: () => void;
  children?: React.ReactNode; className?: string;
}
export function BoardColumn({ title, count, onAdd, children, className }: BoardColumnProps) {
  return (
    <section className={cx('tt-column', className)} aria-label={title}>
      <div className="tt-column__head">
        <h3 className="label">{title}</h3>
        {count !== undefined ? <span className="tt-column__count tt-num">{count}</span> : null}
        {onAdd ? <IconButton icon="plus" label={`Add to ${title}`} variant="ghost" size="sm" onClick={onAdd} /> : null}
      </div>
      <div className="tt-column__body">{children}</div>
    </section>
  );
}

export interface WorkItemCardProps {
  id?: string; title: React.ReactNode; subtitle?: React.ReactNode;
  priority?: 'high' | 'medium' | 'low';
  progress?: number; progressLabel?: string; progressValue?: string;
  progressTone?: ProgressBarProps['tone'];
  due?: string; overdue?: boolean; people?: Person[]; active?: boolean;
  onOpen?: () => void; className?: string;
}
const PRIORITY_TONE: Record<string, Tone> = { high: 'danger', medium: 'warning', low: 'neutral' };
export function WorkItemCard(props: WorkItemCardProps) {
  const { id, title, subtitle, priority, progress, progressLabel, progressValue, progressTone, due, overdue, people, active, onOpen, className } = props;
  const interactive = !!onOpen;
  return (
    <article
      className={cx('tt-workitem', active && 'is-active', interactive && 'is-clickable', className)}
      onClick={onOpen}
      onKeyDown={interactive ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen?.(); } } : undefined}
      tabIndex={interactive ? 0 : undefined}
      role={interactive ? 'button' : undefined}
    >
      {(id || priority) ? (
        <div className="tt-workitem__top">
          {id ? <span className="mono tt-muted">{id}</span> : <span />}
          {priority ? (
            <StatusPill tone={PRIORITY_TONE[priority]}>
              {priority.charAt(0).toUpperCase() + priority.slice(1)} priority
            </StatusPill>
          ) : null}
        </div>
      ) : null}
      <div>
        <div className="body-strong">{title}</div>
        {subtitle ? <div className="caption tt-muted">{subtitle}</div> : null}
      </div>
      {progress !== undefined ? (
        <ProgressBar value={progress} label={progressLabel} valueLabel={progressValue} tone={progressTone} size="sm" />
      ) : null}
      {(due || (people && people.length > 0)) ? (
        <div className="tt-workitem__foot">
          {due ? (
            <span className={cx('tt-workitem__due', 'caption', overdue && 'is-overdue')}>
              <Icon name="clock" size={13} aria-hidden /> {due}
            </span>
          ) : <span />}
          {people && people.length > 0 ? <AvatarStack people={people} size={24} /> : null}
        </div>
      ) : null}
    </article>
  );
}

export interface ActivityFeedProps {
  items: Array<{ who?: string; action: React.ReactNode; target?: React.ReactNode; time: string; icon?: IconName; agent?: boolean }>;
  className?: string;
}
export function ActivityFeed({ items, className }: ActivityFeedProps) {
  return (
    <ol className={cx('tt-feed', className)}>
      {items.map((item, i) => (
        <li key={i} className="tt-feed__item">
          {item.agent
            ? <AgentMark size={28} />
            : (
              <span className="tt-feed__icon" aria-hidden>
                <Icon name={item.icon ?? 'check'} size={14} />
              </span>
            )}
          <div className="tt-feed__main">
            <span className="body">
              {item.who ? <strong>{item.who} </strong> : null}
              {item.action}
              {item.target ? <> <span className="tt-muted">{item.target}</span></> : null}
            </span>
            <time className="caption tt-subtle">{item.time}</time>
          </div>
        </li>
      ))}
    </ol>
  );
}

/* ============================== Module cards ============================== */

export interface ModuleCardProps {
  name: string; description?: string; icon?: IconName;
  status?: 'ready' | 'building' | 'draft' | 'error'; statusLabel?: string;
  meta?: string[]; onOpen?: () => void; className?: string;
}
const MODULE_STATUS: Record<string, { tone: Tone; label: string }> = {
  ready: { tone: 'positive', label: 'Ready' },
  building: { tone: 'caution', label: 'Building' },
  draft: { tone: 'neutral', label: 'Draft' },
  error: { tone: 'danger', label: 'Needs attention' },
};
export function ModuleCard({ name, description, icon, status, statusLabel, meta, onOpen, className }: ModuleCardProps) {
  const st = status ? MODULE_STATUS[status] : undefined;
  return (
    <article className={cx('tt-card', 'tt-card--outline', 'tt-notch', 'tt-module', className)}>
      {onOpen ? (
        <span className="tt-notch__btns">
          <IconButton icon="arrow-up-right" label={`Open ${name}`} variant="outline" size="sm" onClick={onOpen} />
        </span>
      ) : null}
      <span className="tt-module__icon" aria-hidden><Icon name={icon ?? 'layers'} size={20} /></span>
      <div>
        <h3 className="heading">{name}</h3>
        {description ? <p className="tt-module__desc body tt-muted">{description}</p> : null}
      </div>
      {(st || (meta && meta.length > 0)) ? (
        <div className="tt-module__foot">
          {st ? <StatusPill tone={st.tone}>{statusLabel ?? st.label}</StatusPill> : <span />}
          {meta && meta.length > 0 ? <span className="caption tt-subtle">{meta.join(' · ')}</span> : null}
        </div>
      ) : null}
    </article>
  );
}

export interface ModuleGridProps {
  suites: Array<{ name: string; modules: Array<{ name: string; icon?: IconName; installed?: boolean; caption?: string; badge?: React.ReactNode }> }>;
  onOpen?: (m: { name: string }) => void;
  onBuild?: (() => void) | false;
  buildTitle?: string; buildCaption?: string; className?: string;
}
export function ModuleGrid({ suites, onOpen, onBuild, buildTitle, buildCaption, className }: ModuleGridProps) {
  return (
    <div className={cx('tt-modgrid', className)}>
      {(Array.isArray(suites) ? suites : []).map((suite) => (
        <section key={suite.name} className="tt-suite" aria-label={suite.name}>
          <h3 className="tt-suite__name">{suite.name}</h3>
          <div className="tt-suite__tiles">
            {(Array.isArray(suite.modules) ? suite.modules : []).map((mod) => (
              <button
                key={mod.name}
                type="button"
                className={cx('tt-modtile', !mod.installed && 'is-available')}
                onClick={() => onOpen?.(mod)}
              >
                <span className="tt-modtile__icon" aria-hidden><Icon name={mod.icon ?? 'layers'} size={20} /></span>
                <span className="tt-modtile__text">
                  <span className="body-strong">{mod.name}</span>
                  <span className="caption tt-muted">{mod.caption ?? (mod.installed ? '' : 'Add module')}</span>
                </span>
                {mod.badge !== undefined ? <span className="tt-modtile__badge tt-num">{mod.badge}</span> : null}
              </button>
            ))}
          </div>
        </section>
      ))}
      {onBuild !== false ? (
        <button type="button" className="tt-buildtile" onClick={onBuild}>
          <AgentMark size={40} />
          <span className="tt-buildtile__text">
            <span className="heading">{buildTitle ?? 'Describe a new module'}</span>
            <span className="body">{buildCaption ?? 'Tell the agent how this part of your business works and it builds the module.'}</span>
          </span>
          <Icon name="arrow-up-right" size={20} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

/* ============================== Lead / task cards ============================== */

export interface LeadCardProps {
  name: string; role?: string; avatarSrc?: string; sources?: string[];
  heat?: 0 | 1 | 2 | 3 | 4 | 5; heatLabel?: string;
  onOpen?: () => void; className?: string;
}
export function LeadCard({ name, role, avatarSrc, sources, heat, heatLabel, onOpen, className }: LeadCardProps) {
  return (
    <article className={cx('tt-card', 'tt-card--outline', 'tt-notch', 'tt-lead', className)}>
      {onOpen ? (
        <span className="tt-notch__btns">
          <IconButton icon="arrow-up-right" label={`Open ${name}`} variant="outline" size="sm" onClick={onOpen} />
        </span>
      ) : null}
      <Avatar name={name} src={avatarSrc} size={44} />
      <div className="tt-lead__who">
        <span className="body-strong">{name}</span>
        {role ? <span className="caption tt-muted">{role}</span> : null}
        {sources && sources.length > 0 ? (
          <span className="tt-tags">
            {sources.map((s) => <span key={s} className="tt-tag">{s}</span>)}
          </span>
        ) : null}
      </div>
      {heat !== undefined ? (
        <div className="tt-lead__foot">
          <span className="caption tt-subtle">{heatLabel ?? 'Heat'}</span>
          <HeatMeter level={heat} label={heatLabel} />
        </div>
      ) : null}
    </article>
  );
}

export interface TaskCardProps {
  active?: boolean; person?: Person; icon?: IconName; title: React.ReactNode;
  date?: React.ReactNode; people?: Person[];
  assignee?: Person & { status?: string }; status?: React.ReactNode;
  actions?: Array<{ icon: IconName; label: string; primary?: boolean; onClick?: () => void }>;
  onOpen?: () => void; onRemind?: () => void; className?: string;
}
export function TaskCard(props: TaskCardProps) {
  const { active, person, icon, title, date, people, assignee, status, actions, onOpen, onRemind, className } = props;
  const notchButtons: Array<{ icon: IconName; label: string; onClick?: () => void }> = [];
  if (onRemind) notchButtons.push({ icon: 'bell', label: 'Remind me', onClick: onRemind });
  if (onOpen) notchButtons.push({ icon: 'arrow-up-right', label: 'Open task', onClick: onOpen });
  return (
    <article className={cx('tt-card', 'tt-notch', notchButtons.length > 1 && 'tt-notch--2', 'tt-task', active && 'is-active', className)}>
      {notchButtons.length > 0 ? (
        <span className="tt-notch__btns">
          {notchButtons.map((b) => (
            <IconButton
              key={b.label}
              icon={b.icon}
              label={b.label}
              variant={active ? 'on-lime' : 'outline'}
              size="sm"
              onClick={b.onClick}
            />
          ))}
        </span>
      ) : null}
      {person ? (
        <div className="tt-task__who">
          <Avatar name={person.name} src={person.src} size={32} tone={active ? 'lime' : undefined} />
          <span className="tt-cell-stack">
            <span className="body-strong">{person.name}</span>
            {person.role ? <small className="tt-task__soft">{person.role}</small> : null}
          </span>
        </div>
      ) : null}
      <div className="tt-task__what">
        <div className="tt-task__title">
          {icon ? <Icon name={icon} size={18} aria-hidden /> : null}
          <span>{title}</span>
        </div>
        {date ? (
          <div className="tt-task__meta caption tt-task__soft">
            <Icon name="calendar" size={13} aria-hidden /> {date}
          </div>
        ) : null}
      </div>
      {(assignee || status || (people && people.length > 0) || (actions && actions.length > 0)) ? (
        <div className="tt-task__foot">
          {assignee ? (
            <span className="tt-task__assignee">
              <Avatar name={assignee.name} src={assignee.src} size={28} />
              <span className="label">{status ?? assignee.status ?? assignee.name}</span>
            </span>
          ) : status ? <StatusPill tone={active ? 'lime' : 'neutral'}>{status}</StatusPill> : <span />}
          {people && people.length > 0 ? <AvatarStack people={people} size={28} /> : null}
          {actions && actions.length > 0 ? (
            <span className="tt-task__actions">
              {actions.map((a) => (
                <IconButton
                  key={a.label}
                  icon={a.icon}
                  label={a.label}
                  variant={a.primary ? 'lime' : active ? 'on-lime' : 'outline'}
                  size="sm"
                  onClick={a.onClick}
                />
              ))}
            </span>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

/* ============================== POS pieces ============================== */

export interface ProductTileProps {
  name: string; price: React.ReactNode; image?: string; icon?: IconName;
  onAdd?: () => void; className?: string;
}
export function ProductTile({ name, price, image, icon, onAdd, className }: ProductTileProps) {
  return (
    <article className={cx('tt-product', className)}>
      <div className="tt-product__media" aria-hidden>
        {image ? <img src={image} alt="" /> : <Icon name={icon ?? 'box'} size={36} />}
      </div>
      <div className="tt-product__info">
        <span className="body-strong">{name}</span>
        <span className="caption tt-muted tt-num">{price}</span>
      </div>
      {onAdd ? (
        <button type="button" className="tt-product__add" aria-label={`Add ${name}`} onClick={onAdd}>
          <Icon name="plus" size={14} aria-hidden />
        </button>
      ) : null}
    </article>
  );
}

export interface CartLineProps {
  name: string; price: React.ReactNode; qty?: number; onQty?: (n: number) => void;
  total?: React.ReactNode; image?: string; icon?: IconName;
  onRemove?: () => void; className?: string;
}
export function CartLine({ name, price, qty, onQty, total, image, icon, onRemove, className }: CartLineProps) {
  return (
    <div className={cx('tt-cartline', className)}>
      <span className="tt-cartline__thumb" aria-hidden>
        {image ? <img src={image} alt="" /> : <Icon name={icon ?? 'box'} size={20} />}
      </span>
      <div className="tt-cartline__info">
        <div className="body-strong">{name}</div>
        <div className="caption tt-muted tt-num">{price}</div>
      </div>
      <QuantityStepper value={qty ?? 1} onChange={onQty} min={0} label={`Quantity for ${name}`} />
      <div className="tt-cartline__end">
        {total !== undefined ? <span className="body-strong tt-num">{total}</span> : null}
        {onRemove ? (
          <IconButton icon="trash" label={`Remove ${name}`} variant="ghost" size="sm" onClick={onRemove} />
        ) : null}
      </div>
    </div>
  );
}

/* ============================== Shell pieces ============================== */

export interface ScheduleEvent {
  people: Person[]; label?: string; time?: string; live?: boolean;
  onOpen?: () => void; onJoin?: () => void;
}
export interface TopBarProps {
  title?: string; date?: React.ReactNode; events?: ScheduleEvent[];
  onExpand?: () => void; className?: string;
}
export function TopBar({ title, date, events, onExpand, className }: TopBarProps) {
  return (
    <div className={cx('tt-topbar', className)}>
      <span className="tt-topbar__title">{title ?? 'Your Schedule'}</span>
      {date !== undefined ? (
        <span className="tt-datechip">
          <span className="tt-datechip__icon" aria-hidden><Icon name="calendar" size={16} /></span>
          <span className="tt-num">{date}</span>
        </span>
      ) : null}
      {events && events.length > 0 ? (
        <div className="tt-topbar__track">
          {events.map((ev, i) => (
            <div key={i} className={cx('tt-event', ev.live ? 'tt-event--live' : 'tt-event--next')}>
              {Array.isArray(ev.people) && ev.people.length > 0 ? <AvatarStack people={ev.people} size={32} /> : null}
              <span className="tt-event__label">
                {ev.label}
                {ev.time ? <span className="tt-event__time tt-num">{ev.time}</span> : null}
              </span>
              {ev.live && ev.onJoin ? (
                <IconButton icon="video" label="Join now" variant="ink" size="sm" onClick={ev.onJoin} />
              ) : ev.onOpen ? (
                <IconButton
                  icon="arrow-up-right"
                  label={`Open ${ev.label ?? 'event'}`}
                  variant="on-inverse"
                  size="sm"
                  onClick={ev.onOpen}
                />
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {onExpand ? (
        <IconButton icon="arrow-up-right" label="Open full schedule" variant="on-inverse" size="md" onClick={onExpand} />
      ) : null}
    </div>
  );
}

export interface SideRailProps {
  items: Array<{ icon: IconName; label: string; active?: boolean }>;
  accent?: 'inverse' | 'lime'; showLabels?: boolean;
  onSelect?: (item: { icon: IconName; label: string }, index: number) => void;
  label?: string; className?: string;
}
export function SideRail({ items, accent, showLabels, onSelect, label, className }: SideRailProps) {
  return (
    <nav
      className={cx('tt-rail', `tt-rail--${accent ?? 'inverse'}`, showLabels && 'tt-rail--labels', className)}
      aria-label={label ?? 'Module pages'}
    >
      {items.map((item, i) => (
        <button
          key={`${item.label}-${i}`}
          type="button"
          className={cx('tt-rail__item', item.active && 'is-active')}
          aria-current={item.active ? 'page' : undefined}
          aria-label={showLabels ? undefined : item.label}
          title={showLabels ? undefined : item.label}
          onClick={() => onSelect?.(item, i)}
        >
          <span className="tt-rail__disc" aria-hidden><Icon name={item.icon} size={18} /></span>
          {showLabels ? <span className="tt-rail__label">{item.label}</span> : null}
        </button>
      ))}
    </nav>
  );
}

export interface ActionBarProps {
  lead?: React.ReactNode;
  actions?: Array<{ icon?: IconName; label: string; variant?: 'primary' | 'inverse' | 'outline' | 'ghost' | 'danger'; onClick?: () => void }>;
  className?: string;
}
export function ActionBar({ lead, actions, className }: ActionBarProps) {
  return (
    <div className={cx('tt-actionbar', className)}>
      <div className="tt-actionbar__lead">{lead}</div>
      {actions && actions.length > 0 ? (
        <div className="tt-actionbar__actions">
          {actions.map((a) => (
            <Button key={a.label} variant={a.variant ?? 'outline'} size="sm" icon={a.icon} onClick={a.onClick}>
              {a.label}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ============================== Agent ============================== */

/** The agent's lime spark disc. */
export function AgentMark({ size, busy }: { size?: number; busy?: boolean }) {
  const s = size ?? 32;
  return (
    <span
      className={cx('tt-agentmark', busy && 'is-busy')}
      style={{ width: s, height: s }}
      aria-hidden
    >
      <Icon name="spark" size={Math.round(s * 0.55)} />
    </span>
  );
}

export interface AgentComposerProps {
  value?: string; defaultValue?: string;
  onChange?: (v: string) => void; onSubmit?: (v: string) => void;
  placeholder?: string; suggestions?: string[];
  onSuggestion?: (s: string) => void;
  busy?: boolean; hint?: string; rows?: number; className?: string;
  /** Optional extensions: attach / voice buttons render only when wired. */
  onAttach?: () => void; onMic?: () => void;
}
export function AgentComposer(props: AgentComposerProps) {
  const { value, defaultValue, onChange, onSubmit, placeholder, suggestions, onSuggestion, busy, hint, rows, className, onAttach, onMic } = props;
  const [internal, setInternal] = React.useState(defaultValue ?? '');
  const text = value ?? internal;
  const setText = (v: string) => { if (value === undefined) setInternal(v); onChange?.(v); };
  const submit = () => {
    const v = text.trim();
    if (!v || busy) return;
    onSubmit?.(v);
    if (value === undefined) setInternal('');
  };
  return (
    <div className={cx('tt-composer', className)}>
      <div className="tt-composer__box">
        <AgentMark size={32} busy={busy} />
        <textarea
          value={text}
          rows={rows ?? 2}
          aria-label="Ask the Tectonic Agent"
          placeholder={placeholder ?? 'Describe a workflow, or ask the agent to do something…'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
          }}
        />
        <div className="tt-composer__tools">
          {onAttach ? <IconButton icon="paperclip" label="Attach a file" variant="ghost" size="sm" onClick={onAttach} /> : null}
          {onMic ? <IconButton icon="mic" label="Speak instead" variant="ghost" size="sm" onClick={onMic} /> : null}
          <span className="tt-composer__hint caption">{hint ?? 'Enter to send'}</span>
          <IconButton
            icon={busy ? 'loader' : 'send'}
            label={busy ? 'Working' : 'Send'}
            variant="lime"
            size="md"
            disabled={busy || text.trim().length === 0}
            className={busy ? 'tt-spin' : undefined}
            onClick={submit}
          />
        </div>
      </div>
      {suggestions && suggestions.length > 0 ? (
        <div className="tt-composer__suggest">
          {suggestions.map((s, si) => (
            <button
              key={`${s}-${si}`}
              type="button"
              className="tt-suggest"
              onClick={() => (onSuggestion ? onSuggestion(s) : setText(s))}
            >
              <Icon name="spark" size={12} aria-hidden /> {s}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export interface AgentMessageProps {
  from?: 'agent' | 'user'; name?: string; time?: string; avatarSrc?: string;
  busy?: boolean; children?: React.ReactNode;
  steps?: Array<{ label: string; detail?: string; status?: 'done' | 'running' | 'todo' | 'failed' }>;
  actions?: Array<{ label: string; icon?: IconName; primary?: boolean; onClick?: () => void }>;
  className?: string;
}
export function AgentMessage(props: AgentMessageProps) {
  const { from, name, time, avatarSrc, busy, children, steps, actions, className } = props;
  const isAgent = (from ?? 'agent') === 'agent';
  const displayName = name ?? (isAgent ? 'Tectonic Agent' : 'You');
  return (
    <div className={cx('tt-msg', !isAgent && 'tt-msg--user', className)}>
      {isAgent ? <AgentMark size={32} busy={busy} /> : <Avatar name={displayName} src={avatarSrc} size={32} />}
      <div className="tt-msg__main">
        <div className="tt-msg__head">
          <span className={cx('label', isAgent && 'tt-lime')}>{displayName}</span>
          {time ? <time className="caption tt-subtle">{time}</time> : null}
          {busy ? <span className="caption tt-muted">Working…</span> : null}
        </div>
        {children ? <div className="tt-msg__body body">{children}</div> : null}
        {steps && steps.length > 0 ? (
          <ul className="tt-steps">
            {steps.map((step, i) => {
              const status = step.status ?? 'done';
              return (
                <li key={i} className={cx('tt-step', `tt-step--${status}`)}>
                  <span className={cx('tt-step__icon', status === 'running' && 'tt-spin')} aria-hidden>
                    {status === 'done' ? <Icon name="check" size={11} /> : null}
                    {status === 'running' ? <Icon name="loader" size={13} /> : null}
                    {status === 'failed' ? <Icon name="x" size={11} /> : null}
                  </span>
                  <span>{step.label}<span className="tt-sr"> ({status})</span></span>
                  {step.detail ? <span className="tt-step__detail tt-muted">{step.detail}</span> : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        {actions && actions.length > 0 ? (
          <div className="tt-msg__actions">
            {actions.map((a) => (
              <Button
                key={a.label}
                variant={a.primary ? 'primary' : 'outline'}
                size="sm"
                icon={a.icon}
                onClick={a.onClick}
              >
                {a.label}
              </Button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ============================== Charts ============================== */

export interface Series { name: string; values: number[]; color?: string }

function useMeasuredWidth(fallback = 640) {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = React.useState(fallback);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => { if (el.clientWidth > 0) setWidth(el.clientWidth); };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

/** Round a data range out to ~4 clean ticks. */
function niceScale(min: number, max: number, tickCount = 4) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) { min = 0; max = 1; }
  if (min === max) { min = Math.min(0, min); max = max === 0 ? 1 : max * 1.2; }
  const span = max - min;
  const rawStep = span / tickCount;
  const mag = 10 ** Math.floor(Math.log10(rawStep));
  const norm = rawStep / mag;
  const step = (norm >= 5 ? 5 : norm >= 2 ? 2 : 1) * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v / step) * step);
  return { lo, hi: ticks[ticks.length - 1] ?? hi, ticks };
}

function ChartHead({ title, subtitle }: { title?: string; subtitle?: string }) {
  if (!title && !subtitle) return null;
  return (
    <figcaption className="tt-chart__head">
      <span className="label">{title}</span>
      {subtitle ? <span className="caption tt-subtle">{subtitle}</span> : null}
    </figcaption>
  );
}

function ChartLegend({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <div className="tt-legend" aria-hidden>
      {series.map((s, i) => (
        <span key={`${s.name}-${i}`} className="tt-legend__item">
          <i style={{ background: seriesColor(s.color, i) }} /> {s.name}
        </span>
      ))}
    </div>
  );
}

function HiddenDataTable({ labels, series, format }: { labels: string[]; series: Series[]; format: (v: number) => string }) {
  return (
    <div className="tt-sr">
      <table>
        <caption>Chart data</caption>
        <thead>
          <tr>
            <th scope="col">Category</th>
            {series.map((s, si) => <th key={`${s.name}-${si}`} scope="col">{s.name}</th>)}
          </tr>
        </thead>
        <tbody>
          {labels.map((label, i) => (
            <tr key={`${label}-${i}`}>
              <th scope="row">{label}</th>
              {series.map((s, si) => <td key={`${s.name}-${si}`}>{format(s.values[i] ?? 0)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ChartTip({ leftPct, title, rows }: {
  leftPct: number; title: string;
  rows: Array<{ name: string; value: string; color: string }>;
}) {
  const clamped = Math.min(88, Math.max(12, leftPct));
  return (
    <div className="tt-tip" style={{ left: `${clamped}%`, top: 0 }} role="status">
      <div className="tt-tip__title">{title}</div>
      {rows.map((r, ri) => (
        <div key={`${r.name}-${ri}`} className="tt-tip__row">
          <i style={{ background: r.color }} /> {r.name} <b className="tt-num">{r.value}</b>
        </div>
      ))}
    </div>
  );
}

/** Thin x labels so they never collide. */
const labelStep = (count: number, width: number) =>
  Math.max(1, Math.ceil(count / Math.max(2, Math.floor(width / 72))));

export interface LineChartProps {
  labels: string[]; series: Series[]; title?: string; subtitle?: string;
  format?: (v: number) => string; area?: boolean; height?: number; className?: string;
}
export function LineChart(props: LineChartProps) {
  const { labels, title, subtitle, area, className } = props;
  const series = cleanSeries(props.series);
  const fmt = props.format ?? compact;
  const height = props.height ?? 240;
  const { ref, width } = useMeasuredWidth();
  const [hover, setHover] = React.useState<number | null>(null);

  const endLabels = series.length > 1 && series.length <= 4;
  const padL = 44; const padR = endLabels ? 84 : 16; const padT = 12; const padB = 28;
  const plotW = Math.max(40, width - padL - padR);
  const plotH = Math.max(40, height - padT - padB);
  const all = series.flatMap((s) => s.values);
  const { lo, hi, ticks } = niceScale(Math.min(0, ...all), Math.max(...all, 0));
  const x = (i: number) => padL + (labels.length <= 1 ? plotW / 2 : (i / (labels.length - 1)) * plotW);
  const y = (v: number) => padT + (1 - (v - lo) / (hi - lo || 1)) * plotH;
  const step = labelStep(labels.length, plotW);

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * width;
    const idx = labels.length <= 1 ? 0
      : Math.round(((px - padL) / plotW) * (labels.length - 1));
    setHover(Math.min(labels.length - 1, Math.max(0, idx)));
  };

  return (
    <figure className={cx('tt-chart', className)}>
      <ChartHead title={title} subtitle={subtitle} />
      <ChartLegend series={series} />
      <div className="tt-chart__plot" ref={ref}>
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={title ?? 'Line chart'}
          tabIndex={0}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
          onKeyDown={(e) => {
            if (!labels.length) return;
            if (e.key === 'ArrowRight') { e.preventDefault(); setHover((h) => Math.min(labels.length - 1, (h ?? -1) + 1)); }
            if (e.key === 'ArrowLeft') { e.preventDefault(); setHover((h) => Math.max(0, (h ?? labels.length) - 1)); }
          }}
          onBlur={() => setHover(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line className={t === 0 ? 'tt-axis' : 'tt-grid'} x1={padL} x2={padL + plotW} y1={y(t)} y2={y(t)} />
              <text className="tt-tick" x={padL - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">{fmt(t)}</text>
            </g>
          ))}
          {labels.map((label, i) => (i % step === 0 || i === labels.length - 1 ? (
            <text key={`${label}-${i}`} className="tt-tick" x={x(i)} y={height - 8} textAnchor="middle">{label}</text>
          ) : null))}
          {area && series.length === 1 ? (
            <path
              d={`${series[0].values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(v)}`).join(' ')} L${x(labels.length - 1)},${y(Math.max(lo, 0))} L${x(0)},${y(Math.max(lo, 0))} Z`}
              fill={seriesColor(series[0].color, 0)}
              fillOpacity={0.12}
              stroke="none"
            />
          ) : null}
          {hover !== null ? (
            <line className="tt-crosshair" x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + plotH} />
          ) : null}
          {series.map((s, si) => {
            const color = seriesColor(s.color, si);
            const last = s.values.length - 1;
            return (
              <g key={`${s.name}-${si}`}>
                <polyline
                  className="tt-line"
                  stroke={color}
                  points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
                />
                {last >= 0 ? (
                  <circle className="tt-dot" cx={x(last)} cy={y(s.values[last])} r={4} fill={color} />
                ) : null}
                {hover !== null && s.values[hover] !== undefined ? (
                  <circle className="tt-dot" cx={x(hover)} cy={y(s.values[hover])} r={4} fill={color} />
                ) : null}
                {endLabels && last >= 0 ? (
                  <text className="tt-endlabel" x={x(last) + 10} y={y(s.values[last])} dominantBaseline="middle">
                    {s.name}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
        {hover !== null && labels[hover] !== undefined ? (
          <ChartTip
            leftPct={(x(hover) / width) * 100}
            title={labels[hover]}
            rows={series.map((s, si) => ({
              name: s.name, value: fmt(s.values[hover] ?? 0), color: seriesColor(s.color, si),
            }))}
          />
        ) : null}
      </div>
      <HiddenDataTable labels={labels} series={series} format={fmt} />
    </figure>
  );
}

export interface BarChartProps {
  labels: string[]; series: Series[]; stacked?: boolean;
  title?: string; subtitle?: string; format?: (v: number) => string;
  height?: number; target?: number; targetLabel?: string;
  highlight?: number; valueLabels?: boolean; className?: string;
}
function barPath(x0: number, y0: number, w: number, h: number, positive: boolean) {
  const r = Math.min(4, w / 2, Math.abs(h));
  if (h <= 0) return '';
  if (positive) {
    return `M${x0},${y0 + h} L${x0},${y0 + r} Q${x0},${y0} ${x0 + r},${y0} L${x0 + w - r},${y0} Q${x0 + w},${y0} ${x0 + w},${y0 + r} L${x0 + w},${y0 + h} Z`;
  }
  return `M${x0},${y0} L${x0 + w},${y0} L${x0 + w},${y0 + h - r} Q${x0 + w},${y0 + h} ${x0 + w - r},${y0 + h} L${x0 + r},${y0 + h} Q${x0},${y0 + h} ${x0},${y0 + h - r} Z`;
}

export function BarChart(props: BarChartProps) {
  const { labels, title, subtitle, stacked, target, targetLabel, highlight, valueLabels, className } = props;
  const series = cleanSeries(props.series);
  const fmt = props.format ?? compact;
  const height = props.height ?? 240;
  const { ref, width } = useMeasuredWidth();
  const [hover, setHover] = React.useState<number | null>(null);

  const padL = 44; const padR = 16; const padT = 20; const padB = 28;
  const plotW = Math.max(40, width - padL - padR);
  const plotH = Math.max(40, height - padT - padB);
  const totals = labels.map((_, i) => series.reduce((sum, s) => sum + Math.max(0, s.values[i] ?? 0), 0));
  const dataMax = stacked ? Math.max(...totals, 0) : Math.max(...series.flatMap((s) => s.values), 0);
  const dataMin = stacked ? 0 : Math.min(...series.flatMap((s) => s.values), 0);
  const { lo, hi, ticks } = niceScale(Math.min(0, dataMin), Math.max(dataMax, target ?? 0));
  const y = (v: number) => padT + (1 - (v - lo) / (hi - lo || 1)) * plotH;
  const band = labels.length > 0 ? plotW / labels.length : plotW;
  const groupW = Math.min(band * 0.72, stacked || series.length <= 1 ? 24 : series.length * 26);
  const barW = stacked || series.length <= 1
    ? Math.min(24, groupW)
    : Math.min(24, (groupW - (series.length - 1) * 2) / series.length);
  const step = labelStep(labels.length, plotW);
  const showValues = valueLabels ?? (series.length === 1 && !stacked && labels.length <= 12);

  const barFor = (value: number, x0: number, base: number) => {
    const top = y(base + value);
    const bottom = y(base);
    return { x: x0, y: Math.min(top, bottom), h: Math.abs(bottom - top), positive: value >= 0 };
  };

  return (
    <figure className={cx('tt-chart', className)}>
      <ChartHead title={title} subtitle={subtitle} />
      <ChartLegend series={series} />
      <div className="tt-chart__plot" ref={ref}>
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={title ?? 'Bar chart'}
          tabIndex={0}
          onPointerLeave={() => setHover(null)}
          onKeyDown={(e) => {
            if (!labels.length) return;
            if (e.key === 'ArrowRight') { e.preventDefault(); setHover((h) => Math.min(labels.length - 1, (h ?? -1) + 1)); }
            if (e.key === 'ArrowLeft') { e.preventDefault(); setHover((h) => Math.max(0, (h ?? labels.length) - 1)); }
          }}
          onBlur={() => setHover(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line className={t === 0 ? 'tt-axis' : 'tt-grid'} x1={padL} x2={padL + plotW} y1={y(t)} y2={y(t)} />
              <text className="tt-tick" x={padL - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">{fmt(t)}</text>
            </g>
          ))}
          {labels.map((label, i) => {
            const cxBand = padL + band * i + band / 2;
            const groupX = cxBand - (stacked || series.length <= 1 ? barW : barW * series.length + (series.length - 1) * 2) / 2;
            let stackBase = 0;
            return (
              <g key={`${label}-${i}`} className={hover === i ? 'is-hover' : undefined}>
                <rect
                  className="tt-band"
                  x={padL + band * i}
                  y={padT}
                  width={band}
                  height={plotH}
                  onPointerEnter={() => setHover(i)}
                />
                {series.map((s, si) => {
                  const value = s.values[i] ?? 0;
                  const dimmed = highlight !== undefined && series.length === 1 && highlight !== i;
                  const color = dimmed ? 'var(--chart-muted)' : seriesColor(s.color, si);
                  if (stacked) {
                    const seg = barFor(Math.max(0, value), groupX, stackBase);
                    stackBase += Math.max(0, value);
                    const gap = si < series.length - 1 && seg.h > 2 ? 2 : 0;
                    return (
                      <path
                        key={`${s.name}-${si}`}
                        d={barPath(seg.x, seg.y + gap, barW, Math.max(0, seg.h - gap), true)}
                        fill={color}
                        pointerEvents="none"
                      />
                    );
                  }
                  const bx = groupX + si * (barW + 2);
                  const seg = barFor(value, bx, 0);
                  return (
                    <g key={`${s.name}-${si}`} pointerEvents="none">
                      <path d={barPath(seg.x, seg.y, barW, seg.h, seg.positive)} fill={color} />
                      {showValues ? (
                        <text
                          className="tt-vallabel"
                          x={bx + barW / 2}
                          y={seg.positive ? seg.y - 5 : seg.y + seg.h + 13}
                          textAnchor="middle"
                        >
                          {fmt(value)}
                        </text>
                      ) : null}
                    </g>
                  );
                })}
                {i % step === 0 || i === labels.length - 1 ? (
                  <text className="tt-tick" x={cxBand} y={height - 8} textAnchor="middle">{label}</text>
                ) : null}
              </g>
            );
          })}
          {target !== undefined ? (
            <g>
              <line className="tt-target" x1={padL} x2={padL + plotW} y1={y(target)} y2={y(target)} />
              <text className="tt-vallabel" x={padL + plotW} y={y(target) - 5} textAnchor="end">
                {targetLabel ?? `Target ${fmt(target)}`}
              </text>
            </g>
          ) : null}
        </svg>
        {hover !== null && labels[hover] !== undefined ? (
          <ChartTip
            leftPct={((padL + band * hover + band / 2) / width) * 100}
            title={labels[hover]}
            rows={[
              ...series.map((s, si) => ({
                name: s.name, value: fmt(s.values[hover] ?? 0), color: seriesColor(s.color, si),
              })),
              ...(stacked && series.length > 1
                ? [{ name: 'Total', value: fmt(totals[hover] ?? 0), color: 'var(--chart-muted)' }]
                : []),
            ]}
          />
        ) : null}
      </div>
      <HiddenDataTable labels={labels} series={series} format={fmt} />
    </figure>
  );
}

export interface SparklineProps {
  values: number[]; width?: number; height?: number;
  color?: string; label?: string; className?: string;
}
export function Sparkline({ values, width, height, color, label, className }: SparklineProps) {
  const w = width ?? 96; const h = height ?? 32;
  const stroke = color ?? 'var(--chart-1)';
  const clean = (Array.isArray(values) ? values : []).map((v) => (Number.isFinite(v) ? v : 0));
  if (clean.length === 0) return <svg className={cx('tt-spark', className)} width={w} height={h} aria-hidden />;
  const min = Math.min(...clean); const max = Math.max(...clean);
  const pad = 4;
  const x = (i: number) => pad + (clean.length <= 1 ? (w - pad * 2) / 2 : (i / (clean.length - 1)) * (w - pad * 2));
  const y = (v: number) => pad + (1 - (max === min ? 0.5 : (v - min) / (max - min))) * (h - pad * 2);
  const last = clean.length - 1;
  return (
    <svg
      className={cx('tt-spark', className)}
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label={label ?? `Trend from ${compact(clean[0])} to ${compact(clean[last])}`}
    >
      <polyline
        className="tt-line"
        stroke={stroke}
        points={clean.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
      />
      <circle className="tt-dot" cx={x(last)} cy={y(clean[last])} r={3} fill={stroke} />
    </svg>
  );
}

export interface ProgressBarProps {
  value: number; max?: number; label?: string; valueLabel?: React.ReactNode;
  tone?: 'lime' | 'warning' | 'danger' | 'neutral'; size?: 'sm'; className?: string;
}
export function ProgressBar({ value, max, label, valueLabel, tone, size, className }: ProgressBarProps) {
  const total = max ?? 100;
  const rawPct = total > 0 && Number.isFinite(value) ? (value / total) * 100 : 0;
  const pct = Math.min(100, Math.max(0, rawPct));
  const fillPct = pct;
  return (
    <div className={cx('tt-progress', `tt-progress--${tone ?? 'lime'}`, size === 'sm' && 'tt-progress--sm', className)}>
      {(label || valueLabel !== undefined) ? (
        <div className="tt-progress__head">
          <span>{label}</span>
          <span className="tt-num">{valueLabel ?? `${Math.round(pct)}%`}</span>
        </div>
      ) : null}
      <div
        className="tt-progress__track"
        role="progressbar"
        aria-label={label ?? 'Progress'}
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="tt-progress__fill" style={{ width: `${fillPct}%` }} />
      </div>
    </div>
  );
}

export interface BreakdownBarProps {
  items: Array<{ label: string; value: number; color?: string }>;
  title?: string; total?: React.ReactNode;
  format?: (v: number) => string; className?: string;
}
export function BreakdownBar({ items, title, total, format, className }: BreakdownBarProps) {
  const fmt = format ?? compact;
  const sum = items.reduce((a, item) => a + Math.max(0, item.value), 0);
  const pct = (v: number) => (sum > 0 ? (Math.max(0, v) / sum) * 100 : 0);
  return (
    <figure className={cx('tt-breakdown', className)}>
      {(title || total !== undefined) ? (
        <figcaption className="tt-chart__head">
          <span className="label">{title}</span>
          {total !== undefined ? <span className="body-strong tt-num">{total}</span> : null}
        </figcaption>
      ) : null}
      <div
        className="tt-breakdown__bar"
        role="img"
        aria-label={items.map((item) => `${item.label} ${Math.round(pct(item.value))}%`).join(', ')}
      >
        {items.map((item, i) => (
          <span
            key={`${item.label}-${i}`}
            style={{ width: `${pct(item.value)}%`, background: seriesColor(item.color, i) }}
          />
        ))}
      </div>
      <ul className="tt-breakdown__legend">
        {items.map((item, i) => (
          <li key={`${item.label}-${i}`}>
            <i style={{ background: seriesColor(item.color, i) }} aria-hidden />
            <span className="tt-breakdown__name">{item.label}</span>
            <span className="tt-muted tt-num">{Math.round(pct(item.value))}%</span>
            <b className="tt-num">{fmt(Math.max(0, Number.isFinite(item.value) ? item.value : 0))}</b>
          </li>
        ))}
      </ul>
    </figure>
  );
}

export interface KpiCardProps {
  label: string; value: React.ReactNode; icon?: IconName;
  delta?: React.ReactNode;
  deltaTone?: 'positive' | 'warning' | 'caution' | 'danger' | 'lime';
  direction?: 'up' | 'down'; caption?: React.ReactNode;
  trend?: number[]; trendColor?: string; className?: string;
}
export function KpiCard(props: KpiCardProps) {
  const { label, value, icon, delta, deltaTone, direction, caption, trend, trendColor, className } = props;
  const tone = deltaTone ?? 'positive';
  const dir = direction ?? (tone === 'danger' || tone === 'warning' ? 'down' : 'up');
  return (
    <article className={cx('tt-kpi', className)}>
      <div className="tt-kpi__head">
        {icon ? (
          <span className="tt-kpi__icon" aria-hidden><Icon name={icon} size={15} /></span>
        ) : null}
        <span className="caption tt-muted">{label}</span>
      </div>
      <div className="tt-kpi__row">
        <span className="tt-kpi__value tt-num">{value}</span>
        {trend && trend.length > 0 ? (
          <Sparkline values={trend} color={trendColor} label={`${label} trend`} />
        ) : null}
      </div>
      {(delta !== undefined || caption) ? (
        <div className="tt-kpi__foot">
          {delta !== undefined ? (
            <span className={cx('tt-delta', `tt-delta--${tone}`)}>
              <Icon name={dir === 'up' ? 'trend-up' : 'trend-down'} size={11} aria-hidden />
              <span className="tt-num">{delta}</span>
            </span>
          ) : null}
          {caption ? <span className="caption tt-subtle">{caption}</span> : null}
        </div>
      ) : null}
    </article>
  );
}
