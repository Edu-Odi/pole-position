import {
  ArrowDownUp,
  ArrowRightLeft,
  Activity,
  Dumbbell,
  Feather,
  Flame,
  Flower2,
  Footprints,
  Heart,
  Link as LinkIcon,
  MoveHorizontal,
  Moon,
  Pin,
  RefreshCw,
  Sparkles,
  Star,
  Target,
  Waves,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { CategoryRef } from "@/domain/types";
import { cn } from "@/lib/utils";

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  waves: Waves,
  "refresh-cw": RefreshCw,
  pin: Pin,
  sparkles: Sparkles,
  "arrow-down-up": ArrowDownUp,
  dumbbell: Dumbbell,
  "move-horizontal": MoveHorizontal,
  footprints: Footprints,
  "arrow-right-left": ArrowRightLeft,
  link: LinkIcon,
  heart: Heart,
  star: Star,
  flame: Flame,
  zap: Zap,
  activity: Activity,
  target: Target,
  flower: Flower2,
  feather: Feather,
  moon: Moon,
};

export function CategoryIcon({ name, className }: { name: string | null | undefined; className?: string }) {
  const Icon = name ? CATEGORY_ICONS[name] : undefined;
  return Icon ? <Icon className={cn("size-3.5", className)} /> : null;
}

export function CategoryChip({
  category,
  className,
}: {
  category: Pick<CategoryRef, "name" | "color" | "icon">;
  className?: string;
}) {
  return (
    <span
      className={cn("inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium", className)}
      style={{ borderColor: `${category.color}55`, backgroundColor: `${category.color}22`, color: category.color }}
    >
      <CategoryIcon name={category.icon} className="size-3" />
      <span className="truncate">{category.name}</span>
    </span>
  );
}
