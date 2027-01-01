import * as React from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Bell,
  Box,
  Briefcase,
  Building2,
  Calculator,
  Calendar,
  ChartColumn,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  ClipboardCheck,
  Clock,
  CreditCard,
  Download,
  Ellipsis,
  Factory,
  File,
  Folder,
  Globe,
  Headset,
  Home,
  Info,
  Layers,
  LayoutGrid,
  LoaderCircle,
  Mail,
  MessageCircle,
  Mic,
  Minus,
  Paperclip,
  Pencil,
  Phone,
  Plus,
  Printer,
  Receipt,
  ScanBarcode,
  Search,
  Send,
  Settings,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  SquareKanban,
  Tag,
  Trash2,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  Truck,
  User,
  Users,
  Video,
  Wallet,
  Workflow,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';

/** Every icon name in the design system (design/system/components/index.d.ts). */
export type IconName =
  | 'arrow-up-right' | 'arrow-left' | 'chevron-left' | 'chevron-right' | 'chevron-down' | 'plus' | 'minus' | 'x' | 'check'
  | 'search' | 'sliders' | 'calendar' | 'bell' | 'mail' | 'phone' | 'file' | 'home' | 'chat' | 'folder' | 'grid' | 'cart'
  | 'box' | 'users' | 'user' | 'chart' | 'settings' | 'scan' | 'more' | 'printer' | 'trash' | 'download' | 'edit' | 'video'
  | 'send' | 'paperclip' | 'mic' | 'layers' | 'workflow' | 'card' | 'spark' | 'loader' | 'alert' | 'info' | 'check-circle'
  | 'clock' | 'trend-up' | 'trend-down' | 'factory' | 'truck' | 'receipt' | 'briefcase' | 'wrench' | 'clipboard-check' | 'tag' | 'bag'
  | 'building' | 'headset' | 'wallet' | 'kanban' | 'calculator' | 'globe';

/** Line icon, 24px grid, 1.5px stroke, drawn in currentColor. */
export interface IconProps extends React.SVGAttributes<SVGSVGElement> {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  title?: string;
}

/**
 * One Lucide glyph per design-system name, all at stroke 1.5 so the set reads
 * as one family. `spark` is the agent mark (filled, see below) and `loader`
 * spins; everything else is a plain outline.
 */
const ICONS: Record<IconName, LucideIcon> = {
  'arrow-up-right': ArrowUpRight,
  'arrow-left': ArrowLeft,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  'chevron-down': ChevronDown,
  plus: Plus,
  minus: Minus,
  x: X,
  check: Check,
  search: Search,
  sliders: SlidersHorizontal,
  calendar: Calendar,
  bell: Bell,
  mail: Mail,
  phone: Phone,
  file: File,
  home: Home,
  chat: MessageCircle,
  folder: Folder,
  grid: LayoutGrid,
  cart: ShoppingCart,
  box: Box,
  users: Users,
  user: User,
  chart: ChartColumn,
  settings: Settings,
  scan: ScanBarcode,
  more: Ellipsis,
  printer: Printer,
  trash: Trash2,
  download: Download,
  edit: Pencil,
  video: Video,
  send: Send,
  paperclip: Paperclip,
  mic: Mic,
  layers: Layers,
  workflow: Workflow,
  card: CreditCard,
  spark: Sparkles,
  loader: LoaderCircle,
  alert: TriangleAlert,
  info: Info,
  'check-circle': CircleCheck,
  clock: Clock,
  'trend-up': TrendingUp,
  'trend-down': TrendingDown,
  factory: Factory,
  truck: Truck,
  receipt: Receipt,
  briefcase: Briefcase,
  wrench: Wrench,
  'clipboard-check': ClipboardCheck,
  tag: Tag,
  bag: ShoppingBag,
  building: Building2,
  headset: Headset,
  wallet: Wallet,
  kanban: SquareKanban,
  calculator: Calculator,
  globe: Globe,
};

export const ICON_NAMES = Object.keys(ICONS) as IconName[];

function IconBase({ name, size = 20, strokeWidth = 1.5, title, className, ...rest }: IconProps) {
  const Glyph = ICONS[name] ?? Info;
  const isSpark = name === 'spark';
  const classes = ['tt-icon', name === 'loader' ? 'tt-spin' : '', className ?? '']
    .filter(Boolean)
    .join(' ');
  return (
    <Glyph
      {...rest}
      size={size}
      strokeWidth={strokeWidth}
      // The agent mark is the one filled icon in the system; filling the
      // sparkle paths in currentColor gives that solid read at small sizes.
      fill={isSpark ? 'currentColor' : rest.fill}
      className={classes}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable={false}
    />
  );
}

/** `Icon.names` lists the full set, as the design-system README describes. */
export const Icon = Object.assign(IconBase, { names: ICON_NAMES });
