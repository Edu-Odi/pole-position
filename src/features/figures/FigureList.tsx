import { Link } from "react-router-dom";
import { CategoryChip } from "@/components/CategoryChip";
import { FigureImage } from "@/components/FigureImage";
import { DifficultyBadge } from "@/components/difficulty";
import { CONTENT_STATUS_LABELS, FIGURE_TYPE_LABELS, type FigureSummary } from "@/domain/types";
import { FavoriteButton } from "./FigureCard";

export function FigureList({ figures, onToggleFavorite }: { figures: FigureSummary[]; onToggleFavorite: (id: string, value: boolean) => void }) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card/60">
      <table className="w-full text-sm">
        <thead className="border-b border-border bg-muted/40 text-left text-xs text-muted-foreground uppercase">
          <tr>
            <th className="w-16 p-2" />
            <th className="p-2 font-medium">Name</th>
            <th className="p-2 font-medium">Level</th>
            <th className="hidden p-2 font-medium lg:table-cell">Kategorien</th>
            <th className="hidden p-2 font-medium xl:table-cell">Tags</th>
            <th className="hidden p-2 font-medium md:table-cell">Typ</th>
            <th className="w-12 p-2" />
          </tr>
        </thead>
        <tbody>
          {figures.map((f) => (
            <tr key={f.id} className="group border-b border-border/60 transition-colors last:border-0 hover:bg-accent/40">
              <td className="p-2">
                <Link to={`/figures/${f.id}`} tabIndex={-1} aria-hidden>
                  <FigureImage path={f.thumbPath} type={f.figureType} level={f.difficulty} alt="" className="size-12 rounded-lg object-cover" />
                </Link>
              </td>
              <td className="max-w-[28rem] p-2">
                <Link to={`/figures/${f.id}`} className="font-medium outline-none hover:text-primary focus-visible:underline">
                  {f.name}
                </Link>
                {f.contentStatus === "draft" && (
                  <span className="ml-2 rounded-full bg-amber-400/15 px-1.5 py-0.5 text-[10px] text-amber-200 uppercase">{CONTENT_STATUS_LABELS.draft}</span>
                )}
                <p className="truncate text-xs text-muted-foreground">{f.description}</p>
              </td>
              <td className="p-2">
                <DifficultyBadge level={f.difficulty} />
              </td>
              <td className="hidden p-2 lg:table-cell">
                <div className="flex flex-wrap gap-1">
                  {f.categories.slice(0, 3).map((c) => (
                    <CategoryChip key={c.id} category={c} />
                  ))}
                </div>
              </td>
              <td className="hidden p-2 text-xs text-muted-foreground xl:table-cell">{f.tags.join(", ")}</td>
              <td className="hidden p-2 text-xs text-muted-foreground md:table-cell">{FIGURE_TYPE_LABELS[f.figureType]}</td>
              <td className="p-2">
                <FavoriteButton active={f.isFavorite} name={f.name} onToggle={() => onToggleFavorite(f.id, !f.isFavorite)} className="bg-transparent" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
