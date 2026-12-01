import { useState } from "react";
import { useDraggable } from "@dnd-kit/core";
import { GripVertical, Plus, Search, Star } from "lucide-react";
import { useFigureList } from "@/app/queries";
import { FigureImage } from "@/components/FigureImage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Toggle } from "@/components/ui/toggle";
import { difficultyStyle } from "@/domain/difficulty";
import { EMPTY_FILTER, type FigureSummary } from "@/domain/types";
import { cn } from "@/lib/utils";

export const FLOW_DRAG_TYPE = "application/x-pole-figure";

function RowBody({ figure, count, onAdd, handle }: { figure: FigureSummary; count: number; onAdd: () => void; handle?: boolean }) {
  const { color } = difficultyStyle(figure.difficulty);
  return (
    <>
      {handle && <GripVertical className="size-4 shrink-0 text-muted-foreground" />}
      <FigureImage path={figure.thumbPath} type={figure.figureType} level={figure.difficulty} alt="" className="size-9 shrink-0 rounded-md object-cover" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{figure.name}</p>
        <p className="flex items-center gap-1.5 overflow-hidden text-xs whitespace-nowrap text-muted-foreground">
          <span className="size-2 rounded-full" style={{ backgroundColor: color }} />
          Level {figure.difficulty}
          {figure.primaryCategory && <span className="truncate">· {figure.primaryCategory.name}</span>}
          {count > 0 && <span className="ml-auto text-primary">×{count}</span>}
        </p>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`${figure.name} zum Kurs hinzufügen`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onAdd}
      >
        <Plus />
      </Button>
    </>
  );
}

const ROW_CLASS = "flex items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 transition-colors hover:border-border hover:bg-accent/40";

function DndRow(props: { figure: FigureSummary; count: number; onAdd: () => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `lib:${props.figure.id}`, data: { figureId: props.figure.id, figure: props.figure } });
  return (
    <li ref={setNodeRef} {...attributes} {...listeners} className={cn(ROW_CLASS, "cursor-grab touch-none", isDragging && "opacity-40")}>
      <RowBody {...props} handle />
    </li>
  );
}

function NativeRow(props: { figure: FigureSummary; count: number; onAdd: () => void }) {
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(FLOW_DRAG_TYPE, props.figure.id);
        e.dataTransfer.effectAllowed = "copy";
      }}
      className={cn(ROW_CLASS, "cursor-grab")}
    >
      <RowBody {...props} handle />
    </li>
  );
}

/** Figuren aus der Bibliothek: per Klick auf „+“ oder per Drag & Drop in den Kurs übernehmen. */
export function FigurePalette({ mode, counts, onAdd }: { mode: "linear" | "flow"; counts: Map<string, number>; onAdd: (figureId: string) => void }) {
  const [query, setQuery] = useState("");
  const [favorites, setFavorites] = useState(false);
  const list = useFigureList({ ...EMPTY_FILTER, query, favoritesOnly: favorites });
  const figures = list.data ?? [];
  const Row = mode === "linear" ? DndRow : NativeRow;

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-border bg-sidebar/50" aria-label="Figurenbibliothek">
      <div className="space-y-2 border-b border-border p-3">
        <h2 className="text-sm font-semibold">Figuren</h2>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Figur suchen …" aria-label="Figuren in der Bibliothek suchen" className="h-8 pl-8" />
        </div>
        <div className="flex items-center justify-between">
          <Toggle pressed={favorites} onPressedChange={setFavorites} size="sm" variant="outline" aria-label="Nur Favoriten">
            <Star className={cn("size-3.5", favorites && "fill-amber-300 text-amber-300")} /> Favoriten
          </Toggle>
          <span className="text-xs text-muted-foreground">{figures.length} Figuren</span>
        </div>
        <p className="text-[11px] leading-4 text-muted-foreground">
          {mode === "linear" ? "Ziehe eine Figur in den Ablauf oder klicke auf +." : "Ziehe eine Figur auf die Fläche oder klicke auf +."}
        </p>
      </div>
      <ul className="flex-1 space-y-0.5 overflow-y-auto p-2">
        {figures.map((f) => (
          <Row key={f.id} figure={f} count={counts.get(f.id) ?? 0} onAdd={() => onAdd(f.id)} />
        ))}
        {list.isSuccess && figures.length === 0 && <li className="p-3 text-sm text-muted-foreground">Keine Figur gefunden.</li>}
      </ul>
    </aside>
  );
}

export function PaletteGhost({ figure }: { figure: FigureSummary | undefined }) {
  if (!figure) return null;
  return (
    <div className={cn(ROW_CLASS, "w-64 border-primary bg-card shadow-xl")}>
      <FigureImage path={figure.thumbPath} type={figure.figureType} level={figure.difficulty} alt="" className="size-9 rounded-md object-cover" />
      <span className="truncate text-sm font-medium">{figure.name}</span>
    </div>
  );
}
