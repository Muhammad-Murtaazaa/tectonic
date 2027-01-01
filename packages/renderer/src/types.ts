/**
 * ScreenCfg / BlockCfg — the serialisable screen description extracted in
 * design/screens.json and catalogued in docs/05-screens-and-ui.md §3.
 * Shapes are deliberately permissive: the renderer is presentational and
 * must never crash on a block it does not recognise.
 */

export type ToneName =
  | 'positive' | 'caution' | 'warning' | 'danger' | 'lime'
  | 'tint' | 'neutral' | 'none' | 'inverse' | 'agent' | 'info';

export type BlockType =
  | 'kpis' | 'line' | 'bar' | 'breakdown' | 'table' | 'lines' | 'board'
  | 'record' | 'stages' | 'tabs' | 'feed' | 'alert' | 'note' | 'fields'
  | 'list' | 'cards' | 'gantt' | 'chat' | 'products' | 'cart' | 'stat'
  | 'progress' | 'kv' | 'nav' | 'toggles' | 'choices' | 'palette'
  | 'hero' | 'actions' | 'agent';

export const BLOCK_TYPES: BlockType[] = [
  'kpis', 'line', 'bar', 'breakdown', 'table', 'lines', 'board', 'record',
  'stages', 'tabs', 'feed', 'alert', 'note', 'fields', 'list', 'cards',
  'gantt', 'chat', 'products', 'cart', 'stat', 'progress', 'kv', 'nav',
  'toggles', 'choices', 'palette', 'hero', 'actions', 'agent',
];

/** Compact action shape used across head / drawer / hero / agent / actions. */
export interface ActionCfg {
  l?: string; label?: string;
  v?: string; variant?: string;
  i?: string; icon?: string;
  /** true = put `i` at the end; a string names the end icon. */
  iconEnd?: boolean | string;
  key?: string; title?: string;
  size?: 'sm' | 'md' | 'lg';
  block?: boolean;
  primary?: boolean;
}

/** Table column: `{ l: label, w: CSS grid width, a: align, sort }`. */
export interface ColCfg {
  l?: string; label?: string;
  w?: string;
  a?: 'left' | 'right' | 'center';
  sort?: boolean;
}

/**
 * Table cell. A bare string/number is plain text (parenthesised = negative).
 * Object forms (docs/05 §3): {t,s,b,c,mono,muted} title+sub, {p,tone,i} pill,
 * {m,s} mono, {who,s,agent} person, {pct,l,tone} progress, {i,t,c} icon+text
 * (c = subline, or a var(--…) colour), {chk} checkbox, {sw} switch,
 * {heat,tone} tinted label.
 */
export type CellCfg =
  | string | number | null | undefined
  | {
      t?: string; s?: string; b?: boolean; c?: string;
      mono?: boolean; muted?: boolean;
      p?: string; tone?: ToneName | string; i?: string;
      m?: string; who?: string; agent?: boolean;
      pct?: number; l?: string;
      chk?: boolean; sw?: boolean;
      heat?: string | number;
    };

export interface RowCfg {
  c?: CellCfg[];
  sel?: boolean; hover?: boolean; total?: boolean; strong?: boolean;
  tone?: ToneName | string;
  group?: string; sub?: string;
}

export type FieldKind =
  | 'text' | 'combo' | 'date' | 'search' | 'locked'
  | 'money' | 'file' | 'area' | 'switch';

export interface FieldCfg {
  l?: string; v?: string; ph?: string;
  k?: FieldKind | string;
  e?: string; h?: string; pre?: string;
  span?: number; mono?: boolean; on?: boolean;
}

export interface BlockCfg {
  type: BlockType | (string & {});
  title?: string; sub?: string; link?: string;
  bare?: boolean; span?: number; pad?: string; fill?: boolean;
  // kpis / list / cards / feed / progress / toggles / nav / choices / fields…
  // Item shapes are per-type (see docs/05 §3); kept loose on purpose.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  items?: any[];
  // charts
  chartTitle?: string; chartSub?: string;
  labels?: string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  series?: any[];
  fmt?: { pre?: string; suf?: string };
  h?: number; stacked?: boolean; area?: boolean;
  target?: number; targetLabel?: string; highlight?: number;
  total?: [string, string] | string;
  // table / lines / gantt
  cols?: Array<ColCfg | string>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rows?: any[];
  chips?: Array<[string, string?, boolean?]>;
  tools?: { search?: string; filters?: string[] } | boolean;
  bulk?: string; bulkActions?: ActionCfg[];
  foot?: string; minW?: string; maxH?: string; rowH?: string; flush?: boolean;
  totals?: Array<[string, string]>;
  // board
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns?: any[];
  // record / stages / tabs
  icon?: string; id?: string; recTitle?: string; status?: string;
  tone?: ToneName | string;
  meta?: Array<{ label: string; value: string }>;
  steps?: Array<{ label: string; caption?: string; status?: string }>;
  value?: string | number;
  // alert / note / agent / hero
  alertTitle?: string; agentTitle?: string; heroTitle?: string;
  text?: string; who?: string; size?: number;
  actions?: ActionCfg[];
  eyebrow?: string; big?: boolean; left?: boolean; mark?: boolean;
  input?: { ph?: string; v?: string; icon?: string };
  // fields / cards
  colsN?: number; min?: string; cardH?: string;
  // gantt
  head?: string; labelW?: string; today?: number;
  // chat
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  msgs?: any[];
  composer?: { ph?: string; sug?: string[]; hint?: string } | boolean;
  // stat
  statLabel?: string; statSub?: string;
  // palette
  swatches?: Array<{ n: string; hex: string; fg?: string }>;
  // actions
  justify?: string;
  [key: string]: unknown;
}

/** A row is a bare block list, or { cols, blocks } where a block may be a stack. */
export type ScreenRow =
  | BlockCfg[]
  | { cols?: string; gap?: string; blocks: Array<BlockCfg | BlockCfg[]> };

export interface ScreenCfg {
  shell?: 'app' | 'bare' | 'pos';
  module?: string; item?: string; user?: string; crumb?: string;
  head?: {
    title: string; sub?: string; back?: string;
    tabs?: string[]; actions?: ActionCfg[];
    tip?: { text: string; key?: string };
  };
  rows?: ScreenRow[];
  drawer?: {
    w?: number; title?: string; sub?: string; note?: string;
    pill?: [string, string?];
    blocks?: BlockCfg[]; actions?: ActionCfg[];
  };
  bare?: { step?: string; pct?: number; right?: string };
  pos?: {
    register?: string; store?: string; cashier?: string;
    chips?: Array<{ t: string; tone?: string; i?: string }>;
  };
  maxW?: number | string;
  pad?: string; minH?: number;
  [key: string]: unknown;
}
