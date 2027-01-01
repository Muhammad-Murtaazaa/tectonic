import type * as React from 'react';

type Btn = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'>;
export type IconName =
  | 'arrow-up-right' | 'arrow-left' | 'chevron-left' | 'chevron-right' | 'chevron-down' | 'plus' | 'minus' | 'x' | 'check'
  | 'search' | 'sliders' | 'calendar' | 'bell' | 'mail' | 'phone' | 'file' | 'home' | 'chat' | 'folder' | 'grid' | 'cart'
  | 'box' | 'users' | 'user' | 'chart' | 'settings' | 'scan' | 'more' | 'printer' | 'trash' | 'download' | 'edit' | 'video'
  | 'send' | 'paperclip' | 'mic' | 'layers' | 'workflow' | 'card' | 'spark' | 'loader' | 'alert' | 'info' | 'check-circle'
  | 'clock' | 'trend-up' | 'trend-down' | 'factory' | 'truck' | 'receipt' | 'briefcase' | 'wrench' | 'clipboard-check' | 'tag' | 'bag'
  | 'building' | 'headset' | 'wallet' | 'kanban' | 'calculator' | 'globe';
export type Tone = 'positive' | 'caution' | 'warning' | 'danger' | 'neutral' | 'lime';
export interface Person { name: string; role?: string; src?: string }

/** Line icon, 24px grid, 1.5px stroke, drawn in currentColor. */
export interface IconProps extends React.SVGAttributes<SVGSVGElement> { name: IconName; size?: number; strokeWidth?: number; title?: string }
export declare function Icon(props: IconProps): React.ReactElement | null;

/** Labelled action. One primary (lime) per view. */
export interface ButtonProps extends Btn { variant?: 'primary' | 'inverse' | 'outline' | 'ghost' | 'danger'; size?: 'sm' | 'md' | 'lg'; shape?: 'pill' | 'rect'; icon?: IconName; iconEnd?: IconName; block?: boolean; children?: React.ReactNode }
export declare function Button(props: ButtonProps): React.ReactElement;

/** Circular one-icon button; `label` is the accessible name. */
export interface IconButtonProps extends Btn { icon: IconName; label: string; variant?: 'outline' | 'ghost' | 'inverse' | 'lime' | 'on-lime' | 'ink' | 'on-inverse'; size?: 'sm' | 'md' | 'lg'; badge?: React.ReactNode }
export declare function IconButton(props: IconButtonProps): React.ReactElement;

/** Toggleable filter pill. */
export interface ChipProps extends Btn { selected?: boolean; count?: React.ReactNode; icon?: IconName; children?: React.ReactNode }
export declare function Chip(props: ChipProps): React.ReactElement;

/** Pill search input with optional barcode scan. */
export interface SearchFieldProps extends React.InputHTMLAttributes<HTMLInputElement> { label?: string; onScan?: () => void }
export declare function SearchField(props: SearchFieldProps): React.ReactElement;

/** 18px checkbox; lime when checked. */
export interface CheckboxProps extends React.InputHTMLAttributes<HTMLInputElement> { label: string; hideLabel?: boolean }
export declare function Checkbox(props: CheckboxProps): React.ReactElement;

/** "– 2 +" quantity pill. */
export interface QuantityStepperProps { value?: number; defaultValue?: number; onChange?: (n: number) => void; min?: number; max?: number; label?: string; className?: string }
export declare function QuantityStepper(props: QuantityStepperProps): React.ReactElement;

/** Photo or initials in a circle. */
export interface AvatarProps { name: string; src?: string; size?: number; tone?: 'lime' | 'paper'; className?: string }
export declare function Avatar(props: AvatarProps): React.ReactElement;

/** Overlapping avatars with +N. */
export interface AvatarStackProps { people: Array<Person | string>; max?: number; size?: number; className?: string }
export declare function AvatarStack(props: AvatarStackProps): React.ReactElement;

/** One or two words of record state. */
export interface StatusPillProps { tone?: Tone; icon?: IconName; children?: React.ReactNode; className?: string }
export declare function StatusPill(props: StatusPillProps): React.ReactElement;

/** Five-dot warmth score. */
export interface HeatMeterProps { level: 0 | 1 | 2 | 3 | 4 | 5; label?: string; className?: string }
export declare function HeatMeter(props: HeatMeterProps): React.ReactElement;

/** Page-header KPI. */
export interface StatProps { value: React.ReactNode; label: React.ReactNode; delta?: React.ReactNode; tone?: Exclude<Tone, 'neutral'>; className?: string }
export declare function Stat(props: StatProps): React.ReactElement;

export interface Column<R> { key: string; header: React.ReactNode; width?: number | string; align?: 'left' | 'right' | 'center'; render?: (row: R) => React.ReactNode }
/** Records table with selection, footer and paging. */
export interface DataTableProps<R = Record<string, unknown>> { columns: Column<R>[]; rows: R[]; rowKey?: keyof R & string; selectable?: boolean; selected?: unknown[]; onSelect?: (keys: unknown[]) => void; footer?: React.ReactNode; page?: number; pages?: number; onPage?: (page: number) => void; caption?: string; className?: string }
export declare function DataTable<R>(props: DataTableProps<R>): React.ReactElement;

/** Amount rows ending in a bold total. */
export interface TotalsProps { rows?: Array<{ label: React.ReactNode; value: React.ReactNode }>; total?: React.ReactNode; totalLabel?: React.ReactNode; className?: string }
export declare function Totals(props: TotalsProps): React.ReactElement;

/** Notched person card for a leads row. */
export interface LeadCardProps { name: string; role?: string; avatarSrc?: string; sources?: string[]; heat?: 0 | 1 | 2 | 3 | 4 | 5; heatLabel?: string; onOpen?: () => void; className?: string }
export declare function LeadCard(props: LeadCardProps): React.ReactElement;

/** Day-task card; the current one is lime. */
export interface TaskCardProps { active?: boolean; person?: Person; icon?: IconName; title: React.ReactNode; date?: React.ReactNode; people?: Person[]; assignee?: Person & { status?: string }; status?: React.ReactNode; actions?: Array<{ icon: IconName; label: string; primary?: boolean; onClick?: () => void }>; onOpen?: () => void; onRemind?: () => void; className?: string }
export declare function TaskCard(props: TaskCardProps): React.ReactElement;

/** POS product tile with a lime add disc. */
export interface ProductTileProps { name: string; price: React.ReactNode; image?: string; icon?: IconName; onAdd?: () => void; className?: string }
export declare function ProductTile(props: ProductTileProps): React.ReactElement;

/** One cart line with stepper and remove. */
export interface CartLineProps { name: string; price: React.ReactNode; qty?: number; onQty?: (n: number) => void; total?: React.ReactNode; image?: string; icon?: IconName; onRemove?: () => void; className?: string }
export declare function CartLine(props: CartLineProps): React.ReactElement;

export interface ScheduleEvent { people: Person[]; label?: string; time?: string; live?: boolean; onOpen?: () => void; onJoin?: () => void }
/** The schedule bar across the top of every screen. */
export interface TopBarProps { title?: string; date?: React.ReactNode; events?: ScheduleEvent[]; onExpand?: () => void; className?: string }
export declare function TopBar(props: TopBarProps): React.ReactElement;

/** Left icon rail. */
export interface SideRailProps { items: Array<{ icon: IconName; label: string; active?: boolean }>; accent?: 'inverse' | 'lime'; showLabels?: boolean; onSelect?: (item: { icon: IconName; label: string }, index: number) => void; label?: string; className?: string }
export declare function SideRail(props: SideRailProps): React.ReactElement;

/** Module header: back, display title, one action, KPIs. */
export interface PageHeaderProps { title: React.ReactNode; subtitle?: React.ReactNode; onBack?: () => void; action?: React.ReactNode; stats?: StatProps[]; children?: React.ReactNode; className?: string }
export declare function PageHeader(props: PageHeaderProps): React.ReactElement;

/** Section title, count and chip filters. */
export interface SectionHeaderProps { title: string; count?: React.ReactNode; countLabel?: string; filters?: string[]; active?: string; onFilter?: (f: string) => void; onSearch?: (() => void) | false; onFilterMenu?: (() => void) | false; children?: React.ReactNode; className?: string }
export declare function SectionHeader(props: SectionHeaderProps): React.ReactElement;

/** Titled container: outline, surface or the floating paper sheet. */
export interface PanelProps { tone?: 'outline' | 'surface' | 'paper'; title?: React.ReactNode; icon?: IconName; count?: React.ReactNode; action?: React.ReactNode; children?: React.ReactNode; className?: string }
export declare function Panel(props: PanelProps): React.ReactElement;

/** Bottom pill bar of secondary actions. */
export interface ActionBarProps { lead?: React.ReactNode; actions?: Array<{ icon?: IconName; label: string; variant?: ButtonProps['variant']; onClick?: () => void }>; className?: string }
export declare function ActionBar(props: ActionBarProps): React.ReactElement;

/** Input for talking to the Tectonic agent. */
export interface AgentComposerProps { value?: string; defaultValue?: string; onChange?: (v: string) => void; onSubmit?: (v: string) => void; placeholder?: string; suggestions?: string[]; onSuggestion?: (s: string) => void; busy?: boolean; hint?: string; rows?: number; className?: string }
export declare function AgentComposer(props: AgentComposerProps): React.ReactElement;

/** One turn of the agent conversation, with the steps it took. */
export interface AgentMessageProps { from?: 'agent' | 'user'; name?: string; time?: string; avatarSrc?: string; busy?: boolean; children?: React.ReactNode; steps?: Array<{ label: string; detail?: string; status?: 'done' | 'running' | 'todo' | 'failed' }>; actions?: Array<{ label: string; icon?: IconName; primary?: boolean; onClick?: () => void }>; className?: string }
export declare function AgentMessage(props: AgentMessageProps): React.ReactElement;

/** A module of the user's ERP and its build state. */
export interface ModuleCardProps { name: string; description?: string; icon?: IconName; status?: 'ready' | 'building' | 'draft' | 'error'; statusLabel?: string; meta?: string[]; onOpen?: () => void; className?: string }
export declare function ModuleCard(props: ModuleCardProps): React.ReactElement;

/** The agent's lime spark disc (used by AgentComposer and AgentMessage). */
export declare function AgentMark(props: { size?: number; busy?: boolean }): React.ReactElement;


/** Labelled text input with hint, error and units. */
export interface TextFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'prefix'> { label?: string; hint?: React.ReactNode; error?: React.ReactNode; prefix?: React.ReactNode; suffix?: React.ReactNode; multiline?: boolean }
export declare function TextField(props: TextFieldProps): React.ReactElement;
/** Native select styled like TextField. */
export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> { label?: string; hint?: React.ReactNode; options: Array<string | { value: string; label: string }> }
export declare function Select(props: SelectProps): React.ReactElement;
/** Immediate on/off setting. */
export interface SwitchProps { label?: string; checked?: boolean; defaultChecked?: boolean; onChange?: (on: boolean) => void; disabled?: boolean; className?: string }
export declare function Switch(props: SwitchProps): React.ReactElement;
/** Pill tabs for views of one record or module. */
export interface TabsProps { items: Array<{ id?: string; label: string; icon?: IconName; count?: React.ReactNode }>; value?: string; onChange?: (id: string) => void; label?: string; className?: string }
export declare function Tabs(props: TabsProps): React.ReactElement;
/** Inline message; tone "agent" for things the agent found. */
export interface AlertProps { tone?: 'info' | 'positive' | 'warning' | 'danger' | 'agent'; title?: React.ReactNode; children?: React.ReactNode; action?: React.ReactNode; onDismiss?: () => void; icon?: IconName; className?: string }
export declare function Alert(props: AlertProps): React.ReactElement;
/** Top of a single document: ID, status, title, facts, actions. */
export interface RecordHeaderProps { id: string; icon?: IconName; status?: string; statusTone?: Tone; title: React.ReactNode; actions?: React.ReactNode; meta?: Array<{ label: string; value: React.ReactNode }>; className?: string }
export declare function RecordHeader(props: RecordHeaderProps): React.ReactElement;
/** Document lifecycle stepper. */
export interface StageTrackerProps { steps: Array<{ label: string; caption?: string; status?: 'done' | 'current' | 'todo' | 'blocked' }>; label?: string; className?: string }
export declare function StageTracker(props: StageTrackerProps): React.ReactElement;
/** A stage column of a board. */
export interface BoardColumnProps { title: string; count?: React.ReactNode; onAdd?: () => void; children?: React.ReactNode; className?: string }
export declare function BoardColumn(props: BoardColumnProps): React.ReactElement;
/** Work order, deal, ticket or candidate on a board. */
export interface WorkItemCardProps { id?: string; title: React.ReactNode; subtitle?: React.ReactNode; priority?: 'high' | 'medium' | 'low'; progress?: number; progressLabel?: string; progressValue?: string; progressTone?: ProgressBarProps['tone']; due?: string; overdue?: boolean; people?: Person[]; active?: boolean; className?: string }
export declare function WorkItemCard(props: WorkItemCardProps): React.ReactElement;
/** Audit trail; agent actions carry the spark. */
export interface ActivityFeedProps { items: Array<{ who?: string; action: React.ReactNode; target?: React.ReactNode; time: string; icon?: IconName; agent?: boolean }>; className?: string }
export declare function ActivityFeed(props: ActivityFeedProps): React.ReactElement;
/** Module catalogue by suite, with the agent's build tile. */
export interface ModuleGridProps { suites: Array<{ name: string; modules: Array<{ name: string; icon?: IconName; installed?: boolean; caption?: string; badge?: React.ReactNode }> }>; onOpen?: (m: { name: string }) => void; onBuild?: (() => void) | false; buildTitle?: string; buildCaption?: string; className?: string }
export declare function ModuleGrid(props: ModuleGridProps): React.ReactElement;

export interface Series { name: string; values: number[]; color?: string }
/** Trend over time, 1–4 series, crosshair tooltip. */
export interface LineChartProps { labels: string[]; series: Series[]; title?: string; subtitle?: string; format?: (v: number) => string; area?: boolean; height?: number; className?: string }
export declare function LineChart(props: LineChartProps): React.ReactElement;
/** Columns, grouped or stacked, with optional target and highlight. */
export interface BarChartProps { labels: string[]; series: Series[]; stacked?: boolean; title?: string; subtitle?: string; format?: (v: number) => string; height?: number; target?: number; targetLabel?: string; highlight?: number; valueLabels?: boolean; className?: string }
export declare function BarChart(props: BarChartProps): React.ReactElement;
/** Word-sized trend. */
export interface SparklineProps { values: number[]; width?: number; height?: number; color?: string; label?: string; className?: string }
export declare function Sparkline(props: SparklineProps): React.ReactElement;
/** Progress against a total or capacity. */
export interface ProgressBarProps { value: number; max?: number; label?: string; valueLabel?: React.ReactNode; tone?: 'lime' | 'warning' | 'danger' | 'neutral'; size?: 'sm'; className?: string }
export declare function ProgressBar(props: ProgressBarProps): React.ReactElement;
/** Part-to-whole as one segmented bar with a legend. */
export interface BreakdownBarProps { items: Array<{ label: string; value: number; color?: string }>; title?: string; total?: React.ReactNode; format?: (v: number) => string; className?: string }
export declare function BreakdownBar(props: BreakdownBarProps): React.ReactElement;
/** Dashboard headline number. */
export interface KpiCardProps { label: string; value: React.ReactNode; icon?: IconName; delta?: React.ReactNode; deltaTone?: 'positive' | 'warning' | 'caution' | 'danger' | 'lime'; direction?: 'up' | 'down'; caption?: React.ReactNode; trend?: number[]; trendColor?: string; className?: string }
export declare function KpiCard(props: KpiCardProps): React.ReactElement;
/** Compact number formatter used by charts: 1200 → "1.2K". */
export declare function compact(n: number): string;

declare global {
  interface Window {
    Tectonic: {
      Icon: typeof Icon; Button: typeof Button; IconButton: typeof IconButton; Chip: typeof Chip; SearchField: typeof SearchField;
      Checkbox: typeof Checkbox; QuantityStepper: typeof QuantityStepper; Avatar: typeof Avatar; AvatarStack: typeof AvatarStack;
      StatusPill: typeof StatusPill; HeatMeter: typeof HeatMeter; Stat: typeof Stat; DataTable: typeof DataTable; Totals: typeof Totals;
      LeadCard: typeof LeadCard; TaskCard: typeof TaskCard; ProductTile: typeof ProductTile; CartLine: typeof CartLine; TopBar: typeof TopBar;
      SideRail: typeof SideRail; PageHeader: typeof PageHeader; SectionHeader: typeof SectionHeader; Panel: typeof Panel; ActionBar: typeof ActionBar;
      AgentComposer: typeof AgentComposer; AgentMessage: typeof AgentMessage; ModuleCard: typeof ModuleCard; AgentMark: typeof AgentMark;
      TextField: typeof TextField; Select: typeof Select; Switch: typeof Switch; Tabs: typeof Tabs; Alert: typeof Alert; RecordHeader: typeof RecordHeader;
      StageTracker: typeof StageTracker; BoardColumn: typeof BoardColumn; WorkItemCard: typeof WorkItemCard; ActivityFeed: typeof ActivityFeed; ModuleGrid: typeof ModuleGrid;
      LineChart: typeof LineChart; BarChart: typeof BarChart; Sparkline: typeof Sparkline; ProgressBar: typeof ProgressBar; BreakdownBar: typeof BreakdownBar; KpiCard: typeof KpiCard; compact: typeof compact;
    };
  }
}
