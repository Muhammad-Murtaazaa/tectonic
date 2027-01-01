import { z } from 'zod';

/**
 * ScreenCfg — mirrors schemas/screen-cfg.schema.json + docs/05 §3:
 * top level and every known block type (30) are strict (the JSON schema's
 * additionalProperties: false; all 86 design screens use only listed
 * props), with design props typed. An unknown block type still parses
 * (renderer shows a note block, never crashes — CONTRACTS.md), but a
 * malformed KNOWN block is rejected, never silently demoted to unknown.
 * Nested head/drawer/bare/pos stay passthrough: open objects in the JSON
 * schema, and designs use drawer sub/note the JSON props list omits.
 */

export const BLOCK_TYPES = [
  'kpis', 'line', 'bar', 'breakdown', 'table', 'lines', 'board', 'record',
  'stages', 'tabs', 'feed', 'alert', 'note', 'fields', 'list', 'cards',
  'gantt', 'chat', 'products', 'cart', 'stat', 'progress', 'kv', 'nav',
  'toggles', 'choices', 'palette', 'hero', 'actions', 'agent',
] as const;
export const BlockTypeSchema = z.enum(BLOCK_TYPES);
export type BlockType = z.infer<typeof BlockTypeSchema>;

export const TONES = [
  'positive', 'caution', 'warning', 'danger', 'lime', 'tint', 'neutral',
  'none', 'inverse', 'agent',
] as const;
/** Tone is a plain string in the designs; TONES lists the known values. */
export const ToneSchema = z.string();
export type Tone = string;

/** Head / block action button: { l, v?, i?, key? } (+ passthrough, e.g. iconEnd). */
export const ActionCfgSchema = z
  .object({
    l: z.string(),
    v: z.enum(['primary', 'secondary', 'ghost', 'lime']).optional(),
    i: z.string().optional(),
    key: z.string().optional(),
  })
  .passthrough();
export type ActionCfg = z.infer<typeof ActionCfgSchema>;

/** Table column: { l, w?, a?, sort? }. */
export const ColCfgSchema = z
  .object({
    l: z.string(),
    w: z.string().optional(),
    a: z.enum(['right', 'center', 'left']).optional(),
    sort: z.boolean().optional(),
  })
  .passthrough();
export type ColCfg = z.infer<typeof ColCfgSchema>;

/**
 * Table/lines cell (docs/05 §3): plain string/number, or an object cell
 * ({t,s,b,c,mono,muted} | {p,tone,i} | {m,s} | {who,s,agent} | {pct,l,tone}
 * | {i,t,c} | {chk} | {sw} | {heat,tone}). Kept as a permissive record so
 * new cell shapes never break parsing; known keys are typed.
 */
export const CellCfgSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z
    .object({
      t: z.string().optional(), s: z.string().optional(), b: z.boolean().optional(),
      c: z.string().optional(), mono: z.boolean().optional(), muted: z.boolean().optional(),
      p: z.string().optional(), tone: z.string().optional(), i: z.string().optional(),
      m: z.string().optional(), who: z.string().optional(), agent: z.boolean().optional(),
      pct: z.number().optional(), l: z.string().optional(),
      chk: z.boolean().optional(), sw: z.boolean().optional(),
      // heat is 1-5 in docs/05 but designs also use labels ("P", "1 h").
      heat: z.union([z.number(), z.string()]).optional(),
    })
    .passthrough(),
]);
export type CellCfg = z.infer<typeof CellCfgSchema>;

/** A table/lines row: array of cells, or a wrapper/group object. */
export const TableRowCfgSchema = z.union([
  z.array(CellCfgSchema),
  z
    .object({
      c: z.array(CellCfgSchema).optional(),
      sel: z.boolean().optional(), hover: z.boolean().optional(),
      total: z.boolean().optional(), strong: z.boolean().optional(),
      tone: z.string().optional(), group: z.string().optional(), sub: z.string().optional(),
    })
    .passthrough(),
]);
export type TableRowCfg = z.infer<typeof TableRowCfgSchema>;

/** Generic block item: object, [label, value] tuple, or scalar. */
const item = z.union([
  z.record(z.string(), z.unknown()),
  z.tuple([z.unknown(), z.unknown()]).rest(z.unknown()),
  z.string(),
  z.number(),
]);
const items = z.array(item);
const str = z.string().optional();
const bool = z.boolean().optional();
const fmt = z
  .object({ pre: z.string().optional(), suf: z.string().optional() })
  .passthrough()
  .optional();
const series = z
  .array(
    z
      .object({ name: z.string().optional(), values: z.array(z.number()).optional(), color: z.string().optional() })
      .passthrough(),
  )
  .optional();
const labels = z.array(z.string()).optional();
const cols = z.array(ColCfgSchema).optional();
const tableRows = z.array(TableRowCfgSchema).optional();
const actions = z.array(ActionCfgSchema).optional();
const totals = z.array(z.tuple([z.unknown(), z.unknown()]).rest(z.unknown())).optional();
/** `total` is ONE [label, value] pair; `totals` is the list of pairs above. */
const total = z.tuple([z.unknown(), z.unknown()]).rest(z.unknown()).optional();

const block = <T extends BlockType, S extends z.ZodRawShape>(type: T, shape: S) =>
  z.object({ type: z.literal(type), ...shape }).strict();

export const KnownBlockCfgSchema = z.discriminatedUnion('type', [
  block('kpis', { items: items.optional() }),
  block('line', { chartTitle: str, chartSub: str, title: str, sub: str, labels, series, fmt, h: z.number().optional() }),
  block('bar', {
    chartTitle: str, chartSub: str, labels, series, fmt, h: z.number().optional(),
    highlight: z.number().optional(), stacked: bool,
    target: z.number().optional(), targetLabel: str,
  }),
  block('breakdown', { chartTitle: str, total: str, items: items.optional(), fmt }),
  block('table', {
    title: str, sub: str, link: str, bare: bool, cols, rows: tableRows,
    chips: items.optional(), tools: z.record(z.string(), z.unknown()).optional(),
    foot: str, bulk: str, bulkActions: actions,
  }),
  block('lines', {
    title: str, sub: str, link: str, bare: bool, cols, rows: tableRows,
    total, totals, minW: str,
  }),
  block('board', { bare: bool, columns: items.optional() }),
  block('record', { id: str, icon: str, status: str, tone: str, recTitle: str, meta: items.optional() }),
  block('stages', { steps: items.optional() }),
  block('tabs', { items: z.array(z.union([z.string(), item])).optional(), value: str }),
  block('feed', { title: str, items: items.optional() }),
  block('alert', { tone: str, alertTitle: str, text: str }),
  block('note', { title: str, text: str }),
  block('fields', { title: str, bare: bool, colsN: z.number().optional(), items: items.optional() }),
  block('list', { title: str, sub: str, link: str, bare: bool, items: items.optional() }),
  block('cards', { title: str, bare: bool, min: str, items: items.optional() }),
  block('gantt', {
    title: str, sub: str, head: str, labelW: str,
    cols: labels, today: z.number().optional(), rows: items.optional(),
  }),
  block('chat', {
    title: str, msgs: items.optional(),
    composer: z.record(z.string(), z.unknown()).optional(),
  }),
  block('products', { bare: bool, items: items.optional() }),
  block('cart', { title: str, sub: str, link: str, items: items.optional(), total, totals }),
  block('stat', { title: str, statLabel: str, value: str, statSub: str, tone: str }),
  block('progress', { title: str, sub: str, items: items.optional() }),
  block('kv', { title: str, sub: str, link: str, bare: bool, items: items.optional() }),
  block('nav', { title: str, items: items.optional() }),
  block('toggles', { title: str, items: items.optional() }),
  block('choices', { items: items.optional() }),
  block('palette', { title: str, sub: str, swatches: items.optional() }),
  block('hero', {
    big: bool, mark: bool, left: bool, eyebrow: str, heroTitle: str, text: str,
    actions, input: z.record(z.string(), z.unknown()).optional(),
  }),
  block('actions', { items: actions, justify: str }),
  block('agent', { who: str, agentTitle: str, text: str, actions, size: z.number().optional() }),
]);
export type KnownBlockCfg = z.infer<typeof KnownBlockCfgSchema>;

/** Forward-compatible fallback: any other block with a string type. */
export const UnknownBlockCfgSchema = z
  .object({ type: z.string().min(1) })
  .passthrough();
export type UnknownBlockCfg = z.infer<typeof UnknownBlockCfgSchema>;

/**
 * Known type => must satisfy its known-block schema. Without this guard a
 * malformed known block (wrong prop type, unknown prop, bad enum) would
 * fall through the union into UnknownBlockCfgSchema and validate.
 */
export const BlockCfgSchema = z
  .union([KnownBlockCfgSchema, UnknownBlockCfgSchema])
  .superRefine((b, ctx) => {
    if (!(BLOCK_TYPES as readonly string[]).includes(b.type)) return;
    const r = KnownBlockCfgSchema.safeParse(b);
    if (!r.success)
      ctx.addIssue({
        code: 'custom',
        message: `malformed '${b.type}' block: ${r.error.issues
          .map((i) => `${i.path.join('.') || '(root)'} ${i.message}`)
          .join('; ')}`,
      });
  });
export type BlockCfg = z.infer<typeof BlockCfgSchema>;

/** A column inside a {cols, blocks} row: one block, or a stack of blocks. */
export type ColumnCfg = BlockCfg | BlockCfg[];
export const ColumnCfgSchema: z.ZodType<ColumnCfg> = z.lazy(() =>
  z.union([BlockCfgSchema, z.array(BlockCfgSchema)]),
);

/** Row: array of blocks/columns, or { cols, blocks }. */
export type RowCfg = ColumnCfg[] | { cols?: string; blocks: ColumnCfg[] };
export const RowCfgSchema: z.ZodType<RowCfg> = z.lazy(() =>
  z.union([
    z.array(ColumnCfgSchema),
    z.object({ cols: z.string().optional(), blocks: z.array(ColumnCfgSchema) }).passthrough(),
  ]),
);

export const ScreenHeadCfgSchema = z
  .object({
    title: z.string(),
    sub: str,
    back: str,
    tabs: z
      .array(z.union([z.string(), z.tuple([z.string(), z.boolean().optional()])]))
      .optional(),
    actions,
    tip: z
      .union([z.string(), z.object({ text: z.string(), key: z.string().optional() }).passthrough()])
      .optional(),
  })
  .passthrough();
export type ScreenHeadCfg = z.infer<typeof ScreenHeadCfgSchema>;

export const ScreenDrawerCfgSchema = z
  .object({
    w: z.number().optional(),
    title: str,
    sub: str,
    note: str,
    blocks: z.array(BlockCfgSchema).optional(),
    actions,
    pill: z
      .union([
        z.tuple([z.string(), z.string()]),
        z.object({ l: z.string().optional(), tone: z.string().optional() }).passthrough(),
      ])
      .optional(),
  })
  .passthrough();
export type ScreenDrawerCfg = z.infer<typeof ScreenDrawerCfgSchema>;

export const ScreenCfgSchema = z
  .object({
    shell: z.enum(['app', 'bare', 'pos']).optional(),
    module: str,
    item: str,
    user: str,
    crumb: z.union([z.string(), z.array(z.string())]).optional(),
    head: ScreenHeadCfgSchema.optional(),
    rows: z.array(RowCfgSchema),
    drawer: ScreenDrawerCfgSchema.optional(),
    bare: z
      .object({
        step: z.union([z.string(), z.number()]).optional(),
        pct: z.number().optional(),
        right: z.unknown().optional(),
      })
      .passthrough()
      .optional(),
    maxW: z.union([z.number(), z.string()]).optional(),
    pos: z
      .object({
        register: str, store: str, cashier: str,
        chips: z.array(item).optional(),
      })
      .passthrough()
      .optional(),
  })
  .strict();
export type ScreenCfg = z.infer<typeof ScreenCfgSchema>;
