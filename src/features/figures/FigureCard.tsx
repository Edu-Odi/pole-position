import { Link } from "react-router-dom";
import { Star } from "lucide-react";
import { CategoryChip } from "@/components/CategoryChip";
import { FigureImage } from "@/components/FigureImage";
import { DifficultyPips } from "@/components/difficulty";
import { difficultyStyle } from "@/domain/difficulty";
import { CONTENT_STATUS_LABELS, type FigureSummary } from "@/domain/types";
import { cn } from "@/lib/utils";

export function FavoriteButton({
  active,
  onToggle,
  name,
  className,
}: {
  active: boolean;
  onToggle: () => void;
  name: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onToggle();
      }}
      aria-pressed={active}
      aria-label={active ? `${name} aus Favoriten entfernen` : `${name} als Favorit markieren`}
      className={cn(
        "grid size-8 place-items-center rounded-full bg-black/45 backdrop-blur transition-all outline-none hover:scale-110 focus-visible:ring-3 focus-visible:ring-ring/60",
        className,
      )}
    >
      <Star className={cn("size-4", active ? "fill-amber-300 text-amber-300" : "text-white/80")} />
    </button>
  );
}

/** Sammelkarte: Illustration, Name, Hauptkategorie, Kurzbeschreibung und Schwierigkeitsgrad. */
export function FigureCard({ figure, onToggleFavorite }: { figure: FigureSummary; onToggleFavorite: (value: boolean) => void }) {
  const { color } = difficultyStyle(figure.difficulty);
  return (
    <div
      className="group relative rounded-2xl bg-gradient-to-br from-violet-500/60 via-fuchsia-500/20 to-pink-500/50 p-px transition-all duration-300 ease-out hover:-translate-y-1.5 hover:shadow-[0_18px_40px_-18px_var(--lvl)] focus-within:-translate-y-1.5"
      style={{ ["--lvl" as string]: color }}
    >
      <Link
        to={`/figures/${figure.id}`}
        className="block overflow-hidden rounded-[15px] bg-card outline-none focus-visible:ring-3 focus-visible:ring-ring/70"
        aria-label={`${figure.name}, Level ${figure.difficulty}`}
      >
        <div className="relative aspect-[4/4.2] overflow-hidden bg-black/40">
          <FigureImage
            path={figure.thumbPath}
            type={figure.figureType}
            level={figure.difficulty}
            alt={`Illustration ${figure.name}`}
            className="size-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.06]"
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-card to-transparent" />
          <div className="absolute inset-x-0 bottom-0 h-1" style={{ backgroundColor: color }} />
          {figure.contentStatus === "draft" && (
            <span className="absolute top-2 left-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-medium tracking-wide text-amber-200 uppercase backdrop-blur">
              {CONTENT_STATUS_LABELS.draft}
            </span>
          )}
        </div>
        <div className="space-y-2 p-3">
          <h3 className="truncate text-[15px] leading-tight font-semibold" title={figure.name}>
            {figure.name}
          </h3>
          <div className="flex min-h-5 items-center gap-1.5">
            {figure.primaryCategory ? <CategoryChip category={figure.primaryCategory} /> : <span className="text-xs text-muted-foreground">Ohne Kategorie</span>}
          </div>
          <p className="line-clamp-2 min-h-8 text-xs leading-4 text-muted-foreground">{figure.description || "Keine Beschreibung"}</p>
          <div className="flex items-center justify-between pt-0.5">
            <DifficultyPips level={figure.difficulty} />
            <span className="text-xs font-semibold" style={{ color }}>
              Level {figure.difficulty}
            </span>
          </div>
        </div>
      </Link>
      <FavoriteButton
        active={figure.isFavorite}
        name={figure.name}
        onToggle={() => onToggleFavorite(!figure.isFavorite)}
        className="absolute top-2.5 right-2.5"
      />
    </div>
  );
}
