'use client';

/**
 * Tectonic UI primitives (stream 5).
 *
 * Ported from design/system/components (index.d.ts props, bundle.css look).
 * Colour, radius and spacing come only from tokens.css variables via
 * primitives.css — no hex literals here or there.
 *
 * The file is a client component because Tabs, Switch, QuantityStepper,
 * SearchField (and SectionHeader's filter state) hold local state; the
 * presentational pieces in the same file ride along so ownership stays in
 * the three files this stream owns.
 */
import * as React from 'react';
import { Icon, type IconName } from './icon';

export type Tone = 'positive' | 'caution' | 'warning' | 'danger' | 'neutral' | 'lime';
export interface Person {
  name: string;
  role?: string;
  src?: string;
}

type Btn = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'>;

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/** Controlled when `value` is given, otherwise held locally. */
function useControllable<T>(
  value: T | undefined,
  initial: T,
  onChange?: (next: T) => void,
): [T, (next: T) => void] {
  const [local, setLocal] = React.useState(initial);
  const controlled = value !== undefined;
  const set = React.useCallback(
    (next: T) => {
      if (!controlled) setLocal(next);
      onChange?.(next);
    },
    [controlled, onChange],
  );
  return [controlled ? (value as T) : local, set];
}

/* ------------------------------------------------------------------ Button */

/** Labelled action. One primary (lime) per view. */
export interface ButtonProps extends Btn {
  variant?: 'primary' | 'inverse' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  shape?: 'pill' | 'rect';
  icon?: IconName;
  iconEnd?: IconName;
  block?: boolean;
  children?: React.ReactNode;
}

export function Button({
  variant = 'inverse',
  size = 'md',
  shape = 'pill',
  icon,
  iconEnd,
  block,
  className,
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  const iconSize = size === 'lg' ? 20 : 16;
  return (
    <button
      type={type}
      className={cx('tt-btn', `tt-btn--${variant}`, `tt-btn--${size}`, `tt-btn--${shape}`, block && 'tt-btn--block', className)}
      {...rest}
    >
      {icon ? (
        <span className="tt-btn__icon" aria-hidden="true">
          <Icon name={icon} size={iconSize} />
        </span>
      ) : null}
      {children != null ? <span className="tt-btn__label">{children}</span> : null}
      {iconEnd ? <Icon name={iconEnd} size={iconSize} /> : null}
    </button>
  );
}

/* -------------------------------------------------------------- IconButton */

/** Circular one-icon button; `label` is the accessible name. */
export interface IconButtonProps extends Btn {
  icon: IconName;
  label: string;
  variant?: 'outline' | 'ghost' | 'inverse' | 'lime' | 'on-lime' | 'ink' | 'on-inverse';
  size?: 'sm' | 'md' | 'lg';
  badge?: React.ReactNode;
}

export function IconButton({
  icon,
  label,
  variant = 'outline',
  size = 'md',
  badge,
  className,
  type = 'button',
  title,
  ...rest
}: IconButtonProps) {
  const px = size === 'sm' ? 16 : size === 'lg' ? 22 : 18;
  const badgeIsText = typeof badge === 'string' || typeof badge === 'number';
  return (
    <button
      type={type}
      aria-label={badgeIsText ? `${label} (${badge})` : label}
      title={title ?? label}
      className={cx('tt-ibtn', `tt-ibtn--${variant}`, `tt-ibtn--${size}`, className)}
      {...rest}
    >
      <Icon name={icon} size={px} />
      {badge != null ? (
        <span className="tt-ibtn__badge tt-num" aria-hidden="true">
          {badge}
        </span>
      ) : null}
    </button>
  );
}

/* -------------------------------------------------------------------- Chip */

/** Toggleable filter pill. */
export interface ChipProps extends Btn {
  selected?: boolean;
  count?: React.ReactNode;
  icon?: IconName;
  children?: React.ReactNode;
}

export function Chip({ selected, count, icon, className, type = 'button', children, ...rest }: ChipProps) {
  return (
    <button
      type={type}
      aria-pressed={!!selected}
      className={cx('tt-chip', selected && 'is-selected', className)}
      {...rest}
    >
      {icon ? <Icon name={icon} size={14} /> : null}
      <span>{children}</span>
      {count != null ? <span className="tt-chip__count tt-num">{count}</span> : null}
    </button>
  );
}

/* ------------------------------------------------------------- SearchField */

/** Pill search input with optional barcode scan. */
export interface SearchFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  onScan?: () => void;
}

export function SearchField({
  label,
  onScan,
  className,
  type = 'search',
  placeholder = 'Search product, SKU or barcode…',
  disabled,
  ...rest
}: SearchFieldProps) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  return (
    <div
      className={cx('tt-search', disabled && 'is-disabled', className)}
      onClick={(event) => {
        // Tapping anywhere on the pill (not the scan button) focuses the input.
        if (!(event.target as HTMLElement).closest('button')) inputRef.current?.focus();
      }}
    >
      <Icon name="search" size={18} className="tt-search__icon" />
      <input
        ref={inputRef}
        type={type}
        placeholder={placeholder}
        aria-label={label ?? placeholder}
        disabled={disabled}
        {...rest}
      />
      {onScan ? (
        <IconButton icon="scan" label="Scan barcode" variant="ghost" size="sm" disabled={disabled} onClick={onScan} />
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- Checkbox */

/** 18px checkbox; lime when checked. */
export interface CheckboxProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hideLabel?: boolean;
  /** Tri-state for select-all headers; not in the original .d.ts, additive. */
  indeterminate?: boolean;
}

export function Checkbox({ label, hideLabel, indeterminate, className, disabled, ...rest }: CheckboxProps) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (inputRef.current) inputRef.current.indeterminate = !!indeterminate;
  }, [indeterminate]);
  return (
    <label className={cx('tt-check', disabled && 'is-disabled', className)}>
      <input
        ref={inputRef}
        aria-label={hideLabel ? label : undefined}
        disabled={disabled}
        {...rest}
        type="checkbox"
      />
      <span className="tt-check__box" aria-hidden="true">
        <Icon name="check" size={14} strokeWidth={2.25} />
      </span>
      {hideLabel ? <span className="tt-sr">{label}</span> : <span className="tt-check__label">{label}</span>}
    </label>
  );
}

/* --------------------------------------------------------- QuantityStepper */

/** "– 2 +" quantity pill. */
export interface QuantityStepperProps {
  value?: number;
  defaultValue?: number;
  onChange?: (n: number) => void;
  min?: number;
  max?: number;
  label?: string;
  className?: string;
}

export function QuantityStepper({
  value,
  defaultValue = 1,
  onChange,
  min = 0,
  max = 999,
  label = 'Quantity',
  className,
}: QuantityStepperProps) {
  const [current, setCurrent] = useControllable(value, defaultValue, onChange);
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  const safe = Number.isFinite(current) ? current : lo;
  const clamped = Math.min(hi, Math.max(lo, safe));
  const step = (delta: number) => setCurrent(Math.min(hi, Math.max(lo, clamped + delta)));
  const shown = Number.isInteger(clamped) ? String(clamped) : String(Math.round(clamped * 10000) / 10000);
  return (
    <div className={cx('tt-stepper', className)} role="group" aria-label={label}>
      <button
        type="button"
        aria-label={`Decrease ${label.toLowerCase()}`}
        disabled={clamped <= lo}
        onClick={() => step(-1)}
      >
        <Icon name="minus" size={14} />
      </button>
      <output aria-live="polite" aria-label={label}>
        {shown}
      </output>
      <button
        type="button"
        aria-label={`Increase ${label.toLowerCase()}`}
        disabled={clamped >= hi}
        onClick={() => step(1)}
      >
        <Icon name="plus" size={14} />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ Avatar */

function initials(name: string): string {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = Array.from(parts[0])[0] ?? '';
  const last = parts.length > 1 ? (Array.from(parts[parts.length - 1])[0] ?? '') : '';
  return (first + last).toUpperCase();
}

/** Photo or initials in a circle. */
export interface AvatarProps {
  name: string;
  src?: string;
  size?: number;
  tone?: 'lime' | 'paper';
  className?: string;
}

export function Avatar({ name, src, size = 36, tone, className }: AvatarProps) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [src]);
  const showPhoto = !!src && !failed;
  return (
    <span
      className={cx('tt-avatar', tone && `tt-avatar--${tone}`, className)}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
      title={name}
      role="img"
      aria-label={name}
    >
      {showPhoto ? (
        // Plain img: avatar sources are arbitrary user photos, not build assets.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" onError={() => setFailed(true)} />
      ) : (
        <span aria-hidden="true">{initials(name)}</span>
      )}
    </span>
  );
}

/** Overlapping avatars with +N. */
export interface AvatarStackProps {
  people: Array<Person | string>;
  max?: number;
  size?: number;
  className?: string;
}

export function AvatarStack({ people, max = 3, size = 28, className }: AvatarStackProps) {
  const shown = people.slice(0, Math.max(0, max));
  const extra = people.length - shown.length;
  const names = people.map((p) => (typeof p === 'string' ? p : p.name)).join(', ');
  return (
    <span className={cx('tt-stack', className)} role="group" aria-label={names || undefined}>
      {shown.map((person, index) => {
        const name = typeof person === 'string' ? person : person.name;
        const src = typeof person === 'string' ? undefined : person.src;
        return <Avatar key={`${name}-${index}`} name={name} src={src} size={size} />;
      })}
      {extra > 0 ? (
        <span
          className="tt-avatar tt-stack__more tt-num"
          style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
          title={`${extra} more`}
          aria-label={`${extra} more`}
          role="img"
        >
          +{extra}
        </span>
      ) : null}
    </span>
  );
}

/* -------------------------------------------------------------- StatusPill */

/** One or two words of record state. */
export interface StatusPillProps {
  tone?: Tone;
  icon?: IconName;
  children?: React.ReactNode;
  className?: string;
}

export function StatusPill({ tone = 'neutral', icon, children, className }: StatusPillProps) {
  return (
    <span className={cx('tt-pill', `tt-pill--${tone}`, className)}>
      {icon ? <Icon name={icon} size={12} strokeWidth={2} /> : null}
      {children}
    </span>
  );
}

/* --------------------------------------------------------------- HeatMeter */

/** Five-dot warmth score. */
export interface HeatMeterProps {
  level: 0 | 1 | 2 | 3 | 4 | 5;
  label?: string;
  className?: string;
}

export function HeatMeter({ level, label, className }: HeatMeterProps) {
  const clamped = Number.isFinite(level) ? Math.max(0, Math.min(5, Math.round(level))) : 0;
  // Lit dots run red → orange → yellow → lime; unlit dots are heat-1.
  const lit = [2, 3, 4, 5, 5] as const;
  return (
    <span
      className={cx('tt-heat', className)}
      role="img"
      aria-label={`${label ? `${label}: ` : 'Heat: '}${clamped} of 5`}
    >
      {label ? (
        <span className="tt-heat__label" aria-hidden="true">
          {label}
        </span>
      ) : null}
      <span className="tt-heat__dots" aria-hidden="true">
        {lit.map((heat, index) => (
          <i key={index} data-heat={index < clamped ? heat : 1} />
        ))}
      </span>
    </span>
  );
}

/* --------------------------------------------------------------- TextField */

/** Labelled text input with hint, error and units. */
export interface TextFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'prefix'> {
  label?: string;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  prefix?: React.ReactNode;
  suffix?: React.ReactNode;
  multiline?: boolean;
}

export function TextField({
  label,
  hint,
  error,
  prefix,
  suffix,
  multiline,
  className,
  id: idProp,
  disabled,
  type = 'text',
  'aria-describedby': callerDescribedBy,
  ...rest
}: TextFieldProps) {
  const autoId = React.useId();
  const id = idProp ?? autoId;
  const message = error ?? hint;
  const describedBy = [message ? `${id}-msg` : undefined, callerDescribedBy]
    .filter(Boolean)
    .join(' ') || undefined;
  const shared = {
    id,
    disabled,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
  } as const;
  return (
    <div className={cx('tt-field', error ? 'is-error' : undefined, disabled ? 'is-disabled' : undefined, className)}>
      {label ? (
        <label htmlFor={id} className="tt-field__label">
          {label}
        </label>
      ) : null}
      <div className={cx('tt-field__box', multiline && 'is-multi')}>
        {prefix != null ? <span className="tt-field__affix">{prefix}</span> : null}
        {multiline ? (
          <textarea
            rows={3}
            {...shared}
            {...(rest as unknown as React.TextareaHTMLAttributes<HTMLTextAreaElement>)}
          />
        ) : (
          <input type={type} {...shared} {...rest} />
        )}
        {suffix != null ? <span className="tt-field__affix">{suffix}</span> : null}
      </div>
      {message ? (
        <div id={describedBy} className="tt-field__msg" role={error ? 'alert' : undefined}>
          {error ? <Icon name="alert" size={14} /> : null}
          <span>{message}</span>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Select */

/** Native select styled like TextField. */
export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: React.ReactNode;
  options: Array<string | { value: string; label: string }>;
}

export function Select({ label, hint, options, className, id: idProp, disabled, ...rest }: SelectProps) {
  const autoId = React.useId();
  const id = idProp ?? autoId;
  const describedBy = hint ? `${id}-msg` : undefined;
  return (
    <div className={cx('tt-field', disabled && 'is-disabled', className)}>
      {label ? (
        <label htmlFor={id} className="tt-field__label">
          {label}
        </label>
      ) : null}
      <div className="tt-field__box tt-select">
        <select id={id} disabled={disabled} aria-describedby={describedBy} {...rest}>
          {options.map((option) => {
            const value = typeof option === 'string' ? option : option.value;
            const text = typeof option === 'string' ? option : option.label;
            return (
              <option key={value} value={value}>
                {text}
              </option>
            );
          })}
        </select>
        <Icon name="chevron-down" size={16} className="tt-select__chev" />
      </div>
      {hint ? (
        <div id={describedBy} className="tt-field__msg">
          <span>{hint}</span>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Switch */

/** Immediate on/off setting. */
export interface SwitchProps {
  label?: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (on: boolean) => void;
  disabled?: boolean;
  className?: string;
}

export function Switch({ label, checked, defaultChecked = false, onChange, disabled, className }: SwitchProps) {
  const [on, setOn] = useControllable(checked, defaultChecked, onChange);
  const toggle = () => {
    if (!disabled) setOn(!on);
  };
  return (
    <span className={cx('tt-switch', disabled && 'is-disabled', className)}>
      <button
        type="button"
        role="switch"
        aria-checked={!!on}
        aria-label={label}
        disabled={disabled}
        className="tt-switch__track"
        onClick={toggle}
      >
        <span className="tt-switch__knob" aria-hidden="true" />
      </button>
      {label ? (
        <span className="tt-switch__label" aria-hidden="true" onClick={toggle}>
          {label}
        </span>
      ) : null}
    </span>
  );
}

/* -------------------------------------------------------------------- Tabs */

/** Pill tabs for views of one record or module. */
export interface TabsProps {
  items: Array<{ id?: string; label: string; icon?: IconName; count?: React.ReactNode }>;
  value?: string;
  onChange?: (id: string) => void;
  label?: string;
  className?: string;
}

export function Tabs({ items, value, onChange, label, className }: TabsProps) {
  // Duplicate labels/ids get a suffix so keys and selection stay unique.
  const seen = new Map<string, number>();
  const ids = items.map((item) => {
    const base = item.id ?? item.label;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base}-${n + 1}`;
  });
  const [rawCurrent, setCurrent] = useControllable(value, ids[0], onChange);
  const current = ids.includes(rawCurrent) ? rawCurrent : ids[0];
  const refs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = Math.max(0, ids.indexOf(current));

  const onKeyDown = (event: React.KeyboardEvent, index: number) => {
    let next: number | null = null;
    const rtl = (event.currentTarget as HTMLElement).closest('[dir="rtl"]') != null;
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const backward = rtl ? 'ArrowRight' : 'ArrowLeft';
    if (event.key === forward) next = (index + 1) % items.length;
    else if (event.key === backward) next = (index - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    if (next == null || !items.length) return;
    event.preventDefault();
    setCurrent(ids[next]);
    refs.current[next]?.focus();
  };

  return (
    <div className={cx('tt-tabs', className)} role="tablist" aria-label={label}>
      {items.map((item, index) => {
        const id = ids[index];
        const selected = current === id;
        return (
          <button
            key={id}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={index === selectedIndex ? 0 : -1}
            className={cx('tt-tab', selected && 'is-selected')}
            onClick={() => setCurrent(id)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {item.icon ? <Icon name={item.icon} size={16} /> : null}
            <span>{item.label}</span>
            {item.count != null ? <span className="tt-tab__count tt-num">{item.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------- Alert */

/** Inline message; tone "agent" for things the agent found. */
export interface AlertProps {
  tone?: 'info' | 'positive' | 'warning' | 'danger' | 'agent';
  title?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  onDismiss?: () => void;
  icon?: IconName;
  className?: string;
}

const ALERT_ICONS: Record<NonNullable<AlertProps['tone']>, IconName> = {
  info: 'info',
  positive: 'check-circle',
  warning: 'alert',
  danger: 'alert',
  agent: 'spark',
};

export function Alert({ tone = 'info', title, children, action, onDismiss, icon, className }: AlertProps) {
  return (
    <div
      className={cx('tt-alert', `tt-alert--${tone}`, className)}
      role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'}
    >
      <span className="tt-alert__icon" aria-hidden="true">
        <Icon name={icon ?? ALERT_ICONS[tone]} size={18} />
      </span>
      <div className="tt-alert__main">
        {title ? <div className="tt-body-strong body-strong">{title}</div> : null}
        {children ? <div className="tt-alert__text">{children}</div> : null}
      </div>
      {action ? <div className="tt-alert__action">{action}</div> : null}
      {onDismiss ? <IconButton icon="x" label="Dismiss" variant="ghost" size="sm" onClick={onDismiss} /> : null}
    </div>
  );
}

/* ------------------------------------------------------------------- Panel */

/** Titled container: outline, surface or the floating paper sheet. */
export interface PanelProps {
  tone?: 'outline' | 'surface' | 'paper';
  title?: React.ReactNode;
  icon?: IconName;
  count?: React.ReactNode;
  action?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

export function Panel({ tone = 'outline', title, icon, count, action, children, className }: PanelProps) {
  const hasHead = title != null || icon != null || count != null || action != null;
  return (
    <section className={cx('tt-panel', `tt-panel--${tone}`, className)}>
      {hasHead ? (
        <header className="tt-panel__head">
          {icon ? (
            <span className="tt-panel__icon" aria-hidden="true">
              <Icon name={icon} size={18} />
            </span>
          ) : null}
          {title != null ? <h3 className="tt-heading heading">{title}</h3> : null}
          {count != null ? <span className="tt-panel__count tt-num">{count}</span> : null}
          {action ? <span className="tt-panel__action">{action}</span> : null}
        </header>
      ) : null}
      <div className="tt-panel__body">{children}</div>
    </section>
  );
}

/* ----------------------------------------------------------- SectionHeader */

/** Section title, count and chip filters. */
export interface SectionHeaderProps {
  title: string;
  count?: React.ReactNode;
  countLabel?: string;
  filters?: string[];
  active?: string;
  onFilter?: (f: string) => void;
  onSearch?: (() => void) | false;
  onFilterMenu?: (() => void) | false;
  children?: React.ReactNode;
  className?: string;
}

export function SectionHeader({
  title,
  count,
  countLabel,
  filters = [],
  active,
  onFilter,
  onSearch,
  onFilterMenu,
  children,
  className,
}: SectionHeaderProps) {
  const [current, setCurrent] = useControllable(active, filters[0], onFilter);
  const showSearch = onSearch !== false;
  const showFilterMenu = onFilterMenu !== false;
  const hasTools = showSearch || showFilterMenu || filters.length > 0;
  return (
    <div className={cx('tt-section', className)}>
      <div className="tt-section__title">
        <h2 className="tt-title title">{title}</h2>
        {count != null ? (
          <span className="tt-section__count">
            <span className="tt-num">{count}</span>
            {countLabel ? <span className="tt-section__unit">{countLabel}</span> : null}
          </span>
        ) : null}
      </div>
      {hasTools ? (
        <div className="tt-section__tools" role="toolbar" aria-label={`${title} filters`}>
          {showSearch ? (
            <IconButton icon="search" label={`Search ${title}`} size="sm" onClick={onSearch || undefined} />
          ) : null}
          {showFilterMenu ? (
            <IconButton icon="sliders" label="Filter options" size="sm" onClick={onFilterMenu || undefined} />
          ) : null}
          {filters.map((filter) => (
            <Chip key={filter} selected={current === filter} onClick={() => setCurrent(filter)}>
              {filter}
            </Chip>
          ))}
        </div>
      ) : null}
      {children}
    </div>
  );
}

/* -------------------------------------------------------------- PageHeader */

/** Module header: back, display title, one action, KPIs. */
export interface PageHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  onBack?: () => void;
  action?: React.ReactNode;
  stats?: StatProps[];
  children?: React.ReactNode;
  className?: string;
}

export function PageHeader({ title, subtitle, onBack, action, stats, children, className }: PageHeaderProps) {
  return (
    <header className={cx('tt-pagehead', className)}>
      {onBack ? <IconButton icon="arrow-left" label="Back" onClick={onBack} /> : null}
      <div className="tt-pagehead__titles">
        <h1 className="tt-display display">{title}</h1>
        {subtitle ? <div className="tt-title tt-pagehead__sub title">{subtitle}</div> : null}
      </div>
      {action ? <div className="tt-pagehead__action">{action}</div> : null}
      {stats && stats.length ? (
        <div className="tt-pagehead__stats">
          {stats.map((stat, index) => (
            <Stat key={index} {...stat} />
          ))}
        </div>
      ) : null}
      {children}
    </header>
  );
}

/* -------------------------------------------------------------------- Stat */

/** Page-header KPI. */
export interface StatProps {
  value: React.ReactNode;
  label: React.ReactNode;
  delta?: React.ReactNode;
  tone?: Exclude<Tone, 'neutral'>;
  className?: string;
}

export function Stat({ value, label, delta, tone = 'positive', className }: StatProps) {
  return (
    <div className={cx('tt-stat', className)}>
      <span className="tt-metric metric tt-num">{value}</span>
      <span className="tt-stat__side">
        {delta != null ? (
          <span className={cx('tt-delta', `tt-delta--${tone}`, 'tt-num')}>{delta}</span>
        ) : (
          <span className="tt-delta tt-delta--empty" aria-hidden="true" />
        )}
        <span className="tt-stat__label">{label}</span>
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ Totals */

/** Amount rows ending in a bold total. */
export interface TotalsProps {
  rows?: Array<{ label: React.ReactNode; value: React.ReactNode }>;
  total?: React.ReactNode;
  totalLabel?: React.ReactNode;
  className?: string;
}

export function Totals({ rows = [], total, totalLabel = 'Total', className }: TotalsProps) {
  return (
    <dl className={cx('tt-totals', className)}>
      {rows.map((row, index) => (
        <div key={index} className="tt-totals__row">
          <dt>{row.label}</dt>
          <dd className="tt-num">{row.value}</dd>
        </div>
      ))}
      {total != null ? (
        <div className="tt-totals__row tt-totals__total">
          <dt>{totalLabel}</dt>
          <dd className="tt-num">{total}</dd>
        </div>
      ) : null}
    </dl>
  );
}
