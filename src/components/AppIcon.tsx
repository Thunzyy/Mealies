import {
  AlarmClock, CirclePlay, ArrowUpDown, ArrowLeftRight, CalendarMinus, CalendarPlus, Dices, StickyNote, ArrowDown, FileImage, ArrowDownAZ, ArrowDownUp, ArrowUp, Atom, BookOpen, CalendarDays, Camera, Candy, Drumstick, Droplet, Flame, Leaf, Wheat,
  Bell, Carrot, Check, Cookie, Croissant, Salad, Soup, Tags, ChefHat, ChevronDown, ChevronLeft, ChevronUp, ChevronRight, CircleHelp, KeyRound, Tag,
  ClipboardList, Clock3, Cloud, CookingPot, Copy, Download, ExternalLink, Eye, Ellipsis,
  EyeOff, Globe, Heart, ImagePlus, Images, LayoutGrid, List, ListCollapse, ListFilter, LogOut, Minimize2, Minus, Monitor, Moon, Paperclip,
  Link, Pencil, Plus, RefreshCw, RotateCcw, Repeat, Search, Server, Share2, ShieldCheck, ShoppingBasket, ShoppingCart,
  MessageSquareText, Shuffle, SlidersHorizontal, Star, Sun, Trash2, TriangleAlert, User, UserPen, UserPlus, Users, Megaphone, Utensils, WandSparkles, X,
  Activity, Armchair, Bike, Cake, Dumbbell, Footprints, GripVertical, Mars, Ruler, Scale, Target, TrendingDown, TrendingUp, Venus,
  type LucideProps,
} from 'lucide-react-native';
import { useTheme } from '../theme';

const icons = {
  review: MessageSquareText, megaphone: Megaphone, bell: Bell, key: KeyRound, link: Link, reset: RotateCcw, tag: Tag, tags: Tags,
  croissant: Croissant, salad: Salad, soup: Soup, cookie: Cookie,
  utensils: Utensils, user: User, 'user-pen': UserPen, 'user-plus': UserPlus, users: Users, calendar: CalendarDays, 'calendar-plus': CalendarPlus, 'calendar-minus': CalendarMinus, 'circle-play': CirclePlay, 'arrow-up-down': ArrowUpDown, 'arrow-left-right': ArrowLeftRight, dice: Dices, note: StickyNote, basket: ShoppingBasket, cart: ShoppingCart, book: BookOpen,
  settings: SlidersHorizontal, filter: ListFilter, heart: Heart, clock: Clock3, alarm: AlarmClock, minimize: Minimize2, 'image-plus': ImagePlus, search: Search, plus: Plus,
  x: X, 'chevron-left': ChevronLeft, 'chevron-right': ChevronRight, 'chevron-down': ChevronDown, 'chevron-up': ChevronUp,
  shuffle: Shuffle, carrot: Carrot, help: CircleHelp, refresh: RefreshCw, repeat: Repeat, sort: ArrowDownUp,
  'sort-alpha': ArrowDownAZ, pencil: Pencil, star: Star, pot: CookingPot, camera: Camera, 'file-image': FileImage,
  images: Images, grid: LayoutGrid, paperclip: Paperclip, clipboard: ClipboardList, wand: WandSparkles,
  chef: ChefHat, warning: TriangleAlert, check: Check, minus: Minus, 'arrow-up': ArrowUp,
  'arrow-down': ArrowDown, list: List, 'list-collapse': ListCollapse, cloud: Cloud,
  'external-link': ExternalLink, 'log-out': LogOut, globe: Globe, server: Server,
  shield: ShieldCheck, download: Download, share: Share2, eye: Eye, 'eye-off': EyeOff,
  more: Ellipsis, copy: Copy, trash: Trash2, sun: Sun, moon: Moon, monitor: Monitor,
  activity: Activity, armchair: Armchair, bike: Bike, cake: Cake, dumbbell: Dumbbell, footprints: Footprints,
  mars: Mars, venus: Venus, ruler: Ruler, scale: Scale, target: Target, 'trending-down': TrendingDown, 'trending-up': TrendingUp,
  flame: Flame, drumstick: Drumstick, wheat: Wheat, droplet: Droplet, leaf: Leaf, candy: Candy, atom: Atom, 'grip-vertical': GripVertical,
};

export type AppIconName = keyof typeof icons;
interface Props extends Omit<LucideProps, 'name'> {
  name: AppIconName;
  filled?: boolean;
}

/** Decorative glyph; its surrounding control owns the accessible name. */
export default function AppIcon({ name, size = 22, color, strokeWidth = 2, filled = false, ...props }: Props) {
  const { colors } = useTheme();
  const iconColor = color ?? colors.textSecondary;
  const Icon = icons[name];
  return <Icon {...props} size={size} color={iconColor} strokeWidth={strokeWidth}
    fill={filled && (name === 'heart' || name === 'star') ? iconColor : 'none'}
    accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />;
}
